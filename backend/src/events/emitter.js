/**
 * EventEmitter — centralized event bus for the AI Office system.
 *
 * Wraps Socket.io and ensures every event carries:
 *  - a consistent timestamp
 *  - a jobId for client-side correlation
 *
 * Events flow: Backend → Socket.io → Frontend (real-time UI updates)
 */
export class OfficeEventEmitter {
  constructor(io) {
    this.io = io
  }

  // ─── Raw emit ──────────────────────────────────────────────────────────────

  emit(event, data = {}) {
    this.io.emit(event, {
      ...data,
      timestamp: new Date().toISOString()
    })
  }

  // ─── Agent lifecycle ───────────────────────────────────────────────────────

  agentStarted({ agent, role, emoji, office, step, jobId }) {
    this.emit('agent_started', { agent, role, emoji, office, step, jobId })
  }

  agentCompleted({ agent, role, emoji, step, jobId }) {
    this.emit('task_completed', { agent, role, emoji, step, jobId })
  }

  agentStatus({ agent, role, emoji, office, status, message, jobId }) {
    this.emit('agent:update', {
      agent, role, emoji, office,
      event: 'status',
      status,
      message,
      jobId
    })
  }

  // ─── Flow events ───────────────────────────────────────────────────────────

  handoff({ from, to, jobId }) {
    this.emit('handoff_created', { from, to, jobId })
  }

  taskFailed({ agent, reason, severity, jobId }) {
    this.emit('task_failed', { agent, reason, severity, jobId })
  }

  taskBlocked({ agent, reason, needs, jobId }) {
    this.emit('task_blocked', { agent, reason, needs, jobId })
  }

  /**
   * Fired when the orchestrator detects an agent has been visited too many times.
   * Indicates a feedback loop that couldn't resolve itself.
   */
  loopDetected({ agent, visitCount, jobId }) {
    this.emit('loop_detected', { agent, visitCount, jobId })
  }

  /**
   * CEO has reviewed and approved or rejected the plan.
   */
  ceoReflection({ decision, agent, jobId }) {
    this.emit('ceo_reflection', { decision, agent, jobId })
  }

  /**
   * QA sent work back to a developer for rework.
   */
  qaRejection({ reason, routedTo, attempt, jobId }) {
    this.emit('qa_rejection', { reason, routedTo, attempt, jobId })
  }

  // ─── Office lifecycle ─────────────────────────────────────────────────────

  officeStart({ office, jobId, task }) {
    this.emit('office:start', { office, jobId, task })
  }

  officeComplete({ office, jobId, result }) {
    this.emit('office:complete', { office, jobId, result })
  }

  // ─── Orchestrator ─────────────────────────────────────────────────────────

  orchestratorThinking({ jobId, task, message }) {
    this.emit('orchestrator:thinking', { jobId, task, message })
  }

  orchestratorRoute({ jobId, office, message }) {
    this.emit('orchestrator:route', { jobId, office, message })
  }

  orchestratorDone({ jobId, office, result }) {
    this.emit('orchestrator:done', { jobId, office, result })
  }

  orchestratorError({ jobId, error }) {
    this.emit('orchestrator:error', { jobId, error })
  }

  // ─── Memory events ────────────────────────────────────────────────────────

  memoryUpdated({ key, agent, type, jobId }) {
    this.emit('memory:updated', { key, agent, type, jobId })
  }
}
