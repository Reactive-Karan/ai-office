/**
 * ReflectionEngine — Post-build self-reflection.
 *
 * After every project build completes, this engine runs and:
 *   1. Updates SkillRegistry based on what techs were used successfully / failed
 *   2. Extracts reusable patterns from successful outputs → PatternLibrary
 *   3. Synthesizes new SystemInstincts from recurring gaps (seen ≥2 iterations)
 *   4. Reports a structured reflection summary
 *
 * This is the "learning loop" that makes the system measurably improve
 * across projects. Every build teaches the system something.
 */

export class ReflectionEngine {
  /**
   * @param {PatternLibrary}  patternLibrary
   * @param {SkillRegistry}   skillRegistry
   * @param {SystemInstincts} systemInstincts
   * @param {ExperimentEngine} experimentEngine
   */
  constructor(patternLibrary, skillRegistry, systemInstincts, experimentEngine) {
    this.patterns    = patternLibrary
    this.skills      = skillRegistry
    this.instincts   = systemInstincts
    this.experiments = experimentEngine
  }

  // ── Main entry ───────────────────────────────────────────────────────────

  /**
   * Run full reflection after a completed project build.
   *
   * @param {object} buildResult    — from FullstackOffice.run()
   * @param {object} projectConfig
   * @param {object} brain          — ProjectBrain instance (optional)
   * @returns {object} reflection report
   */
  async reflect(buildResult, projectConfig, brain = null) {
    const score  = buildResult?.engineResult?.finalScore
                ?? buildResult?.auditResult?.score
                ?? 0
    const stable  = buildResult?.engineResult?.stable  ?? false
    const outputs = buildResult?.outputs               || {}
    const iters   = buildResult?.engineResult?.iterations || []

    const report = {
      timestamp:      new Date().toISOString(),
      jobId:          buildResult?.jobId,
      finalScore:     score,
      stable,
      patternsAdded:  0,
      skillsUpdated:  0,
      instinctsAdded: 0,
      learnings:      [],
    }

    const isSuccess = score >= 7.5

    // ── 1. Skill updates ─────────────────────────────────────────────────────
    const skillMap = this._buildSkillMap(projectConfig)
    for (const [role, skills] of Object.entries(skillMap)) {
      if (isSuccess) {
        this.skills.recordSuccess(role, skills)
        report.skillsUpdated += skills.length
      } else if (score < 5.0) {
        this.skills.recordFailure(role, skills)
      }
    }

    // ── 2. Pattern extraction ─────────────────────────────────────────────────
    if (isSuccess) {
      if (outputs.backendCode) {
        const backendPatterns = this._extractBackendPatterns(outputs.backendCode, projectConfig)
        backendPatterns.forEach(p => { this.patterns.store(p); report.patternsAdded++ })
      }
      if (outputs.architecture) {
        const archPatterns = this._extractArchPatterns(outputs.architecture, projectConfig)
        archPatterns.forEach(p => { this.patterns.store(p); report.patternsAdded++ })
      }
    }

    // ── 3. Instinct synthesis from recurring gaps ─────────────────────────────
    const allGaps     = iters.flatMap(i => i.gaps || [])
    const newInstincts = this._synthesizeInstincts(allGaps, projectConfig, score)
    newInstincts.forEach(inst => { this.instincts.addLearned(inst); report.instinctsAdded++ })

    // ── 4. Narrative learnings ────────────────────────────────────────────────
    if (brain) {
      const state = brain.serialize()
      if (state.arch.modelsCount > 0) {
        report.learnings.push(
          `Architecture: ${state.arch.modelsCount} models, ${state.arch.routesCount} routes, ${state.arch.envVarsCount} env vars`
        )
      }
      if (state.mistakes.totalMistakes > 0) {
        report.learnings.push(
          `Mistakes tracked: ${state.mistakes.totalMistakes} (stored for future avoidance)`
        )
      }
    }

    if (score >= 9.0) {
      report.learnings.push(`Excellent result (${score}/10) — patterns reinforced, skills levelled up`)
    } else if (score >= 7.5) {
      report.learnings.push(`Good result (${score}/10) — patterns stored, minor gaps noted`)
    } else if (score < 5.0) {
      report.learnings.push(`Low score (${score}/10) — failure patterns recorded, skills penalised`)
    }

    return report
  }

  // ── Private helpers ───────────────────────────────────────────────────────

  /**
   * Map project config → skills that were exercised per role.
   */
  _buildSkillMap(cfg) {
    const { framework = '', database = '', frontend: fw = '', auth = '', orm = '' } = cfg
    return {
      backend:   [framework, database, orm, auth ? 'jwt_auth' : null, 'rest_api', 'error_handling'].filter(Boolean),
      frontend:  [(fw || 'react'), 'api_integration', 'auth_flow', 'error_states'],
      architect: ['data_modeling', 'api_design', database].filter(Boolean),
      devops:    ['docker', 'docker_compose', 'github_actions', 'env_management'],
      qa:        ['integration_tests', 'auth_tests', 'crud_tests'],
    }
  }

