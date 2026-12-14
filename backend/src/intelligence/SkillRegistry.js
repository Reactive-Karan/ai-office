/**
 * SkillRegistry — Tracks and evolves agent skill levels by technology domain.
 *
 * Skills represent technology/domain areas (e.g. "express", "postgresql", "jwt_auth").
 * Each skill has a level 0–100 that improves with successful use and decays on failure.
 *
 * This creates a living picture of the system's growing expertise:
 *   High skill (≥75) → prompt includes "you excel at X, use your proven approach"
 *   Low skill  (<40) → prompt includes "X is a known weak area, be extra careful"
 *
 * Skill XP uses diminishing returns so mastery (90+) is genuinely hard to reach.
 *
 * Storage: ~/.ai-office/intelligence/skills.json
 */

import fs   from 'fs/promises'
import path from 'path'
import os   from 'os'

const DATA_DIR    = path.join(os.homedir(), '.ai-office', 'intelligence')
const SKILLS_FILE = path.join(DATA_DIR, 'skills.json')

// Default skill domains per role, pre-seeded at level 50 (average)
const ROLE_SKILLS = {
  backend:   [
    'express', 'fastapi', 'nestjs', 'postgresql', 'mongodb', 'redis',
    'jwt_auth', 'oauth', 'zod_validation', 'prisma', 'sequelize',
    'rest_api', 'graphql', 'websockets', 'file_upload', 'email',
    'caching', 'pagination', 'error_handling', 'rate_limiting',
  ],
  frontend:  [
    'react', 'nextjs', 'typescript', 'tailwind', 'state_management',
    'forms', 'auth_flow', 'api_integration', 'responsive_design',
    'error_states', 'loading_states', 'routing',
  ],
  architect: [
    'data_modeling', 'api_design', 'microservices', 'monolith',
    'caching_strategy', 'indexing', 'security_design', 'env_management',
  ],
  devops:    [
    'docker', 'docker_compose', 'github_actions',
    'nginx', 'health_checks', 'ssl', 'kubernetes',
  ],
  qa:        [
    'unit_tests', 'integration_tests', 'e2e_tests',
    'auth_tests', 'crud_tests', 'edge_cases',
  ],
}

export class SkillRegistry {
  constructor() {
    this.registry = {}   // role → { skillKey → SkillEntry }
    this.loaded   = false
  }

  // ── Persistence ──────────────────────────────────────────────────────────

  async load() {
    if (this.loaded) return
    try {
      await fs.mkdir(DATA_DIR, { recursive: true })
      const raw = await fs.readFile(SKILLS_FILE, 'utf8')
      this.registry = JSON.parse(raw)
      this._mergeDefaults()   // add any new skills added in code
    } catch {
      this._initDefaults()
    }
    this.loaded = true
  }

  async save() {
    await fs.mkdir(DATA_DIR, { recursive: true })
    await fs.writeFile(SKILLS_FILE, JSON.stringify(this.registry, null, 2), 'utf8')
  }

  // ── Core API ─────────────────────────────────────────────────────────────

  /** Record successful use of skills for a role. */
  recordSuccess(role, skills = []) {
    this._ensureRole(role)
    for (const skill of skills.filter(Boolean)) {
      const key = this._key(skill)
      this._ensureSkill(role, key)
      const s     = this.registry[role][key]
      const delta = this._xpGain(s.level)
      s.uses++
      s.successes++
      s.level  = Math.min(100, s.level + delta)
      s.trend  = delta > 0 ? 'improving' : 'stable'
      s.lastUsed = new Date().toISOString()
    }
  }

  /** Record failed use of skills for a role. */
  recordFailure(role, skills = []) {
    this._ensureRole(role)
    for (const skill of skills.filter(Boolean)) {
      const key = this._key(skill)
      this._ensureSkill(role, key)
      const s      = this.registry[role][key]
      const before = s.level
      s.uses++
      s.failures++
      s.level = Math.max(0, s.level - 3)
      s.trend = s.level < before ? 'declining' : 'stable'
    }
  }

