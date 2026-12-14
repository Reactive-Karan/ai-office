/**
 * LongTermMemory — Cross-project persistent memory.
 *
 * Persists to disk at: ~/.ai-office/ltm/
 *
 * What it stores:
 *   - Project outcomes (score, iterations needed, patterns that worked)
 *   - Common gaps by project type (so we can preempt them)
 *   - Stack preferences that worked well
 *   - User-level preferences (detected from goal language over time)
 *
 * What it provides to new jobs:
 *   - "For saas projects, auth middleware was missing in 3/5 past projects"
 *   - "For fastapi + postgresql, SQLAlchemy async patterns worked well"
 *   - "Your last task management app needed 2 iterations for error handling"
 *
 * This makes the system smarter with every project. After 5 projects,
 * it knows your common patterns. After 20, it rarely needs iteration 2.
 */

import fs   from 'fs/promises'
import path from 'path'
import os   from 'os'

const LTM_DIR    = path.join(os.homedir(), '.ai-office', 'ltm')
const INDEX_FILE = path.join(LTM_DIR, 'index.json')
const MAX_ENTRIES = 100   // rotate after this many projects

// ── Data schema ──────────────────────────────────────────────────────────────

/**
 * @typedef {object} ProjectRecord
 * @property {string}   id
 * @property {string}   goal
 * @property {string}   projectType
 * @property {string}   framework
 * @property {number}   finalScore
 * @property {number}   iterations
 * @property {boolean}  stable
 * @property {string[]} patterns     — what worked / what was hard
 * @property {string[]} gaps         — gaps that were found and fixed
 * @property {string}   timestamp
 */

export class LongTermMemory {
  constructor() {
    this._index = null   // lazy-loaded
  }

  // ── Public API ──────────────────────────────────────────────────────────

  /**
   * Get relevant context from past projects for a new job.
   *
   * @param {string} goal
   * @param {string} projectType
   * @returns {Promise<string|null>} context text to inject into memory, or null
   */
  async getRelevantContext(goal, projectType) {
    try {
      const index = await this._loadIndex()
      if (!index.projects || index.projects.length === 0) return null

      // Find projects of the same type
      const sameType = index.projects.filter(p => p.projectType === projectType)
      if (sameType.length === 0) return null

      // Aggregate common gaps for this project type
      const allGaps = sameType.flatMap(p => p.gaps || [])
      const gapFreq = {}
      allGaps.forEach(g => { gapFreq[g] = (gapFreq[g] || 0) + 1 })

      const topGaps = Object.entries(gapFreq)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([gap, count]) => `  - ${gap} (occurred in ${count}/${sameType.length} past projects)`)

      // Aggregate patterns that worked
      const allPatterns = sameType.flatMap(p => p.patterns || [])
      const uniquePatterns = [...new Set(allPatterns)].slice(0, 3)

      // Avg score and iterations
      const avgScore = sameType.reduce((s, p) => s + p.finalScore, 0) / sameType.length
      const avgIter  = sameType.reduce((s, p) => s + p.iterations, 0) / sameType.length

      const lines = [
        `## LONG-TERM MEMORY — ${sameType.length} past ${projectType} projects`,
        `Average score: ${avgScore.toFixed(1)}/10 | Average iterations: ${avgIter.toFixed(1)}`,
        '',
        topGaps.length > 0 ? `Common gaps to PREVENT:\n${topGaps.join('\n')}` : '',
        uniquePatterns.length > 0 ? `Patterns that worked:\n${uniquePatterns.map(p => `  - ${p}`).join('\n')}` : '',
      ].filter(Boolean)

      return lines.join('\n')
    } catch {
      return null
    }
  }

  /**
   * Save a completed project's result to long-term memory.
   *
   * @param {object} result
   */
  async saveProjectResult(result) {
    try {
      await this._ensureDir()
      const index = await this._loadIndex()

      const record = {
        id:          `proj_${Date.now()}`,
        goal:        result.goal?.slice(0, 120) || '',
        projectType: result.projectType || 'web-app',
        framework:   result.framework   || 'express',
        finalScore:  result.finalScore  ?? 0,
        iterations:  result.iterations  ?? 1,
        stable:      result.stable      ?? false,
        patterns:    result.patterns    || [],
        gaps:        result.gaps        || [],
        timestamp:   new Date().toISOString(),
      }

      index.projects = [record, ...(index.projects || [])].slice(0, MAX_ENTRIES)
      index.totalProjects = (index.totalProjects || 0) + 1
      index.updatedAt = new Date().toISOString()

      await fs.writeFile(INDEX_FILE, JSON.stringify(index, null, 2), 'utf8')
    } catch (err) {
      console.warn(`[LongTermMemory] Failed to save: ${err.message}`)
    }
  }

  /**
   * Get summary statistics for display.
   * @returns {Promise<object>}
   */
  async getStats() {
    try {
      const index = await this._loadIndex()
      const projects = index.projects || []

      return {
        totalProjects:  projects.length,
        avgScore:       projects.length ? (projects.reduce((s, p) => s + p.finalScore, 0) / projects.length).toFixed(1) : '—',
        avgIterations:  projects.length ? (projects.reduce((s, p) => s + p.iterations, 0) / projects.length).toFixed(1) : '—',
        recentProjects: projects.slice(0, 5).map(p => ({
          type:  p.projectType,
          score: p.finalScore,
          iter:  p.iterations,
          when:  new Date(p.timestamp).toLocaleDateString(),
        })),
      }
    } catch {
      return { totalProjects: 0, avgScore: '—', avgIterations: '—', recentProjects: [] }
    }
  }

  // ── Private ──────────────────────────────────────────────────────────────

  async _loadIndex() {
    if (this._index) return this._index

    try {
      await this._ensureDir()
      const raw    = await fs.readFile(INDEX_FILE, 'utf8')
      this._index  = JSON.parse(raw)
    } catch {
      this._index = { projects: [], totalProjects: 0, createdAt: new Date().toISOString() }
    }

    return this._index
  }

  async _ensureDir() {
    await fs.mkdir(LTM_DIR, { recursive: true })
  }
}
