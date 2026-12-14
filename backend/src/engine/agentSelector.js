/**
 * AgentSelector — Selects the minimum viable set of agents per problem.
 *
 * Instead of always running all 8 agents, this module assembles the perfect
 * team for each specific task — like a smart engineering manager.
 *
 *   trivial  → [ceo, frontend]                    (2 agents)
 *   simple   → [ceo, backend, frontend]            (3 agents)  or
 *              [ceo, backend]                      (CLI/script)
 *   moderate → [ceo, pm, architect, backend, frontend, qa]  (6 agents)
 *   complex  → [ceo, pm, architect, backend, frontend, qa, devops]  (7-8 agents)
 *
 * Rules enforced:
 *   - NO backend agent if no server is needed
 *   - NO QA agent for trivial/non-testable outputs
 *   - NO DevOps unless deployment is part of the requirement
 *   - NO Architect for simple tasks (waste of tokens)
 *   - Zero-agent path: trivial static → just describe the output, no agent needed
 *
 * Agent dependency graph (DAG — not linear):
 *   ceo → pm → architect → [backend ∥ frontend] → qa → devops
 *   But only the SELECTED agents run. Others are skipped entirely.
 */

import { ProblemClassifier }   from '../forge/problemClassifier.js'
import { ArchitectureGovernor } from '../forge/architectureGovernor.js'

// ── Agent role metadata ───────────────────────────────────────────────────────

const AGENT_META = {
  ceo:        { name: 'Victor', weight: 1, required: true,  deps: [] },
  pm:         { name: 'Lisa',   weight: 2, required: false, deps: ['ceo'] },
  ceo_review: { name: 'Victor', weight: 3, required: false, deps: ['pm'] },
  architect:  { name: 'Alex',   weight: 4, required: false, deps: ['pm'] },
  backend:    { name: 'Marcus', weight: 5, required: false, deps: ['architect'] },
  frontend:   { name: 'Priya',  weight: 5, required: false, deps: ['architect'] },
  qa:         { name: 'Sam',    weight: 6, required: false, deps: ['backend', 'frontend'] },
  devops:     { name: 'Jordan', weight: 7, required: false, deps: ['qa'] },
}

// ── AgentSelector ─────────────────────────────────────────────────────────────

export class AgentSelector {

  /**
   * Select the agents required for a goal.
   *
   * @param {string} goal
   * @param {object} projectConfig  — from DecisionEngine.analyze()
   * @returns {AgentSelection}
   */
  static select(goal, projectConfig = {}) {
    const classification = ProblemClassifier.classify(goal)
    const archDecision   = ArchitectureGovernor.decide(classification)

    const selectedRoles  = this._resolveRoles(archDecision, classification, projectConfig)
    const pipeline       = this._buildPipeline(selectedRoles)
    const skippedRoles   = Object.keys(AGENT_META).filter(r => !selectedRoles.includes(r))

    return {
      classification,
      archDecision,
      selectedRoles,
      skippedRoles,
      pipeline,          // ordered execution plan with parallel groups
      agentCount:        selectedRoles.length,
      isTrivial:         classification.complexity === 'trivial',
      isZeroAgent:       classification.complexity === 'trivial' && classification.type === 'static' && !classification.needsBackend,
      reasoning:         this._buildReasoning(selectedRoles, skippedRoles, classification),
      governorContext:   ArchitectureGovernor.toPromptSection(archDecision, classification),
    }
  }

  /**
   * Get a concise selection summary for logging / UI.
   */
  static toSummary(selection) {
    return (
      `Selected ${selection.agentCount} agents: [${selection.selectedRoles.join(', ')}] | ` +
      `Skipped: [${selection.skippedRoles.join(', ')}] | ` +
      ArchitectureGovernor.toSummary(selection.archDecision)
    )
  }

  // ── Role resolution ───────────────────────────────────────────────────────

  static _resolveRoles(archDecision, classification, projectConfig) {
    const base = new Set(archDecision.roles)

    // Always include CEO
    base.add('ceo')

    // Add PM when complexity warrants planning
    if (['moderate', 'complex'].includes(classification.complexity)) {
      base.add('pm')
      base.add('ceo_review')
    }

    // Architect only when data modelling + API design is non-trivial
    if (['moderate', 'complex'].includes(classification.complexity) && classification.needsBackend) {
      base.add('architect')
    }

    // Backend only when server-side logic is needed
    if (classification.needsBackend) {
      base.add('backend')
    }

    // Frontend only when UI is needed
    if (classification.needsFrontend) {
      base.add('frontend')
    }

    // QA only for non-trivial tasks with actual backend or complex frontend
    if (
      classification.needsTests &&
      (classification.needsBackend || classification.complexity === 'complex')
    ) {
      base.add('qa')
    }

    // DevOps only when deployment is explicitly needed
    if (classification.needsDevOps) {
      base.add('devops')
    }

    // Remove any role that appears in archDecision.roles exclusions
    // (archDecision already filtered based on classification booleans)
    const validRoles = Object.keys(AGENT_META)
    return [...base].filter(r => validRoles.includes(r))
  }

  /**
   * Build a parallel execution pipeline from selected roles.
   * Respects the DAG — agents only run after their deps are complete.
   *
   * Groups agents that can run in parallel into the same stage.
   *
   * Returns: [
   *   { stage: 1, roles: ['ceo'],              parallel: false },
   *   { stage: 2, roles: ['pm'],               parallel: false },
   *   { stage: 3, roles: ['architect'],        parallel: false },
   *   { stage: 4, roles: ['backend','frontend'], parallel: true },
   *   { stage: 5, roles: ['qa'],               parallel: false },
   *   { stage: 6, roles: ['devops'],           parallel: false },
   * ]
   */
  static _buildPipeline(selectedRoles) {
    const roleSet  = new Set(selectedRoles)
    const pipeline = []
    const done     = new Set()

    // Fixed stage order (respects DAG but groups parallelisable agents)
    const STAGES = [
      ['ceo'],
      ['pm'],
      ['ceo_review'],
      ['architect'],
      ['backend', 'frontend'],   // these two can run in parallel
      ['qa'],
      ['devops'],
    ]

    let stageNum = 0
    for (const stageRoles of STAGES) {
      const runnable = stageRoles.filter(r => {
        if (!roleSet.has(r)) return false
        const meta = AGENT_META[r]
        // Check all deps are done (or not selected)
        return meta.deps.every(dep => done.has(dep) || !roleSet.has(dep))
      })

      if (runnable.length > 0) {
        stageNum++
        pipeline.push({
          stage:    stageNum,
          roles:    runnable,
          parallel: runnable.length > 1,
        })
        runnable.forEach(r => done.add(r))
      }
    }

    return pipeline
  }

  static _buildReasoning(selected, skipped, classification) {
    const lines = [
      `Running ${selected.length} agents for ${classification.complexity} task:`,
      `  Active:  ${selected.join(', ')}`,
    ]
    if (skipped.length > 0) {
      lines.push(`  Skipped: ${skipped.join(', ')} (not needed at this complexity)`)
    }
    lines.push(`  Reason: ${classification.reasoning}`)
    return lines.join('\n')
  }
}
