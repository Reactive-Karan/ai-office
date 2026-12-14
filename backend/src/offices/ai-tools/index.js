/**
 * AI Solutions Office — Execution Mode
 *
 * The AI Solutions Office is ForgeAI's automation & integration arm.
 * It doesn't just design systems — it BUILDS them.
 *
 * Pipeline:
 *   Nova     → Problem analysis + strategy selection
 *   Echo     → System architecture + 3-tier design
 *   Zara     → Real artifacts (n8n JSON / runnable code / config files)
 *   Rex      → Failure analysis + security audit + quality score
 *   Sage     → Complete README + exact setup steps
 *
 * Output:
 *   - n8n workflow JSON (importable directly)
 *   - Node.js implementation files (runnable)
 *   - .env.example + package.json
 *   - Full documentation with exact commands
 */

import { SolutionsAnalyst, IntegrationDesigner, SolutionsBuilder, AIEvaluator, SolutionsDocs } from './agents.js'
import { FileWriter } from '../../output/fileWriter.js'
import { ProjectValidator } from '../../output/projectValidator.js'
import { FixerAgent } from '../../agents/FixerAgent.js'
import { extractCodeFiles } from '../../output/codeExtractor.js'
import fs from 'fs/promises'
import path from 'path'

export class AIToolsOffice {
  constructor(llm, io) {
    this.io  = io
    this.llm = llm

    this.fileWriter = new FileWriter()
    this.validator  = new ProjectValidator()
    this.fixer      = new FixerAgent(llm, io)

    this.agents = {
      analyst:   new SolutionsAnalyst(llm, io),
      designer:  new IntegrationDesigner(llm, io),
      builder:   new SolutionsBuilder(llm, io),
      evaluator: new AIEvaluator(llm, io),
      docs:      new SolutionsDocs(llm, io),
    }
  }

  // ── Public interface ────────────────────────────────────────────────────────

  getAgentList() {
    return Object.values(this.agents).map(a => ({
      name: a.name, role: a.role, emoji: a.emoji, status: a.status,
    }))
  }

  emit(event, data) {
    this.io.emit(event, { office: 'ai-tools', ...data, timestamp: new Date().toISOString() })
  }

  // ── Main execution pipeline ─────────────────────────────────────────────────

