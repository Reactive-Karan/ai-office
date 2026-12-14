/**
 * ParallelExecutor — Runs agents concurrently where dependencies allow.
 *
 * DEPENDENCY GRAPH (fullstack office):
 *
 *   CEO ──► PM ──► CEO_REVIEW ──► ARCHITECT
 *                                     │
 *                          ┌──────────┴──────────┐
 *                          ▼                     ▼
 *                       BACKEND             FRONTEND        ← parallel
 *                          │                     │
 *                          └──────────┬──────────┘
 *                                     ▼
 *                                    QA
 *                                     │
 *                                  DEVOPS
 *
 * Backend and Frontend are fully independent once the Architect produces
 * the schema and API contract. They run with Promise.all.
 *
 * Targeted rebuild: only re-runs specific agents, still respects dependencies.
 */

const STEP_DEPS = {
  ceo:        [],
  pm:         ['ceo'],
  ceo_review: ['pm'],
  architect:  ['ceo_review'],
  backend:    ['architect'],
  frontend:   ['architect'],
  qa:         ['backend', 'frontend'],
  devops:     ['qa'],
}

// Context keys each step reads from memory
const CONTEXT_KEYS = {
  ceo:        [],
  pm:         ['victor_output', 'tier_info', 'expanded_spec'],
  ceo_review: ['victor_output', 'lisa_output', 'tier_info'],
  architect:  ['victor_output', 'victorreview_output', 'lisa_output', 'tier_info', 'project_config'],
  backend:    ['alex_output', 'tier_info', 'project_config', 'expanded_spec'],
  frontend:   ['alex_output', 'tier_info', 'project_config', 'expanded_spec'],
  qa:         ['alex_output', 'priya_output', 'marcus_output', 'tier_info'],
  devops:     ['alex_output', 'priya_output', 'marcus_output', 'sam_output', 'tier_info', 'project_config'],
}

// Task text builders per step
const TASKS = {
  ceo: (goal, mem) =>
    `Analyze this goal and produce a strategic project brief. Include architecture tier detection.\n\nGoal: ${goal}\n\nExpanded spec in memory under "expanded_spec" — use it to inform your brief.`,

  pm: (goal, mem) =>
    'Based on the CEO brief and expanded spec in memory, create a detailed, implementable product plan with explicit acceptance criteria for each task.',

  ceo_review: (goal, mem) =>
    "Review the PM's plan against the CEO brief and expanded spec. Is every feature covered? Any gaps? Approve or send back with precise, actionable feedback.",

  architect: (goal, mem) => {
    const tier = mem?.get('tier_info') || 'production'
    const cfg  = (() => { try { return JSON.parse(mem?.get('project_config') || '{}') } catch { return {} } })()
    return `Design the complete technical architecture.\nTIER: ${tier}\nSTACK: ${cfg.framework} + ${cfg.database} + ${cfg.orm}\n\nProduce: data models with ALL indexes, API route list with request/response shapes, folder structure, environment variables. Do NOT leave anything underspecified.`
  },

  backend: (goal, mem) => {
    const tier = mem?.get('tier_info') || 'production'
    const cfg  = (() => { try { return JSON.parse(mem?.get('project_config') || '{}') } catch { return {} } })()
    return `Implement the COMPLETE backend API.\nTIER: ${tier} | STACK: ${cfg.framework} + ${cfg.database} + ${cfg.orm} | AUTH: ${cfg.auth}\n\nEvery route: Zod/Pydantic validation, error handling, structured logging, auth middleware where required.\nUse the architect's schema exactly. No missing routes. No stubs.`
  },

  frontend: (goal, mem) => {
    const tier = mem?.get('tier_info') || 'production'
    const cfg  = (() => { try { return JSON.parse(mem?.get('project_config') || '{}') } catch { return {} } })()
    return `Build the COMPLETE frontend application.\nTIER: ${tier} | FRAMEWORK: ${cfg.frontend || 'react'}\n\nReal API calls to every backend route. Loading states, error states, empty states. No hardcoded data. No mock responses. Complete and runnable.`
  },

  qa: (goal, mem) => {
    const tier = mem?.get('tier_info') || 'production'
    return `Review ALL code in memory.\nTIER: ${tier}\n\nWrite real test suites covering: authentication flows, all CRUD operations, error cases, edge cases, permissions. Give a production-readiness score with specific issues.`
  },

  devops: (goal, mem) => {
    const tier = mem?.get('tier_info') || 'production'
    const cfg  = (() => { try { return JSON.parse(mem?.get('project_config') || '{}') } catch { return {} } })()
    return `Create ALL deployment configuration.\nTIER: ${tier} | DEPLOYMENT: ${cfg.deployment}\n\nDockerfile (non-root user, HEALTHCHECK), docker-compose.yml with all services, GitHub Actions CI/CD, .env.example with every variable documented. Deployable with a single command.`
  },
}