  /**
   * Extract reusable patterns from backend code output.
   */
  _extractBackendPatterns(code, cfg) {
    const { framework = '' } = cfg
    const patterns = []

    if (/middleware|authenticate|verifyToken|requireAuth/i.test(code)) {
      patterns.push({
        title:       `Auth middleware (${framework})`,
        description: `JWT authentication middleware for ${framework}`,
        feature:     'authentication',
        role:        'backend',
        stack:       [framework],
        tags:        ['auth', 'middleware', 'jwt'],
        code:        this._snippet(code, /middleware|authenticate/i),
      })
    }

    if (/z\.object|z\.string|z\.enum|Joi\./i.test(code)) {
      patterns.push({
        title:       'Input validation schema',
        description: 'Zod/Joi validation for request data',
        feature:     'validation',
        role:        'backend',
        stack:       [framework],
        tags:        ['validation', 'zod'],
        code:        this._snippet(code, /z\.object|z\.string/i),
      })
    }

    if (/globalError|errorHandler|error.*middleware/i.test(code)) {
      patterns.push({
        title:       'Global error handler',
        description: 'Structured error-handling middleware',
        feature:     'error_handling',
        role:        'backend',
        stack:       [framework],
        tags:        ['errors', 'middleware'],
        code:        this._snippet(code, /globalError|errorHandler/i),
      })
    }

    return patterns
  }

  /**
   * Extract reusable patterns from architecture output.
   */
  _extractArchPatterns(arch, cfg) {
    const { database = '' } = cfg
    const patterns = []

    if (/createdAt.*updatedAt|timestamp/i.test(arch)) {
      patterns.push({
        title:       'Timestamp fields on models',
        description: 'Standard createdAt/updatedAt pattern',
        feature:     'data_modeling',
        role:        'architect',
        stack:       [database],
        tags:        ['database', 'timestamps'],
        code:        '',
      })
    }

    if (/\/api\/v[0-9]/.test(arch)) {
      patterns.push({
        title:       'Versioned API routes (/api/v1/)',
        description: 'API versioning for backward compatibility',
        feature:     'api_design',
        role:        'architect',
        stack:       [],
        tags:        ['api', 'versioning'],
        code:        '',
      })
    }

    return patterns
  }

  /**
   * Synthesize new instincts from gaps that recurred across multiple iterations.
   * Only creates instincts for problems that appeared ≥2 times.
   */
  _synthesizeInstincts(gaps, cfg, finalScore) {
    const instincts = []
    const { framework = '', database = '' } = cfg

    // Frequency-count gap areas
    const areaCounts = {}
    for (const gap of gaps) {
      const area = ((gap.area || gap.description || 'general')).toLowerCase()
      const key  = area.split(/[_\s]/)[0]
      areaCounts[key] = (areaCounts[key] || 0) + 1
    }

    for (const [area, count] of Object.entries(areaCounts)) {
      if (count < 2) continue   // only synthesize from recurring failures

      if (area.includes('valid') || area.includes('error')) {
        instincts.push({
          rule:     `${framework || 'This stack'} projects repeatedly miss input validation + error handling together. Implement BOTH on every endpoint.`,
          category: 'quality',
          roles:    ['backend'],
          stacks:   framework ? [framework] : [],
        })
      } else if (area.includes('test') || area.includes('qa') || area.includes('coverage')) {
        instincts.push({
          rule:     'QA coverage is a recurring gap. Always include: auth flow tests, CRUD tests, and at least 2 error-case tests.',
          category: 'quality',
          roles:    ['qa'],
          stacks:   [],
        })
      } else if (area.includes('auth') || area.includes('security')) {
        instincts.push({
          rule:     `Authentication was repeatedly incomplete. Implement full auth flow: register, login, refresh, logout, password reset.`,
          category: 'security',
          roles:    ['backend'],
          stacks:   framework ? [framework] : [],
        })
      } else if (area.includes('docker') || area.includes('deploy')) {
        instincts.push({
          rule:     'Deployment config keeps failing. Always include: Dockerfile, docker-compose, .env.example, and health check endpoint.',
          category: 'devops',
          roles:    ['devops'],
          stacks:   [],
        })
      }
    }

    return instincts
  }

  _snippet(text, pattern, maxChars = 1200) {
    const idx = text.search(pattern)
    if (idx === -1) return ''
    return text.slice(Math.max(0, idx - 50), idx + maxChars).slice(0, maxChars)
  }
}