  async run(task, jobId) {
    const { analyst, designer, builder, evaluator, docs } = this.agents

    // Reset agent memory from any previous run
    Object.values(this.agents).forEach(a => a.clearMemory())

    this.emit('office:start', { jobId, task })
    this._log(jobId, `🚀 AI Solutions Office activated`)
    this._log(jobId, `📋 Task: ${task.slice(0, 120)}`)

    // ── STEP 1: Nova — Problem Analysis + Strategy ──────────────────────────
    this._handoff(jobId, 'System', analyst.name, 'Analysing problem and selecting strategy')
    this.emit('agent_started', { step: 1, agent: analyst.name, role: analyst.role, emoji: analyst.emoji, jobId })

    const analysisResponse = await this._runAgent(analyst, task, '', jobId, 1)
    const analysisOut      = this._out(analysisResponse)
    const strategy         = this._extractField(analysisResponse, 'decision') || 'hybrid'
    const complexity       = this._extractField(analysisResponse, 'complexity') || 'moderate'
    const tools            = this._extractField(analysisResponse, 'tools') || []
    const assumptions      = this._extractField(analysisResponse, 'assumptions') || []

    this.emit('task_completed', { step: 1, agent: analyst.name, jobId })
    this._log(jobId, `🔬 Strategy: ${strategy} | Complexity: ${complexity}`)
    this.emit('solutions:strategy', {
      jobId, strategy, complexity,
      tools:       Array.isArray(tools) ? tools : [tools],
      assumptions: Array.isArray(assumptions) ? assumptions : [assumptions],
    })

    // ── STEP 2: Echo — System Architecture Design ───────────────────────────
    this._handoff(jobId, analyst.name, designer.name, 'Designing system architecture')
    this.emit('agent_started', { step: 2, agent: designer.name, role: designer.role, emoji: designer.emoji, jobId })

    const designContext = this._buildContext({
      'PROBLEM ANALYSIS': analysisOut,
      'STRATEGY':         strategy,
      'COMPLEXITY':       complexity,
      'ASSUMPTIONS':      assumptions.join('\n'),
    })

    const designResponse  = await this._runAgent(designer, task, designContext, jobId, 2)
    const designOut       = this._out(designResponse)
    const tierRec         = this._extractField(designResponse, 'tier_recommendation') || '2'
    const components      = this._extractField(designResponse, 'components') || []
    const architecture    = this._extractField(designResponse, 'architecture') || ''

    this.emit('task_completed', { step: 2, agent: designer.name, jobId })
    this._log(jobId, `🔌 Architecture ready | Tier recommendation: ${tierRec} | Components: ${components.length}`)
    this.emit('solutions:design', {
      jobId, architecture, tierRecommendation: tierRec,
      components: Array.isArray(components) ? components : [components],
    })

    // ── STEP 3: Zara — Build Real Artifacts ─────────────────────────────────
    this._handoff(jobId, designer.name, builder.name, 'Building implementation artifacts')
    this.emit('agent_started', { step: 3, agent: builder.name, role: builder.role, emoji: builder.emoji, jobId })

    const buildContext = this._buildContext({
      'PROBLEM ANALYSIS':    analysisOut,
      'STRATEGY':            strategy,
      'SYSTEM ARCHITECTURE': designOut,
      'TIER TO BUILD':       `Build Tier ${tierRec} (${this._tierLabel(tierRec)})`,
      'TOOL LIST':           Array.isArray(tools) ? tools.join(', ') : tools,
    })

    const buildResponse  = await this._runAgent(builder, task, buildContext, jobId, 3)
    const buildOut       = this._out(buildResponse)
    const filesGenerated = this._extractField(buildResponse, 'files_generated') || []
    const runCommand     = this._extractField(buildResponse, 'run_command') || 'npm install && node src/server.js'
    const envVars        = this._extractField(buildResponse, 'env_vars_required') || []

    this.emit('task_completed', { step: 3, agent: builder.name, jobId })
    this._log(jobId, `🧠 Built: ${Array.isArray(filesGenerated) ? filesGenerated.length : '?'} file(s) | Run: ${runCommand}`)
    this.emit('solutions:built', {
      jobId, filesGenerated, runCommand, envVars,
      hasN8nWorkflow: buildOut.includes('n8n-workflow.json') || buildOut.includes('"nodes"'),
      hasCode:        buildOut.includes('src/') || buildOut.includes('package.json'),
    })

    // ── STEP 4: Rex — Validate + Security Audit ─────────────────────────────
    this._handoff(jobId, builder.name, evaluator.name, 'Validating solution + security audit')
    this.emit('agent_started', { step: 4, agent: evaluator.name, role: evaluator.role, emoji: evaluator.emoji, jobId })

    const evalContext = this._buildContext({
      'SYSTEM DESIGN':       designOut,
      'IMPLEMENTATION':      buildOut,
      'FILES GENERATED':     Array.isArray(filesGenerated) ? filesGenerated.join(', ') : '',
      'ENV VARS REQUIRED':   Array.isArray(envVars) ? envVars.join(', ') : '',
    })

    const evalResponse    = await this._runAgent(evaluator, task, evalContext, jobId, 4)
    const evalOut         = this._out(evalResponse)
    const qualityScore    = this._extractField(evalResponse, 'score') || 7
    const readiness       = this._extractField(evalResponse, 'decision') || 'ready'
    const criticalIssues  = this._extractField(evalResponse, 'critical_issues') || []
    const warnings        = this._extractField(evalResponse, 'warnings') || []

    this.emit('task_completed', { step: 4, agent: evaluator.name, jobId })
    this._log(jobId, `📊 Quality: ${qualityScore}/10 | Status: ${readiness} | Issues: ${criticalIssues.length}`)
    this.emit('solutions:validated', {
      jobId, qualityScore, readiness,
      criticalIssues: Array.isArray(criticalIssues) ? criticalIssues : [],
      warnings:       Array.isArray(warnings) ? warnings : [],
    })

    // ── STEP 5: Sage — Full Documentation ───────────────────────────────────
    this._handoff(jobId, evaluator.name, docs.name, 'Writing complete documentation')
    this.emit('agent_started', { step: 5, agent: docs.name, role: docs.role, emoji: docs.emoji, jobId })

    const docsContext = this._buildContext({
      'PROBLEM ANALYSIS':  analysisOut,
      'SYSTEM DESIGN':     designOut,
      'IMPLEMENTATION':    buildOut,
      'VALIDATION REPORT': evalOut,
      'RUN COMMAND':       runCommand,
      'ENV VARS':          Array.isArray(envVars) ? envVars.join('\n') : '',
      'QUALITY SCORE':     `${qualityScore}/10`,
    })

    const docsResponse = await this._runAgent(docs, task, docsContext, jobId, 5)
    const docsOut      = this._out(docsResponse)

    this.emit('task_completed', { step: 5, agent: docs.name, jobId })
    this._log(jobId, `📝 Documentation complete`)

    // ── Write project to disk ────────────────────────────────────────────────
    let projectInfo = null
    try {
      projectInfo = await this.fileWriter.writeProject(jobId, 'AI Solutions', task, {
        'analysis':        analysisOut,
        'system-design':   designOut,
        'implementation':  buildOut,
        'validation':      evalOut,
        'documentation':   docsOut,
      })

      this._log(jobId, `💾 Project written to disk: ${projectInfo?.projectDir || '?'}`)
      this.emit('project_saved', { jobId, ...projectInfo })
    } catch (e) {
      this._log(jobId, `⚠️ File write error: ${e.message}`)
    }

    // ── Validation + Auto-fix (for code projects) ────────────────────────────
    let validationResult = null
    if (projectInfo?.projectDir) {
      const detectedType = this.validator._detectType(projectInfo.projectDir)

      if (detectedType !== 'none') {
        this.emit('validation:start', { jobId, message: '🔍 Checking generated code...' })
        this.fixer.setStatus('thinking', 'Checking project...')

        validationResult = await this.validator.validate(projectInfo.projectDir, this.io, jobId)

        if (!validationResult.success && validationResult.errors.length > 0) {
          this.emit('validation:errors', { jobId, errors: validationResult.errors })
          this._log(jobId, `🔧 ${validationResult.errors.length} error(s) detected — auto-fixing`)
          this.fixer.setStatus('working', 'Fixing errors...')

          const ctx        = await this.validator.readProjectContext(projectInfo.projectDir)
          const fixedOutput = await this.fixer.fix(validationResult.errors, ctx, jobId)
          const fixedFiles  = extractCodeFiles('Rex', fixedOutput)

          for (const [filePath, content] of Object.entries(fixedFiles)) {
            const fullPath = path.join(projectInfo.projectDir, filePath)
            await fs.mkdir(path.dirname(fullPath), { recursive: true })
            await fs.writeFile(fullPath, content, 'utf8')
          }

          this.emit('validation:fixed', {
            jobId,
            filesFixed: Object.keys(fixedFiles),
            message:    `🔧 Fixed ${Object.keys(fixedFiles).length} file(s)`,
          })

          // Re-validate after fix
          validationResult = await this.validator.validate(projectInfo.projectDir, this.io, jobId)
          this.emit('validation:result', { jobId, ...validationResult })
          this.fixer.setStatus('done', '')
        } else {
          this.emit('validation:result', { jobId, ...validationResult })
          this.fixer.setStatus('idle', '')
        }
      }
    }

    // ── Final result ─────────────────────────────────────────────────────────
    const result = {
      jobId,
      office:  'ai-tools',
      task,
      outputs: {
        analysis:       analysisOut,
        'system-design': designOut,
        implementation: buildOut,
        validation:     evalOut,
        documentation:  docsOut,
      },
      intelligence: {
        strategy,
        complexity,
        tools:          Array.isArray(tools) ? tools : [],
        tierBuilt:      tierRec,
        qualityScore,
        readiness,
        filesGenerated: Array.isArray(filesGenerated) ? filesGenerated : [],
        runCommand,
        envVars:        Array.isArray(envVars) ? envVars : [],
        criticalIssues: Array.isArray(criticalIssues) ? criticalIssues : [],
        warnings:       Array.isArray(warnings) ? warnings : [],
      },
      projectInfo,
      validationResult,
      completedAt: new Date().toISOString(),
    }

    this.emit('office:complete', { jobId, result })
    this._log(jobId, `✅ AI Solutions Office complete | Quality: ${qualityScore}/10 | Strategy: ${strategy}`)

    return result
  }

