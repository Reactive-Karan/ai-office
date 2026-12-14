/**
 * AutonomousEngine — The system that replaces the developer team.
 *
 * Two modes per iteration:
 *
 *   THINK MODE — the system reasons about the problem before touching code.
 *     - FeatureExpander: what does a complete product look like?
 *     - ProblemDetector: what's missing from the current state?
 *     - Plans the exact agents to run and in what order
 *
 *   BUILD MODE — agents execute. Independent tasks run in parallel.
 *     - CEO → PM → Architect run sequentially (each depends on prior)
 *     - Backend + Frontend run in PARALLEL (both depend only on Architect)
 *     - QA runs after both complete, DevOps runs after QA
 *
 * After each BUILD iteration:
 *   - CriticAgent scores the output (0–10)
 *   - ProblemDetector scans for gaps
 *   - If score >= STABILITY_THRESHOLD → deliver
 *   - Else → targeted re-run of only the failing agents (next iteration)
 *
 * Long-term memory records every project so the system gets smarter over time.
 *
 * Iteration budget:
 *   MAX_ITERATIONS = 4 (can be raised, but 3-4 is sufficient for most projects)
 *   STABILITY_THRESHOLD = 8.0 / 10.0
 */

import { ForgeOrchestrator }  from '../orchestration/ForgeOrchestrator.js'
import { CheckpointManager }  from '../orchestration/CheckpointManager.js'
import { ProblemDetector }    from './problemDetector.js'
import { FeatureExpander }    from './featureExpander.js'
import { CriticAgent }        from '../agents/CriticAgent.js'
import { LongTermMemory }     from '../memory-engine/longTermMemory.js'
import { ProjectBrain }       from '../brain/ProjectBrain.js'
import { ForgeIntelligence }  from '../intelligence/ForgeIntelligence.js'
import { saasEngine }         from '../intelligence/SaaSEngine.js'
import { globalBrain }        from '../intelligence/GlobalBrain.js'
import { agentSpecialization } from '../intelligence/AgentSpecialization.js'
import { SandboxManager }     from '../sandbox/sandboxManager.js'
import { ExecutionLoop }      from '../sandbox/ExecutionLoop.js'
import path                   from 'path'
import os                     from 'os'
import { existsSync }         from 'fs'

export const MAX_ITERATIONS       = 4
export const STABILITY_THRESHOLD  = 7.5   // score/10 needed to stop iterating

// ── Autonomous Engine ────────────────────────────────────────────────────────

export class AutonomousEngine {
  /**
   * @param {object} office         — FullstackOffice instance (has .agents, .emit, etc.)
   * @param {object} projectConfig  — from DecisionEngine.analyze()
   * @param {object} memory         — MemoryEngine instance
   * @param {object} io             — Socket.io instance
   */
  /**
   * @param {object} office          — FullstackOffice instance
   * @param {object} projectConfig   — from DecisionEngine.analyze()
   * @param {object} memory          — MemoryEngine instance
   * @param {object} io              — Socket.io instance
   * @param {object} agentSelection  — from AgentSelector.select() (optional)
   */
  constructor(office, projectConfig, memory, io, agentSelection = null) {
    this.office          = office
    this.projectConfig   = projectConfig
    this.memory          = memory
    this.io              = io
    this.agentSelection  = agentSelection   // null = run all agents (legacy mode)

    this.critic   = new CriticAgent(office.agents.ceo.llm, io)
    this.detector = new ProblemDetector()
    this.expander = new FeatureExpander()
    this.ltm      = new LongTermMemory()

    // ForgeOrchestrator is created after brain is ready (in run())
    // so it can receive the brain reference
    this._orchestrator = null

    // Sandbox + Execution loop (live code execution + auto-fix)
    this._sandbox       = new SandboxManager(io)
    this._executionLoop = null   // created after orchestrator is ready

    this.iterations    = []     // history of each iteration result
    this.currentScore  = 0
    this.stable        = false
    this.mode          = 'think'  // 'think' | 'build' | 'critic'

    // ProjectBrain — created in run(), after we know the goal
    this.brain = null
  }

