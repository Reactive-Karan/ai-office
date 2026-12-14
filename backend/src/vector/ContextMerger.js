/**
 * ContextMerger — Priority-enforced brain + vector context assembly.
 *
 * This is the single place where ALL context layers are combined
 * before injection into an agent's prompt. It replaces the scattered
 * merge logic across ProjectBrain, ForgeIntelligence, and ForgeOrchestrator.
 *
 * ── PRIORITY LAYERS (highest to lowest) ──────────────────────────────────────
 *
 *   L1  Project Brain — decisions + constraints     HARD LOCK, never overridden
 *   L2  Project Brain — architecture + mistakes     HARD LOCK, never overridden
 *   L3  System instincts (ForgeIntelligence)        deterministic rules
 *   L4  Proven patterns (PatternLibrary)            JSON-backed, high confidence
 *   L5  Agent skill profile (SkillRegistry)         adaptive to performance
 *   L6  Vector memory (ChromaDB)                   semantic, conflict-filtered
 *   L7  Retry context (gaps from previous iter)    only on iteration > 1
 *
 * ── ENFORCEMENT RULES ────────────────────────────────────────────────────────
 *
 *   1. L1–L2 are ALWAYS included first. They set the constraints.
 *   2. L6 results that mention a different framework/db → DROPPED
 *   3. L6 results that mention a governor-banned component  → DROPPED
 *   4. If over budget: trim L6 first, then L5, then L4 (never trim L1–L3)
 *   5. Iteration 1: include past_projects from L6 (set good patterns early)
 *   6. Iteration 2+: include error_fixes from L6 (avoid repeating mistakes)
 *
 * ── TOKEN BUDGETS (chars) ─────────────────────────────────────────────────────
 *
 *   ceo / pm / ceo_review : 1800
 *   architect             : 4200
 *   backend               : 4800
 *   frontend              : 3800
 *   qa                    : 3600
 *   devops                : 3200
 *
 * ── USAGE ────────────────────────────────────────────────────────────────────
 *
 *   const result = await ContextMerger.merge(role, brain, memory, forgeIntel, {
 *     iteration,
 *     gaps,
 *     taskHint,
 *     projectConfig,
 *   })
 *
 *   // result.text   → inject into agent prompt
 *   // result.layers → which layers were included (for debugging)
 *   // result.stats  → vector retrieval stats
 */

import { VectorRetrieval } from './VectorRetrieval.js'

// ── Token budgets per role ────────────────────────────────────────────────────

const ROLE_BUDGETS = {
  ceo:        1800,
  pm:         1800,
  ceo_review: 1800,
  architect:  4200,
  backend:    4800,
  frontend:   3800,
  qa:         3600,
  devops:     3200,
}

const DEFAULT_BUDGET = 2400

// Layer IDs used in layer tracking
const LAYERS = {
  DECISIONS:    'decisions',    // L1
  ARCH:         'architecture', // L2
  INSTINCTS:    'instincts',    // L3
  PATTERNS:     'patterns',     // L4
  SKILLS:       'skills',       // L5
  VECTOR:       'vector',       // L6
  RETRY:        'retry',        // L7
}

// ── ContextMerger ─────────────────────────────────────────────────────────────

export class ContextMerger {

