/**
 * ProjectBrain — The stateful intelligence layer for a single project job.
 *
 * The brain sits above the MemoryEngine.  While MemoryEngine stores raw text
 * outputs, the ProjectBrain understands the MEANING of those outputs:
 *
 *   • Extracts and enforces technical decisions ("use PostgreSQL, not MongoDB")
 *   • Tracks mistakes so agents don't repeat errors across iterations
 *   • Maintains a structured architecture spec (models, routes, structure)
 *   • Builds role-specific context strings injected into every agent prompt
 *   • Learns from iteration improvements to guide subsequent iterations
 *
 * Lifecycle:
 *   1. Created by AutonomousEngine at job start
 *   2. Seeded with project config decisions (stack, auth, database)
 *   3. After each agent runs, `processAgentOutput()` updates the brain
 *   4. Before each agent runs, `buildContextFor(role)` produces its prompt section
 *   5. After job completes, `serialize()` provides state for debugging + LTM
 *
 *                  ┌─────────────────────────────────────┐
 *                  │            ProjectBrain              │
 *                  │                                     │
 *                  │  DecisionMemory   MistakeTracker    │
 *                  │  ContextBuilder   ArchSpec          │
 *                  │                                     │
 *   Agent outputs ─►  processAgentOutput()               │
 *                  │        ↓ extracts                   │
 *                  │  decisions / arch / mistakes        │
 *                  │        ↓ builds                     │
 *   Prompt inject ◄─  buildContextFor(role)              │
 *                  └─────────────────────────────────────┘
 */

import { DecisionMemory }   from './DecisionMemory.js'
import { MistakeTracker }   from './MistakeTracker.js'
import { ContextBuilder }   from './ContextBuilder.js'
import { ForgeIntelligence } from '../intelligence/ForgeIntelligence.js'
import { ContextMerger }    from '../vector/ContextMerger.js'

// ── Architecture extraction patterns ─────────────────────────────────────────

// Patterns that signal data model definitions
const MODEL_PATTERNS = [
  /(?:model|schema|table|entity|interface)\s+(\w+)\s*\{[^}]{10,}/gi,
  /(?:const|let|var)\s+(\w+Schema)\s*=/gi,
  /(?:@Entity|@Table)\s*(?:\([^)]*\))?\s*(?:export\s+)?class\s+(\w+)/gi,
]

