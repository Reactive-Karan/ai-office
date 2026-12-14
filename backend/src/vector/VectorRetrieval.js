/**
 * VectorRetrieval — Role-specific query logic, conflict detection,
 *                   confidence scoring, and prompt injection.
 *
 * This module is the intelligence layer BETWEEN ChromaDB and the agents.
 * It answers: "given this agent role and project config, what does
 * ChromaDB know that's actually useful right now?"
 *
 * ── PRIORITY RULE (CRITICAL) ──────────────────────────────────────────────
 *
 *   IF a ChromaDB result conflicts with a ProjectBrain decision
 *   → IGNORE the ChromaDB result. Project Brain ALWAYS wins.
 *
 * ── FLOW ─────────────────────────────────────────────────────────────────
 *
 *   1. Role + projectConfig → build targeted query texts + metadata filters
 *   2. Query ChromaDB (patterns + snippets + errors)
 *   3. Filter by confidence / quality / similarity thresholds
 *   4. Detect conflicts with ProjectBrain decisions
 *   5. Rank survivors by composite score
 *   6. Format into a compact prompt-injection string (token-budget aware)
 *
 * ── COMPOSITE SCORE FORMULA ──────────────────────────────────────────────
 *
 *   score = (similarity × 0.40) + (confidence × 0.35) + (success_rate × 0.25)
 *
 *   similarity   = cosine similarity to query (from ChromaDB distance)
 *   confidence   = stored confidence of the pattern
 *   success_rate = ratio of successful uses to total uses
 */

import { chromaMemory } from './ChromaMemory.js'

// ── Thresholds ──────────────────────────────────────────────────────────────

const MIN_SIMILARITY    = 0.45   // discard hits below this cosine similarity
const MIN_CONFIDENCE    = 0.50   // discard patterns with confidence < 0.50
const MIN_QUALITY_SCORE = 6.5    // discard code snippets with quality < 6.5
const MIN_SUCCESS_RATE  = 0.55   // discard patterns that fail more than 45% of the time
const MAX_PATTERN_CHARS = 1600   // total chars for pattern section in prompt
const MAX_SNIPPET_CHARS = 2000   // total chars for code snippet section in prompt
const MAX_ERROR_CHARS   = 800    // total chars for error avoidance section

// ── Per-role query configurations ────────────────────────────────────────────
// Each role has:
//   queries   → what to search for in forge_patterns (semantic)
//   snippetQ  → what to search for in forge_code_snippets
//   errorQ    → what to search for in forge_errors_fixes
//   patFilter → static metadata filters for forge_patterns
//   snippetF  → static metadata filters for forge_code_snippets
//   errorF    → static metadata filters for forge_errors_fixes

