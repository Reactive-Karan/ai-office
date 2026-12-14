/**
 * Orchestrator — ADAPTIVE VERSION
 *
 * The orchestrator is the brain of the system. It does NOT run agent logic
 * itself — that belongs to each Office. The orchestrator's job is:
 *
 *   1. Route tasks to the correct office type
 *   2. Manage job lifecycle (create, track, complete, error)
 *   3. Handle "continue project" requests
 *   4. Report system health
 *
 * Key principle: Orchestrator = routing + lifecycle. Offices = execution logic.
 * The loop-based adaptive execution lives in FullstackOffice (and future offices).
 */
import { v4 as uuid } from 'uuid'
import { FullstackOffice } from '../offices/fullstack/index.js'
import { AIToolsOffice } from '../offices/ai-tools/index.js'
import { ContentOffice } from '../offices/content/index.js'
import { SolutionArchitectOffice } from '../offices/solution-architect/index.js'
import { LLMAdapter } from '../llm/adapter.js'
import { ProjectValidator } from '../output/projectValidator.js'

const OFFICE_LABELS = {
  fullstack:            '💻 Fullstack Dev Office',
  'ai-tools':           '🤖 Solutions & AI Office',
  content:              '✍️ Content Factory',
  'solution-architect': '🏛️ Solution Architect Office'
}

// Keywords that map to each office type (used for routing heuristic)
const OFFICE_KEYWORDS = {
  fullstack:            ['web app', 'website', 'dashboard', 'api', 'saas', 'mobile app', 'frontend', 'backend', 'fullstack', 'react', 'node', 'express', 'database', 'crud', 'rest', 'graphql'],
  'ai-tools':           ['ai', 'automation', 'n8n', 'workflow', 'chatbot', 'bot', 'llm', 'whatsapp', 'integration', 'pipeline', 'openai', 'claude', 'gpt', 'agent', 'scraper'],
  content:              ['blog', 'article', 'content', 'seo', 'copywriting', 'newsletter', 'social media', 'marketing', 'post', 'write', 'copy', 'landing page text'],
  'solution-architect': ['design system', 'architect', 'architecture', 'system design', 'design a', 'plan a', 'how to build', 'what tech', 'tech stack for', 'which tools']
}

export class Orchestrator {
  constructor(io) {
    this.io = io
    this.jobs = new Map()
    this.llm = new LLMAdapter()

    this.offices = {
      fullstack:            new FullstackOffice(this.llm, io),
      'ai-tools':           new AIToolsOffice(this.llm, io),
      content:              new ContentOffice(this.llm, io),
      'solution-architect': new SolutionArchitectOffice(this.llm, io)
    }

    console.log(`🧠 Orchestrator online | LLM: ${this.llm.provider} / ${this.llm.model}`)
    console.log(`📋 Offices: ${Object.keys(this.offices).join(', ')}`)
    console.log(`🔄 Execution: adaptive loop (fullstack, sa) | pipeline (ai-tools, content)`)
  }

  // ─── Office detection ──────────────────────────────────────────────────────

  /**
   * Detect which office should handle a task.
   *
   * First tries keyword heuristic (fast, no LLM call).
   * Falls back to LLM classification if heuristic is inconclusive.
   */
  async detectOffice(task) {
    const taskLower = task.toLowerCase()

    // Fast heuristic: count keyword matches per office
    const scores = {}
    for (const [office, keywords] of Object.entries(OFFICE_KEYWORDS)) {
      scores[office] = keywords.filter(kw => taskLower.includes(kw)).length
    }

    const maxScore = Math.max(...Object.values(scores))
    const winner = Object.entries(scores).find(([, s]) => s === maxScore)

    if (maxScore >= 2) {
      // Strong heuristic match — no LLM needed
      console.log(`[Orchestrator] Heuristic routing: ${winner[0]} (score: ${maxScore})`)
      return winner[0]
    }

    // Inconclusive — ask LLM
    const prompt = `You are an office router. Given a task, decide which office should handle it.

Offices:
- fullstack: Building web apps, websites, APIs, dashboards, mobile apps, SaaS products, any project that needs coding
- ai-tools: Creating AI tools, automation workflows, n8n flows, WhatsApp bots, API integrations, chatbots, LLM pipelines
- content: Writing blog posts, articles, social media, newsletters, copy, SEO content, marketing material
- solution-architect: Designing system architectures, tech stack consulting, architecture reviews, planning how to build something

Task: "${task}"

Reply with ONLY one word: "fullstack", "ai-tools", "content", or "solution-architect"`

    try {
      const result = await this.llm.chat([{ role: 'user', content: prompt }])
      const c = result.trim().toLowerCase()
      if (c.includes('solution-architect') || c.includes('architect')) return 'solution-architect'
      if (c.includes('fullstack')) return 'fullstack'
      if (c.includes('content'))  return 'content'
      if (c.includes('ai-tools') || c.includes('ai tools')) return 'ai-tools'
      return 'fullstack'
    } catch {
      return 'fullstack' // safe default
    }
  }

