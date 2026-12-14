/**
 * AgentSpecialization — Skill tracking and smart assignment for ForgeAI agents.
 *
 * Each agent starts as a generalist and develops specializations over time
 * based on task performance. The system tracks:
 *
 *   SKILL SCORES       — how well an agent handles each task type (0–10)
 *   SPECIALIZATIONS    — when a skill score exceeds threshold → specialization awarded
 *   TASK HISTORY       — what tasks were assigned and how well they were done
 *   SMART ASSIGNMENT   — route tasks to agents with matching specializations
 *
 * ── SPECIALIZATION PATHS ────────────────────────────────────────────────────
 *
 *   Backend agent:
 *     generalist → auth-specialist (if auth tasks score 8+)
 *               → database-specialist (if DB tasks score 8+)
 *               → api-specialist (if REST tasks score 8+)
 *
 *   Frontend agent:
 *     generalist → react-specialist → ui-specialist
 *               → state-management-specialist
 *               → performance-specialist
 *
 *   QA agent:
 *     generalist → integration-test-specialist
 *               → security-audit-specialist
 *               → performance-test-specialist
 *
 * ── PERSISTENCE ─────────────────────────────────────────────────────────────
 *   ~/.ai-office/agent-specialization/
 *     {agentRole}.json    — per-agent skill records
 */

import path           from 'path'
import fs             from 'fs/promises'
import { existsSync } from 'fs'
import os             from 'os'

// ── Config ─────────────────────────────────────────────────────────────────────

const STORE_DIR               = path.join(os.homedir(), '.ai-office', 'agent-specialization')
const SPECIALIZATION_THRESHOLD = 7.5   // avg task score needed for specialization
const SPECIALIZATION_MIN_TASKS = 3     // minimum tasks needed before specialization

// ── Task type definitions ─────────────────────────────────────────────────────

const TASK_TYPES = {
  backend: {
    'auth':         { keywords: ['authentication', 'login', 'register', 'jwt', 'token', 'password', 'bcrypt', 'oauth'] },
    'database':     { keywords: ['prisma', 'schema', 'migration', 'model', 'query', 'postgresql', 'mongodb', 'redis'] },
    'api':          { keywords: ['route', 'endpoint', 'rest', 'controller', 'middleware', 'request', 'response', 'validation'] },
    'billing':      { keywords: ['stripe', 'subscription', 'payment', 'webhook', 'invoice', 'billing', 'plan'] },
    'performance':  { keywords: ['caching', 'redis', 'optimization', 'index', 'pool', 'rate limit'] },
    'security':     { keywords: ['helmet', 'cors', 'xss', 'injection', 'sanitize', 'rate limit', 'encryption'] },
  },
  frontend: {
    'react-ui':     { keywords: ['component', 'jsx', 'react', 'render', 'props', 'hooks', 'useState', 'useEffect'] },
    'state':        { keywords: ['zustand', 'redux', 'context', 'state management', 'global state', 'store'] },
    'forms':        { keywords: ['form', 'validation', 'input', 'submit', 'formik', 'react-hook-form', 'zod'] },
    'data-viz':     { keywords: ['chart', 'graph', 'recharts', 'd3', 'analytics', 'metrics', 'dashboard'] },
    'routing':      { keywords: ['react-router', 'navigation', 'route', 'page', 'link', 'redirect'] },
    'api-client':   { keywords: ['axios', 'fetch', 'api call', 'http', 'interceptor', 'token refresh'] },
  },
  qa: {
    'unit-testing':       { keywords: ['unit test', 'jest', 'vitest', 'mock', 'spy', 'assertion'] },
    'integration-testing':{ keywords: ['supertest', 'integration', 'api test', 'end-to-end', 'e2e'] },
    'security-audit':     { keywords: ['security', 'vulnerability', 'auth bypass', 'injection', 'xss', 'audit'] },
    'performance-testing':{ keywords: ['performance', 'load test', 'benchmark', 'memory', 'cpu', 'throughput'] },
  },
  devops: {
    'containerization': { keywords: ['docker', 'dockerfile', 'container', 'image', 'compose'] },
    'ci-cd':            { keywords: ['github actions', 'ci', 'cd', 'pipeline', 'deploy', 'workflow'] },
    'infrastructure':   { keywords: ['nginx', 'reverse proxy', 'load balancer', 'ssl', 'certificate'] },
    'monitoring':       { keywords: ['logging', 'prometheus', 'grafana', 'health check', 'alerting'] },
  },
  architect: {
    'system-design':   { keywords: ['architecture', 'system design', 'scalability', 'design pattern', 'microservice'] },
    'data-modeling':   { keywords: ['schema', 'entity', 'relationship', 'normalization', 'data model'] },
    'api-design':      { keywords: ['api design', 'rest', 'graphql', 'interface', 'contract', 'swagger'] },
  },
}