  // ── Helpers ─────────────────────────────────────────────────────────────────

  /**
   * Run an agent with structured error handling.
   * If the agent throws, returns a fallback response object so the pipeline continues.
   */
  async _runAgent(agent, task, context, jobId, step) {
    try {
      return await agent.run(task, context, { jobId })
    } catch (err) {
      this._log(jobId, `⚠️ ${agent.name} (step ${step}) threw: ${err.message}`)
      return {
        status:      'fail',
        output:      `[${agent.name} error: ${err.message}]`,
        analysis:    '',
        decision:    '',
        confidence:  0,
        next_action: null,
      }
    }
  }

  /**
   * Extract the output string from a run() response.
   * Handles both structured response objects and legacy plain strings.
   */
  _out(response) {
    if (typeof response === 'string') return response
    return response?.output || ''
  }

  /**
   * Extract a specific field from a structured agent response.
   * Tries response[field] first, then falls back to null.
   */
  _extractField(response, field) {
    if (typeof response === 'object' && response !== null) {
      return response[field] ?? null
    }
    return null
  }

  /**
   * Build a structured context string for agent prompts.
   * @param {Record<string, string>} sections
   */
  _buildContext(sections) {
    return Object.entries(sections)
      .filter(([, v]) => v && String(v).trim())
      .map(([k, v]) => `## ${k}\n${v}`)
      .join('\n\n---\n\n')
  }

  /**
   * Emit a handoff event between agents.
   */
  _handoff(jobId, from, to, task) {
    this.emit('handoff_created', { from, to, task, jobId })
    this._log(jobId, `🔀 ${from} → ${to}: ${task}`)
  }

  /**
   * Emit a log message.
   */
  _log(jobId, msg) {
    console.log(`[AISolutionsOffice][${jobId?.slice(0, 8)}] ${msg}`)
    this.io.emit('engine:log', { jobId, message: msg, timestamp: new Date().toISOString() })
  }

  /**
   * Map tier number to human label.
   */
  _tierLabel(tier) {
    const labels = { '1': 'Simple / Fast Setup', '2': 'Scalable / Production-Ready', '3': 'AI-Powered / Advanced' }
    return labels[String(tier)] || 'Production-Ready'
  }
}