// Patterns that signal API route definitions
const ROUTE_PATTERNS = [
  /(?:router|app)\.(get|post|put|patch|delete)\s*\(\s*['"`]([^'"`]+)['"`]/gi,
  /(?:@Get|@Post|@Put|@Delete|@Patch)\s*\(\s*['"`]([^'"`]+)['"`]/gi,
  /- (?:GET|POST|PUT|PATCH|DELETE)\s+([/\w:?&]+)/g,
]

// ── ProjectBrain ──────────────────────────────────────────────────────────────

export class ProjectBrain {
  /**
   * @param {string} jobId
   * @param {string} goal           — original user goal
   * @param {object} projectConfig  — from DecisionEngine.analyze()
   * @param {object} io             — Socket.io for emitting brain events
   */
  constructor(jobId, goal, projectConfig, io = null) {
    this.jobId         = jobId
    this.goal          = goal
    this.projectConfig = projectConfig
    this.io            = io

    // Sub-systems
    this.decisions = new DecisionMemory()
    this.mistakes  = new MistakeTracker()

    // Structured architecture spec
    this.arch = {
      models:      [],   // [{ name, fields, description }]
      routes:      [],   // [{ method, path, description }]
      structure:   null, // folder structure string
      envVars:     [],   // environment variable names
      constraints: [],   // hard rules from architect
    }

    // Iteration history (what improved, what stayed broken)
    this.iterations = []

    // Short-term state: current-iteration agent outputs
    this._currentOutputs = {}
    this._iterationNum   = 0
  }

  // ── Initialization ────────────────────────────────────────────────────────

  /**
   * Seed the brain from project config.
   * Always call this immediately after construction.
   */
  initialize() {
    this.decisions.seedFromConfig(this.projectConfig)
    this._emitEvent('brain:initialized', {
      decisionsCount: this.decisions.decisions.length,
      stack: `${this.projectConfig?.framework} + ${this.projectConfig?.database}`,
    })
    return this
  }

  // ── Agent output processing ───────────────────────────────────────────────

  /**
   * Process an agent's output — extract decisions, architecture, mistakes.
   * Called by ParallelExecutor after every agent run.
   *
   * @param {string} agentName  — e.g. 'Alex'
   * @param {string} role       — e.g. 'architect'
   * @param {object} response   — full response from BaseAgent.run()
   * @param {number} iteration
   */
  processAgentOutput(agentName, role, response, iteration = 0) {
    const output   = response?.output   || ''
    const decision = response?.decision || ''
    const analysis = response?.analysis || ''
    const status   = response?.status   || 'success'

    this._currentOutputs[role] = output
    this._iterationNum = Math.max(this._iterationNum, iteration)

    // ── Record mistakes ──────────────────────────────────────────────────────
    if (status === 'fail') {
      const issues = Array.isArray(response.issues)
        ? response.issues.join('; ')
        : (response.challenges || 'Unknown failure')
      this.mistakes.record(agentName, role, 'logic_error', issues, {
        iteration,
        fix: null,
      })
    }

    if (response._contractViolations?.length) {
      this.mistakes.record(agentName, role, 'contract_fail',
        response._contractViolations.join('; '), { iteration }
      )
    }

    // ── Extract decisions from output ────────────────────────────────────────
    if (decision && decision.length > 10) {
      this._extractDecisions(agentName, role, decision)
    }
    if (analysis && analysis.length > 20) {
      this._extractDecisions(agentName, role, analysis)
    }

    // ── Extract architecture (architect role only) ───────────────────────────
    if (role === 'architect' && output.length > 50) {
      this._extractArchitecture(output)
      this._emitEvent('brain:arch_updated', {
        models: this.arch.models.length,
        routes: this.arch.routes.length,
      })
    }

    // ── Extract env vars (any role) ──────────────────────────────────────────
    this._extractEnvVars(output)
  }

  /**
   * Record a sandbox runtime error.
   */
  recordRuntimeError(agentName, role, errorText, fixApplied = null) {
    this.mistakes.record(agentName, role, 'runtime_error', errorText, {
      fix: fixApplied,
      affectsRoles: ['backend', 'devops'],
    })
  }

  /**
   * Record a validation error (syntax / lint failure).
   */
  recordValidationError(role, errors) {
    const errorText = Array.isArray(errors) ? errors.slice(0, 5).join('; ') : String(errors)
    this.mistakes.record('Felix', role, 'validation', errorText)
  }

  /**
   * Record what improved between iterations (from CriticAgent result).
   */
  recordIteration(iterRecord) {
    this.iterations.push({
      iteration:    iterRecord.iteration,
      score:        iterRecord.score,
      verdict:      iterRecord.verdict,
      improvements: iterRecord.improvements || [],
      gaps:         (iterRecord.gaps || []).map(g => g.description || g.area || ''),
      timestamp:    new Date().toISOString(),
    })
  }

  // ── Context generation ────────────────────────────────────────────────────

  /**
   * Build the brain context string for injection into an agent's prompt.
   * This is the primary output consumers see.
   *
   * @param {string} role
   * @param {object} memory  — MemoryEngine (for cross-agent output access)
   * @param {object} opts
   * @returns {string}
   */
  buildContextFor(role, memory = null, { iteration = 1, gaps = [] } = {}) {
    // ── Global intelligence layer (ForgeIntelligence) ────────────────────────
    // Prepends instincts, proven patterns, and skill profile from cross-project learning
    let globalCtx = ''
    try {
      globalCtx = ForgeIntelligence.buildContext(role, this.projectConfig)
    } catch { /* ForgeIntelligence may not be initialized — non-fatal */ }

    // ── Project-level context (decisions, arch, mistakes, iteration) ─────────
    const ctx = ContextBuilder.build(role, this, memory, { iteration })

    // ── Retry instructions (gap-targeted, iteration > 1) ─────────────────────
    let fullCtx = ctx
    if (gaps.length > 0 && iteration > 1) {
      const previousOutput = this._currentOutputs[role] || ''
      const retryCtx = ContextBuilder.buildRetryContext(role, this, gaps, previousOutput)
      fullCtx = retryCtx + (ctx ? '\n\n---\n\n' + ctx : '')
    }

    // Prepend global intelligence if available (cap at 1200 chars to stay within budget)
    if (globalCtx) {
      const trimmed = globalCtx.slice(0, 1200)
      return trimmed + '\n\n---\n\n' + fullCtx
    }

    return fullCtx
  }

  /**
   * Async context assembly via ContextMerger — the single source of truth
   * for all context layers (brain + instincts + patterns + skills + vector).
   *
   * Priority enforced by ContextMerger:
   *   L1 Brain decisions → L2 Arch → L3 Instincts → L4 Patterns → L5 Skills → L6 Vector
   *
   * Vector results conflicting with Brain decisions are silently dropped.
   * Budget is enforced per role — vector trimmed first if over limit.
   *
   * @param {string}  role
   * @param {object}  memory
   * @param {object}  opts
   * @param {number}  opts.iteration
   * @param {object[]} opts.gaps
   * @param {string}  opts.taskHint
   * @returns {Promise<string>}
   */
  async buildContextForWithVector(role, memory = null, { iteration = 1, gaps = [], taskHint = '' } = {}) {
    try {
      const result = await ContextMerger.merge(role, this, memory, ForgeIntelligence, {
        iteration,
        gaps,
        taskHint,
        projectConfig: this.projectConfig,
      })

      // Log vector stats on iteration 1 so we can see the system working
      if (iteration === 1 && result.stats.available) {
        const s = result.stats
        console.log(
          `[Brain] Vector context for ${role}: ` +
          `${s.patternsFound} patterns, ${s.snippetsFound} snippets, ` +
          `${s.conflictsDropped} conflicts dropped | ` +
          `${result.totalChars}/${result.budget} chars${result.trimmed ? ' (trimmed)' : ''}`
        )
      }

      return result.text
    } catch (err) {
      // Always fall back to synchronous context
      console.warn(`[Brain] ContextMerger failed for ${role}: ${err.message}`)
      return this.buildContextFor(role, memory, { iteration, gaps })
    }
  }

  /**
   * Build the architecture section for implementation roles.
   */
  buildArchSection(role) {
    const parts = []

    if (this.arch.models.length > 0) {
      parts.push('### DATA MODELS')
      this.arch.models.slice(0, 8).forEach(m => {
        parts.push(`- **${m.name}**: ${m.description || '(see architect output)'}`)
      })
    }

    if (this.arch.routes.length > 0 && ['backend', 'frontend', 'qa'].includes(role)) {
      parts.push('\n### API ROUTES')
      this.arch.routes.slice(0, 15).forEach(r => {
        parts.push(`- ${r.method.toUpperCase()} ${r.path}`)
      })
    }

    if (this.arch.structure && role === 'backend') {
      parts.push('\n### FOLDER STRUCTURE')
      parts.push(this.arch.structure.slice(0, 300))
    }

    if (this.arch.envVars.length > 0 && role === 'devops') {
      parts.push('\n### ENV VARIABLES (must all be defined in .env.example)')
      parts.push(this.arch.envVars.slice(0, 20).join(', '))
    }

    if (parts.length === 0) return ''
    return `## 🏗️ ARCHITECTURE CONTRACT (from Architect)\n${parts.join('\n')}`
  }

  /**
   * Build an iteration summary for prompts when re-running agents.
   */
  buildIterationContext(role, currentIteration) {
    if (this.iterations.length === 0) return ''

    const prev = this.iterations[this.iterations.length - 1]
    if (!prev) return ''

    const lines = [`## ITERATION ${currentIteration} CONTEXT`]
    lines.push(`Previous iteration score: ${prev.score}/10 — ${prev.verdict}`)

    if (prev.improvements?.length) {
      lines.push(`\n**What improved:** ${prev.improvements.slice(0, 3).join(', ')}`)
    }

    // Show gaps relevant to this role
    const roleGaps = (prev.gaps || []).filter(g => {
      const gLower = g.toLowerCase()
      if (role === 'backend')  return gLower.includes('api') || gLower.includes('backend') || gLower.includes('server') || gLower.includes('database')
      if (role === 'frontend') return gLower.includes('ui') || gLower.includes('frontend') || gLower.includes('component')
      if (role === 'qa')       return gLower.includes('test') || gLower.includes('coverage')
      if (role === 'devops')   return gLower.includes('deploy') || gLower.includes('docker') || gLower.includes('ci')
      return true
    })

    if (roleGaps.length > 0) {
      lines.push(`\n**Gaps to fix in YOUR output:**`)
      roleGaps.slice(0, 4).forEach(g => lines.push(`- ${g}`))
    }

    return lines.join('\n')
  }

  // ── Enforcement ───────────────────────────────────────────────────────────

  /**
   * Check whether an agent output violates any locked decisions.
   * Returns { passed, violations, severity }
   */
  enforce(agentName, role, output) {
    const result = this.decisions.check(role, output)

    if (!result.passed || result.violations.length > 0) {
      // Record the violation as a mistake so the agent learns
      result.violations.forEach(v => {
        this.mistakes.record(agentName, role, 'decision_violation', v)
      })
      this._emitEvent('brain:violation', {
        agent: agentName,
        role,
        violations: result.violations,
      })
    }

    return {
      passed:     result.violations.length === 0,
      violations: result.violations,
      severity:   result.severity,
    }
  }

  // ── Serialisation ─────────────────────────────────────────────────────────

  serialize() {
    return {
      jobId:       this.jobId,
      goal:        this.goal.slice(0, 100),
      config:      this.projectConfig,
      decisions:   this.decisions.serialize(),
      mistakes:    this.mistakes.serialize(),
      arch: {
        modelsCount: this.arch.models.length,
        routesCount: this.arch.routes.length,
        envVarsCount: this.arch.envVars.length,
      },
      iterations:  this.iterations,
      timestamp:   new Date().toISOString(),
    }
  }

  // ── Private helpers ───────────────────────────────────────────────────────

  _extractDecisions(agentName, role, text) {
    // Look for sentences that contain decisive language
    const sentences = text.match(/[^.!?\n]{20,120}[.!?]/g) || []

    const DECISION_SIGNALS = [
      /\bwe (?:will|should|must|need to)\b/i,
      /\bi (?:will|have|chose|decided|am using)\b/i,
      /\busing\b.*\binstead of\b/i,
      /\bapproach:\b/i,
      /\bdecision:\b/i,
      /\barchitecture:\b/i,
    ]

    for (const sentence of sentences) {
      if (DECISION_SIGNALS.some(re => re.test(sentence))) {
        this.decisions.remember(agentName, sentence.trim(), {
          enforced: false,   // agent-extracted decisions are advisory, not hard rules
          source:   'agent',
        })
      }
    }
  }

  _extractArchitecture(text) {
    // Extract model names
    for (const pattern of MODEL_PATTERNS) {
      pattern.lastIndex = 0
      let m
      while ((m = pattern.exec(text)) !== null) {
        const name = m[1]
        if (name && name.length > 1 && !this.arch.models.find(x => x.name === name)) {
          this.arch.models.push({ name, description: '' })
        }
        if (this.arch.models.length >= 20) break
      }
    }

    // Extract route definitions
    for (const pattern of ROUTE_PATTERNS) {
      pattern.lastIndex = 0
      let m
      while ((m = pattern.exec(text)) !== null) {
        const method = m[1]?.toUpperCase() || 'GET'
        const path   = m[2] || m[1]
        if (path && path.startsWith('/') && !this.arch.routes.find(x => x.path === path && x.method === method)) {
          this.arch.routes.push({ method, path })
        }
        if (this.arch.routes.length >= 50) break
      }
    }

    // Extract folder structure block (usually a tree with ├ └ │ chars)
    const treeMatch = text.match(/(?:folder|directory|structure|src\/)[^\n]*\n(?:[│├└\s─]+[^\n]+\n){3,}/)
    if (treeMatch && !this.arch.structure) {
      this.arch.structure = treeMatch[0].slice(0, 400)
    }
  }

  _extractEnvVars(text) {
    // Match patterns like process.env.VAR_NAME or .env file lines
    const envPatterns = [
      /process\.env\.([A-Z][A-Z0-9_]{2,})/g,
      /^([A-Z][A-Z0-9_]{2,})\s*=/gm,
    ]
    for (const pattern of envPatterns) {
      pattern.lastIndex = 0
      let m
      while ((m = pattern.exec(text)) !== null) {
        if (!this.arch.envVars.includes(m[1])) {
          this.arch.envVars.push(m[1])
        }
        if (this.arch.envVars.length >= 40) break
      }
    }
  }

  _emitEvent(event, data = {}) {
    if (this.io) {
      this.io.emit(event, { jobId: this.jobId, ...data, timestamp: new Date().toISOString() })
    }
  }
}
