/**
 * ContextBuilder — Generates role-specific context strings for agent prompts.
 *
 * Each agent role needs DIFFERENT context.  Injecting everything into every
 * agent wastes tokens and creates noise.  This builder selects the right
 * subset of brain knowledge for each role:
 *
 *   CEO         — Goal + long-term lessons from similar projects
 *   PM          — CEO brief + tier info + constraints to plan around
 *   Architect   — CEO brief + PM plan + stack config + past arch mistakes
 *   Backend Dev — Architecture (data models, routes) + backend decisions + past crashes
 *   Frontend Dev— Architecture (API routes, response shapes) + frontend decisions
 *   QA          — All code + known issues + test coverage gaps
 *   DevOps      — Architecture + deployment config + past deployment errors
 *
 * The output is a string appended to the agent's "PREVIOUS OUTPUTS" section,
 * so it slots into the existing BaseAgent prompt pipeline with no changes.
 */

// How much context each role receives (in characters)
const ROLE_CONTEXT_BUDGET = {
  ceo:        1200,
  pm:         1500,
  ceo_review: 1200,
  architect:  2000,
  backend:    2500,
  frontend:   2000,
  qa:         2000,
  devops:     1800,
}

// Which memory keys are most important per role
const ROLE_MEMORY_PRIORITY = {
  ceo:        ['tier_info', 'expanded_spec', 'ltm_context'],
  pm:         ['victor_output', 'tier_info', 'tier_config', 'expanded_spec'],
  ceo_review: ['victor_output', 'lisa_output', 'tier_info'],
  architect:  ['victor_output', 'victorreview_output', 'lisa_output', 'tier_info', 'project_config'],
  backend:    ['alex_output', 'marcus_output', 'tier_info', 'project_config', 'expanded_spec'],
  frontend:   ['alex_output', 'priya_output', 'tier_info', 'project_config'],
  qa:         ['marcus_output', 'priya_output', 'alex_output', 'tier_info'],
  devops:     ['alex_output', 'marcus_output', 'priya_output', 'sam_output', 'tier_info', 'project_config'],
}

export class ContextBuilder {
  /**
   * Build the full brain context string for a specific agent role.
   *
   * @param {string}  role    — agent role key (e.g. 'backend', 'devops')
   * @param {object}  brain   — ProjectBrain instance
   * @param {object}  memory  — MemoryEngine instance
   * @param {object}  opts
   * @param {number}  opts.iteration — current iteration number
   * @returns {string} context string to append to additionalContext
   */
  static build(role, brain, memory, { iteration = 1 } = {}) {
    const budget  = ROLE_CONTEXT_BUDGET[role] || 1500
    const sections = []
    let usedChars   = 0

    // ── 1. Locked decisions ─────────────────────────────────────────────────
    const decisionSection = brain.decisions.toPromptSection(role)
    if (decisionSection) {
      sections.push(decisionSection)
      usedChars += decisionSection.length
    }

    // ── 2. Architecture contract (for implementation roles) ─────────────────
    if (['backend', 'frontend', 'qa', 'devops'].includes(role)) {
      const archSection = brain.buildArchSection(role)
      if (archSection && usedChars + archSection.length < budget) {
        sections.push(archSection)
        usedChars += archSection.length
      }
    }

    // ── 3. Past mistakes warning ─────────────────────────────────────────────
    const mistakeSection = brain.mistakes.toPromptSection(role)
    if (mistakeSection && usedChars + mistakeSection.length < budget) {
      sections.push(mistakeSection)
      usedChars += mistakeSection.length
    }

    // ── 4. Iteration context (what changed since last time) ──────────────────
    if (iteration > 1) {
      const iterSection = brain.buildIterationContext(role, iteration)
      if (iterSection && usedChars + iterSection.length < budget) {
        sections.push(iterSection)
        usedChars += iterSection.length
      }
    }

    // ── 5. Cross-agent dependencies (what this role needs from others) ───────
    const depSection = this._buildDependencyNote(role, memory, budget - usedChars)
    if (depSection) {
      sections.push(depSection)
    }

    return sections.filter(Boolean).join('\n\n---\n\n')
  }

  /**
   * Build a targeted "what to fix" context for a retry run.
   * Used when an agent is re-running due to gaps found by the Critic.
   */
  static buildRetryContext(role, brain, gaps, previousOutput) {
    const lines = ['## 🎯 TARGETED RETRY — Fix specific gaps']
    lines.push('\nYou are re-running because the previous output had these specific issues:\n')

    for (const gap of gaps.slice(0, 5)) {
      lines.push(`- **${gap.area || 'Issue'}** (${gap.severity || 'medium'}): ${gap.description}`)
      if (gap.suggestion) lines.push(`  → Suggestion: ${gap.suggestion}`)
    }

    if (previousOutput) {
      lines.push('\n### YOUR PREVIOUS OUTPUT (improve upon it):')
      lines.push(previousOutput.slice(0, 800) + (previousOutput.length > 800 ? '\n[...truncated...]' : ''))
    }

    lines.push('\n**Do NOT start from scratch.** Build directly on the previous output, fixing only the identified gaps.')
    return lines.join('\n')
  }

  // ── Private helpers ───────────────────────────────────────────────────────

  static _buildDependencyNote(role, memory, remainingBudget) {
    if (remainingBudget < 200) return ''

    const priorityKeys = ROLE_MEMORY_PRIORITY[role] || []
    const parts = []

    for (const key of priorityKeys) {
      if (parts.join('').length > remainingBudget * 0.6) break

      const val = memory?.get(key)
      if (!val || typeof val !== 'string') continue

      // Skip keys we already have full outputs for in main context
      const isMainOutput = ['alex_output', 'marcus_output', 'priya_output'].includes(key)
      if (isMainOutput && role !== 'qa' && role !== 'devops') continue

      // Only include architecture/config hints, not full code
      if (key.includes('output') && val.length > 400) continue

      const label = key.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
      parts.push(`**${label}:** ${val.slice(0, 300)}`)
    }

    if (parts.length === 0) return ''
    return `## RELEVANT CONTEXT FROM OTHER AGENTS\n${parts.join('\n\n')}`
  }
}