// ── AgentSpecialization ────────────────────────────────────────────────────────

export class AgentSpecialization {
  constructor() {
    this._agents = new Map()   // role → AgentRecord
    this._loaded = false
  }

  // ── Init ─────────────────────────────────────────────────────────────────────

  async initialize() {
    if (this._loaded) return
    try {
      await fs.mkdir(STORE_DIR, { recursive: true })
      const roles = ['backend', 'frontend', 'qa', 'devops', 'architect', 'ceo', 'pm']
      await Promise.all(roles.map(r => this._loadAgent(r)))
      this._loaded = true
    } catch { /* fresh start */ }
  }

  // ── Task recording ────────────────────────────────────────────────────────────

  /**
   * Record the outcome of a task performed by an agent.
   * Updates skill scores and checks for new specializations.
   *
   * @param {string} role         — agent role key
   * @param {string} taskText     — what was asked of the agent
   * @param {number} score        — 0–10 quality score
   * @param {object} [meta]       — { framework, iteration, duration }
   * @returns {string[]}          — new specializations awarded (may be empty)
   */
  recordTask(role, taskText, score, meta = {}) {
    const agent   = this._getOrCreate(role)
    const taskType = this._classifyTask(role, taskText)

    // Update global stats
    agent.totalTasks++
    agent.avgScore = ((agent.avgScore * (agent.totalTasks - 1)) + score) / agent.totalTasks
    agent.lastActive = Date.now()

    // Update skill score for this task type
    if (taskType) {
      const skill = agent.skills[taskType] || _newSkill(taskType)
      skill.taskCount++
      skill.avgScore = ((skill.avgScore * (skill.taskCount - 1)) + score) / skill.taskCount
      skill.lastUsed = Date.now()
      agent.skills[taskType] = skill
    }

    // Record task in history
    agent.taskHistory.push({
      taskType:  taskType || 'general',
      score,
      framework: meta.framework || null,
      iteration: meta.iteration || 1,
      ts:        Date.now(),
    })
    if (agent.taskHistory.length > 50) agent.taskHistory.shift()

    // Check for new specializations
    const newSpecs = this._checkSpecializations(agent)

    this._save(role).catch(() => {})
    return newSpecs
  }

  // ── Smart assignment ──────────────────────────────────────────────────────────

  /**
   * Given a task description, find the best-suited agent role.
   * Returns the role with the highest specialization match.
   *
   * @param {string}   taskText   — task description
   * @param {string[]} candidates — available agent roles to choose from
   * @returns {string}            — best role, or first candidate if no match
   */
  getBestAgent(taskText, candidates = ['backend', 'frontend', 'qa', 'devops']) {
    const taskLower = taskText.toLowerCase()
    let bestRole  = candidates[0]
    let bestScore = -1

    for (const role of candidates) {
      const agent    = this._agents.get(role)
      if (!agent) continue

      const taskType = this._classifyTask(role, taskLower)
      const skill    = taskType ? agent.skills[taskType] : null
      const score    = skill ? skill.avgScore : agent.avgScore

      if (score > bestScore) {
        bestScore = score
        bestRole  = role
      }
    }

    return bestRole
  }

  /**
   * Get the skill profile for an agent — for prompt injection.
   *
   * @param {string} role
   * @returns {SkillProfile}
   */
  getSkillProfile(role) {
    const agent = this._agents.get(role)
    if (!agent) return { role, specializations: [], avgScore: 0, topSkills: [] }

    const topSkills = Object.entries(agent.skills)
      .filter(([, s]) => s.taskCount >= 1)
      .sort(([, a], [, b]) => b.avgScore - a.avgScore)
      .slice(0, 3)
      .map(([type, s]) => ({ type, avgScore: +s.avgScore.toFixed(1), tasks: s.taskCount }))

    return {
      role,
      specializations: agent.specializations,
      avgScore:         +agent.avgScore.toFixed(1),
      totalTasks:       agent.totalTasks,
      topSkills,
    }
  }

