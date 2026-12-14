/**
 * MemoryEngine — shared, queryable memory for a single job execution.
 *
 * Every agent reads context from memory before acting and writes
 * its result back. This makes agents context-aware and capable of
 * building on each other's work rather than executing in isolation.
 *
 * Usage:
 *   const memory = new MemoryEngine(jobId)
 *   memory.store('ceo_brief', markdownBrief, { agent: 'Victor', type: 'output' })
 *   const brief = memory.get('ceo_brief')
 *   const context = memory.getContextSummary(['ceo_brief', 'pm_plan'])
 */
export class MemoryEngine {
  constructor(jobId) {
    this.jobId = jobId
    this.entries = []          // all entries in order
    this.decisions = []        // key decisions made by agents
    this.errors = []           // errors encountered
    this.agentOutputs = {}     // agent name → latest output
  }

  /**
   * Store an entry in memory.
   * @param {string} key   - semantic key, e.g. 'ceo_brief', 'qa_issues'
   * @param {any} data     - string or object
   * @param {object} meta  - { agent: string, type: 'output'|'decision'|'error'|'fix' }
   */
  store(key, data, { agent = 'system', type = 'output' } = {}) {
    const entry = {
      id: this.entries.length + 1,
      key,
      data,
      agent,
      type,
      timestamp: new Date().toISOString()
    }

    this.entries.push(entry)

    if (type === 'decision') this.decisions.push(entry)
    if (type === 'error')    this.errors.push(entry)
    if (type === 'output')   this.agentOutputs[agent] = data

    return entry
  }

  /**
   * Retrieve the most recent entry with the exact key.
   */
  get(key) {
    const matches = this.entries.filter(e => e.key === key)
    return matches.length > 0 ? matches[matches.length - 1].data : null
  }

  /**
   * Retrieve entries that match a query string (keyword search on key, agent, data).
   */
  retrieve(query) {
    const q = query.toLowerCase()
    return this.entries.filter(e =>
      e.key.toLowerCase().includes(q) ||
      e.agent.toLowerCase().includes(q) ||
      (typeof e.data === 'string' && e.data.toLowerCase().includes(q))
    )
  }

  /**
   * Get last N entries from the timeline.
   */
  getRecent(n = 5) {
    return this.entries.slice(-n)
  }

  /**
   * Get all entries produced by a specific agent.
   */
  getByAgent(agentName) {
    return this.entries.filter(e => e.agent.toLowerCase() === agentName.toLowerCase())
  }

  /**
   * Get all entries of a specific type.
   */
  getByType(type) {
    return this.entries.filter(e => e.type === type)
  }

  /**
   * Get all key decisions made so far.
   */
  getDecisions() {
    return this.decisions
  }

  /**
   * Get all errors encountered so far.
   */
  getErrors() {
    return this.errors
  }

  /**
   * Build a compact context string for injection into agent prompts.
   *
   * @param {string[]} relevantKeys - specific memory keys to include in full
   * @param {object}   options      - { maxKeyLength: number (chars per key output) }
   */
  getContextSummary(relevantKeys = [], { maxKeyLength = 3000 } = {}) {
    let summary = ''

    // Key decisions made by other agents — show MORE context (critical for agents)
    if (this.decisions.length > 0) {
      summary += '### KEY DECISIONS\n'
      this.decisions.slice(-8).forEach(d => {
        const text = typeof d.data === 'string'
          ? d.data.slice(0, 500)
          : JSON.stringify(d.data).slice(0, 500)
        summary += `- [${d.agent}] ${d.key}: ${text}\n`
      })
      summary += '\n'
    }

    // Recent errors (so agents can learn from failures)
    if (this.errors.length > 0) {
      summary += '### RECENT ERRORS / ISSUES\n'
      this.errors.slice(-5).forEach(e => {
        const text = typeof e.data === 'string'
          ? e.data.slice(0, 300)
          : JSON.stringify(e.data).slice(0, 300)
        summary += `- [${e.agent}] ${e.key}: ${text}\n`
      })
      summary += '\n'
    }

    // Specific requested keys (full context)
    if (relevantKeys.length > 0) {
      summary += '### RELEVANT PREVIOUS OUTPUTS\n'
      for (const key of relevantKeys) {
        const val = this.get(key)
        if (val) {
          const text = typeof val === 'string'
            ? val.slice(0, maxKeyLength)
            : JSON.stringify(val).slice(0, maxKeyLength)
          summary += `#### ${key}\n${text}\n\n`
        }
      }
    }

    return summary.trim()
  }

  /**
   * Return all agent outputs as a plain object { agentName: output }.
   * Used by the file writer to collect all results at the end.
   */
  getAllOutputs() {
    return { ...this.agentOutputs }
  }

  /**
   * Return a named map of outputs keyed by step name.
   * Used when passing structured outputs to fileWriter.writeProject()
   */
  getOutputsByKey() {
    const result = {}
    // Collect outputs in order, latest wins per key
    this.entries
      .filter(e => e.type === 'output')
      .forEach(e => { result[e.key] = e.data })
    return result
  }

  /**
   * Summary stats for debugging.
   */
  getStats() {
    return {
      totalEntries: this.entries.length,
      decisions: this.decisions.length,
      errors: this.errors.length,
      agentsUsed: [...new Set(this.entries.map(e => e.agent))],
      keys: [...new Set(this.entries.map(e => e.key))]
    }
  }
}