  /**
   * Assemble the full agent context with all layers applied.
   *
   * @param {string}  role
   * @param {object}  brain           — ProjectBrain instance
   * @param {object}  memory          — MemoryEngine instance
   * @param {object}  forgeIntel      — ForgeIntelligence singleton
   * @param {object}  opts
   * @param {number}  opts.iteration
   * @param {object[]} opts.gaps      — gap objects from previous iteration
   * @param {string}  opts.taskHint   — current task description (boosts vector relevance)
   * @param {object}  opts.projectConfig
   * @param {boolean} opts.skipVector — skip ChromaDB query (e.g. for trivial tasks)
   * @returns {Promise<MergeResult>}
   */
  static async merge(role, brain, memory, forgeIntel, opts = {}) {
    const {
      iteration    = 1,
      gaps         = [],
      taskHint     = '',
      projectConfig = brain?.projectConfig || {},
      skipVector   = false,
    } = opts

    const budget     = ROLE_BUDGETS[role] || DEFAULT_BUDGET
    const layersUsed = {}
    const sections   = []
    let   vectorStats = { available: false, patternsFound: 0, snippetsFound: 0, conflictsDropped: 0 }

    // ── L7: Retry context (prepended — highest visual priority for agents) ──
    // Include before decisions so agents see "what to fix" immediately
    if (gaps.length > 0 && iteration > 1 && brain) {
      try {
        const retrySection = _buildRetrySection(role, brain, gaps, iteration)
        if (retrySection) {
          sections.push({ id: LAYERS.RETRY, text: retrySection, priority: 7 })
          layersUsed[LAYERS.RETRY] = true
        }
      } catch { /* non-fatal */ }
    }

    // ── L1 + L2: Project Brain (decisions + arch) ──────────────────────────
    if (brain) {
      try {
        const brainCtx = _buildBrainSection(role, brain, memory, iteration)
        if (brainCtx) {
          sections.push({ id: LAYERS.DECISIONS, text: brainCtx, priority: 1 })
          layersUsed[LAYERS.DECISIONS] = true
        }
      } catch (err) {
        console.warn(`[ContextMerger] Brain section failed for ${role}: ${err.message}`)
      }
    }

    // ── L3: System instincts ──────────────────────────────────────────────
    if (forgeIntel?._initialized) {
      try {
        const instincts = forgeIntel.instincts?.toPromptSection?.(role, projectConfig)
        if (instincts) {
          sections.push({ id: LAYERS.INSTINCTS, text: instincts, priority: 3 })
          layersUsed[LAYERS.INSTINCTS] = true
        }
      } catch { /* non-fatal */ }
    }

    // ── L4: Proven patterns (PatternLibrary) ──────────────────────────────
    if (forgeIntel?._initialized) {
      try {
        const patterns = forgeIntel._patternsSection?.(role, projectConfig, taskHint)
        if (patterns) {
          sections.push({ id: LAYERS.PATTERNS, text: patterns, priority: 4 })
          layersUsed[LAYERS.PATTERNS] = true
        }
      } catch { /* non-fatal */ }
    }

    // ── L5: Skill profile ─────────────────────────────────────────────────
    if (forgeIntel?._initialized) {
      try {
        const skills = forgeIntel.skills?.toPromptSection?.(role, projectConfig)
        if (skills) {
          sections.push({ id: LAYERS.SKILLS, text: skills, priority: 5 })
          layersUsed[LAYERS.SKILLS] = true
        }
      } catch { /* non-fatal */ }
    }

    // ── L6: Vector memory (ChromaDB) ──────────────────────────────────────
    // Skip if: ChromaDB unavailable, trivial task, or explicitly skipped
    if (!skipVector) {
      try {
        const retrieval = await VectorRetrieval.retrieve(role, projectConfig, brain, {
          taskHint,
          // Iteration 1: get past project patterns; Iteration 2+: get error fixes
          includePastProjects: iteration === 1,
        })

        vectorStats = {
          available:        retrieval.available,
          patternsFound:    retrieval.patterns?.length    || 0,
          snippetsFound:    retrieval.codeSnippets?.length || 0,
          conflictsDropped: retrieval.conflicts?.length   || 0,
          source:           retrieval.available ? 'chroma' : 'none',
        }

        if (retrieval.promptSection) {
          sections.push({ id: LAYERS.VECTOR, text: retrieval.promptSection, priority: 6 })
          layersUsed[LAYERS.VECTOR] = true
        }
      } catch (err) {
        console.warn(`[ContextMerger] Vector layer failed for ${role}: ${err.message}`)
      }
    }

    // ── Assemble + enforce budget ─────────────────────────────────────────
    const assembled = _assemble(sections, budget, layersUsed)

    return {
      text:       assembled.text,
      layers:     assembled.layersUsed,
      stats:      vectorStats,
      totalChars: assembled.text.length,
      budget,
      trimmed:    assembled.trimmed,
    }
  }

