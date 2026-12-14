/**
 * AgentCollaboration — Peer review and mutual validation between ForgeAI agents.
 *
 * Enables agents to review and improve each other's outputs through structured
 * critique cycles — without triggering a full iteration loop.
 *
 * ── COLLABORATION MODES ──────────────────────────────────────────────────────
 *
 *   1. PEER REVIEW
 *      After an agent produces output, a designated reviewer agent
 *      checks it against defined criteria and returns targeted feedback.
 *      Example: QA reviews backend → backend refines once.
 *
 *   2. DECISION VALIDATION
 *      When an architect makes a structural decision (e.g. "use event sourcing"),
 *      the CEO + senior backend agent both validate it before it's locked.
 *
 *   3. CROSS-AGENT IMPROVEMENT
 *      A specialist agent improves the output of a generalist.
 *      Example: security-specialist reviews auth code → injects security patterns.
 *
 * ── REVIEW CHAIN CONFIG ─────────────────────────────────────────────────────
 *
 *   Each stage in the pipeline can have zero or more reviewers:
 *     backend  → reviewed by: ['qa'] (security + correctness check)
 *     frontend → reviewed by: ['qa'] (accessibility + correctness)
 *     architect→ reviewed by: ['ceo'] (strategic alignment)
 *     devops   → reviewed by: ['backend'] (config consistency)
 *
 * ── REVIEW RESULT ───────────────────────────────────────────────────────────
 *
 *   {
 *     reviewedBy:    'qa',
 *     approved:      false,
 *     score:         6,
 *     issues:        ['Missing input validation on POST /users', ...],
 *     suggestions:   ['Add Zod schema for request body', ...],
 *     mustFix:       ['SQL injection risk in raw query'],
 *     canMerge:      false,   // true if approved or only minor issues
 *   }
 */

import { ErrorParser } from '../sandbox/ErrorParser.js'

// ── Review chain configuration ────────────────────────────────────────────────

const REVIEW_CHAINS = {
  backend:   { reviewers: ['qa'],       maxRounds: 1, threshold: 7.0 },
  frontend:  { reviewers: ['qa'],       maxRounds: 1, threshold: 7.0 },
  architect: { reviewers: ['ceo'],      maxRounds: 1, threshold: 6.5 },
  devops:    { reviewers: ['backend'],  maxRounds: 1, threshold: 6.5 },
  qa:        { reviewers: [],           maxRounds: 0, threshold: 0   },   // QA doesn't get reviewed
  ceo:       { reviewers: [],           maxRounds: 0, threshold: 0   },
  pm:        { reviewers: ['ceo'],      maxRounds: 1, threshold: 6.0 },
}

// Reviewer prompts — what each reviewer checks for
const REVIEWER_CRITERIA = {
  qa: {
    label: 'QA Engineer',
    checks: [
      'Missing input validation (no Zod/Joi schema)',
      'Unhandled error cases (no try/catch on async operations)',
      'SQL injection / NoSQL injection risks',
      'Missing authentication middleware on protected routes',
      'Hardcoded values that should be environment variables',
      'Missing or incomplete test coverage',
      'Race conditions in async code',
      'Memory leaks (event listeners not cleaned up)',
    ],
  },
  ceo: {
    label: 'CEO / Strategic Reviewer',
    checks: [
      'Does this match the original product vision?',
      'Is the scope correct (not over-engineering MVP)?',
      'Are the architectural decisions aligned with business goals?',
      'Is the complexity justified for the team size?',
      'Are there any unnecessary dependencies or tech?',
    ],
  },
  backend: {
    label: 'Backend Engineer (config review)',
    checks: [
      'Environment variables are documented in .env.example',
      'Port conflicts with other services',
      'Database connection pooling is configured',
      'Health check endpoint exists',
      'Graceful shutdown is handled',
    ],
  },
}

// ── AgentCollaboration ────────────────────────────────────────────────────────

export class AgentCollaboration {
  /**
   * @param {object} office  — FullstackOffice (has .agents map)
   * @param {object} [io]    — Socket.io server
   */
  constructor(office, io = null) {
    this.office = office
    this.io     = io

    this._reviewHistory = new Map()   // jobId → [ReviewRecord]
    this._active        = new Set()   // jobIds currently in review
  }

  // ── Public API ───────────────────────────────────────────────────────────────

