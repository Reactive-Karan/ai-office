/**
 * CheckpointManager — Crash-resilient job state persistence.
 *
 * Saves a lightweight snapshot of job state after:
 *   - Every completed task (agent output stored)
 *   - Every completed stage
 *   - Every completed iteration
 *
 * On crash/restart, the orchestrator can load the checkpoint and
 * skip tasks that already completed — avoiding expensive re-runs.
 *
 * Storage: ~/.ai-office/checkpoints/{jobId}.json
 *
 * Checkpoint shape:
 *   {
 *     jobId, goal, createdAt, updatedAt,
 *     iteration,
 *     completedTasks: Set<taskId> (serialized as array),
 *     completedStages: number[],
 *     taskOutputs: { taskId: { output, timestamp } },
 *     memorySnapshot: { key: value }  — lightweight memory copy
 *   }
 *
 * Usage:
 *   const cp = new CheckpointManager(jobId, goal)
 *   await cp.load()                          // restore existing checkpoint (if any)
 *   cp.markTaskComplete(taskId, output)      // after each agent finishes
 *   cp.markStageComplete(stageIdx)           // after each parallel stage
 *   cp.markIteration(n)                      // after each iteration
 *   await cp.flush()                         // write to disk (debounced)
 *   const skip = cp.shouldSkip(taskId)       // true if task already ran
 *   await cp.clear()                         // delete checkpoint file on success
 */

import fs   from 'fs/promises'
import path from 'path'
import os   from 'os'

const CHECKPOINT_DIR = path.join(os.homedir(), '.ai-office', 'checkpoints')
const FLUSH_DEBOUNCE = 400   // ms — avoid hammering disk on rapid task completions

export class CheckpointManager {
  /**
   * @param {string} jobId
   * @param {string} goal
   */
  constructor(jobId, goal = '') {
    this.jobId = jobId
    this.goal  = goal
    this.file  = path.join(CHECKPOINT_DIR, `${jobId}.json`)

    // In-memory state
    this._state = {
      jobId,
      goal,
      createdAt:       new Date().toISOString(),
      updatedAt:       new Date().toISOString(),
      iteration:       0,
      completedTasks:  [],     // array for JSON serialization
      completedStages: [],
      taskOutputs:     {},
      memorySnapshot:  {},
    }

    this._completedSet = new Set()   // fast O(1) lookup
    this._dirty        = false
    this._flushTimer   = null
    this._loaded       = false
  }

  // ── Lifecycle ──────────────────────────────────────────────────────────────

  /**
   * Load existing checkpoint from disk (if any).
   * Call once at the start of a job before running any tasks.
   *
   * @returns {boolean} true if a checkpoint was found and loaded
   */
  async load() {
    try {
      await fs.mkdir(CHECKPOINT_DIR, { recursive: true })
      const raw = await fs.readFile(this.file, 'utf8')
      const saved = JSON.parse(raw)

      // Restore state
      this._state = {
        ...this._state,    // defaults
        ...saved,          // saved values
        jobId: this.jobId, // always authoritative
      }

      // Rebuild the fast-lookup set
      this._completedSet = new Set(this._state.completedTasks || [])
      this._loaded = true

      console.log(
        `[Checkpoint] Restored ${this._completedSet.size} completed tasks ` +
        `for job ${this.jobId.slice(0, 8)} (iteration ${this._state.iteration})`
      )
      return true
    } catch {
      // No checkpoint exists — fresh start
      this._loaded = true
      return false
    }
  }

  // ── State updates ─────────────────────────────────────────────────────────

  /**
   * Record that a task completed successfully.
   * Stores a lightweight output snapshot (first 2000 chars).
   *
   * @param {string} taskId     — task node id from TaskGraph
   * @param {object|string} output — agent response
   */
  markTaskComplete(taskId, output = null) {
    if (this._completedSet.has(taskId)) return   // idempotent

    this._completedSet.add(taskId)
    this._state.completedTasks = [...this._completedSet]
    this._state.updatedAt = new Date().toISOString()

    if (output) {
      const text = typeof output === 'string' ? output : (output.output || JSON.stringify(output))
      this._state.taskOutputs[taskId] = {
        snippet:   text.slice(0, 2000),
        timestamp: new Date().toISOString(),
      }
    }

    this._dirty = true
    this._scheduleFlush()
  }

  /**
   * Record that a parallel stage completed.
   * @param {number} stageIndex
   */
  markStageComplete(stageIndex) {
    if (!this._state.completedStages.includes(stageIndex)) {
      this._state.completedStages.push(stageIndex)
      this._state.updatedAt = new Date().toISOString()
      this._dirty = true
      this._scheduleFlush()
    }
  }

  /**
   * Update the current iteration counter.
   * @param {number} n
   */
  markIteration(n) {
    this._state.iteration = n
    this._state.updatedAt = new Date().toISOString()
    this._dirty = true
    this._scheduleFlush()
  }

