/**
 * ArchitectureGovernor — Decides architecture based on problem classification.
 *
 * This is the "senior engineer instinct" layer. Given a ProblemClassifier
 * output, it decides:
 *   - What architecture tier to use
 *   - Which components are genuinely needed
 *   - What should be deliberately OMITTED to avoid overengineering
 *   - The minimalism mandate to inject into agent prompts
 *
 * The Governor enforces two-pass thinking:
 *   Pass 1 → simplest solution that fully solves the problem
 *   Pass 2 → check if any scaling requirements push us higher
 *
 * Architecture tiers:
 *   minimal    → static HTML/CSS, no backend, no DB
 *   basic      → lightweight Node/Python app, SQLite or JSON file
 *   standard   → structured Express/FastAPI + PostgreSQL + React
 *   production → full tier (current behavior): microservice-ready, Redis, CI/CD
 */

// ── Per-tier architecture profiles ───────────────────────────────────────────

const ARCH_PROFILES = {
  minimal: {
    description:    'Static output only. No server, no database.',
    stack:          ['HTML', 'CSS', 'Vanilla JS'],
    banned:         ['database', 'backend server', 'Docker', 'CI/CD', 'Redis', 'ORM', 'JWT', 'microservices'],
    agentRoles:     ['ceo', 'frontend'],
    mandates: [
      'Use plain HTML, CSS, and minimal vanilla JS',
      'Do NOT add any server-side code',
      'Do NOT add a database',
      'Keep the solution in as few files as possible',
    ],
  },

  basic: {
    description:    'Lightweight app. Simple data layer, no enterprise patterns.',
    stack:          ['Node.js', 'Express', 'SQLite or JSON file', 'React or Vanilla JS'],
    banned:         ['Redis', 'message queue', 'microservices', 'Kubernetes', 'complex CI/CD'],
    agentRoles:     ['ceo', 'backend', 'frontend'],
    mandates: [
      'Use the lightest viable stack — SQLite over PostgreSQL if scale does not require it',
      'Do NOT add Redis, message queues, or microservice patterns',
      'Do NOT add Docker unless explicitly requested',
      'Keep API surface minimal — only routes the UI actually calls',
      'Prefer local file storage over cloud storage for small scale',
    ],
  },

  standard: {
    description:    'Structured app with real database, auth, and organized codebase.',
    stack:          ['Express/FastAPI', 'PostgreSQL', 'React/Next.js', 'JWT auth'],
    banned:         ['Kubernetes', 'complex microservices', 'message queues unless specified'],
    agentRoles:     ['ceo', 'pm', 'architect', 'backend', 'frontend', 'qa'],
    mandates: [
      'Build a clean, structured application — organized folders, separation of concerns',
      'Include auth, database, and frontend — but ONLY what the problem requires',
      'Do NOT add microservices, Kubernetes, or distributed caching unless explicitly needed',
      'Prefer monolith with clean modules over premature microservice split',
      'DevOps is optional — only include if deployment is part of the requirement',
    ],
  },

  production: {
    description:    'Full production-grade system. All layers, all best practices.',
    stack:          ['Any framework', 'PostgreSQL/MongoDB', 'React', 'Redis', 'Docker', 'CI/CD'],
    banned:         [],
    agentRoles:     ['ceo', 'pm', 'architect', 'backend', 'frontend', 'qa', 'devops'],
    mandates: [
      'Build for production: auth, validation, error handling, logging, health checks',
      'Include full DevOps: Docker, docker-compose, GitHub Actions',
      'Apply all security best practices: rate limiting, input sanitisation, secure headers',
      'Design for horizontal scaling if scale:large was detected',
    ],
  },
}

// ── ArchitectureGovernor ──────────────────────────────────────────────────────

export class ArchitectureGovernor {

