/**
 * MistakeTracker — Records errors, fixes, and learns patterns over time.
 *
 * Every time an agent produces a failing output or throws an error, that
 * mistake is recorded here.  On subsequent runs (retries or next iterations),
 * the tracker injects a "PAST MISTAKES" section into the relevant agent's
 * prompt so the system doesn't repeat the same error.
 *
 * Mistake types:
 *   - parse_error   — LLM output couldn't be parsed as JSON
 *   - crash         — agent.run() threw an unexpected exception
 *   - contract_fail — OutputContract flagged placeholder/incomplete code
 *   - logic_error   — QA or Critic found logical issues in the output
 *   - runtime_error — sandbox detected a runtime crash (from ErrorFixEngine)
 *   - validation    — syntax errors found by ProjectValidator
 *
 * Learning:
 *   - Patterns are aggregated across the job
 *   - Most-repeated errors surface at the top of the prompt section
 *   - Fix history lets agents know what was tried (so they don't repeat it)
 */

export class MistakeTracker {
  constructor() {
    this.mistakes = []      // all recorded mistakes
    this._patterns = {}     // error fingerprint → count
    this._fixes    = {}     // error fingerprint → [fix attempts]
  }

  // ── Recording ────────────────────────────────────────────────────────────────

  /**
   * Record a mistake.
   *
   * @param {string} agentName  — e.g. 'Jordan'
   * @param {string} role       — e.g. 'devops'
   * @param {string} type       — see mistake types above
   * @param {string} error      — description of what went wrong
   * @param {object} opts
   * @param {string} opts.fix      — what was done to fix it (if known)
   * @param {string} opts.file     — file that caused the error (if known)
   * @param {number} opts.iteration
   * @param {string[]} opts.affectsRoles — other roles affected
   */
  record(agentName, role, type, error, { fix = null, file = null, iteration = 0, affectsRoles = [] } = {}) {
    if (!error || typeof error !== 'string') return null

    const fingerprint = this._fingerprint(role, type, error)
    this._patterns[fingerprint] = (this._patterns[fingerprint] || 0) + 1

    if (fix) {
      if (!this._fixes[fingerprint]) this._fixes[fingerprint] = []
      this._fixes[fingerprint].push(fix)
    }

    const mistake = {
      id:          this.mistakes.length + 1,
      agentName,
      role,
      type,
      error:       error.slice(0, 500),   // cap length
      fix:         fix?.slice(0, 300) || null,
      file,
      iteration,
      affectsRoles,
      fingerprint,
      count:       this._patterns[fingerprint],
      timestamp:   new Date().toISOString(),
    }

    this.mistakes.push(mistake)
    return mistake
  }

  /**
   * Mark a previously recorded mistake as resolved.
   */
  resolve(fingerprint, fix) {
    const m = this.mistakes.findLast(m => m.fingerprint === fingerprint)
    if (m) {
      m.resolved = true
      m.fix = fix
    }
    if (!this._fixes[fingerprint]) this._fixes[fingerprint] = []
    this._fixes[fingerprint].push(fix)
  }

  // ── Retrieval ────────────────────────────────────────────────────────────────

  /**
   * Get mistakes relevant to a specific role, sorted by recency + frequency.
   */
  getForRole(role, { limit = 5 } = {}) {
    const seen = new Set()
    return this.mistakes
      .filter(m => m.role === role || m.affectsRoles.includes(role))
      .sort((a, b) => {
        // Sort by frequency desc, then recency desc
        const freqDiff = (this._patterns[b.fingerprint] || 0) - (this._patterns[a.fingerprint] || 0)
        if (freqDiff !== 0) return freqDiff
        return b.id - a.id
      })
      .filter(m => {
        // Deduplicate by fingerprint — only show most recent of each type
        if (seen.has(m.fingerprint)) return false
        seen.add(m.fingerprint)
        return true
      })
      .slice(0, limit)
  }

  /**
   * Get most common mistake patterns across all agents.
   */
  getMostCommon(n = 3) {
    return Object.entries(this._patterns)
      .sort((a, b) => b[1] - a[1])
      .slice(0, n)
      .map(([fingerprint, count]) => {
        const mistake = this.mistakes.findLast(m => m.fingerprint === fingerprint)
        return { ...mistake, totalCount: count }
      })
      .filter(Boolean)
  }

  /**
   * Get all fix attempts for a specific error type.
   */
  getFixes(fingerprint) {
    return this._fixes[fingerprint] || []
  }

  /**
   * Check if an error pattern has been seen before in this job.
   */
  hasSeenBefore(role, type, error) {
    const fp = this._fingerprint(role, type, error)
    return (this._patterns[fp] || 0) > 0
  }

  // ── Prompt generation ────────────────────────────────────────────────────────

  /**
   * Build a "PAST MISTAKES" warning block for an agent's prompt.
   * Only shows mistakes relevant to this role that don't have confirmed fixes.
   */
  toPromptSection(role) {
    const relevant = this.getForRole(role, { limit: 4 })
    if (relevant.length === 0) return ''

    const lines = ['## ⚠️ PAST MISTAKES IN THIS ROLE (do NOT repeat these)']
    for (const m of relevant) {
      const count = m.count > 1 ? ` (occurred ${m.count}×)` : ''
      lines.push(`\n### ${m.type.toUpperCase()}${count}`)
      lines.push(`**Error:** ${m.error.slice(0, 200)}`)
      if (m.fix) lines.push(`**Fix:** ${m.fix}`)

      const previousFixes = this.getFixes(m.fingerprint)
      if (previousFixes.length > 1) {
        lines.push(`**Previous attempts:** ${previousFixes.slice(-2).join(' | ')}`)
      }
    }
    return lines.join('\n')
  }

  // ── Serialisation ────────────────────────────────────────────────────────────

  serialize() {
    return {
      totalMistakes:   this.mistakes.length,
      uniquePatterns:  Object.keys(this._patterns).length,
      mostCommon:      this.getMostCommon(3),
      byRole:          this._groupByRole(),
    }
  }

  // ── Helpers ──────────────────────────────────────────────────────────────────

  _fingerprint(role, type, error) {
    // Create a stable key from role + type + first 60 chars of error
    const key = `${role}:${type}:${error.slice(0, 60).toLowerCase().replace(/\s+/g, ' ')}`
    // Simple hash to keep keys short
    let hash = 0
    for (let i = 0; i < key.length; i++) {
      hash = ((hash << 5) - hash) + key.charCodeAt(i)
      hash |= 0
    }
    return `${role}_${type}_${Math.abs(hash).toString(36)}`
  }

  _groupByRole() {
    const groups = {}
    for (const m of this.mistakes) {
      if (!groups[m.role]) groups[m.role] = 0
      groups[m.role]++
    }
    return groups
  }
}
