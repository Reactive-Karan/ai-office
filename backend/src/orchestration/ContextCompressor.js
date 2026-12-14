/**
 * ContextCompressor — Relevance-scored context injection with token budgets.
 *
 * Inspired by Ruflo's 30-50% token reduction approach.
 *
 * Problems solved:
 *   1. Agents receive IRRELEVANT context — wastes tokens, adds noise
 *   2. Context exceeds model token limits — truncation cuts critical info first
 *   3. Same information injected redundantly — inflates every prompt
 *
 * Solution: score each memory entry by relevance to the current role and task,
 * fill the role's token budget highest-relevance-first, then discard the rest.
 *
 * Budget enforcement:
 *   - Each role has a character budget (approx 4 chars per token)
 *   - ForgeIntelligence context (instincts + patterns) is injected first
 *   - Brain context (decisions, arch, mistakes) fills next
 *   - Raw memory (other agent outputs) fills last
 *   - Low-relevance entries are dropped if budget is full
 *
 * Relevance scoring uses a static map supplemented by keyword matching
 * against the task description for dynamic boosting.
 */

// ── Role token budgets (in characters, ~4 chars/token) ───────────────────────

const ROLE_BUDGETS = {
  ceo:        1000,
  pm:         1400,
  ceo_review: 1000,
  architect:  2200,
  backend:    3200,
  frontend:   2200,
  qa:         2800,
  devops:     2000,
}

// ── Static relevance weights per role (0.0 – 1.0) ────────────────────────────
// Higher = inject earlier and keep even when tight on budget

const RELEVANCE_WEIGHTS = {
  ceo: {
    expanded_spec:   0.90,
    ltm_context:     0.80,
    forge_intelligence: 0.70,
    project_config:  0.50,
    tier_info:       0.40,
  },
  pm: {
    expanded_spec:   0.90,
    victor_output:   0.85,
    tier_info:       0.75,
    forge_intelligence: 0.60,
    project_config:  0.50,
    ltm_context:     0.60,
    tier_config:     0.45,
  },
  ceo_review: {
    lisa_output:     0.95,
    victor_output:   0.80,
    expanded_spec:   0.60,
  },
  architect: {
    victor_output:   0.75,
    lisa_output:     0.85,
    victorreview_output: 0.80,
    project_config:  0.95,
    expanded_spec:   0.85,
    tier_info:       0.75,
    tier_config:     0.70,
    forge_intelligence: 0.70,
    ltm_context:     0.60,
    governor_mandate: 0.90,
  },
  backend: {
    alex_output:     0.98,   // architect output is critical for backend
    project_config:  0.92,
    expanded_spec:   0.70,
    tier_info:       0.65,
    forge_intelligence: 0.75,
    governor_mandate: 0.85,
    ltm_context:     0.55,
  },
  frontend: {
    alex_output:     0.95,
    project_config:  0.80,
    expanded_spec:   0.75,
    tier_info:       0.60,
    forge_intelligence: 0.70,
    governor_mandate: 0.80,
    priya_output:    0.30,
    ltm_context:     0.40,
  },
  qa: {
    marcus_output:   0.98,   // backend code
    priya_output:    0.95,   // frontend code
    alex_output:     0.70,
    tier_info:       0.60,
    project_config:  0.55,
    forge_intelligence: 0.65,
    governor_mandate: 0.50,
  },
  devops: {
    alex_output:     0.85,
    project_config:  0.95,
    tier_info:       0.90,
    tier_config:     0.85,
    marcus_output:   0.75,
    sam_output:      0.65,
    priya_output:    0.55,
    forge_intelligence: 0.60,
    governor_mandate: 0.80,
  },
}

// ── ContextCompressor ─────────────────────────────────────────────────────────

export class ContextCompressor {

