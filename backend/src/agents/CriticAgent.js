/**
 * CriticAgent — Honest, quantified reviewer of every iteration's output.
 *
 * Unlike SelfCheckAgent (which audits for completeness),
 * CriticAgent evaluates QUALITY, CONSISTENCY, and PRODUCTION-READINESS.
 *
 * It answers:
 *   - What score does this iteration get? (0–10)
 *   - What improved since last iteration?
 *   - What is still broken or missing?
 *   - What should the next iteration focus on?
 *   - Is the system stable enough to ship?
 *
 * Scoring criteria (2 points each):
 *   1. Code completeness (no TODOs, no stubs)
 *   2. Stack compliance (correct framework, DB, ORM used)
 *   3. Error handling coverage
 *   4. Security (auth, validation, rate limiting)
 *   5. Deployment readiness (Dockerfile, env vars, health check)
 */

import { BaseAgent } from './BaseAgent.js'

export class CriticAgent extends BaseAgent {
  constructor(llm, io) {
    super({
      name:   'Iris',
      role:   'System Critic',
      emoji:  '🎭',
      office: 'Forge Engine',
      llm,
      io,
    })
  }

  getRolePrompt() {
    return `You are Iris, the System Critic at ForgeAI.

You are ruthlessly honest. You do not give praise for incomplete work.
You do not say "looks good" when things are missing.

IMPORTANT: Scale your expectations to the project scope.
- A "hello world" HTML page that works is a 10/10. Do NOT demand .env.example, health checks, auth, Docker, or tests for trivial projects.
- A static website only needs: valid HTML, correct content, opens in browser. That's it.
- Only apply enterprise criteria (security, deployment, error handling) to projects that actually have a backend server.

YOUR SCORING RUBRIC (each category worth 2 points, max 10):

FOR BACKEND/FULLSTACK PROJECTS:
  CODE COMPLETENESS  — Are all functions implemented? No TODOs? No stubs?
  STACK COMPLIANCE   — Correct framework/DB/ORM? No wrong packages?
  ERROR HANDLING     — Try/catch everywhere? Proper status codes? Error logging?
  SECURITY           — Auth middleware? Input validation? Rate limiting?
  DEPLOYMENT READY   — Dockerfile? .env.example? Health check? docker-compose?

FOR STATIC/SIMPLE PROJECTS:
  GOAL MET           — Does the output achieve exactly what was asked?
  CODE COMPLETENESS  — All requested content present? No placeholders?
  CORRECTNESS        — Valid HTML/CSS/JS? No syntax errors?
  PRESENTATION       — Clean, readable code?
  WORKS AS-IS        — Opens in browser without any setup?

SCORING:
  2/2 = Perfect, production ready
  1/2 = Mostly there, minor gaps
  0/2 = Missing or broken

YOUR OUTPUT FORMAT:
{
  "score": 7.5,
  "verdict": "partial",
  "confidence": 0.85,
  "improvements_made": ["error handling improved vs previous", "auth middleware added"],
  "gaps": [
    { "description": "specific issue here", "area": "frontend", "severity": "medium", "agent": "frontend", "fix": "one-line fix instruction" }
  ],
  "next_iteration_focus": "what to fix next",
  "ready_to_ship": false,
  "category_scores": {}
}

CRITICAL RULES:
- If score >= 8.0 → set ready_to_ship: true
- If score < 5.0 → gaps list MUST have at least 3 specific items
- gaps must be actionable — each gap has a "fix" field with a one-line instruction
- NEVER flag missing enterprise features for simple/static projects
- Match your expectations to the project complexity — do not over-engineer the review`
  }