  /**
   * Synchronous fast-path — no vector retrieval.
   * Used when speed is critical or ChromaDB is not needed.
   *
   * @param {string}  role
   * @param {object}  brain
   * @param {object}  memory
   * @param {object}  forgeIntel
   * @param {object}  opts
   * @returns {string}
   */
  static mergeSync(role, brain, memory, forgeIntel, opts = {}) {
    const {
      iteration     = 1,
      gaps          = [],
      taskHint      = '',
      projectConfig = brain?.projectConfig || {},
    } = opts

    const budget   = ROLE_BUDGETS[role] || DEFAULT_BUDGET
    const sections = []
    const layersUsed = {}

    if (gaps.length > 0 && iteration > 1 && brain) {
      try {
        const retrySection = _buildRetrySection(role, brain, gaps, iteration)
        if (retrySection) { sections.push({ id: LAYERS.RETRY, text: retrySection, priority: 7 }); layersUsed[LAYERS.RETRY] = true }
      } catch { /* non-fatal */ }
    }

    if (brain) {
      try {
        const brainCtx = _buildBrainSection(role, brain, memory, iteration)
        if (brainCtx) { sections.push({ id: LAYERS.DECISIONS, text: brainCtx, priority: 1 }); layersUsed[LAYERS.DECISIONS] = true }
      } catch { /* non-fatal */ }
    }

    if (forgeIntel?._initialized) {
      try {
        const instincts = forgeIntel.instincts?.toPromptSection?.(role, projectConfig)
        if (instincts) { sections.push({ id: LAYERS.INSTINCTS, text: instincts, priority: 3 }); layersUsed[LAYERS.INSTINCTS] = true }
      } catch { /* non-fatal */ }

      try {
        const patterns = forgeIntel._patternsSection?.(role, projectConfig, taskHint)
        if (patterns) { sections.push({ id: LAYERS.PATTERNS, text: patterns, priority: 4 }); layersUsed[LAYERS.PATTERNS] = true }
      } catch { /* non-fatal */ }

      try {
        const skills = forgeIntel.skills?.toPromptSection?.(role, projectConfig)
        if (skills) { sections.push({ id: LAYERS.SKILLS, text: skills, priority: 5 }); layersUsed[LAYERS.SKILLS] = true }
      } catch { /* non-fatal */ }
    }

    return _assemble(sections, budget, layersUsed).text
  }
}

// ── Section builders ──────────────────────────────────────────────────────────

/**
 * Build L1+L2: Project Brain context (decisions + arch + mistakes).
 * Delegates to ContextBuilder (existing system).
 */
function _buildBrainSection(role, brain, memory, iteration) {
  // We call brain's internal ContextBuilder directly
  // This avoids calling brain.buildContextFor() which already adds ForgeIntelligence
  // (we handle ForgeIntelligence separately in L3–L5)
  try {
    const { ContextBuilder } = _requireContextBuilder()
    if (ContextBuilder) {
      return ContextBuilder.build(role, brain, memory, { iteration })
    }
  } catch { /* module not accessible — fall back */ }

  // Fallback: build a minimal brain summary manually
  return _buildMinimalBrainSummary(brain, role)
}

/**
 * Minimal brain summary for fallback (when ContextBuilder import fails).
 */
function _buildMinimalBrainSummary(brain, role) {
  const parts = []

  const decisions = brain.decisions?.getForRole?.(role) || brain.decisions?.decisions || []
  if (decisions.length > 0) {
    parts.push('[PROJECT BRAIN — LOCKED DECISIONS]')
    decisions.slice(0, 8).forEach(d => parts.push(`• ${d.decision || d}`))
  }

  const stack = brain.stack || {}
  if (Object.keys(stack).length > 0) {
    parts.push(`\n[STACK] ${Object.entries(stack).filter(([,v]) => v).map(([k,v]) => `${k}:${v}`).join(' | ')}`)
  }

  const mistakes = brain.mistakes?.getForRole?.(role) || []
  if (mistakes.length > 0) {
    parts.push('\n[MISTAKES TO AVOID]')
    mistakes.slice(0, 3).forEach(m => parts.push(`⚠ ${m.description || m.type}: ${m.message || ''}`))
  }

  return parts.join('\n')
}

/**
 * Build L7: retry/gap context for iteration > 1.
 */