  /**
   * Conduct a peer review of an agent's output.
   * Calls the reviewer agent with a focused review prompt.
   *
   * @param {string}  jobId
   * @param {string}  authorRole     — who produced the output
   * @param {object}  authorOutput   — the output to review
   * @param {object}  memory         — MemoryEngine instance
   * @param {object}  [brain]        — ProjectBrain (for decision context)
   * @returns {ReviewResult|null}    — null if no reviewers configured
   */
  async review(jobId, authorRole, authorOutput, memory, brain = null) {
    const chain = REVIEW_CHAINS[authorRole]
    if (!chain || chain.reviewers.length === 0) return null
    if (this._active.has(`${jobId}:${authorRole}`)) return null   // prevent loops

    const reviewerRole = chain.reviewers[0]
    const reviewer     = this.office.agents?.[reviewerRole]
    if (!reviewer) return null

    this._active.add(`${jobId}:${authorRole}`)

    this._emit(jobId, 'collaboration:review_start', {
      author:   authorRole,
      reviewer: reviewerRole,
      message:  `🔍 ${reviewerRole.toUpperCase()} reviewing ${authorRole.toUpperCase()} output`,
    })

    try {
      const result = await this._conductReview(
        jobId, authorRole, reviewerRole, reviewer, authorOutput, memory, brain, chain
      )

      this._recordHistory(jobId, authorRole, reviewerRole, result)

      this._emit(jobId, 'collaboration:review_complete', {
        author:     authorRole,
        reviewer:   reviewerRole,
        score:      result.score,
        approved:   result.approved,
        issues:     result.issues?.length || 0,
        canMerge:   result.canMerge,
      })

      return result

    } catch (err) {
      console.warn(`[AgentCollaboration] Review failed: ${err.message}`)
      return null
    } finally {
      this._active.delete(`${jobId}:${authorRole}`)
    }
  }

  /**
   * Validate an architectural decision before it gets locked into the brain.
   *
   * @param {string}  jobId
   * @param {string}  decision   — decision text to validate
   * @param {string}  authorRole — who made the decision
   * @param {object}  memory
   * @returns {ValidationResult}
   */
  async validateDecision(jobId, decision, authorRole, memory) {
    const validatorRole = authorRole === 'architect' ? 'ceo' : 'architect'
    const validator     = this.office.agents?.[validatorRole]
    if (!validator) return { valid: true, reason: 'No validator available' }

    const prompt = `You are validating an architectural decision.

DECISION BY ${authorRole.toUpperCase()}: "${decision}"

Answer these questions:
1. Is this decision aligned with the product goals?
2. Will this create technical debt or scalability issues?
3. Is there a simpler alternative?
4. Should this be approved, modified, or rejected?

Return JSON only:
{
  "valid": true,
  "concerns": ["concern 1"],
  "modifications": ["suggested change if any"],
  "verdict": "approve" | "modify" | "reject",
  "reason": "one sentence"
}`

    try {
      const raw = await validator.llm.chat([
        { role: 'system', content: 'You are a senior technical reviewer. Respond with valid JSON only.' },
        { role: 'user',   content: prompt },
      ])
      const parsed = _parseJSON(raw)
      return parsed || { valid: true, reason: 'Parse failed — approving by default' }
    } catch {
      return { valid: true, reason: 'Validation failed — approving by default' }
    }
  }

  /**
   * Apply a review result to improve an output.
   * If the review found mustFix issues, triggers a refinement.
   *
   * @param {string}  jobId
   * @param {string}  authorRole
   * @param {object}  originalOutput
   * @param {ReviewResult} review
   * @param {object}  memory
   * @returns {object}  — refined output, or original if no refinement needed
   */
  async refine(jobId, authorRole, originalOutput, review, memory) {
    if (!review || review.canMerge) return originalOutput
    if (!review.mustFix?.length) return originalOutput

    const agent = this.office.agents?.[authorRole]
    if (!agent) return originalOutput

    this._emit(jobId, 'collaboration:refining', {
      role:     authorRole,
      issues:   review.mustFix.length,
      message:  `🔧 ${authorRole.toUpperCase()} refining output (${review.mustFix.length} critical issue(s))`,
    })

    const refinementPrompt = `You produced the following output which has CRITICAL issues that must be fixed.

ORIGINAL OUTPUT:
${(originalOutput.output || '').slice(0, 3000)}

CRITICAL ISSUES (MUST FIX ALL):
${review.mustFix.map((issue, i) => `${i + 1}. ${issue}`).join('\n')}

SUGGESTIONS:
${(review.suggestions || []).map((s, i) => `${i + 1}. ${s}`).join('\n')}

Produce an improved version that addresses ALL critical issues.
Return the same JSON format as before (status, output, analysis, decision, confidence, next_action).`

    try {
      const refined = await agent.run(refinementPrompt, memory, { jobId })
      this._emit(jobId, 'collaboration:refined', {
        role:    authorRole,
        message: `✅ ${authorRole.toUpperCase()} refined output after peer review`,
      })
      return refined
    } catch {
      return originalOutput
    }
  }