  /**
   * Build the compressed, relevance-ranked context string for a role.
   *
   * @param {string} role
   * @param {object} memory       — MemoryEngine instance (has .get() and .getAll())
   * @param {object} taskMeta     — { description, id } from TaskGraph
   * @param {number} budgetOverride  — optional override for the role's default budget
   * @returns {string}
   */
  static compress(role, memory, taskMeta = {}, budgetOverride = null) {
    const budget   = budgetOverride ?? (ROLE_BUDGETS[role] || 1500)
    const weights  = RELEVANCE_WEIGHTS[role] || {}

    // Score all available memory entries
    const entries = this._scoredEntries(memory, weights, taskMeta)

    // Fill budget from highest relevance to lowest
    const sections = []
    let used       = 0

    for (const entry of entries) {
      if (used >= budget) break

      const remaining  = budget - used
      const formatted  = this._format(entry, remaining)
      if (!formatted) continue

      sections.push(formatted)
      used += formatted.length
    }

    return sections.join('\n\n')
  }

  /**
   * Build a targeted retry context (for gap-fixing iterations).
   * Focuses on what went wrong and what the previous output was.
   *
   * @param {string} role
   * @param {object} memory
   * @param {object[]} gaps       — from CriticAgent / ProblemDetector
   * @param {string} previousOutput
   * @returns {string}
   */
  static compressForRetry(role, memory, gaps = [], previousOutput = '') {
    const lines = ['## 🎯 TARGETED RETRY — Address these specific gaps']

    if (gaps.length > 0) {
      lines.push('\nYour previous output had these issues:')
      gaps.slice(0, 5).forEach(g => {
        const sev = g.severity ? ` [${g.severity}]` : ''
        lines.push(`• **${g.area || 'Issue'}**${sev}: ${g.description || g.area}`)
        if (g.suggestion) lines.push(`  → Suggested fix: ${g.suggestion}`)
      })
    }

    // Include previous output for incremental improvement
    if (previousOutput && previousOutput.length > 20) {
      lines.push('\n## Your Previous Output (build on this, fix the gaps):')
      const snippet = previousOutput.length > 700
        ? previousOutput.slice(0, 700) + '\n[...truncated — see full output in memory...]'
        : previousOutput
      lines.push(snippet)
    }

    lines.push('\n**Do NOT start from scratch.** Improve the previous output, fixing only the identified gaps.')
    return lines.join('\n')
  }

  // ── Internals ─────────────────────────────────────────────────────────────

  /**
   * Get all memory entries scored by relevance.
   * Applies task-description-based dynamic boosting on top of static weights.
   */
  static _scoredEntries(memory, weights, taskMeta) {
    if (!memory) return []

    // Collect all keys we know how to score
    const allKeys = new Set([...Object.keys(weights)])

    // Also collect keys that exist in memory
    if (memory.getAll) {
      const memAll = memory.getAll() || {}
      Object.keys(memAll).forEach(k => allKeys.add(k))
    }

    const scored = []
    for (const key of allKeys) {
      const value = memory.get?.(key)
      if (!value || typeof value !== 'string' || value.length < 10) continue

      let score = weights[key] ?? 0.05
      // Boost if key word appears in task description
      if (taskMeta.description) {
        const desc = taskMeta.description.toLowerCase()
        const keyWord = key.replace(/_output$/, '').replace(/_/g, ' ')
        if (desc.includes(keyWord)) score = Math.min(1.0, score + 0.15)
      }

      scored.push({ key, value, score })
    }

    // Sort by score descending
    return scored.sort((a, b) => b.score - a.score)
  }

  /**
   * Format a single memory entry for injection.
   * Respects the remaining budget — truncates if necessary.
   * Returns null if entry is too small to be useful.
   */
  static _format(entry, remainingBudget) {
    const { key, value, score } = entry

    // Skip low-relevance entries when budget is tight
    if (score < 0.25 && remainingBudget < 500) return null

    const label   = key.replace(/_output$/, '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
    const maxBody = Math.min(remainingBudget - label.length - 15, 1500)
    if (maxBody < 40) return null

    const body = value.length > maxBody
      ? value.slice(0, maxBody) + '…'
      : value

    return `**${label}:**\n${body}`
  }
}