  /**
   * Build a prompt section showing the agent's expertise.
   *
   * @param {string} role
   * @returns {string}
   */
  buildPromptSection(role) {
    const profile = this.getSkillProfile(role)
    if (!profile.totalTasks) return ''

    const lines = [`[AGENT SPECIALIZATION — ${role.toUpperCase()}]`]

    if (profile.specializations.length > 0) {
      lines.push(`Specializations: ${profile.specializations.join(', ')}`)
    }

    if (profile.topSkills.length > 0) {
      lines.push(
        `Top skills (from ${profile.totalTasks} tasks): ` +
        profile.topSkills.map(s => `${s.type}(${s.avgScore})`).join(', ')
      )
    }

    if (profile.avgScore >= 8) {
      lines.push(`Performance: ⭐ Senior level (avg ${profile.avgScore}/10 across all tasks)`)
    } else if (profile.avgScore >= 6) {
      lines.push(`Performance: Mid-level (avg ${profile.avgScore}/10)`)
    }

    return lines.join('\n')
  }

  getGlobalStats() {
    const agents = [...this._agents.values()]
    const totalSpecs = agents.flatMap(a => a.specializations).length
    return {
      agents:          agents.length,
      specializations: totalSpecs,
      totalTasks:      agents.reduce((sum, a) => sum + a.totalTasks, 0),
      avgScore:        agents.length ? agents.reduce((sum, a) => sum + a.avgScore, 0) / agents.length : 0,
    }
  }

  // ── Task classification ───────────────────────────────────────────────────────

  _classifyTask(role, taskText) {
    const taskDefs = TASK_TYPES[role]
    if (!taskDefs) return null

    const text = taskText.toLowerCase()
    let bestType  = null
    let bestScore = 0

    for (const [type, def] of Object.entries(taskDefs)) {
      const matches = def.keywords.filter(kw => text.includes(kw)).length
      if (matches > bestScore) {
        bestScore = matches
        bestType  = type
      }
    }

    return bestScore > 0 ? bestType : null
  }

  // ── Specialization logic ──────────────────────────────────────────────────────

  _checkSpecializations(agent) {
    const newSpecs = []
    const taskDefs = TASK_TYPES[agent.role] || {}

    for (const [taskType] of Object.entries(taskDefs)) {
      const skill   = agent.skills[taskType]
      if (!skill) continue
      if (skill.taskCount < SPECIALIZATION_MIN_TASKS) continue
      if (skill.avgScore < SPECIALIZATION_THRESHOLD) continue
      if (agent.specializations.includes(taskType)) continue

      agent.specializations.push(taskType)
      newSpecs.push(taskType)
    }

    return newSpecs
  }

  // ── Internals ─────────────────────────────────────────────────────────────────

  _getOrCreate(role) {
    if (!this._agents.has(role)) {
      this._agents.set(role, _newAgentRecord(role))
    }
    return this._agents.get(role)
  }

  async _loadAgent(role) {
    const filePath = path.join(STORE_DIR, `${role}.json`)
    if (!existsSync(filePath)) return
    try {
      const raw   = await fs.readFile(filePath, 'utf-8')
      const data  = JSON.parse(raw)
      this._agents.set(role, data)
    } catch { /* ignore */ }
  }

  async _save(role) {
    await fs.mkdir(STORE_DIR, { recursive: true })
    const agent = this._agents.get(role)
    if (!agent) return
    await fs.writeFile(
      path.join(STORE_DIR, `${role}.json`),
      JSON.stringify(agent, null, 2),
      'utf-8'
    )
  }
}

// ── Factories ─────────────────────────────────────────────────────────────────

function _newAgentRecord(role) {
  return {
    role,
    totalTasks:      0,
    avgScore:        0,
    specializations: [],
    skills:          {},
    taskHistory:     [],
    createdAt:       Date.now(),
    lastActive:      Date.now(),
  }
}

function _newSkill(type) {
  return { type, taskCount: 0, avgScore: 0, lastUsed: null }
}

// Singleton
export const agentSpecialization = new AgentSpecialization()