  // ─── Job management ───────────────────────────────────────────────────────

  async startJob(task, officeType = null) {
    const jobId = uuid()

    this.io.emit('orchestrator:thinking', {
      jobId,
      task,
      message: officeType
        ? `Routing to ${OFFICE_LABELS[officeType]}...`
        : '🧠 Analysing your task...',
      timestamp: new Date().toISOString()
    })

    const office = officeType || await this.detectOffice(task)

    this.io.emit('orchestrator:route', {
      jobId,
      office,
      message: `Routing to ${OFFICE_LABELS[office]}`,
      timestamp: new Date().toISOString()
    })

    const job = {
      id: jobId,
      task,
      office,
      status: 'running',
      startedAt: new Date().toISOString(),
      result: null
    }
    this.jobs.set(jobId, job)

    // Fire and forget — progress tracked via Socket.io events
    this.offices[office].run(task, jobId)
      .then(result => {
        job.status = 'done'
        job.result = result
        job.completedAt = new Date().toISOString()
        job.duration = Date.now() - new Date(job.startedAt).getTime()

        console.log(`[Orchestrator] Job ${jobId.slice(0, 8)} completed in ${(job.duration / 1000).toFixed(1)}s`)

        this.io.emit('orchestrator:done', {
          jobId,
          office,
          result,
          timestamp: new Date().toISOString()
        })
      })
      .catch(err => {
        job.status = 'error'
        job.error = err.message
        job.completedAt = new Date().toISOString()

        console.error(`[Orchestrator] Job ${jobId.slice(0, 8)} failed:`, err)

        this.io.emit('orchestrator:error', {
          jobId,
          error: err.message,
          timestamp: new Date().toISOString()
        })
      })

    return jobId
  }

  /**
   * Continue an existing project with a new instruction.
   * Loads the existing project files as context before running again.
   */
  async continueJob(originalJobId, newInstruction) {
    const originalJob = this.jobs.get(originalJobId)
    if (!originalJob) throw new Error('Original job not found')

    const jobId = uuid()
    const office = originalJob.office || 'fullstack'
    const projectDir = originalJob.result?.projectInfo?.projectDir

    this.io.emit('orchestrator:thinking', {
      jobId,
      task: newInstruction,
      message: `📂 Loading project context from "${originalJob.task.slice(0, 50)}..."`,
      timestamp: new Date().toISOString()
    })

    let existingContext = ''
    if (projectDir) {
      const validator = new ProjectValidator()
      existingContext = await validator.readProjectContext(projectDir)
    }

    const task = `CONTINUE EXISTING PROJECT: "${originalJob.task}"

WHAT TO DO NOW: ${newInstruction}

EXISTING PROJECT FILES:
${existingContext}

Instructions:
- Build on the existing code — do not start from scratch
- Only output files that need to be CHANGED or ADDED
- Keep the same tech stack and architecture
- Do NOT regenerate files that don't need changes`

    this.io.emit('orchestrator:route', {
      jobId,
      office,
      message: `Continuing in ${OFFICE_LABELS[office]}`,
      timestamp: new Date().toISOString()
    })

    const job = {
      id: jobId,
      task: `[CONTINUE] ${newInstruction}`,
      office,
      status: 'running',
      continuesFrom: originalJobId,
      startedAt: new Date().toISOString(),
      result: null
    }
    this.jobs.set(jobId, job)

    this.offices[office].run(task, jobId)
      .then(result => {
        job.status = 'done'
        job.result = result
        job.completedAt = new Date().toISOString()
        this.io.emit('orchestrator:done', { jobId, office, result, timestamp: new Date().toISOString() })
      })
      .catch(err => {
        job.status = 'error'
        job.error = err.message
        job.completedAt = new Date().toISOString()
        this.io.emit('orchestrator:error', { jobId, error: err.message, timestamp: new Date().toISOString() })
      })

    return jobId
  }

  // ─── Queries ──────────────────────────────────────────────────────────────

  getJob(jobId) {
    return this.jobs.get(jobId) || null
  }

  getAllJobs() {
    return Array.from(this.jobs.values())
  }

  getOfficeStatus() {
    return {
      fullstack:            this.offices.fullstack.getAgentList(),
      'ai-tools':           this.offices['ai-tools'].getAgentList(),
      content:              this.offices.content.getAgentList(),
      'solution-architect': this.offices['solution-architect'].getAgentList()
    }
  }
}
