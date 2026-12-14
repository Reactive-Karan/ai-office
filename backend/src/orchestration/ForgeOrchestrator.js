/**
 * ForgeOrchestrator — Graph-driven agent execution engine.
 *
 * Replaces ParallelExecutor with a clean, controllable orchestration
 * layer built on all four pillars of the Ruflo-inspired system:
 *
 *   ┌─────────────────────────────────────────────────────────┐
 *   │                   ForgeOrchestrator                      │
 *   │                                                          │
 *   │  TaskGraph          — what runs, in what order          │
 *   │  ContextCompressor  — inject only relevant memory       │
 *   │  ValidationPipeline — verify every output before store  │
 *   │  LifecycleHooks     — fire events at every boundary     │
 *   │  CheckpointManager  — survive crashes, skip done work   │
 *   └─────────────────────────────────────────────────────────┘
 *
 * Execution model:
 *   - DAG stages are computed once via TaskGraph.getStages()
 *   - Tasks within a stage run in parallel (Promise.all)
 *   - Stages run sequentially (each stage waits for previous)
 *   - Failed tasks are recorded but don't abort the pipeline
 *     (best-effort delivery for non-critical agents)
 *
 * Task text builders mirror ParallelExecutor's TASKS map so behaviour
 * is identical — only the execution layer is improved.
 *
 * Usage:
 *   const orch = new ForgeOrchestrator(office, io, brain, agentSelection)
 *   const result = await orch.runFullPipeline(goal, jobId, memory, projectConfig)
 *   // or
 *   const result = await orch.runTargeted(goal, jobId, memory, projectConfig, targetAgents, gaps)
 */

import { buildFullstackGraph }  from './TaskGraph.js'
import { ContextCompressor }    from './ContextCompressor.js'
import { ValidationPipeline }   from './ValidationPipeline.js'
import { LifecycleHooks }       from './LifecycleHooks.js'
import { CheckpointManager }    from './CheckpointManager.js'
import { FileSyncManager }      from '../sandbox/FileSyncManager.js'
import { AgentCollaboration }   from '../intelligence/AgentCollaboration.js'
import { webSearch }            from '../tools/webSearch.js'

// ── Task text builders ────────────────────────────────────────────────────────
// Mirrored from ParallelExecutor — same prompts, new execution layer

const TASKS = {
  ceo: (goal, mem) =>
    `Analyze this goal and produce a strategic project brief. Include architecture tier detection.\n\nGoal: ${goal}\n\nExpanded spec in memory under "expanded_spec" — use it to inform your brief.`,

  pm: (goal, mem) =>
    'Based on the CEO brief and expanded spec in memory, create a detailed, implementable product plan with explicit acceptance criteria for each task.',

  ceo_review: (goal, mem) =>
    "Review the PM's plan against the CEO brief and expanded spec. Is every feature covered? Any gaps? Approve or send back with precise, actionable feedback.",

  architect: (goal, mem) => {
    const tier = mem?.get('tier_info') || 'production'
    const cfg  = _parseCfg(mem?.get('project_config'))
    return `Design the complete technical architecture.\nTIER: ${tier}\nSTACK: ${cfg.framework} + ${cfg.database} + ${cfg.orm}\n\nProduce: data models with ALL indexes, API route list with request/response shapes, folder structure, environment variables. Do NOT leave anything underspecified.`
  },

  backend: (goal, mem) => {
    const tier = mem?.get('tier_info') || 'production'
    const cfg  = _parseCfg(mem?.get('project_config'))
    return `Implement the COMPLETE backend API.\nTIER: ${tier} | STACK: ${cfg.framework} + ${cfg.database} + ${cfg.orm} | AUTH: ${cfg.auth}\n\nEvery route: Zod/Pydantic validation, error handling, structured logging, auth middleware where required.\nUse the architect's schema exactly. No missing routes. No stubs.`
  },

  frontend: (goal, mem) => {
    const tier = mem?.get('tier_info') || 'production'
    const cfg  = _parseCfg(mem?.get('project_config'))
    return `Build the COMPLETE frontend application.\nTIER: ${tier} | FRAMEWORK: ${cfg.frontend || 'react'}\n\nReal API calls to every backend route. Loading states, error states, empty states. No hardcoded data. No mock responses. Complete and runnable.`
  },

  qa: (goal, mem) => {
    const tier = mem?.get('tier_info') || 'production'
    return `Review ALL code in memory.\nTIER: ${tier}\n\nWrite real test suites covering: authentication flows, all CRUD operations, error cases, edge cases, permissions. Give a production-readiness score with specific issues.`
  },

  devops: (goal, mem) => {
    const tier = mem?.get('tier_info') || 'production'
    const cfg  = _parseCfg(mem?.get('project_config'))
    return `Create ALL deployment configuration.\nTIER: ${tier} | DEPLOYMENT: ${cfg.deployment}\n\nDockerfile (non-root user, HEALTHCHECK), docker-compose.yml with all services, GitHub Actions CI/CD, .env.example with every variable documented. Deployable with a single command.`
  },
}

