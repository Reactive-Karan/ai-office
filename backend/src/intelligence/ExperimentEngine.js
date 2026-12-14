/**
 * ExperimentEngine — Tests alternative approaches when confidence is low.
 *
 * When the system hasn't converged on an optimal approach for a problem
 * (e.g., "auth strategy", "ORM vs raw SQL"), it can run A/B experiments:
 *   - Approach A: standard / current default
 *   - Approach B: alternative candidate
 *   - Track build scores for each approach variant
 *   - After MIN_TRIALS on both, promote the winner as default
 *
 * This prevents the system from getting stuck in sub-optimal local maxima.
 *
 * Storage: ~/.ai-office/intelligence/experiments.json
 */

import fs     from 'fs/promises'
import path   from 'path'
import os     from 'os'
import crypto from 'crypto'

const DATA_DIR         = path.join(os.homedir(), '.ai-office', 'intelligence')
const EXPERIMENTS_FILE = path.join(DATA_DIR, 'experiments.json')

const MIN_TRIALS_TO_CONCLUDE  = 3     // need ≥3 trials on both variants
const SIGNIFICANT_DIFF        = 0.80  // avg score difference to declare winner

export class ExperimentEngine {
  constructor() {
    this.experiments = new Map()   // key → Experiment
    this.loaded      = false
  }

  // ── Persistence ──────────────────────────────────────────────────────────

  async load() {
    if (this.loaded) return
    try {
      await fs.mkdir(DATA_DIR, { recursive: true })
      const raw  = await fs.readFile(EXPERIMENTS_FILE, 'utf8')
      const data = JSON.parse(raw)
      for (const [k, v] of Object.entries(data || {})) {
        this.experiments.set(k, v)
      }
    } catch { /* start fresh */ }
    this.loaded = true
  }

  async save() {
    await fs.mkdir(DATA_DIR, { recursive: true })
    const obj = Object.fromEntries(this.experiments)
    await fs.writeFile(EXPERIMENTS_FILE, JSON.stringify(obj, null, 2), 'utf8')
  }

  // ── Core API ─────────────────────────────────────────────────────────────

  /**
   * Propose a new A/B experiment.
   * No-op if an experiment for this topic already exists.
   *
   * @param {string}   topic      — what is being tested (e.g. "auth_strategy")
   * @param {string}   approachA  — standard approach description
   * @param {string}   approachB  — alternative approach description
   * @param {string[]} contexts   — when to apply (e.g. ['saas', 'api'])
   */
  propose({ topic, approachA, approachB, contexts = [] }) {
    const key = `exp_${this._hash(topic)}`
    if (this.experiments.has(key)) return this.experiments.get(key)

    const experiment = {
      key,
      topic,
      status:   'active',   // 'active' | 'concluded'
      contexts,
      variants: {
        A: { approach: approachA, trials: 0, totalScore: 0, avgScore: 0 },
        B: { approach: approachB, trials: 0, totalScore: 0, avgScore: 0 },
      },
      winner:      null,
      createdAt:   new Date().toISOString(),
      concludedAt: null,
    }

    this.experiments.set(key, experiment)
    return experiment
  }

  /**
   * Get the current recommended approach for a topic.
   *   - concluded → returns the winner
   *   - active    → returns the variant with fewer trials (ensures balance)
   */
  getApproach(topic) {
    const key = `exp_${this._hash(topic)}`
    const exp = this.experiments.get(key)
    if (!exp) return null

    if (exp.status === 'concluded') {
      return {
        approach:  exp.variants[exp.winner].approach,
        variant:   exp.winner,
        concluded: true,
      }
    }

    // Balance: return variant with fewer trials
    const useVariant = exp.variants.A.trials <= exp.variants.B.trials ? 'A' : 'B'
    return {
      approach:  exp.variants[useVariant].approach,
      variant:   useVariant,
      concluded: false,
    }
  }

  /**
   * Record the outcome of an experiment trial.
   * Automatically concludes the experiment when enough data is collected.
   *
   * @param {string} topic    — experiment topic
   * @param {string} variant  — 'A' or 'B'
   * @param {number} score    — build quality score (0–10)
   */
  recordOutcome(topic, variant, score) {
    const key = `exp_${this._hash(topic)}`
    const exp = this.experiments.get(key)
    if (!exp || exp.status === 'concluded') return null

    const v = exp.variants[variant]
    if (!v) return null

    v.trials++
    v.totalScore += score
    v.avgScore    = +(v.totalScore / v.trials).toFixed(2)

    // Try to conclude if both variants have enough data
    const { A, B } = exp.variants
    if (A.trials >= MIN_TRIALS_TO_CONCLUDE && B.trials >= MIN_TRIALS_TO_CONCLUDE) {
      const diff = Math.abs(A.avgScore - B.avgScore)
      if (diff >= SIGNIFICANT_DIFF) {
        exp.status      = 'concluded'
        exp.winner      = A.avgScore >= B.avgScore ? 'A' : 'B'
        exp.concludedAt = new Date().toISOString()
        console.log(
          `[ExperimentEngine] "${exp.topic}" concluded → ` +
          `${exp.winner} wins (${exp.variants[exp.winner].avgScore.toFixed(1)} vs ` +
          `${exp.variants[exp.winner === 'A' ? 'B' : 'A'].avgScore.toFixed(1)})`
        )
      }
    }

    return exp
  }

  getActive()    { return [...this.experiments.values()].filter(e => e.status === 'active') }
  getConcluded() {
    return [...this.experiments.values()]
      .filter(e => e.status === 'concluded')
      .map(e => ({
        topic:       e.topic,
        winner:      e.variants[e.winner].approach,
        winnerLabel: e.winner,
        margin:      Math.abs(e.variants.A.avgScore - e.variants.B.avgScore).toFixed(2),
        concludedAt: e.concludedAt,
      }))
  }

  getStats() {
    const all = [...this.experiments.values()]
    return {
      total:     all.length,
      active:    all.filter(e => e.status === 'active').length,
      concluded: all.filter(e => e.status === 'concluded').length,
      winners:   this.getConcluded().slice(0, 5),
    }
  }

  // ── Internals ─────────────────────────────────────────────────────────────

  _hash(str) {
    return crypto.createHash('md5').update(String(str)).digest('hex').slice(0, 8)
  }
}
