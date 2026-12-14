/**
 * ForgeIntelligence — The global, self-learning intelligence singleton.
 *
 * This is the system's long-term brain. It lives across all projects,
 * accumulates knowledge from every build, and injects that knowledge
 * into future agent prompts automatically.
 *
 * Architecture:
 *   ┌──────────────────────────────────────────────────────┐
 *   │               FORGE INTELLIGENCE (global)             │
 *   │                                                      │
 *   │  PatternLibrary   SkillRegistry   SystemInstincts    │
 *   │  (reusable code)  (agent skills)  (best practices)   │
 *   │                                                      │
 *   │  ExperimentEngine              ReflectionEngine       │
 *   │  (A/B approaches)              (post-build learning) │
 *   │                                                      │
 *   │  GlobalStats — score history, trend, project count   │
 *   └──────────────────────────────────────────────────────┘
 *         ↕ persists to ~/.ai-office/intelligence/
 *
 * Lifecycle per job:
 *   1. initialize()        — load from disk (idempotent)
 *   2. getSeedContext()    — inject global context into job memory
 *   3. buildContext()      — inject per-role prompt sections
 *   4. learn()             — update from completed build + save to disk
 *
 * Export is a SINGLETON — imported once, shared across all concurrent jobs.
 */

import fs   from 'fs/promises'
import path from 'path'
import os   from 'os'

import { PatternLibrary }   from './PatternLibrary.js'
import { SkillRegistry }    from './SkillRegistry.js'
import { SystemInstincts }  from './SystemInstincts.js'
import { ExperimentEngine } from './ExperimentEngine.js'
import { ReflectionEngine } from './ReflectionEngine.js'
// Lazy-load vector modules to avoid hard chromadb dependency at startup
// ChromaDB is OPTIONAL — the system works fine without it
let _chromaMemory = null
let _VectorRetrieval = null

async function getChromaMemory() {
  if (_chromaMemory !== null) return _chromaMemory
  try {
    const mod = await import('../vector/ChromaMemory.js')
    _chromaMemory = mod.chromaMemory || null
    return _chromaMemory
  } catch {
    _chromaMemory = false  // Mark as unavailable
    return null
  }
}

async function getVectorRetrieval() {
  if (_VectorRetrieval !== null) return _VectorRetrieval
  try {
    const mod = await import('../vector/VectorRetrieval.js')
    _VectorRetrieval = mod.VectorRetrieval || null
    return _VectorRetrieval
  } catch {
    _VectorRetrieval = false
    return null
  }
}

const DATA_DIR   = path.join(os.homedir(), '.ai-office', 'intelligence')
const STATS_FILE = path.join(DATA_DIR, 'global_stats.json')

// ── ForgeIntelligenceClass ────────────────────────────────────────────────────

class ForgeIntelligenceClass {
  constructor() {
    this.patterns    = new PatternLibrary()
    this.skills      = new SkillRegistry()
    this.instincts   = new SystemInstincts()
    this.experiments = new ExperimentEngine()
    this.reflection  = new ReflectionEngine(
      this.patterns, this.skills, this.instincts, this.experiments
    )

    this.globalStats = {
      totalProjects: 0,
      avgScore:      0,
      scoreHistory:  [],    // [{ score, projectType, timestamp }]
      lastLearnedAt: null,
    }

    this._initialized = false
    this._saving      = false
  }

  // ── Lifecycle ─────────────────────────────────────────────────────────────

  async initialize() {
    if (this._initialized) return this

    await fs.mkdir(DATA_DIR, { recursive: true })

    await Promise.all([
      this.patterns.load(),
      this.skills.load(),
      this.instincts.load(),
      this.experiments.load(),
      this._loadStats(),
    ])

    this._initialized = true

    // ChromaDB is optional — initialize in background, don't block agent startup
    getChromaMemory().then(async cm => {
      if (!cm || cm === false) return
      const connected = await cm.initialize()
      if (connected) {
        const stats = await cm.getStats()
        console.log(
          `[ForgeIntelligence] ChromaDB online | ` +
          `patterns:${stats.collections?.forge_patterns || 0} ` +
          `snippets:${stats.collections?.forge_code_snippets || 0} ` +
          `projects:${stats.collections?.forge_past_projects || 0} ` +
          `errors:${stats.collections?.forge_errors_fixes || 0}`
        )
      }
    }).catch(() => {})   // silently ignore if ChromaDB never becomes available

    const ps = this.patterns.getStats()
    const is = this.instincts.getStats()
    console.log(
      `[ForgeIntelligence] Online | Projects: ${this.globalStats.totalProjects} | ` +
      `Patterns: ${ps.total} | Learned instincts: ${is.learned} | ` +
      `Experiments: ${this.experiments.getActive().length} active`
    )

    return this
  }

  // ── Context injection ─────────────────────────────────────────────────────

