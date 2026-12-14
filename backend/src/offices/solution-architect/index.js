/**
 * Solution Architect Office
 *
 * Converts vague user problems into concrete system architectures
 * BEFORE any development begins.
 *
 * Flow:
 *   ProblemAnalyst → SolutionArchitect
 *
 * Can be run standalone (user selects "solution-architect" office)
 * OR as a pre-step before fullstack/ai-tools development.
 *
 * Output: Structured JSON architecture + markdown breakdown saved to disk.
 */
import { ProblemAnalyst, SolutionArchitect } from './agents.js'
import { createMemory } from '../../memory-engine/chromaMemory.js'
import { FileWriter } from '../../output/fileWriter.js'

const STEPS = {
  analyst: {
    agent: 'analyst',
    task: (goal) => `Analyze this problem and decompose it into structured requirements:\n\n${goal}`,
    contextKeys: [],
    onSuccess: 'architect',
    onFail: 'analyst',
    maxVisits: 2
  },
  architect: {
    agent: 'architect',
    task: () => 'Design the complete system architecture based on the problem analysis.',
    contextKeys: ['diana_output'],
    onSuccess: null,
    onFail: 'architect',
    maxVisits: 2
  }
}

const MAX_ITERATIONS = 8

export class SolutionArchitectOffice {
  constructor(llm, io) {
    this.io = io
    this.fileWriter = new FileWriter()
    this.agents = {
      analyst:  new ProblemAnalyst(llm, io),
      architect: new SolutionArchitect(llm, io)
    }
  }

  getAgentList() {
    return Object.values(this.agents).map(a => ({
      name: a.name, role: a.role, emoji: a.emoji, status: a.status
    }))
  }

  emit(event, data) {
    this.io.emit(event, {
      office: 'solution-architect',
      ...data,
      timestamp: new Date().toISOString()
    })
  }

  async run(goal, jobId) {
    Object.values(this.agents).forEach(a => a.clearMemory())

    const memory = await createMemory(jobId)
    this.emit('office:start', { jobId, task: goal })

    let currentStep = 'analyst'
    let iteration = 0
    const visitCounts = {}

    while (currentStep && iteration < MAX_ITERATIONS) {
      iteration++

      const stepConfig = STEPS[currentStep]
      if (!stepConfig) break

      const agent = this.agents[stepConfig.agent]
      visitCounts[currentStep] = (visitCounts[currentStep] || 0) + 1

      if (visitCounts[currentStep] > stepConfig.maxVisits) {
        this._log(jobId, `Loop detected on "${currentStep}" — forcing completion`)
        currentStep = stepConfig.onSuccess || null
        continue
      }

      this.emit('agent_started', {
        step: iteration,
        agent: agent.name,
        role: agent.role,
        emoji: agent.emoji,
        jobId
      })

      let response
      try {
        response = await agent.run(
          stepConfig.task(goal, memory),
          memory,
          { jobId, contextKeys: stepConfig.contextKeys }
        )
      } catch (err) {
        response = { status: 'fail', output: '', issues: [err.message], severity: 'high', next_action: null, confidence: 0 }
      }

      this.emit('task_completed', { step: iteration, agent: agent.name, jobId })

      if (response.status === 'fail') {
        const retryTarget = visitCounts[currentStep] >= 2
          ? (stepConfig.onSuccess || null)
          : (stepConfig.onFail || currentStep)
        this.emit('task_failed', { agent: agent.name, reason: response.issues?.join(', '), severity: response.severity, jobId })
        currentStep = retryTarget
      } else {
        const nextStep = (response.next_action && STEPS[response.next_action])
          ? response.next_action
          : (stepConfig.onSuccess || null)

        if (nextStep && nextStep !== currentStep) {
          const nextAgent = this.agents[STEPS[nextStep]?.agent]
          if (nextAgent) this.emit('handoff_created', { from: agent.name, to: nextAgent.name, jobId })
        }

        currentStep = nextStep
      }
    }

    // Parse the architect's output — it should be JSON
    const rawArchOutput = memory.get('morgan_output') || ''
    let architectureData = null
    try {
      const jsonMatch = rawArchOutput.match(/\{[\s\S]*\}/)
      if (jsonMatch) architectureData = JSON.parse(jsonMatch[0])
    } catch {
      architectureData = null
    }

    // Write outputs to disk
    let projectInfo = null
    try {
      projectInfo = await this.fileWriter.writeProject(jobId, 'Solution Architect', goal, {
        'Problem-Analysis': memory.get('diana_output') || '',
        'Architecture-Design': rawArchOutput
      })
      this.emit('project_saved', { jobId, ...projectInfo })
    } catch (e) {
      console.error('SA file write error:', e.message)
    }

    const result = {
      jobId,
      office: 'solution-architect',
      task: goal,
      outputs: {
        problemAnalysis: memory.get('diana_output') || '',
        architectureRaw: rawArchOutput,
        architecture: architectureData
      },
      projectInfo,
      completedAt: new Date().toISOString()
    }

    this.emit('office:complete', { jobId, result })
    return result
  }

  _log(jobId, message) {
    console.log(`[SA:${jobId?.slice(0, 8)}] ${message}`)
  }
}
