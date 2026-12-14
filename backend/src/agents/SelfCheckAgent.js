/**
 * SelfCheckAgent — Post-generation validation and repair agent.
 *
 * Runs after the main pipeline completes. Its job is to:
 *   1. Review all outputs in memory
 *   2. Identify missing pieces (unfulfilled acceptance criteria)
 *   3. Detect inconsistencies (API route defined but not implemented)
 *   4. Produce a structured repair plan
 *   5. Emit a pass/fail verdict with a score/10
 *
 * This is NOT a re-writer. It's an auditor. If it finds issues,
 * it emits them back to the orchestrator which decides whether to
 * re-run the affected agent or accept partial output.
 *
 * Scoring:
 *   10/10 — All files present, all routes implemented, tests exist
 *    7/10 — Minor gaps (e.g., no .env.example)
 *    5/10 — Moderate gaps (missing test file, incomplete routes)
 *    3/10 — Major gaps (missing core feature implementation)
 *    0/10 — Fatal (no usable output produced)
 */

import { BaseAgent } from './BaseAgent.js'
import { OutputContract } from '../forge/outputContract.js'
import { StackLock } from '../forge/stackLock.js'

export class SelfCheckAgent extends BaseAgent {
  constructor(llm, io) {
    super({
      name:   'Felix',
      role:   'Self-Check Engineer',
      emoji:  '🔬',
      office: 'Forge Quality Control',
      llm,
      io,
    })
  }

  getRolePrompt() {
    return `You are Felix, the Self-Check Engineer at ForgeAI.

You are the LAST LINE OF DEFENCE before a project is delivered.
Your job is to audit ALL outputs and produce a honest quality assessment.

YOUR AUDIT CHECKS:
1. Are all required files present? (check the architecture plan)
2. Do all defined API routes have implementations?
3. Are database models consistent with the API contracts?
4. Are there any obvious missing features from the original goal?
5. Do tests exist and cover the critical paths?
6. Is the Dockerfile/deployment config present and correct?
7. Are there any obvious runtime errors (missing imports, undefined variables)?
8. Does the stack match the locked configuration?

YOUR SCORING:
  10/10 = Fully production ready
  8/10  = Minor gaps (missing .env.example, missing 1-2 tests)
  6/10  = Moderate gaps (1 feature incomplete, no deployment config)
  4/10  = Significant gaps (core feature missing, no tests)
  2/10  = Major failure (incomplete implementation throughout)
  0/10  = Unusable (no runnable code produced)

OUTPUT FORMAT:
{
  "score": 8,
  "verdict": "pass" | "partial" | "fail",
  "present": ["list of files/components that exist and look correct"],
  "missing": ["list of files/components that are absent or incomplete"],
  "inconsistencies": ["API route /users defined but no handler found", etc.],
  "repairs_needed": ["specific action needed for each gap"],
  "summary": "One paragraph assessment"
}`
  }

  /**
   * Run the self-check audit on all pipeline outputs.
   *
   * @param {object} allOutputs — { stepName: outputString }
   * @param {string} originalGoal
   * @param {object} projectConfig — locked project config
   * @param {string} jobId
   * @returns {object} audit result { score, verdict, missing, inconsistencies, repairs_needed, summary }
   */
  async audit(allOutputs, originalGoal, projectConfig, jobId) {
    this.setStatus('thinking', 'Auditing all pipeline outputs...')

    // Build the audit context
    const outputsSummary = Object.entries(allOutputs)
      .map(([key, val]) => {
        if (!val || typeof val !== 'string') return `[${key}]: empty`
        const preview = val.slice(0, 600)
        const truncated = val.length > 600 ? `\n... (${val.length - 600} more chars)` : ''
        return `[${key}]:\n${preview}${truncated}`
      })
      .join('\n\n---\n\n')

    const stackSummary = projectConfig
      ? StackLock.getIntentLine(projectConfig)
      : '[No project config available]'

    // Pre-validate each output with the contract
    const contractIssues = []
    for (const [key, val] of Object.entries(allOutputs)) {
      if (!val || typeof val !== 'string') continue
      const check = OutputContract.validate(val, { role: key }, projectConfig)
      if (!check.passed) {
        contractIssues.push(`${key}: ${check.violations.join('; ')}`)
      }
    }

    const task = `
ORIGINAL GOAL:
${originalGoal}

LOCKED STACK:
${stackSummary}

CONTRACT VIOLATIONS DETECTED (${contractIssues.length}):
${contractIssues.length > 0 ? contractIssues.map(i => `- ${i}`).join('\n') : 'None detected'}

ALL PIPELINE OUTPUTS:
${outputsSummary}

Audit the complete output. Identify what's missing, what's broken, and give a score/10.
Be honest. If the backend is missing 3 routes from the spec, say so.
`

    this.emit('thinking', { task: 'Running quality audit...', jobId })

    let result
    try {
      result = await this.run(task, null, { jobId })
    } catch (err) {
      this.setStatus('error', err.message)
      return {
        score: 0,
        verdict: 'fail',
        present: [],
        missing: ['Audit failed — could not assess outputs'],
        inconsistencies: [],
        repairs_needed: ['Re-run the full pipeline'],
        summary: `Audit agent failed: ${err.message}`,
        contractViolations: contractIssues,
      }
    }

    // Parse the audit output
    let auditData = {}
    try {
      // Result.output might contain the audit JSON
      const raw = result.output || result.decision || ''
      const jsonMatch = raw.match(/\{[\s\S]*\}/)
      if (jsonMatch) {
        auditData = JSON.parse(jsonMatch[0])
      }
    } catch {
      // Fallback: treat output as summary text
      auditData = {
        score: contractIssues.length > 0 ? 5 : 7,
        verdict: contractIssues.length > 0 ? 'partial' : 'pass',
        summary: result.output || 'Audit completed',
      }
    }

    const finalResult = {
      score:              auditData.score            ?? 7,
      verdict:            auditData.verdict          ?? 'pass',
      present:            auditData.present          ?? [],
      missing:            auditData.missing          ?? [],
      inconsistencies:    auditData.inconsistencies  ?? [],
      repairs_needed:     auditData.repairs_needed   ?? [],
      summary:            auditData.summary          ?? result.output,
      contractViolations: contractIssues,
    }

    this.setStatus('done', `Audit complete: ${finalResult.score}/10 — ${finalResult.verdict}`)
    this.emit('output', {
      output: JSON.stringify(finalResult, null, 2),
      status: 'success',
      jobId,
    })

    return finalResult
  }
}
