/**
 * DecisionMemory — Stores, enforces, and retrieves technical decisions.
 *
 * A "decision" is any concrete technical choice made during a project that
 * must be respected by every subsequent agent.  Examples:
 *
 *   "Use PostgreSQL with Prisma ORM — do not use MongoDB or Mongoose"
 *   "Use JWT tokens stored in httpOnly cookies — not localStorage"
 *   "React + Vite frontend — do not use Next.js"
 *
 * Decisions are tagged by:
 *   category  — 'stack' | 'auth' | 'database' | 'frontend' | 'deployment' | 'api' | 'other'
 *   enforced  — if true, outputs that contradict this decision are flagged
 *   roles     — which agent roles this decision applies to (empty = all)
 *
 * Every agent prompt receives a "LOCKED DECISIONS" section listing all
 * enforced decisions relevant to its role.  This prevents the system from
 * contradicting itself across iterations.
 */

// Keywords that signal each category (for auto-classification)
const CATEGORY_SIGNALS = {
  database:   ['postgresql', 'postgres', 'mysql', 'mongodb', 'sqlite', 'redis', 'prisma', 'mongoose', 'typeorm', 'sequelize', 'database', 'orm'],
  auth:       ['jwt', 'oauth', 'session', 'cookie', 'passport', 'auth', 'authentication', 'token', 'bearer'],
  frontend:   ['react', 'vue', 'angular', 'svelte', 'next.js', 'nuxt', 'vite', 'webpack', 'tailwind', 'bootstrap'],
  stack:      ['node', 'express', 'fastify', 'hapi', 'koa', 'typescript', 'javascript', 'python', 'fastapi', 'django'],
  deployment: ['docker', 'kubernetes', 'heroku', 'vercel', 'aws', 'gcp', 'azure', 'ci/cd', 'github actions', 'nginx'],
  api:        ['rest', 'graphql', 'grpc', 'websocket', 'openapi', 'swagger', 'endpoint', 'route'],
}

// Which roles each category is most relevant to
const CATEGORY_ROLES = {
  database:   ['backend', 'architect'],
  auth:       ['backend', 'frontend'],
  frontend:   ['frontend'],
  stack:      ['backend', 'frontend', 'architect', 'devops'],
  deployment: ['devops', 'architect'],
  api:        ['backend', 'frontend', 'architect'],
  other:      ['backend', 'frontend', 'architect', 'qa', 'devops'],
}

let _nextId = 1

export class DecisionMemory {
  constructor() {
    this.decisions = []   // { id, agent, text, category, enforced, roles, timestamp, source }
    this._byCategory = {} // category → [decision]
  }

  // ── Storage ──────────────────────────────────────────────────────────────────

  /**
   * Remember a decision.
   *
   * @param {string} agent     — agent name that made the decision
   * @param {string} text      — the decision in plain English
   * @param {object} opts
   * @param {string} opts.category  — override auto-classification
   * @param {boolean} opts.enforced — whether to flag violations (default: true)
   * @param {string[]} opts.roles   — roles this applies to (empty = all)
   * @param {string} opts.source    — 'agent' | 'config' | 'user'
   * @returns {object} the stored decision
   */
  remember(agent, text, { category, enforced = true, roles = [], source = 'agent' } = {}) {
    if (!text || text.trim().length < 10) return null

    // Deduplicate: skip if very similar text already exists
    const normalized = text.toLowerCase().trim()
    const isDuplicate = this.decisions.some(d =>
      this._similarity(d.text.toLowerCase(), normalized) > 0.85
    )
    if (isDuplicate) return null

    const cat = category || this._classify(text)
    const roleList = roles.length ? roles : (CATEGORY_ROLES[cat] || CATEGORY_ROLES.other)

    const decision = {
      id:        _nextId++,
      agent,
      text:      text.trim(),
      category:  cat,
      enforced,
      roles:     roleList,
      source,
      timestamp: new Date().toISOString(),
    }

    this.decisions.push(decision)
    if (!this._byCategory[cat]) this._byCategory[cat] = []
    this._byCategory[cat].push(decision)

    return decision
  }

  /**
   * Seed decisions from the project config (framework, database, auth, etc.)
   * Called once at project start so all agents know the stack from the beginning.
   */
  seedFromConfig(projectConfig) {
    if (!projectConfig) return

    const { framework, database, orm, auth, frontend, language, deployment } = projectConfig

    const seeds = [
      framework  && `Backend framework: ${framework} — do not use other frameworks`,
      database   && `Database: ${database} — do not use other databases`,
      orm        && `ORM/Query builder: ${orm} — do not use other ORMs`,
      auth       && `Authentication: ${auth} — do not change auth strategy`,
      frontend   && `Frontend framework: ${frontend} — do not use other UI frameworks`,
      language   && `Language: ${language} — all code must be in ${language}`,
      deployment && `Deployment target: ${deployment}`,
    ].filter(Boolean)

    for (const text of seeds) {
      this.remember('System', text, { source: 'config', enforced: true })
    }
  }