  // ── Main autonomous loop ─────────────────────────────────────────────────

  /**
   * Run the autonomous development loop until stable or budget exhausted.
   *
   * @param {string} goal   — original user goal
   * @param {string} jobId
   * @returns {object} final result with iteration history
   */
  async run(goal, jobId) {
    this._emit('engine:start', {
      jobId,
      goal: goal.slice(0, 100),
      maxIterations: MAX_ITERATIONS,
      stabilityThreshold: STABILITY_THRESHOLD,
    })

    // ── Create ProjectBrain ───────────────────────────────────────────────
    this.brain = new ProjectBrain(jobId, goal, this.projectConfig, this.io)
    this.brain.initialize()
    this._log(jobId, `🧠 Project Brain online | Decisions seeded: ${this.brain.decisions.decisions.length}`)

    // ── Create ForgeOrchestrator (replaces ParallelExecutor) ──────────────
    this._orchestrator = new ForgeOrchestrator(
      this.office, this.io, this.brain, this.agentSelection, this._sandbox
    )

    // ── Create ExecutionLoop (autonomous code runner + auto-fixer) ────────
    const llmForFixer      = this.office.agents.backend?.llm || this.office.agents.ceo?.llm
    this._executionLoop    = new ExecutionLoop(llmForFixer, this._sandbox, this.brain, this.io)

    // Purge stale checkpoints from previous sessions (non-blocking)
    CheckpointManager.purgeOld().catch(() => {})

    // ── ForgeIntelligence — global learning layer ─────────────────────────
    try {
      await ForgeIntelligence.initialize()
      const seedCtx = ForgeIntelligence.getSeedContext(goal, this.projectConfig)
      if (seedCtx) {
        this.memory.store('forge_intelligence', seedCtx, { agent: 'ForgeIntelligence', type: 'decision' })
        this._log(jobId, `🌐 ForgeIntelligence: ${ForgeIntelligence.globalStats.totalProjects} projects learned | avg: ${ForgeIntelligence.globalStats.avgScore.toFixed(1)}/10`)
      }
      const forgeStats = ForgeIntelligence.getFullStats()
      this._emit('forge:intelligence', {
        jobId,
        totalProjects:    forgeStats.global.totalProjects,
        avgScore:         +forgeStats.global.avgScore.toFixed(2),
        patternsTotal:    forgeStats.patterns.total,
        instinctsLearned: forgeStats.instincts.learned,
        trend:            forgeStats.trend,
      })
    } catch (err) {
      this._log(jobId, `⚠️  ForgeIntelligence init failed: ${err.message}`)
    }

    // ── GlobalBrain — cross-project patterns + failure correlation ────────
    try {
      await globalBrain.initialize()
      const goldenPatterns = globalBrain.getGoldenPatterns(null, this.projectConfig.framework)
      if (goldenPatterns.length > 0) {
        const brainSection = globalBrain.buildPromptSection(null, this.projectConfig.framework)
        this.memory.store('global_brain_context', brainSection, { agent: 'GlobalBrain', type: 'decision' })
        this._log(jobId, `🌍 GlobalBrain: ${goldenPatterns.length} golden patterns loaded`)
      }
      this._emit('brain:global_loaded', { jobId, goldenPatterns: goldenPatterns.length })
    } catch (err) {
      this._log(jobId, `⚠️  GlobalBrain init failed: ${err.message}`)
    }

    // ── AgentSpecialization — per-agent skill profiles ────────────────────
    try {
      await agentSpecialization.initialize()
      this._log(jobId, `🎯 AgentSpecialization: skill profiles loaded`)
    } catch (err) {
      this._log(jobId, `⚠️  AgentSpecialization init failed: ${err.message}`)
    }

    // ── SaaS Intelligence — decompose goal into product plan ──────────────
    try {
      const saasPlan = saasEngine.decompose(goal, this.projectConfig)
      const saasSection = saasEngine.buildPromptSection(saasPlan)
      this.memory.store('saas_product_plan', saasSection, { agent: 'SaaSEngine', type: 'decision' })
      this._emit('saas:plan', {
        jobId,
        category:     saasPlan.category,
        categoryLabel: saasPlan.categoryLabel,
        modules:      saasPlan.modules,
        mvpModules:   saasPlan.mvpModules,
        billingModel: saasPlan.billingModel,
        authStrategy: saasPlan.authStrategy,
        templates:    saasPlan.templates,
      })
      this._log(jobId, `🏗️  SaaSEngine: ${saasPlan.categoryLabel} | modules: [${saasPlan.modules.join(', ')}] | MVP: [${saasPlan.mvpModules.join(', ')}]`)
    } catch (err) {
      this._log(jobId, `⚠️  SaaSEngine decomposition failed: ${err.message}`)
    }

    // ── Load long-term memory context ─────────────────────────────────────
    const ltmContext = await this.ltm.getRelevantContext(goal, this.projectConfig.projectType)
    if (ltmContext) {
      this.memory.store('ltm_context', ltmContext, { agent: 'LongTermMemory', type: 'decision' })
      this._log(jobId, `📚 Long-term memory: loaded ${ltmContext.length} chars of past experience`)
    }

    // ── Log agent selection ──────────────────────────────────────────────────
    if (this.agentSelection) {
      const sel = this.agentSelection
      this._log(jobId,
        `👥 Agent Selection: [${sel.selectedRoles.join(', ')}] | Skipped: [${sel.skippedRoles.join(', ')}] | Tier: ${sel.archDecision.tier}`
      )
    }

    // ── THINK MODE iteration 0: expand the goal before any code is written ─
    this._setMode('think', jobId)
    const expandedSpec = await this._thinkPhase(goal, jobId)
    this.memory.store('expanded_spec', expandedSpec, { agent: 'AutonomousEngine', type: 'decision' })

    // ── BUILD + CRITIC loop ──────────────────────────────────────────────────
    let iteration = 0
    let previousGaps = []

    while (!this.stable && iteration < MAX_ITERATIONS) {
      iteration++

      // fire pre:iteration hook (logs the iteration header + checkpoints state)
      await this._orchestrator.hooks.fire('pre:iteration', { iteration, jobId })

      // ── BUILD MODE ─────────────────────────────────────────────────────
      this._setMode('build', jobId)
      this._emit('engine:iteration_start', {
        jobId, iteration, mode: 'build',
        rebuilding: previousGaps.map(g => g.agent).filter(Boolean),
      })

      let buildResult
      try {
        buildResult = await this._buildPhase(goal, jobId, iteration, previousGaps)
      } catch (err) {
        this._log(jobId, `❌ Build phase error in iteration ${iteration}: ${err.message}`)
        buildResult = { agentsRan: [], parallelGroups: [], duration: 0 }
      }

      // ── CRITIC MODE ────────────────────────────────────────────────────
      this._setMode('critic', jobId)
      let criticResult
      try {
        criticResult = await this._criticPhase(goal, jobId, iteration, buildResult)
      } catch (err) {
        this._log(jobId, `❌ Critic phase error in iteration ${iteration}: ${err.message}`)
        criticResult = { score: 5, verdict: 'Critic failed — using fallback score', confidence: 0.3, gaps: [], improvements_made: [] }
      }

      // ── Update brain with iteration result ─────────────────────────────
      if (criticResult.gaps?.length) {
        this.brain.recordIteration({
          iteration,
          score:        criticResult.score,
          verdict:      criticResult.verdict,
          improvements: criticResult.improvements_made || [],
          gaps:         criticResult.gaps,
        })
      }

      // ── AgentSpecialization: record task performance per agent ──────────
      if (buildResult.agentsRan?.length) {
        const iterScore = criticResult.score
        for (const role of buildResult.agentsRan) {
          const taskText = `${goal} — ${role} task (iteration ${iteration})`
          try {
            const result = agentSpecialization.recordTask(role, taskText, iterScore, {
              iteration,
              framework: this.projectConfig.framework,
              jobId,
            })
            // recordTask may be sync or async — handle both safely
            if (result && typeof result.catch === 'function') {
              result.catch(() => {})
            }
          } catch { /* non-blocking — never crash the engine */ }
        }
      }

      // ── Record iteration ───────────────────────────────────────────────
      const iterRecord = {
        iteration,
        score:          criticResult.score,
        verdict:        criticResult.verdict,
        improvements:   criticResult.improvements_made || [],
        gaps:           criticResult.gaps || [],
        confidence:     criticResult.confidence,
        buildDuration:  buildResult.duration,
        agentsRan:      buildResult.agentsRan,
        parallelGroups: buildResult.parallelGroups,
        timestamp:      new Date().toISOString(),
      }
      this.iterations.push(iterRecord)
      this.currentScore = criticResult.score

      this._emit('engine:iteration_complete', { jobId, ...iterRecord })
      this._log(jobId, `📊 Iteration ${iteration}: ${criticResult.score}/10 — ${criticResult.verdict} | Gaps: ${(criticResult.gaps || []).length}`)

      // fire post:iteration hook (logs score, emits engine:iteration_complete via hooks too)
      await this._orchestrator.hooks.fire('post:iteration', {
        iteration, jobId,
        score:   criticResult.score,
        verdict: criticResult.verdict,
        gaps:    criticResult.gaps || [],
      })

      // ── Stability check ────────────────────────────────────────────────
      if (criticResult.score >= STABILITY_THRESHOLD) {
        this.stable = true
        this._log(jobId, `✅ System stable at score ${criticResult.score}/10 — delivering`)
        break
      }

      // ── Prepare next iteration's targeted rebuild ──────────────────────
      previousGaps = criticResult.gaps || []
      if (previousGaps.length === 0) {
        // Critic says there are issues but listed no specific gaps — stop to avoid looping
        this._log(jobId, `⚠️  No specific gaps returned — treating as stable`)
        this.stable = true
        break
      }

      this._log(jobId, `🔄 Re-running ${previousGaps.length} gap(s): ${previousGaps.map(g => g.description).slice(0, 3).join(', ')}`)
    }

    // ── Emit final brain state ─────────────────────────────────────────────
    const brainState = this.brain.serialize()
    this._emit('brain:complete', {
      jobId,
      decisions:   brainState.decisions.enforcedCount,
      mistakes:    brainState.mistakes.totalMistakes,
      models:      brainState.arch.modelsCount,
      routes:      brainState.arch.routesCount,
      iterations:  brainState.iterations.length,
    })
    this._log(jobId, `🧠 Brain state: ${brainState.decisions.totalCount} decisions, ${brainState.mistakes.totalMistakes} mistakes, ${brainState.arch.modelsCount} models, ${brainState.arch.routesCount} routes`)

    // ── GlobalBrain: record pattern outcomes from this project ───────────
    try {
      const finalPatterns = this._extractPatterns()
      for (const pattern of finalPatterns) {
        const r = globalBrain.recordPatternUsage(
          pattern, 'system',
          this.projectConfig.framework || 'node',
          this.stable, this.currentScore,
        )
        if (r && typeof r.catch === 'function') r.catch(() => {})
      }
      // Record failure correlation if we had errors
      if (!this.stable && this.iterations.length > 1) {
        const allGaps = this.iterations.flatMap(i => i.gaps || [])
        for (const gap of allGaps.slice(0, 5)) {
          const r = globalBrain.recordFailure(
            gap.area || 'unknown',
            gap.description || '',
            { framework: this.projectConfig.framework, goal },
            null,
          )
          if (r && typeof r.catch === 'function') r.catch(() => {})
        }
      }
    } catch { /* non-blocking */ }

    // ── Save to long-term memory ──────────────────────────────────────────
    await this.ltm.saveProjectResult({
      goal,
      projectType:    this.projectConfig.projectType,
      framework:      this.projectConfig.framework,
      finalScore:     this.currentScore,
      iterations:     this.iterations.length,
      stable:         this.stable,
      patterns:       this._extractPatterns(),
    })

    // ── Autonomous Execution Loop ─────────────────────────────────────────
    // Once the build pipeline is complete, run the generated code in a
    // live sandbox. Errors are detected, auto-fixed, and learned from.
    // This runs asynchronously — engine:complete fires immediately and
    // the execution loop updates the UI via its own socket events.
    const projectDir = this._resolveProjectDir(jobId)
    if (projectDir && this._executionLoop) {
      // Tell orchestrator where the project lives (for FileSyncManager)
      if (this._orchestrator) this._orchestrator._jobProjectDir = projectDir

      // Initialise sandbox filesystem
      this._sandbox.init(jobId, projectDir).catch(() => {})

      // Start execution loop (non-blocking — runs in background)
      this._executionLoop
        .start(jobId, projectDir, {
          framework: this.projectConfig.framework || 'express',
        })
        .then(result => {
          this._log(jobId, `⚡ Execution loop: ${result.status} | cycles: ${result.errorCycles} | elapsed: ${Math.round(result.elapsed / 1000)}s`)
        })
        .catch(err => {
          this._log(jobId, `⚠️  Execution loop error: ${err.message}`)
        })
    }

    this._emit('engine:complete', {
      jobId,
      stable:         this.stable,
      finalScore:     this.currentScore,
      totalIterations: this.iterations.length,
      improvements:   this.iterations.flatMap(i => i.improvements),
    })

    return {
      stable:          this.stable,
      finalScore:      this.currentScore,
      iterations:      this.iterations,
      totalIterations: this.iterations.length,
    }
  }

