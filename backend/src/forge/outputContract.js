/**
 * OutputContract — Validates agent output before it moves to the next step.
 *
 * An agent's output PASSES the contract only if it satisfies ALL rules:
 *
 *   RULE 1 — No placeholder code (multiple occurrences required to fail)
 *   RULE 2 — No dummy implementations (threshold-based)
 *   RULE 3 — No excessive AI-style explanations (only fails at high counts)
 *   RULE 4 — Stack compliance (no forbidden packages/patterns)
 *   RULE 5 — Minimum completeness (adjusted by role)
 *   RULE 6 — No excessive empty bodies
 *   RULE 7 — Truncation detection
 *
 * IMPORTANT: Contract checks are CONSERVATIVE — they only fail for
 * egregious violations. False positives cause unnecessary retries which
 * waste LLM tokens and degrade quality (agents produce worse output
 * when told their first attempt failed).
 *
 * If any rule fails → status = 'contract_fail' → orchestrator retries
 * with the violation report injected back into the agent's prompt.
 */

import { StackLock } from './stackLock.js'

// ── Placeholder patterns ─────────────────────────────────────────────────────
// These are STRONG signals of incomplete output — each match is concerning.

const PLACEHOLDER_PATTERNS = [
  // Generic TODOs with explicit stub language
  /\/\/\s*(TODO|FIXME|IMPLEMENT|YOUR CODE HERE|implement this|add logic here)\b/i,
  /\bpass\b\s*#\s*(TODO|implement|add)/i,
  /#\s*(TODO|FIXME|implement this|add logic|replace this)\b/i,

  // Explicit not-implemented throws
  /return\s+['"].*not.*implemented['"]/i,
  /throw\s+new\s+Error\(['"]not\s+implemented['"]\)/i,
  /raise\s+NotImplementedError/i,

  // Placeholder strings that are CLEARLY not real values
  /'your[-_\s]?api[-_\s]?key'/i,
  /'your[-_\s]?secret[-_\s]?key'/i,
  /process\.env\.(YOUR|INSERT|ADD)_/i,

  // Copy-paste dumps
  /\[your\s+(code|logic|implementation)\s+here\]/i,
  /\/\/ \.\.\.\s*rest of (the\s+)?(code|implementation|logic)/i,
  /# \.\.\..*rest of/i,
]

// ── Dummy implementation patterns ────────────────────────────────────────────
// Need MULTIPLE matches to trigger — a single match could be legitimate.

const DUMMY_PATTERNS = [
  // Empty route handlers (express-specific)
  /app\.(get|post|put|delete|patch)\([^,]+,\s*\([^)]*\)\s*=>\s*\{\s*\}\)/,
  // Console.log as the ONLY logic in a block
  /\{\s*console\.log\([^)]*\)\s*\}/,
  // Python pass-only functions
  /def\s+\w+[^:]+:\s*\n\s+pass\s*\n/,
]

// ── AI explanation patterns ──────────────────────────────────────────────────
// Only the STRONGEST signals. Removed patterns that match legitimate comments.

const AI_EXPLANATION_PATTERNS = [
  /\bAs (an|a) (AI|language model|assistant)\b/i,
  /\bI (hope this|believe this|think this|assume this) (helps|works|is)\b/i,
  /\bHere['']s (how|what) (you|we|the|it)\b/i,
  /\bIn this (example|implementation), (we|I)\b/i,
  /\bLet me (know|walk you|explain)\b/i,
  /\bFeel free to\b/i,
]

// ── Minimum completeness checks ──────────────────────────────────────────────
// Lowered thresholds — small models produce shorter but valid output.

const MIN_OUTPUT_LENGTH = {
  Developer:     500,
  BackendDev:    600,
  FrontendDev:   400,
  QATester:      300,
  Architect:     400,
  DevOps:        300,
  default:       150,
}

// ── Contract result builder ──────────────────────────────────────────────────

function buildResult(passed, violations = [], warnings = []) {
  return {
    passed,
    violations,    // critical — output must be redone
    warnings,      // non-critical — logged but don't fail
    score: Math.max(0, 10 - violations.length * 3 - warnings.length),
  }
}

// ── OutputContract ───────────────────────────────────────────────────────────

export class OutputContract {
  /**
   * Validate agent output against the contract.
   *
   * @param {string}  output        — the agent's .output field
   * @param {object}  agent         — agent instance (has .name, .role)
   * @param {object}  projectConfig — locked project config
   * @returns {{ passed: boolean, violations: string[], warnings: string[], score: number }}
   */
  static validate(output, agent, projectConfig) {
    if (!output || output.trim().length === 0) {
      return buildResult(false, ['Output is empty — agent produced no content'])
    }

    const violations = []
    const warnings = []
    const role = agent?.role || 'default'

    // Skip strict contract checking for non-code roles
    const isCodeRole = ['Developer', 'BackendDev', 'FrontendDev', 'DevOps'].some(r => role.includes(r))
    const isReviewRole = ['QATester', 'CEO', 'Product Manager'].some(r => role.includes(r))

    // ── Rule 1: No placeholder code ──────────────────────────────────────────
    // Require at least 2 placeholder matches to fail (one could be legitimate)
    let placeholderCount = 0
    for (const pattern of PLACEHOLDER_PATTERNS) {
      if (pattern.test(output)) placeholderCount++
    }
    if (placeholderCount >= 2) {
      violations.push(`${placeholderCount} placeholder patterns found — remove all TODOs and stub implementations`)
    } else if (placeholderCount === 1) {
      warnings.push('One placeholder pattern found — ensure all functions are fully implemented')
    }

    // ── Rule 2: No dummy implementations ─────────────────────────────────────
    // Only check for code-producing roles
    if (isCodeRole) {
      let dummyCount = 0
      for (const pattern of DUMMY_PATTERNS) {
        if (pattern.test(output)) dummyCount++
      }
      if (dummyCount >= 2) {
        violations.push(`${dummyCount} dummy implementations detected — all functions must have real logic`)
      } else if (dummyCount === 1) {
        warnings.push('One possible dummy implementation detected — ensure all handlers have real logic')
      }
    }

    // ── Rule 3: No AI explanations inside code ───────────────────────────────
    // MUCH higher threshold — only fail when output is CLEARLY AI narrative
    let aiPatternCount = 0
    for (const pattern of AI_EXPLANATION_PATTERNS) {
      if (pattern.test(output)) aiPatternCount++
    }
    if (aiPatternCount >= 4) {
      violations.push(`Output contains ${aiPatternCount} AI-style patterns — code must not contain narrative text`)
    } else if (aiPatternCount >= 2) {
      warnings.push('Output contains AI explanation patterns — consider removing narrative comments')
    }

    // ── Rule 4: Stack compliance ──────────────────────────────────────────────
    // Only check for code-producing roles
    if (projectConfig && isCodeRole) {
      const stackCheck = StackLock.checkViolations(output, projectConfig)
      if (!stackCheck.ok) {
        // Downgrade single stack violations to warnings for small models
        if (stackCheck.violations.length === 1) {
          warnings.push(stackCheck.violations[0])
        } else {
          violations.push(...stackCheck.violations)
        }
      }
    }

    // ── Rule 5: Minimum completeness ─────────────────────────────────────────
    const minRoleKey = Object.keys(MIN_OUTPUT_LENGTH).find(k => role.includes(k)) || 'default'
    const minLen = MIN_OUTPUT_LENGTH[minRoleKey]

    if (output.trim().length < minLen) {
      // For review roles, this is a warning not a violation
      if (isReviewRole) {
        warnings.push(`Output is short (${output.trim().length} chars) — consider providing more detail`)
      } else {
        violations.push(`Output too short (${output.trim().length} chars, minimum ${minLen} for ${role})`)
      }
    }

    // ── Rule 6: No excessive empty function bodies ───────────────────────────
    if (isCodeRole) {
      // Only count empty bodies that are clearly function/handler bodies
      // Exclude things like: catch {}, if () {}, etc.
      const emptyRouteHandlers = (output.match(/=>\s*\{\s*\}/g) || []).length
      const emptyFunctions = (output.match(/\bfunction\s+\w+\s*\([^)]*\)\s*\{\s*\}/g) || []).length
      const totalEmpty = emptyRouteHandlers + emptyFunctions

      if (totalEmpty > 8) {
        violations.push(`${totalEmpty} empty function bodies — every handler must have real implementation`)
      } else if (totalEmpty > 3) {
        warnings.push(`${totalEmpty} empty function bodies found — ensure all have implementation`)
      }
    }

    // ── Rule 7: Detect truncated output ──────────────────────────────────────
    const truncationSigns = [
      /\.\.\.\s*\(continued\)/i,
      /\[truncated\]/i,
      /\/\/ \.\.\.more code\.\.\./i,
    ]
    if (truncationSigns.some(p => p.test(output))) {
      violations.push('Output appears truncated — produce the complete implementation')
    }

    // ── Rule 8: Output starts with AI preamble ───────────────────────────────
    if (/^(here is|here's|below is|i've (created|written|implemented))\b/i.test(output.trim())) {
      warnings.push('Output starts with AI preamble')
    }

    return buildResult(violations.length === 0, violations, warnings)
  }

  /**
   * Build the retry injection — injected into the agent's next prompt
   * so they know exactly what to fix.
   */
  static buildRetryContext(contractResult, attemptNumber = 2) {
    return `
⚠️ CONTRACT FAILURE (attempt ${attemptNumber}) — Your previous output was REJECTED.

VIOLATIONS (must all be fixed):
${contractResult.violations.map((v, i) => `  ${i + 1}. ${v}`).join('\n')}
${contractResult.warnings.length ? `\nWARNINGS:\n${contractResult.warnings.map(w => `  - ${w}`).join('\n')}` : ''}

REQUIREMENTS FOR THIS ATTEMPT:
- Fix ALL violations listed above.
- Produce COMPLETE, production-ready code.
- Zero placeholders. Zero TODOs. Zero dummy functions.
- No explanatory text inside code blocks.
- Every function must have real, working logic.
- Every route must handle errors properly.
`.trim()
  }
}