const ROLE_QUERY_CONFIG = {
  backend: {
    queries:   (cfg) => [
      `${cfg.framework || 'express'} REST API route authentication middleware`,
      `${cfg.framework || ''} input validation error handling middleware`,
      `${cfg.database || ''} ${cfg.orm || ''} data access layer patterns`,
    ],
    snippetQ:  (cfg) => `${cfg.framework || 'express'} ${cfg.auth ? 'JWT auth' : 'API'} implementation`,
    errorQ:    (cfg) => `${cfg.framework || 'express'} backend error crash validation`,
    patFilter: (cfg) => ({ role: { $eq: 'backend' } }),
    snippetF:  (cfg) => {
      const filters = [
        { role: { $eq: 'backend' } },
        { quality_score: { $gte: MIN_QUALITY_SCORE } },
      ]
      if (cfg.framework) filters.push({ framework: { $eq: cfg.framework } })
      return { $and: filters }
    },
    errorF:    (cfg) => {
      const base = [{ agent_role: { $eq: 'backend' } }, { fix_success: { $eq: 1 } }]
      if (cfg.framework) base.push({ framework: { $eq: cfg.framework } })
      return { $and: base }
    },
  },

  frontend: {
    queries:   (cfg) => [
      `${cfg.frontend || 'react'} component API integration loading error states`,
      `${cfg.frontend || 'react'} authentication flow login form state management`,
      `${cfg.frontend || 'react'} routing protected routes navigation`,
    ],
    snippetQ:  (cfg) => `${cfg.frontend || 'react'} component API call error handling`,
    errorQ:    (cfg) => `${cfg.frontend || 'react'} frontend UI error rendering`,
    patFilter: (cfg) => ({ role: { $eq: 'frontend' } }),
    snippetF:  (cfg) => {
      const filters = [
        { role: { $eq: 'frontend' } },
        { quality_score: { $gte: MIN_QUALITY_SCORE } },
      ]
      if (cfg.frontend) filters.push({ framework: { $eq: cfg.frontend } })
      return { $and: filters }
    },
    errorF:    (cfg) => ({ $and: [{ agent_role: { $eq: 'frontend' } }, { fix_success: { $eq: 1 } }] }),
  },

  architect: {
    queries:   (cfg) => [
      `${cfg.database || 'mongodb'} data modeling schema design timestamps indexes`,
      `REST API versioning route design /api/v1 structure`,
      `${cfg.database || ''} ${cfg.orm || ''} entity relationship design`,
    ],
    snippetQ:  (cfg) => `${cfg.database || 'mongodb'} schema model design indexes`,
    errorQ:    (cfg) => `architecture design data modeling API structure mistakes`,
    patFilter: (cfg) => ({ role: { $eq: 'architect' } }),
    snippetF:  (cfg) => {
      const filters = [{ role: { $eq: 'architect' } }, { quality_score: { $gte: MIN_QUALITY_SCORE } }]
      if (cfg.database) filters.push({ framework: { $eq: cfg.database } })
      return { $and: filters }
    },
    errorF:    (cfg) => ({ $and: [{ agent_role: { $eq: 'architect' } }, { fix_success: { $eq: 1 } }] }),
  },

  qa: {
    queries:   (cfg) => [
      `${cfg.framework || 'express'} integration test authentication CRUD endpoints`,
      `API testing error cases edge cases permission checks`,
      `test coverage auth flow register login token refresh`,
    ],
    snippetQ:  (cfg) => `${cfg.framework || 'express'} test suite supertest jest integration`,
    errorQ:    (cfg) => `test coverage QA missing cases auth errors`,
    patFilter: (cfg) => ({ role: { $eq: 'qa' } }),
    snippetF:  (cfg) => ({ $and: [{ role: { $eq: 'qa' } }, { quality_score: { $gte: MIN_QUALITY_SCORE } }] }),
    errorF:    (cfg) => ({ $and: [{ agent_role: { $eq: 'qa' } }, { fix_success: { $eq: 1 } }] }),
  },

  devops: {
    queries:   (cfg) => [
      `Dockerfile non-root user HEALTHCHECK multi-stage build`,
      `docker-compose ${cfg.database || 'mongodb'} services healthcheck volumes`,
      `GitHub Actions CI/CD pipeline build test deploy`,
    ],
    snippetQ:  (cfg) => `Dockerfile docker-compose ${cfg.database || ''} deployment`,
    errorQ:    (cfg) => `docker deployment CI/CD configuration errors`,
    patFilter: (cfg) => ({ role: { $eq: 'devops' } }),
    snippetF:  (cfg) => ({ $and: [{ role: { $eq: 'devops' } }, { quality_score: { $gte: MIN_QUALITY_SCORE } }] }),
    errorF:    (cfg) => ({ $and: [{ agent_role: { $eq: 'devops' } }, { fix_success: { $eq: 1 } }] }),
  },

  ceo: {
    queries:   (cfg) => [
      `product strategy goal analysis architecture tier selection`,
      `project scope features requirements brief`,
    ],
    snippetQ:  () => '',
    errorQ:    () => '',
    patFilter: (cfg) => ({ role: { $in: ['architect', 'backend'] } }),
    snippetF:  () => ({}),
    errorF:    () => ({}),
  },

  pm: {
    queries:   (cfg) => [
      `product planning task breakdown acceptance criteria milestones`,
      `feature scope user stories backlog prioritization`,
    ],
    snippetQ:  () => '',
    errorQ:    () => '',
    patFilter: (cfg) => ({}),
    snippetF:  () => ({}),
    errorF:    () => ({}),
  },

  ceo_review: {
    queries:   (cfg) => [
      `plan review approval feedback gaps missing features`,
    ],
    snippetQ:  () => '',
    errorQ:    () => '',
    patFilter: (cfg) => ({}),
    snippetF:  () => ({}),
    errorF:    () => ({}),
  },
}

