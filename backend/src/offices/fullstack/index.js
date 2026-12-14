/**
 * Fullstack Dev Office — AUTONOMOUS ENGINE
 *
 * FLOW:
 *   DecisionEngine → lock projectConfig (framework, DB, ORM, auth…)
 *   TierSelector   → detect architecture tier (basic / production / scale)
 *   AutonomousEngine.run():
 *     THINK  — FeatureExpander expands goal into full spec
 *     BUILD  — ParallelExecutor runs agents (backend ∥ frontend)
 *     CRITIC — CriticAgent scores output, finds gaps
 *     Repeat until score ≥ STABILITY_THRESHOLD or MAX_ITERATIONS reached
 *   FileWriter  → write all outputs to disk
 *   Validator   → syntax + lint check, FixerAgent patches errors
 *   InfraManifest → generate INFRASTRUCTURE.md
 *   SelfCheckAgent → ForgeAI quality audit
 */
import {
  CEO, CEOReflection, ProductManager, Architect,
  FrontendDev, BackendDev, QATester, DevOps
} from './agents.js'
import { createMemory } from '../../memory-engine/chromaMemory.js'
import { FileWriter } from '../../output/fileWriter.js'
import { ProjectValidator } from '../../output/projectValidator.js'
import { FixerAgent } from '../../agents/FixerAgent.js'
import { SelfCheckAgent } from '../../agents/SelfCheckAgent.js'
import { extractCodeFiles } from '../../output/codeExtractor.js'
import { TierSelector } from '../../tier/index.js'
import { InfraManifest } from '../../output/infraManifest.js'
import { DecisionEngine }       from '../../forge/decisionEngine.js'
import { ProblemClassifier }    from '../../forge/problemClassifier.js'
import { ArchitectureGovernor } from '../../forge/architectureGovernor.js'
import { AgentSelector }        from '../../engine/agentSelector.js'
import { AutonomousEngine }     from '../../engine/autonomousEngine.js'
import { ForgeIntelligence }    from '../../intelligence/ForgeIntelligence.js'
import fs   from 'fs/promises'
import path from 'path'

// ─── FullstackOffice ──────────────────────────────────────────────────────────

export class FullstackOffice {
  constructor(llm, io) {
    this.io = io
    this.fileWriter = new FileWriter()
    this.validator = new ProjectValidator()
    this.fixer     = new FixerAgent(llm, io)
    this.selfCheck = new SelfCheckAgent(llm, io)

    // Instantiate all agents
    this.agents = {
      ceo:        new CEO(llm, io),
      ceo_review: new CEOReflection(llm, io),
      pm:         new ProductManager(llm, io),
      architect:  new Architect(llm, io),
      frontend:   new FrontendDev(llm, io),
      backend:    new BackendDev(llm, io),
      qa:         new QATester(llm, io),
      devops:     new DevOps(llm, io)
    }

    // Step → agent name mapping for UI display
    this.stepNames = {
      ceo: 'Victor', ceo_review: 'Victor', pm: 'Lisa',
      architect: 'Alex', frontend: 'Priya', backend: 'Marcus',
      qa: 'Sam', devops: 'Jordan'
    }
  }

  getAgentList() {
    // Return unique agents (ceo_review shares Victor with ceo)
    const seen = new Set()
    const list = []
    for (const [key, agent] of Object.entries(this.agents)) {
      if (!seen.has(agent.name)) {
        seen.add(agent.name)
        list.push({ name: agent.name, role: agent.role, emoji: agent.emoji, status: agent.status })
      }
    }
    return list
  }

  emit(event, data) {
    this.io.emit(event, {
      office: 'fullstack',
      ...data,
      timestamp: new Date().toISOString()
    })
  }

  // ─── Main execution loop ──────────────────────────────────────────────────