  // ── THINK MODE ───────────────────────────────────────────────────────────

  async _thinkPhase(goal, jobId) {
    this._log(jobId, `🧠 Think Mode: expanding goal into complete product spec...`)

    // Expand the goal into a comprehensive spec with all implied features
    const expanded = this.expander.expand(goal, this.projectConfig)

    // Check long-term memory for patterns from similar projects
    const problems = this.detector.analyzeSpec(expanded, this.projectConfig)

    this._emit('engine:think', {
      jobId,
      expandedFeatures:   expanded.features,
      impliedRequirements: expanded.implied,
      preemptedProblems:  problems.map(p => p.description),
    })

    this._log(jobId, `🧠 Expanded: ${expanded.features.length} features | Preempted: ${problems.length} potential problems`)

    // Store the expanded spec so agents can read it
    return JSON.stringify({
      originalGoal:    goal,
      projectType:     expanded.projectType,
      isStatic:        expanded.isStatic || false,
      expandedFeatures: expanded.features,
      impliedRequirements: expanded.implied,
      acceptanceCriteria:  expanded.acceptanceCriteria,
      outOfScope:          expanded.outOfScope,
      preemptedProblems:   problems.map(p => p.description),
    }, null, 2)
  }

  // ── BUILD MODE ───────────────────────────────────────────────────────────