// ── VectorRetrieval ───────────────────────────────────────────────────────────

export class VectorRetrieval {

  /**
   * Run the full retrieval pipeline for a specific agent role.
   *
   * Returns a RetrievalResult with:
   *   - patterns     : filtered + ranked engineering patterns
   *   - codeSnippets : filtered + ranked code examples
   *   - errorFixes   : relevant error → fix pairs to avoid
   *   - pastProjects : similar past projects (optional)
   *   - conflicts    : patterns that were dropped due to brain conflicts
   *   - promptSection: ready-to-inject string for agent prompts
   *
   * @param {string}  role          — backend|frontend|architect|qa|devops|ceo|pm
   * @param {object}  projectConfig — from DecisionEngine / AgentSelector
   * @param {object}  brain         — ProjectBrain instance (for conflict detection)
   * @param {object}  opts
   * @param {string}  opts.taskHint — extra context from the task description
   * @param {boolean} opts.includePastProjects — whether to query forge_past_projects
   * @returns {RetrievalResult}
   */
  static async retrieve(role, projectConfig = {}, brain = null, opts = {}) {
    if (!chromaMemory.available) {
      return _emptyResult()
    }

    const roleConfig = ROLE_QUERY_CONFIG[role]
    if (!roleConfig) return _emptyResult()

    const cfg      = projectConfig
    const taskHint = opts.taskHint || ''

    try {
      // ── 1. Build queries ────────────────────────────────────────────────
      const patternQueries = roleConfig.queries(cfg)
      const snippetQuery   = roleConfig.snippetQ(cfg)
      const errorQuery     = roleConfig.errorQ(cfg)

      const patFilter  = roleConfig.patFilter(cfg)
      const snippetF   = roleConfig.snippetF(cfg)
      const errorF     = roleConfig.errorF(cfg)

      // Add task hint to first pattern query for semantic boost
      const primaryQuery = taskHint
        ? `${taskHint} ${patternQueries[0]}`
        : patternQueries[0]

      // ── 2. Parallel ChromaDB queries ────────────────────────────────────
      const [rawPatterns, rawSnippets, rawErrors, rawProjects] = await Promise.all([
        chromaMemory.queryPatterns(primaryQuery, patFilter, 8, MIN_CONFIDENCE),
        snippetQuery ? chromaMemory.queryCodeSnippets(snippetQuery, snippetF, 4, MIN_QUALITY_SCORE) : [],
        errorQuery   ? chromaMemory.queryErrorFixes(errorQuery, errorF, 4) : [],
        opts.includePastProjects
          ? chromaMemory.queryPastProjects(patternQueries[0], _projectFilter(cfg), 3)
          : [],
      ])

      // ── 3. Score and filter ─────────────────────────────────────────────
      const scoredPatterns = _scoreAndFilter(rawPatterns, 'pattern')
      const scoredSnippets = _scoreAndFilter(rawSnippets, 'snippet')
      const scoredErrors   = rawErrors.filter(h => h.similarity >= MIN_SIMILARITY)

      // ── 4. Conflict detection against ProjectBrain ──────────────────────
      const { safe: safePatterns, conflicts } = _filterConflicts(scoredPatterns, brain)

      // ── 5. Sort by composite score ──────────────────────────────────────
      const sortedPatterns = safePatterns.sort((a, b) => b._compositeScore - a._compositeScore)
      const sortedSnippets = scoredSnippets.sort((a, b) => b._compositeScore - a._compositeScore)

      // ── 6. Build prompt section ─────────────────────────────────────────
      const promptSection = _buildPromptSection(role, sortedPatterns, sortedSnippets, scoredErrors)

      return {
        patterns:       sortedPatterns,
        codeSnippets:   sortedSnippets,
        errorFixes:     scoredErrors,
        pastProjects:   rawProjects,
        conflicts,
        promptSection,
        available:      true,
      }
    } catch (err) {
      console.warn(`[VectorRetrieval] Retrieval failed for ${role}: ${err.message}`)
      return _emptyResult()
    }
  }

