/**
 * ValidationPipeline — Multi-stage agent output validation with circuit breaker.
 *
 * Three validation stages inspired by Ruflo's checkpoint strategy:
 *
 *   Stage 1 — SCHEMA    Does the agent output contain required JSON fields?
 *   Stage 2 — CONTRACT  Does the output respect locked architectural decisions?
 *   Stage 3 — QUALITY   Does the content meet minimum quality bars?
 *
 * Circuit Breaker:
 *   After MAX_FAILURES on a single role in a single job, the breaker trips.
 *   Tripped roles are marked "best effort" — prevents infinite retry loops.
 *   Reset per-job (not persistent across jobs).
 *
 * Recovery strategies:
 *   SCHEMA fail   → re-inject format reminder
 *   CONTRACT fail → re-inject decision context + specific violation
 *   QUALITY fail  → add targeted gap instruction
 *
 * Usage:
 *   const vp = new ValidationPipeline()
 *   const result = vp.validate('marcus', 'backend', response, brain, projectConfig)
 *   if (!result.passed) console.log(result.failedStage, result.reason)
 */

// ── Configuration ─────────────────────────────────────────────────────────────

const MAX_FAILURES = 3    // circuit breaker threshold per role per job

// Minimum output lengths (chars) per role to count as "has content"
const MIN_OUTPUT_LENGTH = {
  ceo:        200,
  pm:         300,
  ceo_review: 150,
  architect:  400,
  backend:    600,
  frontend:   600,
  qa:         300,
  devops:     400,
}

// Required JSON fields that valid agent responses must contain
const REQUIRED_FIELDS = ['status', 'output']

// Quality signals: if output is missing ALL of these, it's probably too sparse
const QUALITY_SIGNALS = {
  backend:   [/function|class|const|app\.|router\.|module\.exports|export/i],
  frontend:  [/function|component|return|useState|import|export|<div|<form/i],
  architect: [/model|schema|table|route|endpoint|GET|POST|PUT|DELETE/i],
  devops:    [/FROM|RUN|COPY|CMD|ENV|dockerfile|docker-compose|workflow/i],
  qa:        [/test|describe|it\(|expect|assert|should/i],
  pm:        [/task|feature|milestone|acceptance|criteria|priority/i],
  ceo:       [/goal|objective|strategy|requirement|scope|deliver/i],
}

// ── ValidationPipeline ────────────────────────────────────────────────────────

export class ValidationPipeline {
  constructor() {
    // Per-role failure counters — reset when a new job starts
    this._failureCounts = new Map()   // role → count
    this._tripped       = new Set()   // roles with tripped circuit breakers
  }

  // ── Main API ──────────────────────────────────────────────────────────────

  /**
   * Validate a completed agent response through all three stages.
   *
   * @param {string} agentName
   * @param {string} role
   * @param {object} response     — from BaseAgent.run()
   * @param {object} brain        — ProjectBrain (optional)
   * @param {object} projectConfig
   * @returns {ValidationResult}
   */
  validate(agentName, role, response, brain = null, projectConfig = {}) {
    // If circuit breaker is tripped for this role, pass through silently
    if (this._tripped.has(role)) {
      return { passed: true, bestEffort: true, stage: null, reason: null, fix: null }
    }

    // Stage 1: Schema
    const schemaResult = this._validateSchema(role, response)
    if (!schemaResult.passed) {
      return this._fail(role, 'schema', schemaResult.reason, schemaResult.fix)
    }

    // Stage 2: Contract (architectural decision enforcement)
    if (brain) {
      const contractResult = this._validateContract(agentName, role, response, brain)
      if (!contractResult.passed) {
        return this._fail(role, 'contract', contractResult.reason, contractResult.fix)
      }
    }

    // Stage 3: Quality gate
    const qualityResult = this._validateQuality(role, response)
    if (!qualityResult.passed) {
      return this._fail(role, 'quality', qualityResult.reason, qualityResult.fix)
    }

    // All stages passed — reset failure count for this role
    this._failureCounts.set(role, 0)
    return { passed: true, bestEffort: false, stage: null, reason: null, fix: null }
  }

  /**
   * Reset circuit breakers for a new job.
   * Call this at the start of every job.
   */
  reset() {
    this._failureCounts.clear()
    this._tripped.clear()
  }

  /**
   * Check if the circuit breaker is tripped for a role.
   */
  isTripped(role) {
    return this._tripped.has(role)
  }

  /**
   * Get recovery instruction for a failed validation.
   * Injected into the agent's prompt on retry.
   */
  getRecoveryInstruction(validationResult) {
    if (!validationResult || validationResult.passed) return ''
    const { stage, reason, fix } = validationResult

    const lines = [`⚠️ Your previous output FAILED ${stage?.toUpperCase()} validation.`]
    if (reason) lines.push(`Reason: ${reason}`)
    if (fix)    lines.push(`Required fix: ${fix}`)

    if (stage === 'schema') {
      lines.push('You MUST return valid JSON with these fields: status, output, analysis, decision, confidence, next_action')
    }

    return lines.join('\n')
  }

  // ── Private stages ────────────────────────────────────────────────────────

  /**
   * Stage 1: Schema validation.
   * Checks required fields and minimum output length.
   */
  _validateSchema(role, response) {
    if (!response || typeof response !== 'object') {
      return { passed: false, reason: 'response is not an object', fix: 'Return a valid JSON object' }
    }

    for (const field of REQUIRED_FIELDS) {
      if (!(field in response)) {
        return {
          passed: false,
          reason: `missing required field "${field}"`,
          fix:    `Include "${field}" in your JSON response`,
        }
      }
    }

    const output = response.output || ''
    const minLen = MIN_OUTPUT_LENGTH[role] || 150
    if (typeof output === 'string' && output.length < minLen) {
      return {
        passed: false,
        reason: `output too short (${output.length} chars, minimum ${minLen})`,
        fix:    `Provide a complete, detailed output — not a placeholder`,
      }
    }

    return { passed: true }
  }

  /**
   * Stage 2: Contract validation.
   * Delegates to brain.enforce() which checks architectural decisions.
   */
  _validateContract(agentName, role, response, brain) {
    try {
      const enforcement = brain.enforce(agentName, role, response.output || '')
      if (!enforcement.passed) {
        const firstViolation = enforcement.violations?.[0] || 'Decision contract violated'
        return {
          passed: false,
          reason: firstViolation.slice(0, 200),
          fix:    'Check LOCKED DECISIONS section and strictly follow the chosen stack',
        }
      }
    } catch { /* brain not available — skip */ }

    return { passed: true }
  }

  /**
   * Stage 3: Quality gate.
   * Checks that the output contains expected code/content signals for the role.
   */
  _validateQuality(role, response) {
    const output  = response.output || ''
    const signals = QUALITY_SIGNALS[role]

    if (!signals) return { passed: true }

    const hasSignal = signals.some(re => re.test(output))
    if (!hasSignal) {
      return {
        passed: false,
        reason: `output lacks expected ${role} content (no code/structure found)`,
        fix:    `Produce actual ${role} code and implementation, not descriptions or plans`,
      }
    }

    return { passed: true }
  }

  /**
   * Record a failure and check circuit breaker.
   */
  _fail(role, stage, reason, fix) {
    const count = (this._failureCounts.get(role) || 0) + 1
    this._failureCounts.set(role, count)

    if (count >= MAX_FAILURES) {
      this._tripped.add(role)
      console.warn(`[ValidationPipeline] Circuit breaker tripped for role "${role}" after ${count} failures`)
    }

    return { passed: false, bestEffort: false, stage, reason, fix, failureCount: count }
  }
}