  /**
   * Get a brief seed context string to inject into job memory before build starts.
   * Gives all agents access to global intelligence from the very beginning.
   *
   * @param {string} goal
   * @param {object} projectConfig
   * @returns {string}
   */
  getSeedContext(goal, projectConfig) {
    if (!this._initialized) return ''

    const lines = []

    if (this.globalStats.totalProjects >= 3) {
      const trend = this._scoreTrend()
      lines.push(
        `[FORGE INTELLIGENCE — ${this.globalStats.totalProjects} projects learned | ` +
        `avg quality: ${this.globalStats.avgScore.toFixed(1)}/10 | trend: ${trend}]`
      )
    }

    const weaknesses = this._globalWeaknesses()
    if (weaknesses.length > 0) {
      lines.push(`Known system weaknesses to preemptively address: ${weaknesses.join(', ')}`)
    }

    const concluded = this.experiments.getConcluded()
    if (concluded.length > 0) {
      lines.push(
        `Proven approaches from A/B experiments: ` +
        concluded.slice(0, 3).map(e => `${e.topic}→${e.winner}`).join('; ')
      )
    }

    return lines.join('\n')
  }

  /**
   * Build the global intelligence context string for a specific agent role.
   * Called by ProjectBrain.buildContextFor() to prepend global knowledge.
   *
   * Includes: system instincts + proven patterns + skill profile
   *
   * @param {string} role
   * @param {object} projectConfig
   * @param {object} opts
   * @returns {string}
   */
  buildContext(role, projectConfig = {}, opts = {}) {
    if (!this._initialized) return ''

    const sections = []

    // ── Layer 1: System instincts (deterministic, always applied) ──────────
    const instincts = this.instincts.toPromptSection(role, projectConfig)
    if (instincts) sections.push(instincts)

    // ── Layer 2: Proven patterns from PatternLibrary (JSON-backed) ─────────
    const patterns = this._patternsSection(role, projectConfig, opts.taskHint || '')
    if (patterns) sections.push(patterns)

    // ── Layer 3: Skill profile (what this agent is good/bad at) ────────────
    const skillProfile = this.skills.toPromptSection(role, projectConfig)
    if (skillProfile) sections.push(skillProfile)

    // ── Layer 4: Vector memory (semantic retrieval from ChromaDB) ──────────
    // Only appended if ChromaDB is available and has relevant results.
    // NEVER overrides layers 1–3. Conflicts with ProjectBrain are dropped.
    if (opts.vectorSection) {
      sections.push(opts.vectorSection)
    }

    return sections.join('\n\n')
  }

  /**
   * Async variant: builds context with vector retrieval included.
   * Use this when you have time for a ChromaDB round-trip.
   * Falls back to synchronous buildContext() if ChromaDB is unavailable.
   *
   * @param {string} role
   * @param {object} projectConfig
   * @param {object} brain          — ProjectBrain (for conflict detection)
   * @param {object} opts
   * @returns {Promise<string>}
   */
  async buildContextWithVector(role, projectConfig = {}, brain = null, opts = {}) {
    let vectorSection = ''

    const cm = await getChromaMemory()
    const VR = await getVectorRetrieval()

    if (cm && cm !== false && cm.available && VR && VR !== false) {
      try {
        const retrieval = await VR.retrieve(role, projectConfig, brain, {
          taskHint:             opts.taskHint || '',
          includePastProjects:  opts.includePastProjects || false,
        })
        vectorSection = retrieval.promptSection || ''

        // Log conflicts for transparency
        if (retrieval.conflicts?.length > 0) {
          console.log(
            `[ForgeIntelligence] Vector: dropped ${retrieval.conflicts.length} conflicting result(s) for ${role}`
          )
        }
      } catch (err) {
        console.warn(`[ForgeIntelligence] Vector retrieval failed for ${role}: ${err.message}`)
      }
    }

    return this.buildContext(role, projectConfig, { ...opts, vectorSection })
  }

  // ── Learning ──────────────────────────────────────────────────────────────