function _parseCfg(raw) {
  try { return JSON.parse(raw || '{}') } catch { return {} }
}

// Memory snapshot keys to checkpoint after full pipeline
const CHECKPOINT_MEMORY_KEYS = [
  'expanded_spec', 'tier_info', 'project_config',
  'victor_output', 'lisa_output', 'victorreview_output', 'alex_output',
  'priya_output', 'marcus_output', 'sam_output',
]

// ── ForgeOrchestrator ─────────────────────────────────────────────────────────

export class ForgeOrchestrator {
  /**
   * @param {object} office          — FullstackOffice instance (has .agents)
   * @param {object} io              — Socket.io instance
   * @param {object} brain           — ProjectBrain instance (optional)
   * @param {object} agentSelection  — from AgentSelector.select() (optional)
   */
  /**
   * @param {object} office
   * @param {object} io
   * @param {object} [brain]
   * @param {object} [agentSelection]
   * @param {object} [sandboxManager]  — SandboxManager instance for live file sync (optional)
   */
  constructor(office, io, brain = null, agentSelection = null, sandboxManager = null) {
    this.office         = office
    this.io             = io
    this.brain          = brain
    this.agentSelection = agentSelection

    this.validation     = new ValidationPipeline()
    this.hooks          = new LifecycleHooks(brain, null, io)
    this._syncManager   = sandboxManager ? new FileSyncManager(sandboxManager, io) : null
    this._collaboration = new AgentCollaboration(office, io)

    // Results from this run
    this._agentsRan      = []
    this._parallelGroups = []
    this._stageResults   = {}   // stageIdx → { tasks, results }

    // Set by AutonomousEngine when output directory is known
    this._jobProjectDir  = null   // absolute path, set externally before pipeline runs
  }

  // ── Public API ────────────────────────────────────────────────────────────

  /**
   * Run the full agent pipeline respecting the TaskGraph DAG.
   * Backend + Frontend execute in parallel as a single stage.
   *
   * @param {string} goal
   * @param {string} jobId
   * @param {object} memory         — MemoryEngine instance
   * @param {object} projectConfig
   * @param {number} iteration      — current iteration number (for hooks + brain)
   * @returns {{ agentsRan, parallelGroups, stageResults, duration }}
   */
  async runFullPipeline(goal, jobId, memory, projectConfig, iteration = 1) {
    const t0         = Date.now()
    const graph      = buildFullstackGraph(this.agentSelection)
    const stages     = graph.getStages()
    const checkpoint = new CheckpointManager(jobId, goal)

    // Reset circuit breakers from previous runs
    this.validation.reset()

    // Try to load an existing checkpoint (crash recovery)
    const resumed = await checkpoint.load()
    if (resumed && checkpoint.isResumable) {
      this._log(jobId, `⚡ Resuming from checkpoint: ${checkpoint.completedCount} tasks already done`)
    }

    this._log(jobId, `📊 Graph: ${graph.toString()}`)

    // ── Execute stage by stage ──────────────────────────────────────────────
    for (let stageIdx = 0; stageIdx < stages.length; stageIdx++) {
      const stage = stages[stageIdx]

      // Skip if checkpoint says this stage is already done
      if (checkpoint.stageCompleted(stageIdx)) {
        this._log(jobId, `⏭  Stage ${stageIdx + 1} skipped (checkpoint)`)
        continue
      }

      // Filter out tasks whose agents were skipped by AgentSelector
      const activeTasks = stage.filter(task => this._agentExists(task.agent))

      if (activeTasks.length === 0) {
        this._log(jobId, `⏭  Stage ${stageIdx + 1} skipped (no active agents)`)
        continue
      }

      // fire pre:stage hook
      await this.hooks.fire('pre:stage', { stage: stageIdx + 1, tasks: activeTasks, jobId })

      const stageResults = await this._executeStage(
        activeTasks, goal, jobId, memory, projectConfig, iteration, [], checkpoint
      )

      // fire post:stage hook
      await this.hooks.fire('post:stage', {
        stage:   stageIdx + 1,
        tasks:   activeTasks,
        results: stageResults,
        jobId,
      })

      checkpoint.markStageComplete(stageIdx)
      checkpoint.snapshotMemory(memory, CHECKPOINT_MEMORY_KEYS)
      await checkpoint.flush()

      this._stageResults[stageIdx] = { tasks: activeTasks, results: stageResults }

      // Track parallel groups (stages with >1 task)
      if (activeTasks.length > 1) {
        this._parallelGroups.push(activeTasks.map(t => t.agent))
      }
    }

    // Clear checkpoint on successful completion
    await checkpoint.clear()

    return {
      agentsRan:      this._agentsRan,
      parallelGroups: this._parallelGroups,
      stageResults:   this._stageResults,
      duration:       Date.now() - t0,
    }
  }