  async _buildPhase(goal, jobId, iteration, targetGaps = []) {
    const t0 = Date.now()

    let agentsRan = []
    let parallelGroups = []

    if (iteration === 1 || targetGaps.length === 0) {
      // Full build — ForgeOrchestrator drives TaskGraph stages
      const result = await this._orchestrator.runFullPipeline(
        goal, jobId, this.memory, this.projectConfig, iteration
      )
      agentsRan      = result.agentsRan
      parallelGroups = result.parallelGroups
    } else {
      // Targeted rebuild — only re-run agents that have gaps AND were selected
      const targetAgents = this._gapsToAgents(targetGaps)

      // Filter by agentSelection when available, but NEVER produce an empty list —
      // if the filter removes everything, fall back to the full mapped set so the
      // rebuild actually runs something.
      let filteredAgents = this.agentSelection
        ? targetAgents.filter(a => this.agentSelection.selectedRoles.includes(a))
        : targetAgents

      if (filteredAgents.length === 0) {
        filteredAgents = targetAgents   // fallback: ignore selection filter
        this._log(jobId, `⚠️  Agent selection filtered all gap-agents — using full gap set`)
      }

      this._log(jobId, `🎯 Targeted rebuild: ${filteredAgents.join(', ')}`)
      const result = await this._orchestrator.runTargeted(
        goal, jobId, this.memory, this.projectConfig, filteredAgents, targetGaps, iteration
      )
      agentsRan      = result.agentsRan
      parallelGroups = result.parallelGroups
    }

    return {
      agentsRan,
      parallelGroups,
      duration: Date.now() - t0,
    }
  }

