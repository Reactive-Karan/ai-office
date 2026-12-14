/**
 * SystemInstincts — Evolving best-practice rules injected into every agent prompt.
 *
 * Two types of instincts:
 *   BUILTIN  — hardcoded engineering best practices (always active, confidence=1.0)
 *   LEARNED  — discovered from build gaps and mistakes, gain confidence over time
 *
 * Instincts focus on what agents forget most often:
 *   security, validation, error handling, database hygiene, deployment safety.
 *
 * Learned instincts start at confidence 0.55 and gain +0.05 on each reinforcement.
 * They are injected alongside builtin ones once they cross 0.50 confidence.
 *
 * Storage: ~/.ai-office/intelligence/instincts.json  (learned only; builtins are in-memory)
 */

import fs     from 'fs/promises'
import path   from 'path'
import os     from 'os'
import crypto from 'crypto'

const DATA_DIR       = path.join(os.homedir(), '.ai-office', 'intelligence')
const INSTINCTS_FILE = path.join(DATA_DIR, 'instincts.json')

// ── Hardcoded engineering best practices ─────────────────────────────────────

const BUILTIN_INSTINCTS = [
  // ── Security ──────────────────────────────────────────────────────────────
  {
    id: 'sec_001', category: 'security',
    roles: ['backend'], stacks: [], confidence: 1.0,
    rule: 'NEVER store passwords in plain text. Always use bcrypt/argon2 with salt rounds ≥ 12',
  },
  {
    id: 'sec_002', category: 'security',
    roles: ['backend'], stacks: [], confidence: 1.0,
    rule: 'ALL JWT tokens must have expiry. Refresh tokens stored securely (httpOnly cookie or hashed in DB)',
  },
  {
    id: 'sec_003', category: 'security',
    roles: ['backend'], stacks: [], confidence: 1.0,
    rule: 'Validate ALL input at API boundary using Zod/Joi/Pydantic. Never trust client data',
  },
  {
    id: 'sec_004', category: 'security',
    roles: ['backend', 'devops'], stacks: [], confidence: 1.0,
    rule: 'Never hardcode secrets. Use process.env for ALL credentials. Document every var in .env.example',
  },

  // ── Architecture ───────────────────────────────────────────────────────────
  {
    id: 'arch_001', category: 'architecture',
    roles: ['architect', 'backend'], stacks: [], confidence: 0.95,
    rule: 'Add DB indexes for all foreign keys and frequently queried fields (email, userId, status, createdAt)',
  },
  {
    id: 'arch_002', category: 'architecture',
    roles: ['architect'], stacks: [], confidence: 0.90,
    rule: 'Prefix all routes with /api/v1/ — API versioning prevents breaking changes',
  },
  {
    id: 'arch_003', category: 'architecture',
    roles: ['backend'], stacks: [], confidence: 0.95,
    rule: 'Uniform error shape: { error: { code, message, details } }. Never expose stack traces in responses',
  },
  {
    id: 'arch_004', category: 'architecture',
    roles: ['architect'], stacks: [], confidence: 0.95,
    rule: 'Add createdAt + updatedAt timestamp columns to EVERY database table/model',
  },

  // ── Code Quality ────────────────────────────────────────────────────────────
  {
    id: 'qual_001', category: 'quality',
    roles: ['backend', 'frontend'], stacks: [], confidence: 0.90,
    rule: 'Handle loading, error, AND empty states for every async operation — all three, not just success',
  },
  {
    id: 'qual_002', category: 'quality',
    roles: ['backend'], stacks: [], confidence: 0.90,
    rule: 'Paginate ALL list endpoints. Never return unbounded arrays from the database',
  },
  {
    id: 'qual_003', category: 'quality',
    roles: ['frontend'], stacks: ['react'], confidence: 0.85,
    rule: 'Use React Query or SWR for server state — do not put server data in useState/useReducer',
  },
  {
    id: 'qual_004', category: 'quality',
    roles: ['backend'], stacks: [], confidence: 0.85,
    rule: 'Structured logging with requestId on every request. No bare console.log in production code paths',
  },

  // ── Database ────────────────────────────────────────────────────────────────
  {
    id: 'db_001', category: 'database',
    roles: ['backend', 'architect'], stacks: ['postgres', 'postgresql', 'mysql'], confidence: 0.95,
    rule: 'Wrap multi-step DB writes in transactions. Never leave partial writes without rollback',
  },

  // ── DevOps ──────────────────────────────────────────────────────────────────
  {
    id: 'ops_001', category: 'devops',
    roles: ['devops'], stacks: [], confidence: 0.95,
    rule: 'Dockerfile: non-root user + HEALTHCHECK + multi-stage build for smaller, safer images',
  },
  {
    id: 'ops_002', category: 'devops',
    roles: ['devops'], stacks: [], confidence: 0.90,
    rule: 'CI/CD: separate jobs for lint → test → build → deploy. Never deploy if tests fail',
  },
]