export class ParallelExecutor {
  constructor(office, io) {
    this.office = office
    this.io     = io
  }

  // ── Full pipeline run ───────────────────────────────────────────────────

  /**
   * Run the full pipeline respecting dependency graph.
   * Backend + Frontend execute in parallel.
   *
   * @returns {{ agentsRan: string[], parallelGroups: string[][] }}
   */
  async runFullPipeline(goal, jobId, memory, projectConfig, brain = null) {
    const agentsRan      = []
    const parallelGroups = []

    // Sequential preamble: CEO → PM → CEO_REVIEW → ARCHITECT
    const sequential = ['ceo', 'pm', 'ceo_review', 'architect']
    for (const step of sequential) {
      await this._runStep(step, goal, jobId, memory, projectConfig, brain, 1, [])
      agentsRan.push(step)
    }

    // Parallel: BACKEND + FRONTEND
    await Promise.all([
      this._runStep('backend',  goal, jobId, memory, projectConfig, brain, 1, []),
      this._runStep('frontend', goal, jobId, memory, projectConfig, brain, 1, []),
    ])
    agentsRan.push('backend', 'frontend')
    parallelGroups.push(['backend', 'frontend'])

    this._emitLog(jobId, '⚡ Backend + Frontend ran in parallel')

    // Sequential tail: QA → DEVOPS
    const sequential2 = ['qa', 'devops']
    for (const step of sequential2) {
      await this._runStep(step, goal, jobId, memory, projectConfig, brain, 1, [])
      agentsRan.push(step)
    }

    return { agentsRan, parallelGroups }
  }

  // ── Targeted rebuild ─────────────────────────────────────────────────────

  /**
   * Re-run only the specified agents + their downstream dependents.
   * Still runs independent agents in parallel where possible.
   */
  async runTargeted(goal, jobId, memory, projectConfig, targetAgents, brain = null, gaps = []) {
    const agentsRan      = []
    const parallelGroups = []

    // Expand to include dependents (e.g., if we re-run backend, must re-run QA too)
    const expanded = this._expandWithDependents(targetAgents)
    this._emitLog(jobId, `🎯 Targeted agents (+ dependents): ${expanded.join(', ')}`)

    // Determine current iteration from brain
    const iteration = (brain?.iterations?.length || 0) + 1

    // Group into parallel batches respecting deps
    const batches = this._buildExecutionBatches(expanded)

    for (const batch of batches) {
      if (batch.length === 1) {
        // Pass gaps for this specific agent so it gets targeted retry context
        const agentGaps = gaps.filter(g => g.agent === batch[0] || this._gapMatchesRole(g, batch[0]))
        await this._runStep(batch[0], goal, jobId, memory, projectConfig, brain, iteration, agentGaps)
        agentsRan.push(batch[0])
      } else {
        this._emitLog(jobId, `⚡ Parallel batch: ${batch.join(' + ')}`)
        await Promise.all(batch.map(step => {
          const agentGaps = gaps.filter(g => g.agent === step || this._gapMatchesRole(g, step))
          return this._runStep(step, goal, jobId, memory, projectConfig, brain, iteration, agentGaps)
        }))
        agentsRan.push(...batch)
        parallelGroups.push(batch)
      }
    }

    return { agentsRan, parallelGroups }
  }

  // ── Step execution ────────────────────────────────────────────────────────