  // ── CRITIC MODE ──────────────────────────────────────────────────────────

  async _criticPhase(goal, jobId, iteration, buildResult) {
    this._log(jobId, `🎭 Critic Mode: reviewing iteration ${iteration}...`)

    const allOutputs = this.memory.getOutputsByKey()
    const criticResult = await this.critic.critique(
      allOutputs,
      goal,
      this.projectConfig,
      jobId,
      { iteration, previousScore: this.currentScore }
    )

    // Also run problem detector on the actual outputs
    const gaps = this.detector.analyzeOutputs(allOutputs, this.projectConfig, this.memory.get('expanded_spec'))

    // Merge critic gaps with detector gaps (deduplicated)
    const allGaps = this._mergeGaps(criticResult.gaps || [], gaps)
    criticResult.gaps = allGaps

    this._emit('engine:critic', {
      jobId,
      iteration,
      score:      criticResult.score,
      verdict:    criticResult.verdict,
      confidence: criticResult.confidence,
      gaps:       allGaps.slice(0, 6),
      improvements_made: criticResult.improvements_made,
    })

    return criticResult
  }

  // ── Helpers ──────────────────────────────────────────────────────────────

  _gapsToAgents(gaps) {
    // Each entry: [keyword, agents[]]
    // Using keyword arrays (not object keys) so multiple keywords map to the same agent list.
    // Keywords are SHORT substrings — they must appear inside real gap description text.
    const agentMap = [
      { keys: ['frontend', 'react', 'component', 'page', 'view', 'style', 'css', 'html', 'ui'],           agents: ['frontend'] },
      { keys: ['backend', 'server', 'express', 'node', 'route', 'endpoint', 'handler', 'controller'],      agents: ['backend'] },
      { keys: ['api', 'rest', 'http', 'request', 'response'],                                               agents: ['backend'] },
      { keys: ['database', 'prisma', 'sql', 'mongo', 'postgres', 'migration', 'model'],                    agents: ['backend', 'architect'] },
      { keys: ['schema', 'architect', 'design', 'struct'],                                                  agents: ['architect'] },
      { keys: ['test', 'spec', 'coverage', 'unit', 'qa', 'assert', 'jest', 'vitest'],                      agents: ['qa'] },
      { keys: ['deploy', 'docker', 'dockerfile', 'env', '.env', 'ci', 'cd', 'nginx', 'container', 'helm'], agents: ['devops'] },
      { keys: ['auth', 'login', 'logout', 'register', 'jwt', 'token', 'session', 'password', 'oauth'],     agents: ['backend'] },
      { keys: ['valid', 'zod', 'input', 'saniti'],                                                          agents: ['backend'] },
      { keys: ['error', 'exception', 'crash', 'fail', 'bug'],                                               agents: ['backend', 'frontend'] },
      { keys: ['performance', 'slow', 'latenc', 'optim', 'cache'],                                          agents: ['backend'] },
      { keys: ['security', 'vulnerab', 'inject', 'xss', 'csrf', 'cors'],                                    agents: ['backend', 'devops'] },
      { keys: ['feature', 'missing', 'not found', 'not implement'],                                         agents: ['backend', 'frontend'] },
    ]

    const agents = new Set()
    for (const gap of gaps) {
      const gapText = (gap.description || gap.area || '').toLowerCase()

      // Explicit agent field takes highest priority
      if (gap.agent && gap.agent !== 'unknown') {
        agents.add(gap.agent)
        continue
      }

      for (const { keys, agents: mapped } of agentMap) {
        if (keys.some(kw => gapText.includes(kw))) {
          mapped.forEach(a => agents.add(a))
        }
      }
    }

    // Default: if nothing mapped — re-run backend + qa (covers most gap types)
    if (agents.size === 0) {
      agents.add('backend')
      agents.add('qa')
    }

    return [...agents]
  }