  /**
   * Store a successful build's learnings into ChromaDB.
   * Called by ForgeIntelligence.learn() after every project build.
   *
   * @param {object} buildResult    — from FullstackOffice.run()
   * @param {object} projectConfig
   * @param {object} brain          — ProjectBrain instance
   * @param {object} reflectionReport — from ReflectionEngine
   */
  static async storeLearnings(buildResult, projectConfig, brain = null, reflectionReport = null) {
    if (!chromaMemory.available) return

    const score      = buildResult?.engineResult?.finalScore ?? buildResult?.auditResult?.score ?? 0
    const isSuccess  = score >= 7.5
    const outputs    = buildResult?.outputs || {}
    const jobId      = buildResult?.jobId || 'unknown'
    const brainState = brain?.serialize?.() || {}

    try {
      // ── Store project summary ─────────────────────────────────────────
      await chromaMemory.storeProjectSummary(
        jobId,
        buildResult?.goal || '',
        projectConfig,
        buildResult?.engineResult || {},
        brainState,
      )

      if (!isSuccess) {
        // Low-quality builds: only record errors, not patterns
        await _storeErrorsFromBrain(brainState, projectConfig)
        return
      }

      // ── Extract and store code snippets ───────────────────────────────
      if (outputs.backendCode) {
        await _extractAndStoreBackendSnippets(outputs.backendCode, projectConfig, score)
      }

      // ── Store patterns from reflection report ─────────────────────────
      if (reflectionReport?.patternsAdded > 0) {
        // ReflectionEngine already stored to PatternLibrary — mirror to ChromaDB
        // We derive patterns from the output characteristics
        await _deriveAndStorePatterns(outputs, projectConfig, score)
      }

      // ── Reinforce patterns used in this build ─────────────────────────
      await _reinforceUsedPatterns(projectConfig)

    } catch (err) {
      console.warn(`[VectorRetrieval] storeLearnings failed: ${err.message}`)
    }
  }

  /**
   * Store a single error + fix pair.
   * Called from LifecycleHooks.on:error or ValidationPipeline rejections.
   *
   * @param {string} agentRole
   * @param {string} problem
   * @param {string} rootCause
   * @param {string} fix
   * @param {string} framework
   * @param {string} severity
   */
  static async storeError(agentRole, problem, rootCause, fix, framework = '', severity = 'medium') {
    if (!chromaMemory.available) return

    await chromaMemory.storeErrorFix({
      problem,
      root_cause:  rootCause,
      fix_applied: fix,
      error_type:  _classifyErrorType(problem),
      agent_role:  agentRole,
      framework,
      severity,
      fix_success: !!fix,
    })
  }
}

// ── Scoring ───────────────────────────────────────────────────────────────────

/**
 * Score each hit with a composite score and filter out below-threshold items.
 */