  /**
   * Critique all outputs for the current iteration.
   *
   * @param {object} allOutputs     — { stepName: string }
   * @param {string} goal           — original goal
   * @param {object} projectConfig  — locked project config
   * @param {string} jobId
   * @param {object} context        — { iteration, previousScore }
   * @returns {object} critique result
   */
  async critique(allOutputs, goal, projectConfig, jobId, context = {}) {
    const { iteration = 1, previousScore = 0 } = context

    const outputsSummary = this._buildOutputSummary(allOutputs)
    const stackLine      = `${projectConfig?.framework} + ${projectConfig?.database} + ${projectConfig?.orm} | ${projectConfig?.language}`
    const isStatic       = projectConfig?.projectType === 'static'

    const task = `
ITERATION: ${iteration}
PREVIOUS SCORE: ${previousScore}/10
LOCKED STACK: ${stackLine}
PROJECT TYPE: ${projectConfig?.projectType || 'web-app'}${isStatic ? ' (STATIC — no backend, no server, no deployment config needed)' : ''}
ORIGINAL GOAL: ${goal}

${isStatic ? 'THIS IS A STATIC PROJECT. Only evaluate: does the HTML achieve the goal? Is the code valid? That is ALL that matters. Do NOT check for .env, health endpoints, auth, Docker, tests, or any backend features.\n' : ''}
${iteration > 1 ? `This is iteration ${iteration}. Be specifically critical about what CHANGED vs the previous score of ${previousScore}/10.` : ''}

OUTPUTS TO REVIEW:
${outputsSummary}

Score this iteration honestly. If score >= 8.0, we ship. If not, list specific gaps.
`

    this.setStatus('thinking', `Critiquing iteration ${iteration}...`)
    this.emit('thinking', { task: `Reviewing iteration ${iteration}`, jobId })

    let response
    try {
      response = await this.run(task, null, { jobId })
    } catch (err) {
      this.setStatus('error', err.message)
      // Return a conservative default on LLM failure
      return {
        score:             5.0,
        verdict:           'partial',
        confidence:        0.5,
        improvements_made: [],
        gaps:              [{ description: 'Critique failed — assuming partial quality', area: 'system', severity: 'high', fix: 'Re-run pipeline' }],
        next_iteration_focus: 'Re-run full pipeline',
        ready_to_ship:     false,
        category_scores:   {},
      }
    }

    return this._parseCritiqueResponse(response, previousScore)
  }

  _buildOutputSummary(outputs) {
    const sections = []

    const keyMap = {
      'CEO-Brief':    'CEO BRIEF',
      'PM-Tasks':     'PM PLAN',
      'Architecture': 'ARCHITECTURE',
      'Backend':      'BACKEND CODE',
      'Frontend':     'FRONTEND CODE',
      'QA-Report':    'QA REPORT',
      'DevOps':       'DEVOPS CONFIG',
    }

    // Also handle memory key names
    const memKeyMap = {
      'victor_output':      'CEO BRIEF',
      'lisa_output':        'PM PLAN',
      'alex_output':        'ARCHITECTURE',
      'marcus_output':      'BACKEND CODE',
      'priya_output':       'FRONTEND CODE',
      'sam_output':         'QA REPORT',
      'jordan_output':      'DEVOPS CONFIG',
    }

    const combinedMap = { ...keyMap, ...memKeyMap }

    for (const [key, label] of Object.entries(combinedMap)) {
      const val = outputs[key]
      if (!val || typeof val !== 'string' || val.trim().length === 0) continue

      const preview = val.slice(0, 800)
      const truncated = val.length > 800 ? `\n[... ${val.length - 800} more chars]` : ''
      sections.push(`=== ${label} (${val.length} chars) ===\n${preview}${truncated}`)
    }

    return sections.join('\n\n') || '[No outputs available]'
  }

  _parseCritiqueResponse(response, previousScore) {
    const raw = response.output || response.decision || ''

    // Try to extract JSON from the response
    let parsed = {}
    try {
      const jsonMatch = raw.match(/\{[\s\S]*\}/)
      if (jsonMatch) {
        parsed = JSON.parse(jsonMatch[0])
      }
    } catch {
      // Fallback: extract score from text
      const scoreMatch = raw.match(/score[:\s]*(\d+(?:\.\d+)?)/i)
      const score = scoreMatch ? parseFloat(scoreMatch[1]) : previousScore + 0.5
      return {
        score:             Math.min(10, Math.max(0, score)),
        verdict:           score >= 8 ? 'pass' : 'partial',
        confidence:        0.6,
        improvements_made: [],
        gaps:              [],
        next_iteration_focus: 'Continue improving',
        ready_to_ship:     score >= 8,
        category_scores:   {},
      }
    }

    const score = typeof parsed.score === 'number'
      ? Math.min(10, Math.max(0, parsed.score))
      : previousScore + 0.5

    return {
      score,
      verdict:              parsed.verdict          ?? (score >= 8 ? 'pass' : 'partial'),
      confidence:           parsed.confidence       ?? 0.7,
      improvements_made:    parsed.improvements_made ?? [],
      gaps:                 (parsed.gaps || []).map(g => ({
        description: g.description || g.area || 'Unknown gap',
        area:        g.area        || 'system',
        severity:    g.severity    || 'medium',
        agent:       g.agent       || 'backend',
        fix:         g.fix         || 'Fix this issue',
      })),
      next_iteration_focus: parsed.next_iteration_focus ?? '',
      ready_to_ship:        parsed.ready_to_ship        ?? score >= 8,
      category_scores:      parsed.category_scores      ?? {},
    }
  }
}