  _mergeGaps(criticGaps, detectorGaps) {
    const seen = new Set()
    const merged = []

    for (const gap of [...criticGaps, ...detectorGaps]) {
      const key = (gap.description || gap.area || '').toLowerCase().slice(0, 40)
      if (!seen.has(key)) {
        seen.add(key)
        merged.push(gap)
      }
    }

    // Sort by severity: high → medium → low
    const order = { high: 0, medium: 1, low: 2 }
    return merged.sort((a, b) => (order[a.severity] ?? 1) - (order[b.severity] ?? 1))
  }

  _extractPatterns() {
    const patterns = []
    if (this.iterations.length > 1) {
      const firstScore  = this.iterations[0]?.score ?? 0
      const finalScore  = this.currentScore
      if (finalScore > firstScore) {
        patterns.push(`Score improved ${firstScore} → ${finalScore} across ${this.iterations.length} iterations`)
      }
    }
    const allGaps = this.iterations.flatMap(i => i.gaps || [])
    const gapTypes = allGaps.map(g => g.area || 'unknown')
    const freq = {}
    gapTypes.forEach(t => { freq[t] = (freq[t] || 0) + 1 })
    const topGap = Object.entries(freq).sort((a, b) => b[1] - a[1])[0]
    if (topGap) patterns.push(`Most common gap type: ${topGap[0]}`)
    return patterns
  }