  /**
   * Run only the specified agents + their downstream dependents.
   * Still parallelises independent agents within each stage.
   *
   * @param {string}   goal
   * @param {string}   jobId
   * @param {object}   memory
   * @param {object}   projectConfig
   * @param {string[]} targetAgents  — agent role keys to re-run
   * @param {object[]} gaps          — gap objects for retry context
   * @param {number}   iteration
   */
  async runTargeted(goal, jobId, memory, projectConfig, targetAgents, gaps = [], iteration = 1) {
    const t0    = Date.now()
    const graph = buildFullstackGraph(this.agentSelection)

    // Expand to include downstream dependents
    const expandedIds = graph.getDependents(
      targetAgents.map(a => this._agentToTaskId(a, graph))
    )
    const subGraph = graph.subGraph(expandedIds)
    const stages   = subGraph.getStages()

    this._log(jobId, `🎯 Targeted rebuild: [${expandedIds.join(', ')}]`)
    this._log(jobId, `📊 Subgraph: ${subGraph.toString()}`)

    // No checkpoint for targeted rebuilds (they're already fast)
    const fakeCheckpoint = _noopCheckpoint()

    for (let stageIdx = 0; stageIdx < stages.length; stageIdx++) {
      const stage       = stages[stageIdx]
      const activeTasks = stage.filter(task => this._agentExists(task.agent))
      if (activeTasks.length === 0) continue

      await this.hooks.fire('pre:stage', { stage: stageIdx + 1, tasks: activeTasks, jobId })

      const stageResults = await this._executeStage(
        activeTasks, goal, jobId, memory, projectConfig, iteration, gaps, fakeCheckpoint
      )

      await this.hooks.fire('post:stage', {
        stage:   stageIdx + 1,
        tasks:   activeTasks,
        results: stageResults,
        jobId,
      })

      if (activeTasks.length > 1) {
        this._parallelGroups.push(activeTasks.map(t => t.agent))
      }
    }

    return {
      agentsRan:      this._agentsRan,
      parallelGroups: this._parallelGroups,
      duration:       Date.now() - t0,
    }
  }

  // ── Stage execution ───────────────────────────────────────────────────────

  /**
   * Execute all tasks in a stage (in parallel).
   * Each task fires pre:task, runs the agent, validates, fires post:task.
   *
   * @returns {object[]}  — array of { taskId, role, response, passed } objects
   */
  async _executeStage(tasks, goal, jobId, memory, projectConfig, iteration, gaps, checkpoint) {
    // Run all tasks in the stage concurrently
    const results = await Promise.all(
      tasks.map(task => this._executeTask(task, goal, jobId, memory, projectConfig, iteration, gaps, checkpoint))
    )
    return results
  }

  // ── Single task execution ─────────────────────────────────────────────────