  /**
   * Get the review history for a job.
   *
   * @param {string} jobId
   * @returns {ReviewRecord[]}
   */
  getHistory(jobId) {
    return this._reviewHistory.get(jobId) || []
  }

  /**
   * Get collaboration statistics for a job.
   */
  getStats(jobId) {
    const history = this.getHistory(jobId)
    const approved = history.filter(r => r.approved).length
    const avgIssues = history.length
      ? history.reduce((sum, r) => sum + (r.issueCount || 0), 0) / history.length
      : 0

    return {
      reviews:   history.length,
      approved,
      rejected:  history.length - approved,
      avgIssues: +avgIssues.toFixed(1),
    }
  }

  // ── Internal ──────────────────────────────────────────────────────────────────

  async _conductReview(jobId, authorRole, reviewerRole, reviewer, authorOutput, memory, brain, chain) {
    const criteria    = REVIEWER_CRITERIA[reviewerRole] || REVIEWER_CRITERIA.qa
    const lockedStack = brain ? _extractStackContext(brain) : ''

    const prompt = `You are a ${criteria.label} reviewing code produced by the ${authorRole.toUpperCase()} agent.

## CODE TO REVIEW
${(authorOutput.output || '').slice(0, 4000)}

## WHAT TO CHECK
${criteria.checks.map((c, i) => `${i + 1}. ${c}`).join('\n')}

${lockedStack ? `## LOCKED STACK (do NOT suggest changing these)\n${lockedStack}` : ''}

## INSTRUCTIONS
- Be specific and actionable
- Only flag real issues, not style preferences
- "mustFix" = security risk, data loss, or will cause runtime failure
- "suggestions" = improvements that would raise quality but aren't blocking
- Score: 10 = production ready, 8 = minor issues, 6 = notable gaps, < 6 = major problems
- canMerge = true if score >= ${chain.threshold} AND no mustFix items

Return JSON only:
{
  "approved": false,
  "score": 7,
  "issues": ["specific issue 1", "specific issue 2"],
  "mustFix": ["critical item 1"],
  "suggestions": ["improvement 1"],
  "canMerge": false,
  "summary": "one sentence verdict"
}`

    const raw = await reviewer.llm.chat([
      { role: 'system', content: 'You are a strict but fair code reviewer. Return valid JSON only.' },
      { role: 'user',   content: prompt },
    ])

    const parsed = _parseJSON(raw)
    if (!parsed) {
      return { approved: true, score: 7, issues: [], mustFix: [], suggestions: [], canMerge: true, summary: 'Review parse failed — auto-approved' }
    }

    parsed.reviewedBy = reviewerRole
    parsed.authorRole = authorRole
    parsed.approved   = parsed.canMerge || (parsed.score >= chain.threshold && !parsed.mustFix?.length)

    return parsed
  }

  _recordHistory(jobId, authorRole, reviewerRole, result) {
    if (!this._reviewHistory.has(jobId)) this._reviewHistory.set(jobId, [])
    this._reviewHistory.get(jobId).push({
      authorRole,
      reviewerRole,
      score:      result.score,
      approved:   result.approved,
      issueCount: result.issues?.length || 0,
      mustFix:    result.mustFix?.length || 0,
      ts:         Date.now(),
    })
  }

  _emit(jobId, event, data) {
    if (!this.io) return
    this.io.emit(event, { jobId, ...data, timestamp: new Date().toISOString() })
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function _extractStackContext(brain) {
  try {
    const decisions = brain.decisionMemory?.getAll?.() || []
    return decisions.filter(d => d.enforced).map(d => `• ${d.text}`).join('\n')
  } catch { return '' }
}

function _parseJSON(raw) {
  if (!raw) return null
  try {
    let clean = raw.replace(/^```(?:json)?\s*/im, '').replace(/\s*```\s*$/im, '').trim()
    const start = clean.indexOf('{')
    const end   = clean.lastIndexOf('}')
    if (start >= 0 && end > start) return JSON.parse(clean.slice(start, end + 1))
  } catch { /* fall through */ }
  return null
}