function _scoreAndFilter(hits, type) {
  return hits
    .filter(h => h.similarity >= MIN_SIMILARITY)
    .map(h => {
      const meta      = h.metadata || {}
      const sim       = h.similarity || 0
      const conf      = parseFloat(meta.confidence || 0.60)
      const succRate  = parseFloat(meta.success_rate || 0.70)
      const quality   = parseFloat(meta.quality_score || 7.0) / 10

      // Different weight mix per type
      let composite
      if (type === 'snippet') {
        composite = (sim * 0.35) + (quality * 0.45) + (succRate * 0.20)
      } else {
        composite = (sim * 0.40) + (conf * 0.35) + (succRate * 0.25)
      }

      return { ...h, _compositeScore: composite }
    })
    .filter(h => {
      const meta = h.metadata || {}
      if (type === 'pattern') {
        return (
          (meta.confidence    || 0) >= MIN_CONFIDENCE  &&
          (meta.success_rate  || 0) >= MIN_SUCCESS_RATE
        )
      }
      if (type === 'snippet') {
        return (meta.quality_score || 0) >= MIN_QUALITY_SCORE
      }
      return true
    })
}

// ── Conflict detection ────────────────────────────────────────────────────────

/**
 * Remove patterns that conflict with locked ProjectBrain decisions.
 * Returns { safe: [], conflicts: [] }
 *
 * A conflict is defined as:
 *   - Pattern mentions a DIFFERENT framework/database than what Brain locked
 *   - Pattern recommends a BANNED component per ArchitectureGovernor
 */
function _filterConflicts(patterns, brain) {
  if (!brain) return { safe: patterns, conflicts: [] }

  const safe      = []
  const conflicts = []

  // Brain's locked decisions
  const lockedStack = brain.stack || {}
  const framework   = (lockedStack.framework  || '').toLowerCase()
  const database    = (lockedStack.database   || '').toLowerCase()
  const auth        = (lockedStack.auth        || '').toLowerCase()

  // Governor bans (from projectConfig.governorContext)
  const banned = _extractBanned(brain.projectConfig?.governorContext || '')

  for (const hit of patterns) {
    const doc   = (hit.document || '').toLowerCase()
    const stack = (hit.metadata?.stack || '').toLowerCase()

    let conflicting = false
    let reason = ''

    // Check framework conflict (only if Brain locked a specific framework)
    if (framework && stack && !stack.includes(framework)) {
      // Stack mismatch — but only flag as conflict if doc explicitly mentions a rival framework
      const rivalFrameworks = ['express', 'fastapi', 'nestjs', 'django', 'rails', 'spring']
        .filter(f => f !== framework)
      const mentionsRival = rivalFrameworks.some(f => doc.includes(f) || stack.includes(f))
      if (mentionsRival) {
        conflicting = true
        reason = `Stack mismatch: pattern uses ${stack} but Brain locked ${framework}`
      }
    }

    // Check banned components
    for (const ban of banned) {
      if (doc.includes(ban.toLowerCase())) {
        conflicting = true
        reason = `Governor banned: ${ban}`
        break
      }
    }

    if (conflicting) {
      conflicts.push({ ...hit, _conflictReason: reason })
    } else {
      safe.push(hit)
    }
  }

  return { safe, conflicts }
}

/**
 * Extract banned components from governor context string.
 */
function _extractBanned(governorCtx) {
  if (!governorCtx) return []
  const match = governorCtx.match(/BANNED[:\s]+([^\n]+)/i)
  if (!match) return []
  return match[1].split(/[,;]/).map(s => s.trim().toLowerCase()).filter(Boolean)
}

// ── Prompt injection ──────────────────────────────────────────────────────────

/**
 * Build the prompt-injection string from retrieved results.
 * Stays within token budgets per section.
 */