  /**
   * Decide the architecture profile from a ProblemClassifier result.
   *
   * @param {Classification} classification — from ProblemClassifier.classify()
   * @returns {ArchDecision}
   */
  static decide(classification) {
    const tier    = classification.architectureTier || 'standard'
    const profile = ARCH_PROFILES[tier] || ARCH_PROFILES.standard

    // Override: if no backend needed, always remove devops
    const roles = profile.agentRoles.filter(r => {
      if (r === 'devops'    && !classification.needsDevOps)   return false
      if (r === 'qa'        && !classification.needsTests)    return false
      if (r === 'frontend'  && !classification.needsFrontend) return false
      if (r === 'backend'   && !classification.needsBackend)  return false
      return true
    })

    return {
      tier,
      profile,
      roles,
      needsDatabase:  classification.needsDatabase,
      needsBackend:   classification.needsBackend,
      needsFrontend:  classification.needsFrontend,
      needsAuth:      classification.needsAuth,
      needsTests:     classification.needsTests,
      needsDevOps:    classification.needsDevOps,
      mandates:       profile.mandates,
      banned:         profile.banned,
    }
  }

  /**
   * Run the overengineering detector.
   * Returns a list of components in the current design that exceed the tier requirements.
   *
   * @param {object} designDescription — text describing proposed architecture
   * @param {ArchDecision} archDecision
   * @returns {string[]} list of overengineering warnings
   */
  static detectOverengineering(designDescription, archDecision) {
    const text     = (designDescription || '').toLowerCase()
    const warnings = []

    for (const banned of archDecision.banned) {
      if (text.includes(banned.toLowerCase())) {
        warnings.push(
          `Overengineering detected: "${banned}" is not needed for ${archDecision.tier}-tier solution — remove it`
        )
      }
    }

    return warnings
  }

  /**
   * Check effort vs value:
   * Returns true if a proposed component adds genuine value vs its implementation cost.
   *
   * @param {string} component  — e.g. "Redis caching"
   * @param {Classification} classification
   */
  static isWorthBuilding(component, classification) {
    const comp = component.toLowerCase()

    // High-cost components only justify themselves at certain complexity
    const costThreshold = {
      'redis':          ['complex'],
      'kubernetes':     ['complex'],
      'microservice':   ['complex'],
      'message queue':  ['complex'],
      'elasticsearch':  ['complex'],
      'caching layer':  ['complex', 'moderate'],
      'ci/cd':          ['complex', 'moderate'],
      'docker':         ['complex', 'moderate'],
      'graphql':        ['complex', 'moderate'],
    }

    for (const [tech, minComplexities] of Object.entries(costThreshold)) {
      if (comp.includes(tech)) {
        return minComplexities.includes(classification.complexity)
      }
    }

    return true   // unknown component — allow by default
  }

  /**
   * Build the minimalism mandate block for agent prompts.
   * Injected as the FIRST section in every agent's context.
   *
   * @param {ArchDecision} archDecision
   * @param {Classification} classification
   * @returns {string}
   */
  static toPromptSection(archDecision, classification) {
    const lines = [
      `[ARCHITECTURE GOVERNOR — ${archDecision.tier.toUpperCase()} TIER]`,
      `Problem: ${classification.complexity} complexity | ${classification.type} type | ${classification.scale} scale`,
      `Reasoning: ${classification.reasoning}`,
      '',
      'MANDATES (follow these without exception):',
    ]

    archDecision.mandates.forEach(m => lines.push(`  ✓ ${m}`))

    if (archDecision.banned.length > 0) {
      lines.push('')
      lines.push('BANNED (do NOT include these — they add no value at this tier):')
      archDecision.banned.forEach(b => lines.push(`  ✗ ${b}`))
    }

    lines.push('')
    lines.push('TWO-PASS RULE: First design the SIMPLEST solution. Then ask: does scale/complexity require anything more?')
    lines.push('If yes → add it. If no → leave it out. Simplicity is the goal.')

    return lines.join('\n')
  }

  /**
   * Summarise the decision for logging.
   */
  static toSummary(archDecision) {
    return (
      `tier:${archDecision.tier} | roles:[${archDecision.roles.join(',')}] | ` +
      `db:${archDecision.needsDatabase} auth:${archDecision.needsAuth} tests:${archDecision.needsTests} devops:${archDecision.needsDevOps}`
    )
  }
}