  async _runStep(step, goal, jobId, memory, projectConfig, brain = null, iteration = 1, gaps = []) {
    const agentKey  = step === 'ceo_review' ? 'ceo_review' : step
    const agent     = this.office.agents[agentKey]
    if (!agent) {
      console.warn(`[ParallelExecutor] No agent for step "${step}" — skipping`)
      return null
    }

    // ── Brain context injection ────────────────────────────────────────────
    // Build role-specific context from brain (decisions, arch, mistakes, gaps)
    let brainContext = ''
    if (brain) {
      try {
        brainContext = brain.buildContextFor(step, memory, { iteration, gaps })
      } catch (err) {
        console.warn(`[ParallelExecutor] Brain context build failed for ${step}: ${err.message}`)
      }
    }

    // Emit step start
    this.io.emit('agent_started', {
      agent:  agent.name,
      role:   agent.role,
      emoji:  agent.emoji,
      step,
      jobId,
      office: 'fullstack',
    })
    this.io.emit('handoff_created', {
      from:   this._getPreviousAgent(step),
      to:     agent.name,
      jobId,
      office: 'fullstack',
    })

    const task    = TASKS[step]?.(goal, memory) ?? `Execute step: ${step}`
    const ctxKeys = CONTEXT_KEYS[step] ?? []

    let response
    try {
      response = await agent.run(task, memory, {
        jobId,
        contextKeys:       ctxKeys,
        additionalContext: brainContext || undefined,
      })
    } catch (err) {
      // Agent threw an unexpected error — record in brain, emit fail event
      console.error(`[ParallelExecutor] ${agent.name} (${step}) threw: ${err.message}`)

      if (brain) {
        brain.mistakes.record(agent.name, step, 'crash', err.message, { iteration })
      }

      this.io.emit('task_failed', {
        agent:    agent.name,
        reason:   err.message,
        severity: 'medium',
        jobId,
        office:   'fullstack',
      })
      response = {
        status:     'fail',
        output:     '',
        analysis:   'Agent threw an unexpected error',
        challenges: err.message,
        decision:   '',
        next_action: null,
        confidence:  0,
        issues:      [err.message],
        severity:    'medium',
      }
    }

    // ── Brain output processing ────────────────────────────────────────────
    // Let brain observe the output: extract decisions, update arch, check violations
    if (brain) {
      try {
        brain.processAgentOutput(agent.name, step, response, iteration)

        const enforcement = brain.enforce(agent.name, step, response.output || '')
        if (!enforcement.passed) {
          response._brainViolations = enforcement.violations
          this.io.emit('brain:violation', {
            jobId,
            agent:      agent.name,
            step,
            violations: enforcement.violations,
            severity:   enforcement.severity,
          })
        }
      } catch (err) {
        console.warn(`[ParallelExecutor] Brain processing failed for ${step}: ${err.message}`)
      }
    }

    // Emit step done
    this.io.emit('task_completed', { agent: agent.name, step, jobId, office: 'fullstack' })

    return response
  }

  // ── Dependency expansion ─────────────────────────────────────────────────

  /**
   * Given a set of target agents, return them plus all agents that
   * depend on them (downstream in the graph).
   */
  _expandWithDependents(targetAgents) {
    const result = new Set(targetAgents)

    let changed = true
    while (changed) {
      changed = false
      for (const [step, deps] of Object.entries(STEP_DEPS)) {
        if (!result.has(step) && deps.some(d => result.has(d))) {
          result.add(step)
          changed = true
        }
      }
    }

    return [...result]
  }

  /**
   * Build execution batches: each batch contains agents that can run in parallel.
   * Batch N+1 only starts when batch N is fully complete.
   */
  _buildExecutionBatches(steps) {
    const remaining = new Set(steps)
    const completed = new Set()
    const batches   = []

    while (remaining.size > 0) {
      // Find all steps whose dependencies are all completed
      const ready = [...remaining].filter(step => {
        const deps = STEP_DEPS[step] || []
        return deps.every(d => !steps.includes(d) || completed.has(d))
      })

      if (ready.length === 0) {
        // Circular dependency or something — just run what's left
        const rest = [...remaining]
        batches.push(rest)
        break
      }

      batches.push(ready)
      ready.forEach(s => { remaining.delete(s); completed.add(s) })
    }

    return batches
  }

  _getPreviousAgent(step) {
    const deps  = STEP_DEPS[step] || []
    const first = deps[0]
    if (!first) return 'System'
    const agentKey = this.office.agents[first]
    return agentKey?.name || first
  }

  _gapMatchesRole(gap, step) {
    const text = (gap.description || gap.area || '').toLowerCase()
    const roleKeywords = {
      backend:  ['api', 'backend', 'server', 'database', 'endpoint', 'route', 'auth'],
      frontend: ['ui', 'frontend', 'component', 'react', 'page', 'view', 'style'],
      qa:       ['test', 'coverage', 'quality', 'spec'],
      devops:   ['deploy', 'docker', 'ci', 'cd', 'nginx', 'container'],
      architect: ['architecture', 'schema', 'design', 'structure'],
    }
    return (roleKeywords[step] || []).some(kw => text.includes(kw))
  }

  _emitLog(jobId, msg) {
    console.log(`[ParallelExecutor] ${msg}`)
    this.io.emit('engine:log', { jobId, message: msg, timestamp: new Date().toISOString() })
  }
}