  // ── Retrieval ────────────────────────────────────────────────────────────────

  /**
   * Get all enforced decisions relevant to a specific agent role.
   * @param {string} role — e.g. 'backend', 'frontend', 'devops'
   * @returns {object[]} decisions sorted by category
   */
  getForRole(role) {
    return this.decisions.filter(d =>
      d.enforced && (d.roles.length === 0 || d.roles.includes(role))
    )
  }

  /**
   * Get all decisions of a specific category.
   */
  getByCategory(category) {
    return this._byCategory[category] || []
  }

  // ── Enforcement ──────────────────────────────────────────────────────────────

  /**
   * Check whether an agent output violates any enforced decision.
   * Returns a list of violations (empty = no violations).
   *
   * @param {string} role   — agent role
   * @param {string} output — agent output text
   * @returns {{ violations: string[], severity: 'low'|'medium'|'high' }}
   */
  check(role, output) {
    if (!output || typeof output !== 'string') return { violations: [], severity: 'low' }

    const relevant  = this.getForRole(role)
    const violations = []

    for (const decision of relevant) {
      const violation = this._detectViolation(decision, output)
      if (violation) violations.push(violation)
    }

    const severity = violations.length === 0 ? 'low'
                   : violations.length  <=  2 ? 'medium'
                   :                            'high'
    return { violations, severity }
  }

  // ── Prompt generation ────────────────────────────────────────────────────────

  /**
   * Build a "LOCKED DECISIONS" block for injection into an agent's system prompt.
   */
  toPromptSection(role) {
    const relevant = this.getForRole(role)
    if (relevant.length === 0) return ''

    const grouped = {}
    for (const d of relevant) {
      if (!grouped[d.category]) grouped[d.category] = []
      grouped[d.category].push(d.text)
    }

    const lines = ['## 🔒 LOCKED DECISIONS (you MUST respect these — they cannot be changed)']
    for (const [cat, texts] of Object.entries(grouped)) {
      lines.push(`\n### ${cat.toUpperCase()}`)
      texts.forEach(t => lines.push(`- ${t}`))
    }
    lines.push('\nViolating any of the above invalidates the output.')
    return lines.join('\n')
  }

  // ── Serialisation ────────────────────────────────────────────────────────────

  serialize() {
    return {
      decisions: this.decisions,
      totalCount: this.decisions.length,
      enforcedCount: this.decisions.filter(d => d.enforced).length,
    }
  }

  // ── Helpers ──────────────────────────────────────────────────────────────────

  _classify(text) {
    const lower = text.toLowerCase()
    let best = 'other', bestScore = 0

    for (const [cat, signals] of Object.entries(CATEGORY_SIGNALS)) {
      const score = signals.filter(s => lower.includes(s)).length
      if (score > bestScore) { bestScore = score; best = cat }
    }

    return best
  }

  /**
   * Simple Jaccard-like similarity check to avoid near-duplicate decisions.
   */
  _similarity(a, b) {
    const setA = new Set(a.split(/\s+/))
    const setB = new Set(b.split(/\s+/))
    const intersection = [...setA].filter(w => setB.has(w)).length
    const union = setA.size + setB.size - intersection
    return union === 0 ? 1 : intersection / union
  }

  /**
   * Check if agent output violates a specific decision.
   * Detects contradictions using keyword-based heuristics.
   */
  _detectViolation(decision, output) {
    const lower = output.toLowerCase()
    const dec   = decision.text.toLowerCase()

    // Database violations
    if (decision.category === 'database') {
      const dbMap = {
        postgresql: ['mongoose', 'mongoclient', 'mongodb', 'mysql2', 'sqlite3'],
        mongodb:    ['pg ', 'prisma', 'sequelize', 'mysql2'],
        mysql:      ['mongoose', 'mongoclient', 'pg ', 'sqlite3'],
        sqlite:     ['mongoose', 'mongoclient', 'pg ', 'mysql2'],
      }
      for (const [approved, violators] of Object.entries(dbMap)) {
        if (dec.includes(approved)) {
          const found = violators.filter(v => lower.includes(v))
          if (found.length) {
            return `Decision locks database to ${approved} but output uses: ${found.join(', ')}`
          }
        }
      }
    }

    // Auth violations
    if (decision.category === 'auth') {
      if (dec.includes('jwt') && lower.includes('express-session') && !lower.includes('jwt')) {
        return `Decision locks auth to JWT but output uses express-session`
      }
      if (dec.includes('session') && lower.includes('jsonwebtoken') && !lower.includes('session')) {
        return `Decision locks auth to sessions but output uses JWT`
      }
    }

    // ORM violations
    if (dec.includes('prisma') && lower.includes('mongoose') && !lower.includes('prisma')) {
      return `Decision locks ORM to Prisma but output uses Mongoose`
    }
    if (dec.includes('mongoose') && lower.includes('prisma') && !lower.includes('mongoose')) {
      return `Decision locks ORM to Mongoose but output uses Prisma`
    }

    return null
  }
}