  async _executeTask(task, goal, jobId, memory, projectConfig, iteration, gaps, checkpoint) {
    const { id: taskId, agent: role } = task

    // Skip if already done (checkpoint recovery)
    if (checkpoint.shouldSkip(taskId)) {
      this._log(jobId, `⏭  ${role} skipped (checkpoint)`)
      return { taskId, role, response: null, passed: true, skipped: true }
    }

    const agent     = this.office.agents[role]
    const agentName = agent?.name || role
    const emoji     = agent?.emoji || '🤖'

    // ── Build context: Brain (deterministic) + Vector (semantic) ─────────
    // Uses async variant to include ChromaDB results where available.
    // Brain decisions always take precedence — conflicts are silently dropped.
    let additionalContext = ''
    if (this.brain) {
      try {
        const roleGaps = gaps.filter(g =>
          g.agent === role || this._gapMatchesRole(g, role)
        )
        additionalContext = await this.brain.buildContextForWithVector(role, memory, {
          iteration,
          gaps:     roleGaps,
          taskHint: task.description || role,
        })
      } catch (err) {
        // Fallback to synchronous context if async fails
        console.warn(`[ForgeOrchestrator] Brain context failed for ${role}: ${err.message}`)
        try {
          additionalContext = this.brain.buildContextFor(role, memory, { iteration })
        } catch { /* non-fatal */ }
      }
    }

    // ContextCompressor: trim to role budget + relevance scoring
    const compressed = ContextCompressor.compress(role, memory, {
      description: task.description || role,
      taskText:    task.taskText,
    })

    // If brain provided retry context, prepend it (brain.buildContextFor handles this)
    // Otherwise, use compressed memory directly

    // ── fire pre:task ─────────────────────────────────────────────────────
    await this.hooks.fire('pre:task', {
      role, agentName, emoji,
      step:      task.description || role,
      jobId,
      iteration,
    })

    // Emit handoff event
    this._emit('handoff_created', {
      from:   this._getPreviousAgent(role),
      to:     agentName,
      jobId,
    })

    // ── Fetch latest documentation context (non-blocking, best-effort) ───
    let docsContext = ''
    try {
      const projectCfg = this.office.agents[role]?._projectConfig
      if (projectCfg && ['backend', 'frontend', 'architect', 'devops'].includes(role)) {
        docsContext = await webSearch.buildContext(projectCfg, role)
        if (docsContext) {
          additionalContext = `${additionalContext}\n\n${docsContext}`
          this._log(jobId, `📚 ${agentName}: loaded latest documentation context`)
        }
      }
    } catch {
      // Non-blocking — never fails the pipeline
    }

    // ── Build task text ───────────────────────────────────────────────────
    const taskBuilder = TASKS[role]
    const taskText    = task.taskText
      || (taskBuilder ? taskBuilder(goal, memory) : `Execute step: ${role}`)

    // ── Run the agent ─────────────────────────────────────────────────────
    let response
    try {
      response = await agent.run(taskText, memory, {
        jobId,
        contextKeys:       compressed.keys,
        additionalContext: additionalContext || undefined,
      })
    } catch (err) {
      // Agent threw — record and use fallback
      console.error(`[ForgeOrchestrator] ${agentName} (${role}) threw: ${err.message}`)

      await this.hooks.fire('on:error', {
        role, agentName, jobId, iteration,
        error: err,
      })

      response = {
        status:      'fail',
        output:      '',
        analysis:    'Agent threw an unexpected error',
        challenges:  err.message,
        decision:    '',
        next_action: null,
        confidence:  0,
        issues:      [err.message],
        severity:    'medium',
      }
    }

    // ── Validate output ───────────────────────────────────────────────────
    const validation = this.validation.validate(agentName, role, response, this.brain, projectConfig)

    if (!validation.passed) {
      if (this.brain && validation.violations?.length) {
        await this.hooks.fire('on:violation', {
          role, agentName, jobId,
          violations: [validation.reason],
          severity:   'medium',
        })
      }
      // Log the fix hint so agents on retry see it
      if (validation.fix) {
        this._log(jobId, `⚠️  ${agentName}: ${validation.reason} → ${validation.fix}`)
      }
    }

    // ── Brain output processing ───────────────────────────────────────────
    if (this.brain) {
      try {
        this.brain.processAgentOutput(agentName, role, response, iteration)

        const enforcement = this.brain.enforce(agentName, role, response.output || '')
        if (!enforcement.passed) {
          await this.hooks.fire('on:violation', {
            role, agentName, jobId,
            violations: enforcement.violations,
            severity:   enforcement.severity,
          })
        }
      } catch (err) {
        console.warn(`[ForgeOrchestrator] Brain processing failed for ${role}: ${err.message}`)
      }
    }

    // ── fire post:task ────────────────────────────────────────────────────
    await this.hooks.fire('post:task', {
      role, agentName, response, jobId, iteration,
    })

    // ── AgentCollaboration: peer review ─────────────────────────────────
    // For CRITICAL code roles (backend, frontend), collaboration BLOCKS
    // the pipeline so refined output is available to downstream agents.
    // For other roles, it's fire-and-forget.
    if (response?.output && this._collaboration) {
      const isCriticalCodeRole = ['backend', 'frontend'].includes(role)

      const doCollaboration = async () => {
        try {
          const review = await this._collaboration.review(jobId, role, response, memory, this.brain)
          if (review?.mustFix?.length > 0) {
            this._log(jobId, `🤝 Meeting: ${review.reviewedBy} found ${review.mustFix.length} issue(s) in ${agentName}'s work — ${agentName} is refining...`)

            // Emit meeting event for frontend visualization
            this._emit('agent_meeting', {
              jobId,
              from:   review.reviewedBy,
              to:     agentName,
              role,
              issues: review.mustFix.slice(0, 5),
              type:   'peer_review',
            })

            const refined = await this._collaboration.refine(jobId, role, response, review, memory)
            if (refined?.output) {
              // Update memory with refined output
              const memKey = `${agent.name.toLowerCase()}_output`
              memory.store(memKey, refined.output, { agent: agent.name, type: 'output', iteration })
              response.output = refined.output  // Update the response for downstream
              this._log(jobId, `✅ Meeting done: ${agentName} refined output after ${review.reviewedBy}'s review`)

              this._emit('agent_meeting_resolved', {
                jobId,
                from:   review.reviewedBy,
                to:     agentName,
                role,
                type:   'refined',
              })
            }
          }
        } catch (err) {
          console.warn(`[AgentCollaboration] review failed for ${role}: ${err.message}`)
        }
      }

      if (isCriticalCodeRole) {
        // BLOCK for critical roles so QA gets the refined version
        await doCollaboration()
      } else {
        // Fire-and-forget for non-critical roles
        doCollaboration().catch(() => {})
      }
    }

    // ── Live file sync → sandbox (non-blocking, best-effort) ─────────────
    // Push agent-generated code to the sandbox VFS + disk in real-time.
    // Only runs when a SandboxManager was provided AND a project dir is known.
    if (this._syncManager && this._jobProjectDir && response?.output) {
      this._syncManager.syncTask(jobId, this._jobProjectDir, role, response)
        .catch(err => console.warn(`[FileSyncManager] sync failed for ${role}: ${err.message}`))
    }

    // ── Mark done ─────────────────────────────────────────────────────────
    checkpoint.markTaskComplete(taskId, response)
    this._agentsRan.push(role)

    return { taskId, role, response, passed: validation.passed }
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  /**
   * Check whether the office has an agent for this role.
   */
  _agentExists(role) {
    return !!this.office.agents[role]
  }

  /**
   * Map an agent role key to its task ID in the graph.
   * In buildFullstackGraph the task IDs are descriptive strings,
   * not the role keys — so we need to find the matching node.
   */
  _agentToTaskId(role, graph) {
    for (const [id, task] of graph.tasks.entries()) {
      if (task.agent === role) return id
    }
    return role   // fallback: assume id === role
  }

  /**
   * Quick heuristic: does a gap description likely belong to this role?
   */
  _gapMatchesRole(gap, role) {
    const text = (gap.description || gap.area || '').toLowerCase()
    const roleKeywords = {
      backend:   ['api', 'backend', 'server', 'database', 'endpoint', 'route', 'auth'],
      frontend:  ['ui', 'frontend', 'component', 'react', 'page', 'view', 'style'],
      qa:        ['test', 'coverage', 'quality', 'spec'],
      devops:    ['deploy', 'docker', 'ci', 'cd', 'nginx', 'container'],
      architect: ['architecture', 'schema', 'design', 'structure'],
    }
    return (roleKeywords[role] || []).some(kw => text.includes(kw))
  }

  /**
   * Get the "from" agent name for a handoff event.
   * Uses the first dependency in the graph for this role.
   */
  _getPreviousAgent(role) {
    const depMap = {
      pm:         'ceo',
      ceo_review: 'pm',
      architect:  'ceo_review',
      backend:    'architect',
      frontend:   'architect',
      qa:         'backend',
      devops:     'qa',
    }
    const prevRole = depMap[role]
    if (!prevRole) return 'System'
    return this.office.agents[prevRole]?.name || prevRole
  }

  _emit(event, data = {}) {
    this.io?.emit(event, {
      office: 'fullstack',
      ...data,
      timestamp: new Date().toISOString(),
    })
  }

  _log(jobId, msg) {
    console.log(`[ForgeOrchestrator] ${msg}`)
    this.io?.emit('engine:log', { jobId, message: msg, timestamp: new Date().toISOString() })
  }
}

// ── No-op checkpoint (for targeted rebuilds) ──────────────────────────────────

function _noopCheckpoint() {
  return {
    shouldSkip:       () => false,
    stageCompleted:   () => false,
    markTaskComplete: () => {},
    markStageComplete:() => {},
    snapshotMemory:   () => {},
    flush:            async () => {},
    clear:            async () => {},
  }
}