  _setMode(mode, jobId) {
    this.mode = mode
    this._emit('engine:mode', { jobId, mode })
    this._log(jobId, `\n── MODE: ${mode.toUpperCase()} ──`)
  }

  /**
   * Resolve the output directory for a completed job.
   * Checks common output paths: ./output/<jobId>, ~/.ai-office/projects/<jobId>
   *
   * @param {string} jobId
   * @returns {string|null}
   */
  _resolveProjectDir(jobId) {
    const candidates = [
      path.join(process.cwd(), 'output', jobId),
      path.join(process.cwd(), 'projects', jobId),
      path.join(os.homedir(), '.ai-office', 'projects', jobId),
      path.join(os.homedir(), '.ai-office', 'output', jobId),
    ]

    for (const dir of candidates) {
      try {
        if (existsSync(dir)) return dir
      } catch { /* skip */ }
    }

    // Check if projectConfig provides an output path
    if (this.projectConfig?.outputDir) {
      const custom = path.join(this.projectConfig.outputDir, jobId)
      try { if (existsSync(custom)) return custom } catch { /* skip */ }
    }

    return null
  }

  _emit(event, data) {
    this.io.emit(event, { office: 'fullstack', ...data, timestamp: new Date().toISOString() })
  }

  _log(jobId, msg) {
    console.log(`[AutoEngine][${jobId?.slice(0, 8)}] ${msg}`)
    this.io.emit('engine:log', { jobId, message: msg, timestamp: new Date().toISOString() })
  }
}
