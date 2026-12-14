/**
 * ClarificationBridge — bidirectional pause mechanism for PM clarification.
 *
 * When PM needs to ask the user questions before building a plan, execution
 * must PAUSE and wait for user input over Socket.io.
 *
 * Architecture:
 *   1. PM calls waitForUserInput(jobId, questions) → emits pm:clarification_needed
 *   2. Frontend shows dialog, user fills in answers
 *   3. Frontend emits pm:clarification_response { jobId, answers }
 *   4. server.js calls bridge.resolve(jobId, answers)
 *   5. The awaiting Promise resolves → PM continues with enriched context
 *
 * Timeout: 5 minutes. After that, PM proceeds with empty answers.
 */
import { EventEmitter } from 'events'

class ClarificationBridge extends EventEmitter {
  constructor() {
    super()
    this.setMaxListeners(100)  // allow many concurrent jobs
    this.pending = new Map()   // jobId → { resolve, reject, timer }
  }

  /**
   * Pause execution and wait for user to answer PM's questions.
   *
   * @param {string} jobId       - correlates socket event to this job
   * @param {string[]} questions - array of questions for the user
   * @param {object} io          - Socket.io server instance (to emit the event)
   * @param {number} timeoutMs   - max wait time (default 5 min)
   * @returns {Promise<object>}  - { answers: {question: answer} } or null on timeout
   */
  async waitForUserInput(jobId, questions, io, timeoutMs = 5 * 60 * 1000) {
    return new Promise((resolve) => {
      // Emit questions to all connected clients
      io.emit('pm:clarification_needed', {
        jobId,
        questions,
        timeoutSeconds: Math.floor(timeoutMs / 1000),
        timestamp: new Date().toISOString()
      })

      // Auto-resolve after timeout — don't block execution forever
      const timer = setTimeout(() => {
        if (this.pending.has(jobId)) {
          console.log(`[ClarificationBridge] Timeout for job ${jobId.slice(0, 8)} — proceeding without answers`)
          this.pending.delete(jobId)
          resolve(null)  // null = user didn't respond
        }
      }, timeoutMs)

      this.pending.set(jobId, { resolve, timer })
    })
  }

  /**
   * Called by server.js when frontend sends pm:clarification_response.
   *
   * @param {string} jobId   - identifies which job to unblock
   * @param {object} answers - key-value map of question → answer
   */
  resolve(jobId, answers) {
    const pending = this.pending.get(jobId)
    if (!pending) {
      console.warn(`[ClarificationBridge] No pending job for ${jobId} — response ignored`)
      return false
    }

    clearTimeout(pending.timer)
    this.pending.delete(jobId)
    pending.resolve(answers)

    console.log(`[ClarificationBridge] Job ${jobId.slice(0, 8)} unblocked with ${Object.keys(answers || {}).length} answers`)
    return true
  }

  /**
   * Check if a job is currently waiting for clarification.
   */
  isPending(jobId) {
    return this.pending.has(jobId)
  }

  /**
   * Cancel a pending clarification (e.g., job was cancelled).
   */
  cancel(jobId) {
    const pending = this.pending.get(jobId)
    if (pending) {
      clearTimeout(pending.timer)
      this.pending.delete(jobId)
      pending.resolve(null)
    }
  }
}

// Singleton — shared across the whole backend process
export const clarificationBridge = new ClarificationBridge()
