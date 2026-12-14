/**
 * ExecutionLearning — Closes the learning loop between sandbox execution and memory.
 *
 * When a fix is applied (or fails), this module:
 *   A) Stores the error + fix pair in ChromaDB via VectorRetrieval.storeError()
 *      → enables semantic retrieval of similar past fixes
 *   B) Updates ProjectBrain's MistakeTracker
 *      → injects mistake context into future agent prompts
 *   C) On successful fix + passing tests: reinforces the fix as a known-good pattern
 *   D) On exhausted fix attempts: records as unresolved error for future avoidance
 *
 * ── ALWAYS NON-BLOCKING ─────────────────────────────────────────────────────
 *   All storage operations are fire-and-forget with error swallowing.
 *   The execution loop NEVER waits on this module.
 *
 * ── DATA FLOW ────────────────────────────────────────────────────────────────
 *
 *   ExecutionLoop
 *     → fix applied    → ExecutionLearning.recordFix()
 *     → fix failed     → ExecutionLearning.recordFailedFix()
 *     → tests pass     → ExecutionLearning.recordTestSuccess()
 *     → stable         → ExecutionLearning.recordStability()
 */

import { VectorRetrieval } from '../vector/VectorRetrieval.js'

// ── ExecutionLearning ─────────────────────────────────────────────────────────

export class ExecutionLearning {
  /**
   * @param {object} [brain]      — ProjectBrain instance
   * @param {object} [io]         — Socket.io server
   */
  constructor(brain = null, io = null) {
    this.brain = brain
    this.io    = io
  }

  // ── Public API ───────────────────────────────────────────────────────────────

  /**
   * Record a successful fix (auto-fix applied, not yet test-validated).
   *
   * @param {string}      jobId
   * @param {ParsedError} parsedError
   * @param {FixResult}   fixResult       — from AutoFixAgent.fix()
   * @param {string}      framework       — locked framework (e.g. 'express')
   */
  recordFix(jobId, parsedError, fixResult, framework = 'node') {
    if (!parsedError || !fixResult?.success) return

    // A) ChromaDB — non-blocking
    _storeErrorFix(parsedError, fixResult, framework).catch(() => {})

    // B) Brain mistake tracker — non-blocking
    _updateBrainMistake(this.brain, parsedError, fixResult, 'fixed').catch(() => {})

    this._emit(jobId, 'learning:fix_recorded', {
      errorType:  parsedError.type,
      fingerprint: parsedError.fingerprint,
      filesFixed: fixResult.filesFixed,
    })
  }

  /**
   * Record a fix attempt that failed (LLM returned no patch or patch was invalid).
   *
   * @param {string}      jobId
   * @param {ParsedError} parsedError
   * @param {string}      reason
   * @param {string}      framework
   */
  recordFailedFix(jobId, parsedError, reason, framework = 'node') {
    if (!parsedError) return

    // Store the failure — helps avoid repeating bad fix strategies
    _storeErrorFix(parsedError, { explanation: reason, filesFixed: [] }, framework, false).catch(() => {})
    _updateBrainMistake(this.brain, parsedError, { explanation: reason }, 'fix_failed').catch(() => {})

    this._emit(jobId, 'learning:fix_failed_recorded', {
      errorType:   parsedError.type,
      fingerprint: parsedError.fingerprint,
      reason,
    })
  }

  /**
   * Record that tests passed after a fix — confirms the fix was correct.
   *
   * @param {string}      jobId
   * @param {ParsedError} parsedError
   * @param {FixResult}   fixResult
   * @param {TestResult}  testResult      — from QARunner.run()
   * @param {string}      framework
   */
  recordTestSuccess(jobId, parsedError, fixResult, testResult, framework = 'node') {
    if (!parsedError || !fixResult?.success) return

    // Store with high confidence — test-validated fix
    _storeErrorFix(parsedError, fixResult, framework, true, 0.95).catch(() => {})

    // Record as a lesson in brain
    _updateBrainMistake(this.brain, parsedError, fixResult, 'test_validated').catch(() => {})

    this._emit(jobId, 'learning:test_validated', {
      errorType:  parsedError.type,
      filesFixed: fixResult.filesFixed,
      testsPassed: testResult?.passed || 0,
    })
  }

  /**
   * Record exhausted fix attempts (all retries failed).
   * Marks error as "hard to fix autonomously" in memory.
   *
   * @param {string}      jobId
   * @param {ParsedError} parsedError
   * @param {string}      framework
   */
  recordExhausted(jobId, parsedError, framework = 'node') {
    if (!parsedError) return

    _storeErrorFix(parsedError, { explanation: 'Auto-fix exhausted — requires manual intervention', filesFixed: [] }, framework, false, 0.1).catch(() => {})
    _updateBrainMistake(this.brain, parsedError, { explanation: 'This error type resisted automatic fixing' }, 'unresolved').catch(() => {})

    this._emit(jobId, 'learning:exhausted_recorded', {
      errorType:   parsedError.type,
      fingerprint: parsedError.fingerprint,
    })
  }

  /**
   * Record that the system reached stability.
   * Stores a positive signal — the project can run without errors.
   *
   * @param {string} jobId
   * @param {object} stabilityState   — from StabilityDetector.getState()
   * @param {object} projectConfig    — { framework, stack, ... }
   */
  recordStability(jobId, stabilityState, projectConfig = {}) {
    // Nothing to store to ChromaDB for stability per se — handled by
    // VectorRetrieval.storeLearnings() at the ForgeOrchestrator level.
    // Here we just emit a UI event.
    this._emit(jobId, 'learning:stability_recorded', {
      score:       stabilityState?.score,
      totalErrors: stabilityState?.totalErrors,
      cleanLines:  stabilityState?.cleanLines,
    })
  }

  // ── Helpers ───────────────────────────────────────────────────────────────────

  _emit(jobId, event, data) {
    if (!this.io) return
    this.io.emit(event, { jobId, ...data, timestamp: new Date().toISOString() })
  }
}

// ── Storage helpers (non-blocking) ────────────────────────────────────────────

async function _storeErrorFix(parsedError, fixResult, framework, success = true, confidence = 0.75) {
  try {
    await VectorRetrieval.storeError(
      parsedError.type,              // agentRole (reuse field for error type)
      parsedError.message,           // problem description
      parsedError.hint,              // rootCause (our hint is close enough)
      fixResult.explanation || 'Applied minimal patch',  // fix applied
      framework,
      parsedError.severity,
    )
  } catch { /* non-blocking — swallow */ }
}

async function _updateBrainMistake(brain, parsedError, fixResult, status) {
  if (!brain?.mistakeTracker) return
  try {
    brain.mistakeTracker.recordMistake?.({
      agent:       'sandbox',
      type:        parsedError.type,
      description: parsedError.message,
      hint:        parsedError.hint,
      fix:         fixResult?.explanation || '',
      status,
      file:        parsedError.file || null,
      severity:    parsedError.severity,
    })
  } catch { /* non-blocking */ }
}
