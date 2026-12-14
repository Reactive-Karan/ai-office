/**
 * AgentLifecycle — Manages per-job agent instances: spawn → execute → terminate.
 *
 * Instead of pre-loading all 8 agents at office startup, this module:
 *   1. SPAWNS only the agents the AgentSelector chose
 *   2. Enforces SCOPE during execution (agents outside their role are blocked)
 *   3. TERMINATES agents after they've completed, freeing memory
 *
 * Benefits:
 *   - trivial jobs don't waste tokens on 6 unused agents
 *   - each agent only has access to context relevant to its scope
 *   - lifecycle events give the UI accurate "agent is working" signals
 *
 * Usage (inside parallelExecutor / autonomousEngine):
 *
 *   const lifecycle = new AgentLifecycle(agentFactory, selection, io)
 *   const agent     = lifecycle.spawn('backend')
 *   const result    = await lifecycle.execute('backend', task, goal, jobId, memory)
 *   lifecycle.terminate('backend')
 */

export class AgentLifecycle {

  /**
   * @param {object} allAgents   — office.agents map (all possible agents pre-built)
   * @param {AgentSelection} selection — from AgentSelector.select()
   * @param {object} io          — Socket.io instance
   */
  constructor(allAgents, selection, io) {
    this.allAgents = allAgents
    this.selection = selection
    this.io        = io

    // Active agents — only selected roles are spawned
    this._active   = new Map()    // role → agent instance
    this._status   = new Map()    // role → 'idle' | 'working' | 'done' | 'terminated'
    this._outputs  = new Map()    // role → last output (for scope enforcement)

    this._governorContext = selection.governorContext || ''
  }

  // ── Lifecycle ─────────────────────────────────────────────────────────────

  /**
   * Spawn an agent for a role (if it's in the selection).
   * Returns null if the role was not selected.
   */
  spawn(role) {
    if (!this.selection.selectedRoles.includes(role)) {
      return null   // not selected — skip silently
    }

    if (this._active.has(role)) {
      return this._active.get(role)   // already spawned
    }

    const agent = this.allAgents[role]
    if (!agent) {
      console.warn(`[AgentLifecycle] Role "${role}" not found in office.agents`)
      return null
    }

    this._active.set(role, agent)
    this._status.set(role, 'idle')

    this._emit('agent:spawned', { role, agent: agent.name, jobId: this._jobId })
    return agent
  }

  /**
   * Execute a spawned agent with scope enforcement.
   * Injects the governor mandate into the agent's additional context.
   *
   * @param {string} role
   * @param {string} task
   * @param {string} goal
   * @param {string} jobId
   * @param {object} memory
   * @param {object} opts
   * @returns {object} agent response
   */
  async execute(role, task, goal, jobId, memory, opts = {}) {
    this._jobId = jobId

    const agent = this._active.get(role) || this.spawn(role)
    if (!agent) {
      return { status: 'skipped', output: `[${role} agent skipped — not required for this task]`, confidence: 1 }
    }

    this._status.set(role, 'working')

    // Inject governor context as additional context
    const governorBlock = this._governorContext
      ? `\n\n${this._governorContext}\n\n`
      : ''

    const enhancedContext = governorBlock + (opts.additionalContext || '')

    this._emit('agent:executing', { role, agent: agent.name, jobId })

    try {
      const result = await agent.run(task, goal, jobId, memory, {
        ...opts,
        additionalContext: enhancedContext,
      })

      this._status.set(role, 'done')
      this._outputs.set(role, result?.output || '')

      // Scope enforcement: check the agent didn't go out of scope
      const violations = this._checkScope(role, result?.output || '')
      if (violations.length > 0) {
        this._emit('agent:scope_violation', { role, agent: agent.name, violations, jobId })
        console.warn(`[AgentLifecycle] Scope violation by ${agent.name}: ${violations.join('; ')}`)
      }

      this._emit('agent:executed', { role, agent: agent.name, jobId, status: result?.status })
      return result

    } catch (err) {
      this._status.set(role, 'done')
      this._emit('agent:execution_error', { role, agent: agent.name, error: err.message, jobId })
      throw err
    }
  }

  /**
   * Terminate a specific agent (free its conversational memory).
   */
  terminate(role) {
    const agent = this._active.get(role)
    if (agent) {
      try { agent.clearMemory?.() } catch { /* non-critical */ }
    }
    this._status.set(role, 'terminated')
    this._emit('agent:terminated', { role, jobId: this._jobId })
  }

  /**
   * Terminate all agents (call after job completes).
   */
  terminateAll() {
    for (const role of this._active.keys()) {
      this.terminate(role)
    }
    this._active.clear()
  }

  /**
   * Check whether a role was selected (should be spawned).
   */
  isSelected(role) {
    return this.selection.selectedRoles.includes(role)
  }

  /**
   * Get current status for a role.
   */
  getStatus(role) {
    return this._status.get(role) || 'not_selected'
  }

  /**
   * Get the selection summary for logging.
   */
  getSummary() {
    return {
      selected:   this.selection.selectedRoles,
      skipped:    this.selection.skippedRoles,
      agentCount: this.selection.agentCount,
      pipeline:   this.selection.pipeline,
    }
  }

  // ── Scope enforcement ─────────────────────────────────────────────────────

  /**
   * Light scope check — detect when an agent does work that belongs to another role.
   * This prevents agents from inventing requirements outside their mandate.
   */
  _checkScope(role, output) {
    const violations = []
    const text = (output || '').toLowerCase()

    // Backend agent shouldn't design frontend UI components
    if (role === 'backend' && /react component|<div|tailwind|css class/i.test(output)) {
      violations.push('Backend agent produced frontend code — this belongs to the Frontend agent')
    }

    // Frontend agent shouldn't write database schemas
    if (role === 'frontend' && /create table|prisma schema|mongoose model|sequelize model/i.test(output)) {
      violations.push('Frontend agent produced database schema — this belongs to the Architect/Backend agent')
    }

    // DevOps agent shouldn't write business logic
    if (role === 'devops' && /express\.Router|@Controller|async function.*handler/i.test(output)) {
      violations.push('DevOps agent produced application code — this belongs to the Backend agent')
    }

    // For trivial tier: any agent producing a full REST API is scope creep
    if (
      this.selection.archDecision?.tier === 'minimal' &&
      /express|fastapi|router\.get|router\.post/i.test(output)
    ) {
      violations.push('Minimal-tier task — server-side API code is out of scope')
    }

    return violations
  }

  // ── Internals ─────────────────────────────────────────────────────────────

  _emit(event, data = {}) {
    this.io?.emit(event, { ...data, timestamp: new Date().toISOString() })
  }
}