function _buildPromptSection(role, patterns, snippets, errors) {
  const lines = []

  // ── Patterns section ──────────────────────────────────────────────────
  if (patterns.length > 0) {
    lines.push('[VECTOR MEMORY — Proven patterns for your task]')
    let chars = 0

    for (const hit of patterns.slice(0, 6)) {
      const meta    = hit.metadata || {}
      const conf    = Math.round((meta.confidence || 0) * 100)
      const usage   = meta.usage_count || 1
      const line    = `• ${meta.pattern_type?.toUpperCase() || 'PATTERN'}: ${hit.document?.slice(0, 200) || ''} (confidence: ${conf}% | used: ${usage}×)`
      chars += line.length
      if (chars > MAX_PATTERN_CHARS) break
      lines.push(line)
    }
  }

  // ── Code snippets section ─────────────────────────────────────────────
  if (snippets.length > 0) {
    if (lines.length > 0) lines.push('')
    lines.push('[VECTOR MEMORY — Reusable code from high-quality past builds]')
    let chars = 0

    for (const hit of snippets.slice(0, 3)) {
      const meta    = hit.metadata || {}
      const quality = (meta.quality_score || 0).toFixed(1)
      const purpose = meta.purpose || 'code'
      const header  = `• ${purpose.toUpperCase()} (${meta.framework || ''} | quality: ${quality}/10):`
      const code    = (hit.document || '').slice(0, 600)
      const block   = `${header}\n  ${code}`
      chars += block.length
      if (chars > MAX_SNIPPET_CHARS) break
      lines.push(block)
    }
  }

  // ── Error avoidance section ───────────────────────────────────────────
  if (errors.length > 0) {
    if (lines.length > 0) lines.push('')
    lines.push('[VECTOR MEMORY — Known errors to avoid in this stack]')
    let chars = 0

    for (const hit of errors.slice(0, 3)) {
      const doc  = (hit.document || '').slice(0, 250)
      const line = `⚠ ${doc}`
      chars += line.length
      if (chars > MAX_ERROR_CHARS) break
      lines.push(line)
    }
  }

  if (lines.length === 0) return ''

  // Footer: makes agents aware this is secondary to Brain
  lines.push('')
  lines.push('NOTE: Vector memory is suggestive. Project Brain decisions take precedence.')

  return lines.join('\n')
}

// ── Learning helpers ──────────────────────────────────────────────────────────