  getLevel(role, skill) {
    return this.registry[role]?.[this._key(skill)]?.level ?? 50
  }

  getTopSkills(role, n = 5) {
    const roleSkills = this.registry[role] || {}
    return Object.entries(roleSkills)
      .sort(([, a], [, b]) => b.level - a.level)
      .slice(0, n)
      .map(([name, d]) => ({ name, level: d.level, trend: d.trend }))
  }

  /**
   * Return skills relevant to a project config for a given role.
   * Matches skill names against the framework/database/frontend strings.
   */
  getRelevantSkills(role, projectConfig = {}) {
    const { framework = '', database = '', frontend: fw = '', auth = '', orm = '' } = projectConfig
    const config = `${framework} ${database} ${fw} ${auth} ${orm}`
      .toLowerCase()
      .replace(/[^a-z0-9 ]/g, ' ')

    return Object.entries(this.registry[role] || {})
      .filter(([name]) => {
        const readable = name.replace(/_/g, ' ')
        return (
          config.includes(readable) ||
          readable.split('_').some(part => part.length > 3 && config.includes(part))
        )
      })
      .map(([name, d]) => ({ name, level: d.level, trend: d.trend }))
      .sort((a, b) => b.level - a.level)
  }

  /**
   * Build a skill profile block for an agent prompt.
   * Highlights strengths and warns about weaknesses.
   */
  toPromptSection(role, projectConfig = {}) {
    const relevant = this.getRelevantSkills(role, projectConfig)
    if (relevant.length === 0) return ''

    const high = relevant.filter(s => s.level >= 75)
    const low  = relevant.filter(s => s.level < 40)

    const lines = []
    if (high.length > 0) {
      lines.push(`PROVEN STRENGTHS: ${high.map(s => `${s.name}(${s.level})`).join(', ')}`)
    }
    if (low.length > 0) {
      lines.push(`KNOWN WEAKNESSES — extra care required: ${low.map(s => s.name).join(', ')}`)
    }
    if (lines.length === 0) return ''

    return `[SKILL PROFILE]\n${lines.join('\n')}`
  }

  // ── Stats ─────────────────────────────────────────────────────────────────

  getStats() {
    const stats = {}
    for (const [role, skills] of Object.entries(this.registry)) {
      const values = Object.values(skills)
      if (values.length === 0) continue
      stats[role] = {
        avgLevel:  Math.round(values.reduce((s, v) => s + v.level, 0) / values.length),
        improving: values.filter(v => v.trend === 'improving').length,
        declining: values.filter(v => v.trend === 'declining').length,
        topSkill:  Object.entries(skills)
          .sort(([, a], [, b]) => b.level - a.level)[0]?.[0] || 'none',
      }
    }
    return stats
  }

  // ── Internals ─────────────────────────────────────────────────────────────

  _initDefaults() {
    for (const [role, skills] of Object.entries(ROLE_SKILLS)) {
      this.registry[role] = {}
      for (const skill of skills) {
        this.registry[role][skill] = this._newEntry()
      }
    }
  }

  _mergeDefaults() {
    for (const [role, skills] of Object.entries(ROLE_SKILLS)) {
      if (!this.registry[role]) this.registry[role] = {}
      for (const skill of skills) {
        if (!this.registry[role][skill]) {
          this.registry[role][skill] = this._newEntry()
        }
      }
    }
  }

  _newEntry() {
    return { level: 50, uses: 0, successes: 0, failures: 0, lastUsed: null, trend: 'stable' }
  }

  _ensureRole(role) {
    if (!this.registry[role]) this.registry[role] = {}
  }

  _ensureSkill(role, key) {
    if (!this.registry[role][key]) {
      this.registry[role][key] = this._newEntry()
    }
  }

  // XP gain uses diminishing returns: easy to grow when weak, hard at mastery
  _xpGain(level) {
    if (level < 30) return 8
    if (level < 50) return 5
    if (level < 70) return 3
    if (level < 85) return 2
    return 1
  }

  _key(str) {
    return (str || '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '_')
      .replace(/__+/g, '_')
      .replace(/^_|_$/g, '')
  }
}