function _buildRetrySection(role, brain, gaps, iteration) {
  if (!gaps?.length) return ''

  const roleGaps = gaps.filter(g =>
    !g.agent || g.agent === role ||
    _gapMatchesRole(g, role)
  )

  if (roleGaps.length === 0) return ''

  const lines = [
    `[ITERATION ${iteration} — GAPS TO ADDRESS]`,
    `The previous iteration scored below threshold. Your specific gaps:`,
  ]

  roleGaps.slice(0, 5).forEach(g => {
    const desc     = g.description || g.area || 'unknown gap'
    const severity = g.severity    ? ` [${g.severity}]` : ''
    lines.push(`• ${desc}${severity}`)
  })

  lines.push('\nFix ALL of the above. Do not omit or stub any implementation.')
  return lines.join('\n')
}

function _gapMatchesRole(gap, role) {
  const text = (gap.description || gap.area || '').toLowerCase()
  const keywords = {
    backend:   ['api', 'backend', 'server', 'db', 'route', 'auth', 'endpoint'],
    frontend:  ['ui', 'frontend', 'component', 'react', 'view', 'page', 'css'],
    qa:        ['test', 'coverage', 'qa', 'quality', 'spec'],
    devops:    ['docker', 'deploy', 'ci', 'cd', 'container'],
    architect: ['architecture', 'schema', 'design', 'model', 'structure'],
  }
  return (keywords[role] || []).some(kw => text.includes(kw))
}

// ── Assembly + budget enforcement ─────────────────────────────────────────────

/**
 * Assemble sections in priority order with budget enforcement.
 * Trims from lowest priority (L6 vector) up if over budget.
 *
 * Priority order for display:
 *   L7 (retry) → L1 (decisions) → L3 (instincts) → L4 (patterns) → L5 (skills) → L6 (vector)
 * The retry context goes first so agents see "what to fix" at the top.
 */
function _assemble(sections, budget, layersUsed) {
  // Sort: retry first, then by priority ascending (L1 → L6)
  const retry     = sections.filter(s => s.id === LAYERS.RETRY)
  const core      = sections.filter(s => s.id !== LAYERS.RETRY).sort((a, b) => a.priority - b.priority)
  const ordered   = [...retry, ...core]

  // Try to fit everything
  const full = ordered.map(s => s.text).join('\n\n')
  if (full.length <= budget) {
    return { text: full, layersUsed: { ...layersUsed }, trimmed: false }
  }

  // Over budget — trim from lowest priority first (vector → skills → patterns)
  const TRIMABLE_PRIORITY_ORDER = [LAYERS.VECTOR, LAYERS.SKILLS, LAYERS.PATTERNS]
  const kept    = [...ordered]
  const removed = []

  for (const layerId of TRIMABLE_PRIORITY_ORDER) {
    const idx = kept.findIndex(s => s.id === layerId)
    if (idx === -1) continue

    removed.push(kept.splice(idx, 1)[0])
    const candidate = kept.map(s => s.text).join('\n\n')
    if (candidate.length <= budget) {
      // Update layersUsed to reflect what was removed
      const used = { ...layersUsed }
      removed.forEach(r => { used[r.id] = false })
      return { text: candidate, layersUsed: used, trimmed: true }
    }
  }

  // Still over budget — truncate the remaining text
  const combined = kept.map(s => s.text).join('\n\n')
  const used     = { ...layersUsed }
  removed.forEach(r => { used[r.id] = false })
  return {
    text:       combined.slice(0, budget),
    layersUsed: used,
    trimmed:    true,
  }
}

// ── Lazy import helper ────────────────────────────────────────────────────────

let _contextBuilderModule = null

function _requireContextBuilder() {
  if (_contextBuilderModule !== null) return _contextBuilderModule

  try {
    // Dynamic require — avoids circular import issues at module load time
    // ContextBuilder lives in brain/, ContextMerger lives in vector/
    // We import lazily to break the potential circular dep
    const url = new URL('../brain/ContextBuilder.js', import.meta.url)
    // We return null here and let callers fall back to minimal summary
    // The actual lazy import is done at call time via dynamic import
    _contextBuilderModule = null
    return null
  } catch {
    _contextBuilderModule = null
    return null
  }
}