async function _extractAndStoreBackendSnippets(code, projectConfig, score) {
  const { framework = '', database = '' } = projectConfig

  const snippetDefs = [
    {
      pattern: /middleware|authenticate|verifyToken|requireAuth/i,
      purpose: 'auth_middleware',
      tags:    ['auth', 'middleware', 'jwt'],
    },
    {
      pattern: /z\.object|z\.string|z\.enum|Joi\./i,
      purpose: 'validation',
      tags:    ['validation', 'zod', 'joi'],
    },
    {
      pattern: /globalError|errorHandler|error.*middleware/i,
      purpose: 'error_handler',
      tags:    ['errors', 'middleware'],
    },
    {
      pattern: /router\.(get|post|put|delete|patch)\(/i,
      purpose: 'crud_route',
      tags:    ['api', 'route', 'crud'],
    },
  ]

  for (const def of snippetDefs) {
    const idx = code.search(def.pattern)
    if (idx === -1) continue

    const snippet = code.slice(Math.max(0, idx - 30), idx + 900).slice(0, 900)
    await chromaMemory.storeCodeSnippet({
      code:          snippet,
      framework,
      language:      'javascript',
      purpose:       def.purpose,
      role:          'backend',
      quality_score: score,
      confidence:    score / 10,
      success_rate:  score >= 8 ? 0.90 : 0.70,
      tags:          def.tags,
    })
  }
}

async function _deriveAndStorePatterns(outputs, projectConfig, score) {
  const { framework = '', database = '', auth = '' } = projectConfig
  const confidence = Math.min(0.92, (score / 10) * 0.95)

  const patternDefs = [
    {
      condition:    auth && outputs.backendCode,
      pattern_type: 'auth',
      role:         'backend',
      title:        `Full auth flow (${framework})`,
      description:  `JWT register/login/refresh/logout implementation for ${framework} + ${database}`,
      stack:        [framework, database, 'jwt'],
    },
    {
      condition:    outputs.architecture && /\/api\/v[0-9]/.test(outputs.architecture),
      pattern_type: 'api_design',
      role:         'architect',
      title:        'Versioned API routes (/api/v1/)',
      description:  'API versioning pattern for backward compatibility with /api/v1/ prefix',
      stack:        [framework],
    },
    {
      condition:    outputs.devopsCode || (outputs.backendCode && /Dockerfile/i.test(outputs.backendCode)),
      pattern_type: 'deployment',
      role:         'devops',
      title:        `Docker + compose deployment (${framework})`,
      description:  'Dockerfile with non-root user, HEALTHCHECK, docker-compose with all services',
      stack:        [framework, database],
    },
    {
      condition:    outputs.qaCode || (outputs.backendCode && /describe|it\(|test\(/i.test(outputs.backendCode)),
      pattern_type: 'testing',
      role:         'qa',
      title:        `Integration test suite (${framework})`,
      description:  'Auth flow tests + CRUD tests + error cases + permission checks',
      stack:        [framework],
    },
  ]

  for (const def of patternDefs) {
    if (!def.condition) continue
    await chromaMemory.storePattern({
      title:        def.title,
      description:  def.description,
      pattern_type: def.pattern_type,
      role:         def.role,
      stack:        def.stack,
      complexity:   score >= 8.5 ? 'moderate' : 'complex',
      confidence,
      usage_count:  1,
      success_rate: score / 10,
      source:       'extracted',
    })
  }
}

async function _storeErrorsFromBrain(brainState, projectConfig) {
  const mistakes = brainState?.mistakes?.byAgent || {}
  for (const [agent, agentMistakes] of Object.entries(mistakes)) {
    for (const mistake of (agentMistakes || []).slice(0, 3)) {
      await chromaMemory.storeErrorFix({
        problem:     mistake.description || mistake.type || 'Unknown error',
        root_cause:  `${mistake.type} from ${agent}`,
        fix_applied: mistake.fix || '',
        error_type:  _classifyErrorType(mistake.type || ''),
        agent_role:  agent,
        framework:   projectConfig.framework || '',
        severity:    mistake.severity || 'medium',
        fix_success: false,
      })
    }
  }
}

async function _reinforceUsedPatterns(projectConfig) {
  const { framework = '' } = projectConfig
  if (!framework) return

  // Query patterns that match this framework and reinforce them
  const hits = await chromaMemory.queryPatterns(
    `${framework} successful build patterns`,
    { $and: [{ role: { $eq: 'backend' } }, { confidence: { $gte: 0.70 } }] },
    3,
    0.70,
  )

  for (const hit of hits) {
    if (hit.id) await chromaMemory.reinforcePattern(hit.id)
  }
}

function _classifyErrorType(text = '') {
  const t = text.toLowerCase()
  if (t.includes('crash') || t.includes('throw') || t.includes('exception'))    return 'crash'
  if (t.includes('valid') || t.includes('schema') || t.includes('zod'))         return 'validation'
  if (t.includes('timeout') || t.includes('slow') || t.includes('performance')) return 'timeout'
  if (t.includes('auth') || t.includes('token') || t.includes('jwt'))           return 'auth_error'
  if (t.includes('db') || t.includes('mongo') || t.includes('sql') || t.includes('database')) return 'db_error'
  if (t.includes('missing') || t.includes('stub') || t.includes('implement'))   return 'missing_impl'
  return 'general'
}

function _projectFilter(cfg) {
  const filters = []
  if (cfg.framework) filters.push({ framework: { $eq: cfg.framework } })
  if (cfg.classification?.complexity) filters.push({ complexity: { $eq: cfg.classification.complexity } })
  filters.push({ stable: { $eq: 1 } })

  if (filters.length === 1) return filters[0]
  return { $and: filters }
}

function _emptyResult() {
  return {
    patterns:      [],
    codeSnippets:  [],
    errorFixes:    [],
    pastProjects:  [],
    conflicts:     [],
    promptSection: '',
    available:     false,
  }
}
