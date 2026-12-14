/**
 * StabilityDetector — Monitors process health and signals when a project is stable.
 *
 * A process is declared "stable" when ALL of the following are true:
 *   1. No errors have occurred for STABLE_WINDOW_MS (default 12 000 ms)
 *   2. At least MIN_CLEAN_LINES log lines received since last error
 *   3. The process is still running (not exited)
 *
 * Tracks per-jobId state independently so multiple jobs can run concurrently.
 *
 * ── STABILITY SCORE (0–1) ────────────────────────────────────────────────────
 *
 *   Based on:
 *     - Time since last error  (40%)
 *     - Clean log line streak  (30%)
 *     - Total error count      (30%, inverse)
 *
 *   Score >= STABLE_THRESHOLD (0.85) → considered stable
 *
 * ── EVENTS EMITTED ──────────────────────────────────────────────────────────
 *
 *   execution:stable   — process has been error-free long enough
 *   execution:unstable — error detected, reset stability clock
 */

const STABLE_WINDOW_MS  = parseInt(process.env.FORGE_STABLE_WINDOW_MS  || '12000', 10)
const MIN_CLEAN_LINES   = parseInt(process.env.FORGE_MIN_CLEAN_LINES   || '5',     10)
const STABLE_THRESHOLD  = parseFloat(process.env.FORGE_STABLE_THRESHOLD || '0.85')
const CHECK_INTERVAL_MS = 2000   // poll every 2 s

export class StabilityDetector {
  /**
   * @param {object} [io]  — Socket.io server (optional, for event emission)
   */
  constructor(io = null) {
    this.io    = io
    this._jobs = new Map()   // jobId → JobState
  }

  // ── Public API ───────────────────────────────────────────────────────────────

  /**
   * Start monitoring a job.
   * Idempotent — calling again resets the state for that job.
   *
   * @param {string} jobId
   */
  startMonitoring(jobId) {
    this._stopMonitoring(jobId)

    const state = {
      jobId,
      startedAt:       Date.now(),
      lastErrorAt:     null,
      lastLogAt:       Date.now(),
      cleanLineCount:  0,
      totalErrorCount: 0,
      isRunning:       true,
      isStable:        false,
      stabilisedAt:    null,
      intervalId:      null,
    }

    state.intervalId = setInterval(() => this._check(jobId), CHECK_INTERVAL_MS)
    this._jobs.set(jobId, state)
  }

  /**
   * Record an error event for a job (resets stability clock).
   *
   * @param {string} jobId
   */
  recordError(jobId) {
    const s = this._jobs.get(jobId)
    if (!s) return

    s.lastErrorAt     = Date.now()
    s.cleanLineCount  = 0
    s.totalErrorCount++
    s.isStable        = false
    s.stabilisedAt    = null

    this._emit(jobId, 'execution:unstable', {
      errorCount: s.totalErrorCount,
      message:    'Error detected — stability clock reset',
    })
  }

  /**
   * Record a clean log line (stdout without errors).
   *
   * @param {string} jobId
   */
  recordCleanLine(jobId) {
    const s = this._jobs.get(jobId)
    if (!s) return

    s.cleanLineCount++
    s.lastLogAt = Date.now()
  }

  /**
   * Record process exit.
   *
   * @param {string} jobId
   * @param {number|null} exitCode
   */
  recordExit(jobId, exitCode) {
    const s = this._jobs.get(jobId)
    if (!s) return

    s.isRunning = false
    if (exitCode !== 0) {
      s.lastErrorAt    = Date.now()
      s.totalErrorCount++
      s.isStable       = false
      s.stabilisedAt   = null
    }
  }

  /**
   * Synchronously check if a job is currently stable.
   *
   * @param {string} jobId
   * @returns {boolean}
   */
  isStable(jobId) {
    return this._jobs.get(jobId)?.isStable || false
  }

  /**
   * Get the current stability score for a job (0–1).
   *
   * @param {string} jobId
   * @returns {number}
   */
  getScore(jobId) {
    const s = this._jobs.get(jobId)
    if (!s) return 0
    return _computeScore(s)
  }

  /**
   * Get a summary of a job's stability state.
   *
   * @param {string} jobId
   * @returns {StabilityState|null}
   */
  getState(jobId) {
    const s = this._jobs.get(jobId)
    if (!s) return null
    return {
      isStable:        s.isStable,
      isRunning:       s.isRunning,
      score:           _computeScore(s),
      totalErrors:     s.totalErrorCount,
      cleanLines:      s.cleanLineCount,
      lastErrorAt:     s.lastErrorAt,
      stabilisedAt:    s.stabilisedAt,
      msSinceError:    s.lastErrorAt ? Date.now() - s.lastErrorAt : null,
    }
  }

  /**
   * Stop monitoring and clean up resources for a job.
   *
   * @param {string} jobId
   */
  stopMonitoring(jobId) {
    this._stopMonitoring(jobId)
  }

  // ── Internal ─────────────────────────────────────────────────────────────────

  _check(jobId) {
    const s = this._jobs.get(jobId)
    if (!s) return
    if (!s.isRunning) { this._stopMonitoring(jobId); return }

    const score = _computeScore(s)

    if (score >= STABLE_THRESHOLD && !s.isStable) {
      s.isStable     = true
      s.stabilisedAt = Date.now()

      this._emit(jobId, 'execution:stable', {
        score:          parseFloat(score.toFixed(3)),
        totalErrors:    s.totalErrorCount,
        cleanLines:     s.cleanLineCount,
        msSinceError:   s.lastErrorAt ? Date.now() - s.lastErrorAt : null,
        message:        'Process is stable — no errors detected',
      })
    }
  }

  _stopMonitoring(jobId) {
    const s = this._jobs.get(jobId)
    if (s?.intervalId) clearInterval(s.intervalId)
    this._jobs.delete(jobId)
  }

  _emit(jobId, event, data) {
    if (!this.io) return
    this.io.emit(event, { jobId, ...data, timestamp: new Date().toISOString() })
  }
}

// ── Score computation ─────────────────────────────────────────────────────────

function _computeScore(s) {
  if (!s.isRunning) return 0

  // 1. Time component (40%) — how long since last error
  let timeScore = 0
  if (s.lastErrorAt === null) {
    // No errors ever — full time score from the start
    const elapsed = Date.now() - s.startedAt
    timeScore = Math.min(1, elapsed / STABLE_WINDOW_MS)
  } else {
    const msSince = Date.now() - s.lastErrorAt
    timeScore = Math.min(1, msSince / STABLE_WINDOW_MS)
  }

  // 2. Clean lines component (30%) — streak of good log lines
  const lineScore = Math.min(1, s.cleanLineCount / MIN_CLEAN_LINES)

  // 3. Error rate component (30%, inverse) — fewer total errors = higher score
  const errorScore = s.totalErrorCount === 0
    ? 1
    : Math.max(0, 1 - (s.totalErrorCount * 0.25))   // each error costs 25%

  return (timeScore * 0.40) + (lineScore * 0.30) + (errorScore * 0.30)
}