  async run(goal, jobId) {
    // Clear all agent conversation histories
    Object.values(this.agents).forEach(a => {
      try { a.clearMemory() } catch { /* non-blocking */ }
    })

    // Create fresh memory engine for this job (ChromaDB if CHROMA_URL set, else in-memory)
    let memory
    try {
      memory = await createMemory(jobId)
    } catch (err) {
      this._log(jobId, `⚠️  Memory creation failed: ${err.message} — using fallback in-memory store`)
      // Minimal in-memory fallback so the job doesn't crash
      const store = new Map()
      memory = {
        store: (key, val) => store.set(key, val),
        get: (key) => store.get(key) || '',
        getStats: () => ({ type: 'fallback', keys: store.size }),
        getOutputsByKey: () => Object.fromEntries(store),
      }
    }

    this.emit('office:start', { jobId, task: goal })
    this._log(jobId, `🏢 Fullstack Dev Office starting | Goal: ${goal.slice(0, 80)}...`)

    // ── ForgeAI Decision Engine — analyze goal → lock project config ──────────
    let projectConfig
    try {
      projectConfig = DecisionEngine.analyze(goal)
    } catch (err) {
      this._log(jobId, `⚠️  DecisionEngine failed: ${err.message} — using default config`)
      projectConfig = { framework: 'express', database: 'none', projectType: 'web-app', orm: 'none', auth: 'none' }
    }
    const configSummary = DecisionEngine.toSummary(projectConfig)
    memory.store('project_config', JSON.stringify(projectConfig), { agent: 'DecisionEngine', type: 'decision' })

    this._log(jobId, `🔒 Stack locked: ${configSummary}`)
    this.emit('forge:config', { jobId, config: projectConfig, summary: configSummary })

    // Propagate locked config to all agents so they enforce it
    Object.values(this.agents).forEach(a => {
      try { a.setProjectConfig(projectConfig) } catch { /* non-blocking */ }
    })
    try { this.fixer.setProjectConfig(projectConfig) } catch { /* non-blocking */ }
    try { this.selfCheck.setProjectConfig(projectConfig) } catch { /* non-blocking */ }

    // ── Problem Classification — classify BEFORE any architecture decision ───
    let classification, agentSelection, archDecision
    try {
      classification = ProblemClassifier.classify(goal)
    } catch (err) {
      this._log(jobId, `⚠️  ProblemClassifier failed: ${err.message} — using defaults`)
      classification = { complexity: 'medium', type: 'web-app', scale: 'single' }
    }

    try {
      agentSelection = AgentSelector.select(goal, projectConfig)
      archDecision   = agentSelection.archDecision
    } catch (err) {
      this._log(jobId, `⚠️  AgentSelector failed: ${err.message} — selecting all agents`)
      agentSelection = {
        selectedRoles: ['ceo', 'pm', 'architect', 'backend', 'frontend', 'qa', 'devops'],
        skippedRoles: [],
        archDecision: { tier: 'basic' },
        governorContext: '',
        reasoning: 'Fallback: all agents selected due to selector error',
      }
      archDecision = agentSelection.archDecision
    }

    // Store governor context so all agents see the minimalism mandate
    projectConfig.classification  = classification
    projectConfig.agentSelection  = agentSelection
    projectConfig.governorContext = agentSelection.governorContext
    memory.store('governor_mandate', agentSelection.governorContext || '',
      { agent: 'ArchitectureGovernor', type: 'decision' })

    this._log(jobId, `🧭 Problem classified: ${ProblemClassifier.toSummary(classification)}`)
    this._log(jobId, `👥 ${AgentSelector.toSummary(agentSelection)}`)

    this.emit('problem:classified', {
      jobId,
      complexity:   classification.complexity,
      type:         classification.type,
      scale:        classification.scale,
      archTier:     archDecision.tier,
      selectedRoles: agentSelection.selectedRoles,
      skippedRoles:  agentSelection.skippedRoles,
      reasoning:    agentSelection.reasoning,
    })

    // ── Tier detection ───────────────────────────────────────────────────────
    let tierResult
    try {
      tierResult = TierSelector.detect(goal)
    } catch (err) {
      this._log(jobId, `⚠️  TierSelector failed: ${err.message} — defaulting to basic`)
      tierResult = { tier: 'basic', reason: 'Fallback default', config: { modules: [] } }
    }
    const tierSummary = TierSelector.getSummary(tierResult)
    // Merge tier into project config
    projectConfig.tier = tierResult.tier
    memory.store('tier_info', tierSummary, { agent: 'Orchestrator', type: 'decision' })
    memory.store('tier_config', JSON.stringify(tierResult.config), { agent: 'Orchestrator', type: 'decision' })

    this._log(jobId, `🏗️  Architecture tier: ${tierResult.tier.toUpperCase()} | ${tierResult.reason}`)
    this.emit('tier:detected', {
      tier: tierResult.tier,
      reason: tierResult.reason,
      modules: tierResult.config.modules,
      jobId
    })

    // ── Autonomous Engine — Think → Build → Critic loop ──────────────────────
    let engine, engineResult, brain
    try {
      engine = new AutonomousEngine(this, projectConfig, memory, this.io, agentSelection)
      engineResult = await engine.run(goal, jobId)
      brain = engine.brain   // access brain for post-processing
    } catch (err) {
      this._log(jobId, `❌ AutonomousEngine fatal error: ${err.message}`)
      this.emit('engine:error', { jobId, error: err.message })
      // Provide minimal result so downstream steps can still attempt to salvage
      engineResult = { stable: false, finalScore: 0, totalIterations: 0, iterations: [] }
      brain = engine?.brain || null
    }

    this._log(jobId, `📦 Autonomous loop complete | Score: ${engineResult.finalScore}/10 | Iterations: ${engineResult.totalIterations} | Memory stats: ${JSON.stringify(memory.getStats())}`)

    // ── Write project files to disk ─────────────────────────────────────────
    const outputs = this._collectOutputs(memory)
    let projectInfo = null

    try {
      projectInfo = await this.fileWriter.writeProject(jobId, 'Fullstack Dev', goal, outputs)
      this.emit('project_saved', { jobId, ...projectInfo })
    } catch (e) {
      console.error('File write error:', e.message)
    }

    // ── Validation + auto-fix loop ──────────────────────────────────────────
    let validationResult = null
    if (projectInfo?.projectDir) {
      this.fixer.resetAttempts?.()
      this.emit('validation:start', { jobId, message: '🔍 Felix is checking the project...' })
      this.fixer.setStatus('thinking', 'Checking project...')

      validationResult = await this.validator.validate(projectInfo.projectDir, this.io, jobId)

      let fixAttempt = 0
      const MAX_FIX_ATTEMPTS = 3

      while (!validationResult.success && validationResult.errors?.length > 0 && fixAttempt < MAX_FIX_ATTEMPTS) {
        fixAttempt++
        this.emit('validation:errors', { jobId, errors: validationResult.errors })

        // Feed validation errors into brain so future iterations avoid them
        if (brain) brain.recordValidationError('backend', validationResult.errors)
        this.fixer.setStatus('working', `Fixing errors (attempt ${fixAttempt}/${MAX_FIX_ATTEMPTS})...`)

        const ctx = await this.validator.readProjectContext(projectInfo.projectDir)
        const fixedOutput = await this.fixer.fix(validationResult.errors, ctx, jobId)

        if (!fixedOutput) break

        const fixedFiles = extractCodeFiles('Felix', fixedOutput)
        if (Object.keys(fixedFiles).length === 0) break

        for (const [filePath, content] of Object.entries(fixedFiles)) {
          const fullPath = path.join(projectInfo.projectDir, filePath)
          await fs.mkdir(path.dirname(fullPath), { recursive: true })
          await fs.writeFile(fullPath, content, 'utf8')
        }

        this.emit('validation:fixed', {
          jobId,
          filesFixed: Object.keys(fixedFiles),
          message: `🔧 Fixed ${Object.keys(fixedFiles).length} file(s) (attempt ${fixAttempt})`
        })

        validationResult = await this.validator.validate(projectInfo.projectDir, this.io, jobId)
      }

      this.emit('validation:result', { jobId, ...validationResult })
      this.fixer.setStatus(validationResult.success ? 'done' : 'idle', '')
    }

    // ── Build infra manifest from all generated outputs ──────────────────────
    let infraManifest = null
    try {
      infraManifest = InfraManifest.build(outputs, tierResult.tier, goal)
      const infraMarkdown = InfraManifest.toMarkdown(infraManifest)

      // Store manifest as a project file
      if (projectInfo?.projectDir) {
        const manifestPath = path.join(projectInfo.projectDir, 'INFRASTRUCTURE.md')
        await fs.writeFile(manifestPath, infraMarkdown, 'utf8')
      }

      this.emit('infra:manifest', {
        jobId,
        tier: tierResult.tier,
        services: infraManifest.services,
        envVarCount: infraManifest.envVars.length,
        resources: infraManifest.resources,
        deploymentNotes: infraManifest.deploymentNotes
      })

      this._log(jobId, `📊 Infra manifest: ${infraManifest.services.length} services, ${infraManifest.envVars.length} env vars`)
    } catch (e) {
      this._log(jobId, `⚠️  Infra manifest generation failed: ${e.message}`)
    }

    // ── Self-Check Audit (ForgeAI quality gate) ───────────────────────────────
    let auditResult = null
    try {
      this._log(jobId, `🔬 Running ForgeAI self-check audit...`)
      this.emit('forge:audit_start', { jobId, message: '🔬 Self-check audit running...' })

      auditResult = await this.selfCheck.audit(outputs, goal, projectConfig, jobId)

      this._log(jobId, `🔬 Audit complete: ${auditResult.score}/10 — ${auditResult.verdict}`)
      this.emit('forge:audit_complete', {
        jobId,
        score:           auditResult.score,
        verdict:         auditResult.verdict,
        missing:         auditResult.missing,
        repairs_needed:  auditResult.repairs_needed,
        summary:         auditResult.summary,
      })
    } catch (e) {
      this._log(jobId, `⚠️  Self-check audit failed: ${e.message}`)
    }

    // Build final result
    const result = {
      jobId,
      office:     'fullstack',
      brainState: brain?.serialize() || null,
      task: goal,
      tier: tierResult.tier,
      tierReason: tierResult.reason,
      projectConfig,
      stackSummary: DecisionEngine.toSummary(projectConfig),
      outputs: {
        ceoBreif:      outputs['CEO-Brief']    || '',
        pmTasks:       outputs['PM-Tasks']     || '',
        architecture:  outputs['Architecture'] || '',
        frontendCode:  outputs['Frontend']     || '',
        backendCode:   outputs['Backend']      || '',
        qaReport:      outputs['QA-Report']    || '',
        deployConfig:  outputs['DevOps']       || ''
      },
      // Autonomous engine results
      engineResult: {
        stable:          engineResult.stable,
        finalScore:      engineResult.finalScore,
        totalIterations: engineResult.totalIterations,
        iterations:      engineResult.iterations,
      },
      infraManifest,
      auditResult,
      memoryStats: memory.getStats(),
      projectInfo,
      validationResult,
      completedAt: new Date().toISOString()
    }

    // ── ForgeIntelligence — learn from this build ─────────────────────────
    try {
      this._log(jobId, `🧬 ForgeAI: learning from build (score: ${engineResult.finalScore}/10)...`)
      await ForgeIntelligence.learn(result, projectConfig, brain, this.io)
      result.intelligenceStats = ForgeIntelligence.getFullStats()
    } catch (e) {
      this._log(jobId, `⚠️  ForgeIntelligence learning failed: ${e.message}`)
    }

    this.emit('office:complete', { jobId, result })
    return result
  }

  // ─── Output collection ────────────────────────────────────────────────────

  /**
   * Map memory keys to the named output keys the FileWriter expects.
   */
  _collectOutputs(memory) {
    return {
      'CEO-Brief':   memory.get('victor_output')  || '',
      'PM-Tasks':    memory.get('lisa_output')    || '',
      'Architecture': memory.get('alex_output')   || '',
      'Frontend':    memory.get('priya_output')   || '',
      'Backend':     memory.get('marcus_output')  || '',
      'QA-Report':   memory.get('sam_output')     || '',
      'DevOps':      memory.get('jordan_output')  || ''
    }
  }

  // ─── Logging ──────────────────────────────────────────────────────────────

  _log(jobId, message) {
    console.log(`[${jobId?.slice(0, 8)}] ${message}`)
  }
}