  /**
   * Learn from a completed project build.
   * Updates all intelligence components, records global stats, saves to disk.
   * Emits socket events for the frontend to display.
   *
   * @param {object} buildResult    — from FullstackOffice.run()
   * @param {object} projectConfig
   * @param {object} brain          — ProjectBrain instance (optional)
   * @param {object} io             — Socket.io instance (optional)
   * @returns {object} reflectionReport
   */
  async learn(buildResult, projectConfig, brain = null, io = null) {
    if (!this._initialized) await this.initialize()

    const score = buildResult?.engineResult?.finalScore
               ?? buildResult?.auditResult?.score
               ?? 0

    io?.emit('forge:learning', {
      jobId:   buildResult?.jobId,
      score,
      message: `🧬 ForgeAI absorbing build experience (score: ${score}/10)...`,
      timestamp: new Date().toISOString(),
    })

    // Run reflection
    let reflectionReport = null
    try {
      reflectionReport = await this.reflection.reflect(buildResult, projectConfig, brain)
    } catch (err) {
      console.warn(`[ForgeIntelligence] Reflection error: ${err.message}`)
    }

    // Record global stats
    this._recordScore(score, projectConfig?.projectType || 'unknown')

    // ── ChromaDB learning (non-blocking, secondary) ────────────────────────
    // Store patterns, snippets, and errors to vector DB for semantic retrieval.
    // Runs in background — failures do NOT affect the main learn() result.
    const cm = await getChromaMemory()
    const VR = await getVectorRetrieval()
    if (cm && cm !== false && cm.available && VR && VR !== false) {
      VR.storeLearnings(buildResult, projectConfig, brain, reflectionReport)
        .then(() => console.log(`[ForgeIntelligence] ChromaDB: stored learnings from job ${buildResult?.jobId?.slice(0, 8)}`))
        .catch(err => console.warn(`[ForgeIntelligence] ChromaDB storeLearnings failed: ${err.message}`))
    }

    // Persist everything
    await this._saveAll()

    const stats = this.getFullStats()

    // Emit learning-complete event
    io?.emit('forge:evolved', {
      jobId:            buildResult?.jobId,
      score,
      totalProjects:    this.globalStats.totalProjects,
      avgScore:         +this.globalStats.avgScore.toFixed(2),
      trend:            this._scoreTrend(),
      patternsTotal:    stats.patterns.total,
      instinctsLearned: stats.instincts.learned,
      patternsAdded:    reflectionReport?.patternsAdded    || 0,
      instinctsAdded:   reflectionReport?.instinctsAdded   || 0,
      skillsUpdated:    reflectionReport?.skillsUpdated    || 0,
      learnings:        reflectionReport?.learnings        || [],
      timestamp:        new Date().toISOString(),
    })

    console.log(
      `[ForgeIntelligence] Learned | Score: ${score}/10 | ` +
      `+${reflectionReport?.patternsAdded || 0} patterns | ` +
      `+${reflectionReport?.instinctsAdded || 0} instincts | ` +
      `Total projects: ${this.globalStats.totalProjects}`
    )

    return reflectionReport
  }

  // ── Diagnostics ───────────────────────────────────────────────────────────

  getFullStats() {
    return {
      global:      this.globalStats,
      patterns:    this.patterns.getStats(),
      skills:      this.skills.getStats(),
      instincts:   this.instincts.getStats(),
      experiments: this.experiments.getStats(),
      trend:       this._scoreTrend(),
      initialized: this._initialized,
    }
  }

  // ── Internals ─────────────────────────────────────────────────────────────

  _patternsSection(role, projectConfig, taskHint = '') {
    const patterns = this.patterns.getForContext(role, projectConfig, taskHint, 4)
    if (patterns.length === 0) return ''

    const lines = ['[PROVEN PATTERNS — apply where relevant]']
    patterns.forEach(p => {
      lines.push(`• ${p.title} (confidence: ${(p.confidence * 100).toFixed(0)}%)`)
      if (p.description) lines.push(`  ${p.description}`)
    })
    return lines.join('\n')
  }

  _recordScore(score, projectType) {
    this.globalStats.totalProjects++
    this.globalStats.scoreHistory.push({
      score,
      projectType,
      timestamp: new Date().toISOString(),
    })
    // Keep last 200 entries
    if (this.globalStats.scoreHistory.length > 200) {
      this.globalStats.scoreHistory = this.globalStats.scoreHistory.slice(-200)
    }
    const scores          = this.globalStats.scoreHistory.map(s => s.score)
    this.globalStats.avgScore      = scores.reduce((a, b) => a + b, 0) / scores.length
    this.globalStats.lastLearnedAt = new Date().toISOString()
  }

  _scoreTrend() {
    const h = this.globalStats.scoreHistory
    if (h.length < 4) return 'building...'
    const recent = h.slice(-5).map(s => s.score)
    const older  = h.slice(-10, -5).map(s => s.score)
    if (older.length === 0) return 'stable'
    const rAvg = recent.reduce((a, b) => a + b, 0) / recent.length
    const oAvg = older.reduce((a, b)  => a + b, 0) / older.length
    if (rAvg > oAvg + 0.5) return '📈 improving'
    if (rAvg < oAvg - 0.5) return '📉 declining'
    return '→ stable'
  }

  _globalWeaknesses() {
    const stats = this.skills.getStats()
    const weaknesses = []
    for (const [role, stat] of Object.entries(stats)) {
      if ((stat.declining || 0) > 1) {
        weaknesses.push(`${role} (${stat.declining} declining skills)`)
      }
    }
    return weaknesses.slice(0, 3)
  }

  async _loadStats() {
    try {
      const raw = await fs.readFile(STATS_FILE, 'utf8')
      this.globalStats = { ...this.globalStats, ...JSON.parse(raw) }
    } catch { /* use defaults */ }
  }

  async _saveAll() {
    if (this._saving) return
    this._saving = true
    try {
      await Promise.all([
        this.patterns.save(),
        this.skills.save(),
        this.instincts.save(),
        this.experiments.save(),
        this._saveStats(),
      ])
    } finally {
      this._saving = false
    }
  }

  async _saveStats() {
    await fs.mkdir(DATA_DIR, { recursive: true })
    await fs.writeFile(STATS_FILE, JSON.stringify(this.globalStats, null, 2), 'utf8')
  }
}

// ── Singleton export ──────────────────────────────────────────────────────────

export const ForgeIntelligence = new ForgeIntelligenceClass()