  /**
   * Snapshot key memory entries for recovery context.
   * Call with the memory keys you want to persist.
   *
   * @param {object} memoryEngine  — MemoryEngine instance
   * @param {string[]} keys        — keys to snapshot
   */
  snapshotMemory(memoryEngine, keys = []) {
    for (const key of keys) {
      const val = memoryEngine.get(key)
      if (val) {
        // Truncate large values to avoid huge checkpoint files
        this._state.memorySnapshot[key] =
          typeof val === 'string' ? val.slice(0, 3000) : JSON.stringify(val).slice(0, 3000)
      }
    }
    this._dirty = true
    // Don't schedule flush here — caller will flush when appropriate
  }

  // ── Query ─────────────────────────────────────────────────────────────────

  /**
   * Returns true if this task already ran in a previous session.
   * The orchestrator should skip it if true.
   *
   * @param {string} taskId
   * @returns {boolean}
   */
  shouldSkip(taskId) {
    return this._completedSet.has(taskId)
  }

  /**
   * Returns true if the given stage index already completed.
   * @param {number} stageIndex
   * @returns {boolean}
   */
  stageCompleted(stageIndex) {
    return this._state.completedStages.includes(stageIndex)
  }

  /**
   * Get the stored output snippet for a completed task.
   * @param {string} taskId
   * @returns {string|null}
   */
  getTaskOutput(taskId) {
    return this._state.taskOutputs[taskId]?.snippet || null
  }

  /**
   * Return current iteration number from checkpoint.
   */
  get iteration() {
    return this._state.iteration
  }

  /**
   * Return how many tasks have been checkpointed.
   */
  get completedCount() {
    return this._completedSet.size
  }

  /**
   * True if any tasks have been checkpointed (job is resumable).
   */
  get isResumable() {
    return this._completedSet.size > 0
  }

  // ── Persistence ───────────────────────────────────────────────────────────

  /**
   * Write checkpoint to disk immediately.
   * Prefer _scheduleFlush() for routine saves.
   */
  async flush() {
    if (!this._dirty) return

    try {
      await fs.mkdir(CHECKPOINT_DIR, { recursive: true })
      await fs.writeFile(this.file, JSON.stringify(this._state, null, 2), 'utf8')
      this._dirty = false
    } catch (err) {
      console.warn(`[Checkpoint] Failed to write ${this.jobId.slice(0, 8)}: ${err.message}`)
    }
  }

  /**
   * Delete the checkpoint file on successful job completion.
   * Keeps the checkpoints directory clean.
   */
  async clear() {
    if (this._flushTimer) {
      clearTimeout(this._flushTimer)
      this._flushTimer = null
    }
    try {
      await fs.unlink(this.file)
    } catch {
      // File may not exist — ignore
    }
  }

  // ── Diagnostics ───────────────────────────────────────────────────────────

  /**
   * Summary string for logging.
   */
  toString() {
    return (
      `Checkpoint[${this.jobId.slice(0, 8)}] ` +
      `tasks:${this._completedSet.size} stages:${this._state.completedStages.length} ` +
      `iter:${this._state.iteration}`
    )
  }

  // ── Internal ──────────────────────────────────────────────────────────────

  _scheduleFlush() {
    if (this._flushTimer) return   // already scheduled
    this._flushTimer = setTimeout(async () => {
      this._flushTimer = null
      await this.flush()
    }, FLUSH_DEBOUNCE)
  }

  // ── Static helpers ────────────────────────────────────────────────────────

  /**
   * List all checkpoint files currently on disk.
   * Useful for admin / recovery tooling.
   *
   * @returns {Promise<string[]>}  — array of jobId strings
   */
  static async listSaved() {
    try {
      const files = await fs.readdir(CHECKPOINT_DIR)
      return files
        .filter(f => f.endsWith('.json'))
        .map(f => f.replace('.json', ''))
    } catch {
      return []
    }
  }

  /**
   * Purge checkpoint files older than `maxAgeMs` milliseconds.
   * Run periodically (e.g. on server start) to avoid disk accumulation.
   *
   * @param {number} maxAgeMs  — default 24 hours
   */
  static async purgeOld(maxAgeMs = 24 * 60 * 60 * 1000) {
    try {
      const files = await fs.readdir(CHECKPOINT_DIR)
      const now   = Date.now()
      let purged  = 0

      for (const file of files) {
        if (!file.endsWith('.json')) continue
        const fp   = path.join(CHECKPOINT_DIR, file)
        const stat = await fs.stat(fp)
        if (now - stat.mtimeMs > maxAgeMs) {
          await fs.unlink(fp)
          purged++
        }
      }

      if (purged > 0) {
        console.log(`[Checkpoint] Purged ${purged} stale checkpoint(s)`)
      }
    } catch {
      // Directory may not exist yet — ignore
    }
  }
}
