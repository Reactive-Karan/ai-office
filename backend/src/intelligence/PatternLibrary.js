/**
 * PatternLibrary — Cross-project pattern storage with confidence scoring.
 *
 * Patterns are reusable solutions extracted from successful builds.
 * Each pattern gains confidence from successes, loses it on failures.
 *
 * Confidence lifecycle:
 *   NEW      → 0.60  (moderate, just discovered)
 *   PROVEN   → 0.80+ (used successfully 3+ times)
 *   TRUSTED  → 0.95  (near-perfect track record)
 *   PENALISED → drops toward 0.10 on repeated failures
 *
 * Storage: ~/.ai-office/intelligence/patterns.json
 */

import fs   from 'fs/promises'
import path from 'path'
import os   from 'os'
import crypto from 'crypto'

const DATA_DIR      = path.join(os.homedir(), '.ai-office', 'intelligence')
const PATTERNS_FILE = path.join(DATA_DIR, 'patterns.json')

const MAX_PATTERNS   = 500
const MIN_CONFIDENCE = 0.10

export class PatternLibrary {
  constructor() {
    this.patterns = new Map()   // id → pattern
    this.loaded   = false
  }

  // ── Persistence ──────────────────────────────────────────────────────────

  async load() {
    if (this.loaded) return
    try {
      await fs.mkdir(DATA_DIR, { recursive: true })
      const raw  = await fs.readFile(PATTERNS_FILE, 'utf8')
      const data = JSON.parse(raw)
      for (const p of (Array.isArray(data) ? data : [])) {
        if (p?.id) this.patterns.set(p.id, p)
      }
    } catch { /* no existing patterns — start fresh */ }
    this.loaded = true
  }

  async save() {
    await fs.mkdir(DATA_DIR, { recursive: true })
    const data = [...this.patterns.values()]
      .filter(p => p.confidence > MIN_CONFIDENCE)
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, MAX_PATTERNS)
    await fs.writeFile(PATTERNS_FILE, JSON.stringify(data, null, 2), 'utf8')
  }

  // ── Core API ─────────────────────────────────────────────────────────────

  /**
   * Store a new pattern. If the same ID already exists, reinforce instead.
   */
  store({ title, description = '', code = '', role, stack = [], feature, tags = [] }) {
    const id = this._makeId(role, feature, title)

    if (this.patterns.has(id)) {
      return this.reinforce(id)
    }

    const pattern = {
      id,
      title,
      description,
      code:           code.slice(0, 2000),
      role,
      stack:          Array.isArray(stack) ? stack.filter(Boolean) : [stack].filter(Boolean),
      feature,
      tags,
      successCount:   1,
      failCount:      0,
      confidence:     0.60,
      usedCount:      0,
      createdAt:      new Date().toISOString(),
      lastUsed:       null,
      lastFailReason: null,
    }

    this.patterns.set(id, pattern)
    return pattern
  }

  /** Pattern worked again → raise confidence. */
  reinforce(id) {
    const p = this.patterns.get(id)
    if (!p) return null
    p.successCount++
    p.confidence = Math.min(0.99, p.confidence + 0.05)
    return p
  }

  /** Pattern caused problems → lower confidence. */
  penalize(id, reason = '') {
    const p = this.patterns.get(id)
    if (!p) return null
    p.failCount++
    p.confidence     = Math.max(MIN_CONFIDENCE, p.confidence - 0.15)
    p.lastFailReason = reason
    return p
  }

  /**
   * Get patterns relevant to role + project config.
   * Returns top-N by confidence, stack-filtered.
   */
  getForContext(role, projectConfig = {}, taskHint = '', maxPatterns = 5) {
    if (!this.loaded) return []

    const { framework = '', database = '', frontend: fw = '' } = projectConfig
    const configStr = `${framework} ${database} ${fw}`.toLowerCase()

    const relevant = [...this.patterns.values()]
      .filter(p => {
        if (p.confidence < 0.35)                        return false
        if (p.role && p.role !== role)                  return false
        if (p.stack.length > 0) {
          return p.stack.some(s => configStr.includes(s.toLowerCase()))
        }
        return true
      })
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, maxPatterns)

    relevant.forEach(p => {
      p.usedCount++
      p.lastUsed = new Date().toISOString()
    })

    return relevant
  }

  // ── Stats ─────────────────────────────────────────────────────────────────

  getStats() {
    const all = [...this.patterns.values()]
    return {
      total:    all.length,
      highConf: all.filter(p => p.confidence >= 0.80).length,
      midConf:  all.filter(p => p.confidence >= 0.50 && p.confidence < 0.80).length,
      lowConf:  all.filter(p => p.confidence < 0.50).length,
      byRole:   this._groupBy(all, 'role'),
      top:      all
        .sort((a, b) => b.confidence - a.confidence)
        .slice(0, 3)
        .map(p => p.title),
    }
  }

  // ── Internals ─────────────────────────────────────────────────────────────

  _makeId(role, feature, title) {
    return crypto
      .createHash('md5')
      .update(`${role}:${feature}:${title}`.toLowerCase())
      .digest('hex')
      .slice(0, 12)
  }

  _groupBy(arr, key) {
    const g = {}
    arr.forEach(item => { g[item[key]] = (g[item[key]] || 0) + 1 })
    return g
  }
}