// ── SystemInstincts ───────────────────────────────────────────────────────────

export class SystemInstincts {
  constructor() {
    this.builtin = BUILTIN_INSTINCTS
    this.learned = []
    this.loaded  = false
  }

  // ── Persistence ──────────────────────────────────────────────────────────

  async load() {
    if (this.loaded) return
    try {
      await fs.mkdir(DATA_DIR, { recursive: true })
      const raw  = await fs.readFile(INSTINCTS_FILE, 'utf8')
      this.learned = JSON.parse(raw)
    } catch {
      this.learned = []
    }
    this.loaded = true
  }

  async save() {
    await fs.mkdir(DATA_DIR, { recursive: true })
    await fs.writeFile(INSTINCTS_FILE, JSON.stringify(this.learned, null, 2), 'utf8')
  }

  // ── Core API ─────────────────────────────────────────────────────────────

  /**
   * Add a learned instinct (from ReflectionEngine).
   * Deduplicates by the first 60 chars of the rule.
   */
  addLearned({ rule, category = 'quality', roles = [], stacks = [], source = 'reflection' }) {
    const fingerprint = rule.toLowerCase().slice(0, 60)
    const existing    = this.learned.find(i => i.rule.toLowerCase().slice(0, 60) === fingerprint)

    if (existing) {
      existing.confidence = Math.min(0.95, existing.confidence + 0.05)
      existing.reinforced = (existing.reinforced || 0) + 1
      return existing
    }

    const instinct = {
      id:         `learned_${crypto.createHash('md5').update(rule).digest('hex').slice(0, 8)}`,
      category,
      roles:      Array.isArray(roles)  ? roles  : [roles].filter(Boolean),
      stacks:     Array.isArray(stacks) ? stacks : [stacks].filter(Boolean),
      rule,
      confidence: 0.55,
      source,
      uses:       0,
      reinforced: 0,
      createdAt:  new Date().toISOString(),
    }

    this.learned.push(instinct)
    return instinct
  }

  /** Reinforce a learned instinct by ID. */
  reinforce(id) {
    const inst = this.learned.find(i => i.id === id)
    if (inst) {
      inst.confidence = Math.min(0.98, inst.confidence + 0.03)
      inst.reinforced = (inst.reinforced || 0) + 1
    }
  }

  /**
   * Get instincts relevant to role + project config.
   * Combines builtin (always) + learned (confidence ≥ 0.50).
   */
  getForContext(role, projectConfig = {}) {
    const { framework = '', database = '', frontend: fw = '' } = projectConfig
    const stackStr = `${framework} ${database} ${fw}`.toLowerCase()

    const all = [
      ...this.builtin,
      ...this.learned.filter(i => i.confidence >= 0.50),
    ]

    return all.filter(inst => {
      if (inst.roles.length > 0 && !inst.roles.includes(role)) return false
      if (inst.stacks.length > 0) {
        return inst.stacks.some(s => stackStr.includes(s.toLowerCase()))
      }
      return true
    })
  }

  /**
   * Build the instinct block for an agent prompt (max 8 instincts, grouped by category).
   */
  toPromptSection(role, projectConfig = {}, maxInstincts = 8) {
    const relevant = this.getForContext(role, projectConfig)
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, maxInstincts)

    if (relevant.length === 0) return ''

    const byCat = {}
    for (const inst of relevant) {
      if (!byCat[inst.category]) byCat[inst.category] = []
      byCat[inst.category].push(inst.rule)
      inst.uses = (inst.uses || 0) + 1
    }

    const lines = ['[SYSTEM INSTINCTS — always apply these rules]']
    for (const [cat, rules] of Object.entries(byCat)) {
      lines.push(`${cat.toUpperCase()}:`)
      rules.forEach(r => lines.push(`  • ${r}`))
    }

    return lines.join('\n')
  }

  // ── Stats ─────────────────────────────────────────────────────────────────

  getStats() {
    return {
      builtin:    this.builtin.length,
      learned:    this.learned.length,
      highConf:   this.learned.filter(i => i.confidence >= 0.80).length,
      byCategory: this._groupBy([...this.builtin, ...this.learned], 'category'),
    }
  }

  // ── Internals ─────────────────────────────────────────────────────────────

  _groupBy(arr, key) {
    const g = {}
    arr.forEach(item => { g[item[key]] = (g[item[key]] || 0) + 1 })
    return g
  }
}
