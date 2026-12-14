/**
 * LifecycleHooks — Event-driven hooks that fire at task lifecycle points.
 *
 * Inspired by Ruflo's 17-hook system, distilled to 8 focused hooks.
 * Hooks connect the orchestrator to the brain and ForgeIntelligence
 * without coupling those systems to each other.
 *
 * Hook events:
 *   pre:task       — before an agent runs (inject context, validate runnable)
 *   post:task      — after agent completes (brain observe, intelligence update)
 *   pre:stage      — before a parallel stage starts (emit UI event)
 *   post:stage     — after all tasks in a stage complete
 *   pre:iteration  — before a build iteration (checkpoint state)
 *   post:iteration — after iteration score is known (decide: stop or continue)
 *   on:error       — when an agent throws (record mistake, emit alert)
 *   on:violation   — when a contract/brain violation is detected
 *
 * Each hook receives a context object and MAY return a modified version.
 * Hooks are synchronous by default; async hooks are awaited sequentially.
 *
 * Usage:
 *   const hooks = new LifecycleHooks(brain, forgeIntelligence, io)
 *   // In orchestrator:
 *   await hooks.fire('pre:task', { role, task, memory, jobId })
 *   const result = await agent.run(...)
 *   await hooks.fire('post:task', { role, response: result, jobId, iteration })
 */

import { VectorRetrieval } from '../vector/VectorRetrieval.js'

export class LifecycleHooks {
  /**
   * @param {object} brain             — ProjectBrain instance
   * @param {object} forgeIntelligence — ForgeIntelligence singleton
   * @param {object} io                — Socket.io instance
   */
  constructor(brain = null, forgeIntelligence = null, io = null) {
    this.brain   = brain
    this.forge   = forgeIntelligence
    this.io      = io

    // Custom hook registry: event → array of handler functions
    this._handlers = new Map()

    // Built-in handlers are wired automatically
    this._wireBultins()
  }

  // ── Public API ────────────────────────────────────────────────────────────

  /**
   * Register a custom hook handler.
   * Handlers receive (context) and optionally return a modified context.
   *
   * @param {string}   event    — one of the 8 hook events
   * @param {function} handler  — async (context) => context | void
   */
  on(event, handler) {
    if (!this._handlers.has(event)) this._handlers.set(event, [])
    this._handlers.get(event).push(handler)
    return this   // fluent
  }

  /**
   * Fire a hook event. Runs all registered handlers in order.
   * Returns the (possibly mutated) context.
   *
   * @param {string} event
   * @param {object} context
   * @returns {object} context
   */
  async fire(event, context = {}) {
    const handlers = this._handlers.get(event) || []
    let ctx = context

    for (const handler of handlers) {
      try {
        const result = await handler(ctx)
        if (result && typeof result === 'object') ctx = result
      } catch (err) {
        console.warn(`[LifecycleHooks] Hook "${event}" handler threw: ${err.message}`)
      }
    }

    return ctx
  }

  // ── Built-in hooks ────────────────────────────────────────────────────────

  _wireBultins() {
    // ── pre:task ─────────────────────────────────────────────────────────────
    this.on('pre:task', async (ctx) => {
      const { role, agentName, jobId, step } = ctx
      this._emit('agent_started', {
        agent:  agentName,
        role,
        emoji:  ctx.emoji,
        step:   step || role,
        jobId,
      })
      return ctx
    })

    // ── post:task ─────────────────────────────────────────────────────────────
    this.on('post:task', async (ctx) => {
      const { role, agentName, response, iteration, jobId } = ctx

      // Brain observation: extract decisions, arch, mistakes
      if (this.brain && response) {
        try {
          this.brain.processAgentOutput(agentName, role, response, iteration || 1)
        } catch (err) {
          console.warn(`[LifecycleHooks] post:task brain.processAgentOutput failed: ${err.message}`)
        }
      }

      // Emit completion event
      this._emit('task_completed', { agent: agentName, step: role, jobId })
      return ctx
    })

    // ── pre:stage ─────────────────────────────────────────────────────────────
    this.on('pre:stage', async (ctx) => {
      const { stage, tasks, jobId } = ctx
      const names = tasks.map(t => t.agent).join(' + ')

      if (tasks.length > 1) {
        this._emitLog(jobId, `⚡ Parallel stage ${stage}: [${names}] running simultaneously`)
      }
      return ctx
    })

    // ── post:stage ────────────────────────────────────────────────────────────
    this.on('post:stage', async (ctx) => {
      const { stage, tasks, jobId, results } = ctx
      const completedNames = tasks.map(t => t.agent).join(', ')
      this._emitLog(jobId, `✓  Stage ${stage} complete: [${completedNames}]`)
      return ctx
    })

    // ── on:error ──────────────────────────────────────────────────────────────
    this.on('on:error', async (ctx) => {
      const { role, agentName, error, iteration, jobId } = ctx

      // Record in brain as a crash mistake
      if (this.brain) {
        try {
          this.brain.mistakes.record(agentName, role, 'crash', error.message || String(error), { iteration })
        } catch { /* non-critical */ }
      }

      // Store error in ChromaDB for future avoidance (non-blocking, best-effort)
      VectorRetrieval.storeError(
        role,
        error.message || String(error),
        `crash in ${agentName} during ${role} task`,
        '',   // no fix known yet
        this.brain?.projectConfig?.framework || '',
        'medium',
      ).catch(() => {})

      this._emit('task_failed', {
        agent:    agentName,
        reason:   error?.message || String(error),
        severity: 'medium',
        jobId,
      })

      return ctx
    })

    // ── on:violation ──────────────────────────────────────────────────────────
    this.on('on:violation', async (ctx) => {
      const { role, agentName, violations, severity, jobId } = ctx
      this._emit('brain:violation', {
        jobId,
        agent:      agentName,
        step:       role,
        violations: violations || [],
        severity:   severity || 'medium',
      })
      return ctx
    })

    // ── pre:iteration ─────────────────────────────────────────────────────────
    this.on('pre:iteration', async (ctx) => {
      const { iteration, jobId } = ctx
      this._emitLog(jobId,
        `\n${'═'.repeat(60)}\n  ITERATION ${iteration}\n${'═'.repeat(60)}`
      )
      return ctx
    })

    // ── post:iteration ────────────────────────────────────────────────────────
    this.on('post:iteration', async (ctx) => {
      const { iteration, score, verdict, gaps, jobId } = ctx
      const icon = score >= 8 ? '✅' : score >= 6 ? '🟡' : '🔴'
      this._emitLog(jobId,
        `📊 Iteration ${iteration}: ${score}/10 — ${verdict} | Gaps: ${(gaps || []).length}`
      )
      this._emit('engine:iteration_complete', {
        jobId, iteration, score, verdict,
        gaps: (gaps || []).slice(0, 6),
      })
      return ctx
    })
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  _emit(event, data = {}) {
    this.io?.emit(event, {
      office:    'fullstack',
      ...data,
      timestamp: new Date().toISOString(),
    })
  }

  _emitLog(jobId, msg) {
    console.log(`[Orchestration] ${msg}`)
    this.io?.emit('engine:log', { jobId, message: msg, timestamp: new Date().toISOString() })
  }
}
