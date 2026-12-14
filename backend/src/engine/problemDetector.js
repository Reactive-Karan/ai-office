/**
 * ProblemDetector — Automatically finds gaps in generated outputs.
 *
 * Two modes:
 *
 *   analyzeSpec(expandedSpec, projectConfig)
 *     → Pre-build: what problems should we EXPECT given this project type?
 *     → Returns: list of preemptive warnings for the agents
 *
 *   analyzeOutputs(outputs, projectConfig, expandedSpec)
 *     → Post-build: scan actual outputs for concrete missing pieces
 *     → Returns: prioritized gap list for the next iteration
 *
 * Gap format:
 *   { description, area, severity, agent, fix }
 *   severity: 'high' | 'medium' | 'low'
 *   agent: which agent should fix it
 *   fix: one-line instruction to include in the next iteration prompt
 */

// ── Known patterns per project type ──────────────────────────────────────────

const PROJECT_TYPE_GAPS = {
  saas: [
    { description: 'Missing subscription/billing routes',   area: 'backend',    severity: 'high',   fix: 'Add /api/subscription CRUD routes and Stripe webhook handler' },
    { description: 'Missing tenant isolation middleware',    area: 'backend',    severity: 'high',   fix: 'Add organizationId scoping to every DB query' },
    { description: 'Missing plan limits enforcement',        area: 'backend',    severity: 'medium', fix: 'Add feature gate checks before premium operations' },
    { description: 'Missing usage analytics tracking',      area: 'backend',    severity: 'low',    fix: 'Add event tracking to key user actions' },
  ],
  ecommerce: [
    { description: 'Missing cart persistence',               area: 'backend',    severity: 'high',   fix: 'Add cart save/restore between sessions' },
    { description: 'Missing inventory quantity checks',      area: 'backend',    severity: 'high',   fix: 'Check and decrement stock atomically on order placement' },
    { description: 'Missing order status state machine',     area: 'backend',    severity: 'medium', fix: 'Implement order status transitions: pending→paid→shipped→delivered' },
    { description: 'Missing payment failure handling',       area: 'backend',    severity: 'high',   fix: 'Handle payment declined, retry logic, user notification' },
  ],
  realtime: [
    { description: 'Missing WebSocket reconnection logic',   area: 'frontend',   severity: 'medium', fix: 'Add exponential backoff reconnection with event replay' },
    { description: 'Missing message delivery receipts',      area: 'backend',    severity: 'medium', fix: 'Track message delivery status: sent/delivered/read' },
    { description: 'Missing presence system',                area: 'backend',    severity: 'low',    fix: 'Track online/offline status with Redis TTL' },
  ],
  api: [
    { description: 'Missing API key rotation endpoint',      area: 'backend',    severity: 'medium', fix: 'Add POST /api/keys/rotate with secret expiry' },
    { description: 'Missing request/response logging',       area: 'backend',    severity: 'medium', fix: 'Log all API calls with duration, status code, user ID' },
    { description: 'Missing API versioning',                 area: 'backend',    severity: 'low',    fix: 'Prefix all routes with /v1/' },
  ],
  dashboard: [
    { description: 'Missing data export (CSV/JSON)',         area: 'backend',    severity: 'medium', fix: 'Add GET /export?format=csv endpoint for all data tables' },
    { description: 'Missing date range filtering',           area: 'backend',    severity: 'medium', fix: 'Add startDate/endDate query params to all list endpoints' },
    { description: 'Missing real-time data refresh',         area: 'frontend',   severity: 'low',    fix: 'Add polling or WebSocket subscription for live data' },
  ],
  'web-app': [],
  'auth-service': [
    { description: 'Missing password reset flow',            area: 'backend',    severity: 'high',   fix: 'Implement forgot-password email token flow' },
    { description: 'Missing email verification',             area: 'backend',    severity: 'high',   fix: 'Send verification email on registration, block unverified login' },
    { description: 'Missing refresh token rotation',         area: 'backend',    severity: 'medium', fix: 'Rotate refresh tokens on every use, invalidate old one' },
  ],
  cms: [
    { description: 'Missing rich text editor integration',   area: 'frontend',   severity: 'high',   fix: 'Integrate Tiptap or Quill editor for content body' },
    { description: 'Missing draft/publish workflow',         area: 'backend',    severity: 'high',   fix: 'Add status field: draft|published|archived, filter by status' },
    { description: 'Missing SEO metadata fields',            area: 'backend',    severity: 'medium', fix: 'Add meta_title, meta_description, og_image to content model' },
  ],
}

// ── Output gap detection patterns ─────────────────────────────────────────────

const OUTPUT_DETECTORS = [
  // Auth
  {
    area: 'auth',
    severity: 'high',
    agent: 'backend',
    check: (outputs) => {
      const backend = outputs['Backend'] || outputs['marcus_output'] || ''
      const hasAuth = /jwt|bcrypt|password|login|register|auth/i.test(backend)
      const hasMissing = !/middleware.*auth|auth.*middleware|verifyToken|requireAuth/i.test(backend)
      return hasAuth && hasMissing
    },
    description: 'Auth validation middleware defined but not applied to protected routes',
    fix: 'Apply auth middleware to all routes that require authentication',
  },
  {
    area: 'error handling',
    severity: 'high',
    agent: 'backend',
    check: (outputs) => {
      const backend = outputs['Backend'] || outputs['marcus_output'] || ''
      const routes  = (backend.match(/app\.(get|post|put|delete|patch)\(/g) || []).length
      const catches = (backend.match(/try\s*\{|catch\s*\(/g) || []).length
      return routes > 3 && catches < routes * 0.5  // less than 50% of routes have try/catch
    },
    description: 'Routes missing try/catch error handling',
    fix: 'Wrap every route handler in try/catch with structured error response',
  },
  {
    area: 'validation',
    severity: 'high',
    agent: 'backend',
    check: (outputs) => {
      const backend = outputs['Backend'] || outputs['marcus_output'] || ''
      const hasPOST = /\.post\(/.test(backend)
      const hasValidation = /\.parse\(|\.safeParse\(|\.validate\(|Body\(/.test(backend)
      return hasPOST && !hasValidation
    },
    description: 'POST/PUT routes missing input validation',
    fix: 'Add Zod/Pydantic schema validation to all mutating routes',
  },
  {
    area: 'database indexes',
    severity: 'medium',
    agent: 'architect',
    check: (outputs) => {
      const arch = outputs['Architecture'] || outputs['alex_output'] || ''
      const hasSchema = /model\s+\w+|@@index|@@unique|class\s+\w+.*Model/i.test(arch)
      const hasIndexes = /@@index|Index\(|db.Index/i.test(arch)
      return hasSchema && !hasIndexes
    },
    description: 'Database schema has no indexes on foreign keys or status fields',
    fix: 'Add @@index([userId]), @@index([status]) on frequently queried fields',
  },
  {
    area: 'frontend error states',
    severity: 'medium',
    agent: 'frontend',
    check: (outputs) => {
      const frontend = outputs['Frontend'] || outputs['priya_output'] || ''
      const hasFetch = /fetch\(|axios\.|useQuery|useMutation/i.test(frontend)
      const hasError = /error\s*&&|isError|\.catch\(|error\?/i.test(frontend)
      return hasFetch && !hasError
    },
    description: 'Frontend API calls have no error state handling',
    fix: 'Add error boundary and error state UI to all data-fetching components',
  },
  {
    area: 'loading states',
    severity: 'low',
    agent: 'frontend',
    check: (outputs) => {
      const frontend = outputs['Frontend'] || outputs['priya_output'] || ''
      const hasFetch = /fetch\(|axios\.|useQuery/i.test(frontend)
      const hasLoading = /loading\s*&&|isLoading|useState.*false.*loading/i.test(frontend)
      return hasFetch && !hasLoading
    },
    description: 'Frontend missing loading state indicators',
    fix: 'Add loading spinners/skeletons to all async data operations',
  },
  {
    area: 'environment variables',
    severity: 'medium',
    agent: 'devops',
    check: (outputs) => {
      const devops = outputs['DevOps'] || outputs['jordan_output'] || ''
      return !/\.env\.example|env\.example|ENV_EXAMPLE/i.test(devops)
    },
    description: 'No .env.example file in deployment config',
    fix: 'Create .env.example with all required environment variables documented',
  },
  {
    area: 'tests',
    severity: 'medium',
    agent: 'qa',
    check: (outputs) => {
      const qa = outputs['QA-Report'] || outputs['sam_output'] || ''
      const hasTests = /describe\(|it\(|test\(|def test_/i.test(qa)
      return !hasTests
    },
    description: 'QA report has no test code — only narrative analysis',
    fix: 'Write actual test cases with describe/it blocks and assertions',
  },
  {
    area: 'pagination',
    severity: 'low',
    agent: 'backend',
    check: (outputs) => {
      const backend = outputs['Backend'] || outputs['marcus_output'] || ''
      const hasListRoutes = /\.get\(.*\/(users|posts|products|items|orders)/i.test(backend)
      const hasPagination = /page|limit|offset|cursor|skip|take/i.test(backend)
      return hasListRoutes && !hasPagination
    },
    description: 'List endpoints missing pagination',
    fix: 'Add ?page=&limit= query params to all list endpoints, return total count',
  },
  {
    area: 'health check',
    severity: 'low',
    agent: 'backend',
    check: (outputs) => {
      const backend = outputs['Backend'] || outputs['marcus_output'] || ''
      return !/health|\/ping|\/status/i.test(backend)
    },
    description: 'No health check endpoint',
    fix: 'Add GET /health that returns {status:"ok", uptime, version}',
  },
  {
    area: 'CORS configuration',
    severity: 'medium',
    agent: 'backend',
    check: (outputs) => {
      const backend = outputs['Backend'] || outputs['marcus_output'] || ''
      const hasExpress = /express|fastapi|fastify/i.test(backend)
      const hasCORS = /cors|CORS|allow.*origin/i.test(backend)
      return hasExpress && !hasCORS
    },
    description: 'Backend missing CORS configuration',
    fix: 'Add CORS middleware with origin whitelist from environment variable',
  },
]

export class ProblemDetector {
  /**
   * Pre-build analysis: what problems should we expect for this project type?
   * Returns a list of preemptive warnings to inform the agents.
   *
   * @param {object} expandedSpec
   * @param {object} projectConfig
   * @returns {object[]} list of gap objects
   */
  analyzeSpec(expandedSpec, projectConfig) {
    const { projectType = 'web-app', features = [] } = projectConfig

    // Static projects have no backend — no enterprise gaps apply
    if (projectType === 'static' || expandedSpec?.isStatic) return []

    const knownGaps = PROJECT_TYPE_GAPS[projectType] || []

    // Add feature-specific preemptive gaps
    const featureGaps = []
    if (features.includes('payments')) {
      featureGaps.push({
        description: 'Missing idempotency keys for payment requests',
        area: 'backend', severity: 'high',
        fix: 'Add Idempotency-Key header handling on payment routes',
      })
    }
    if (features.includes('file-upload')) {
      featureGaps.push({
        description: 'Missing file size and type validation',
        area: 'backend', severity: 'high',
        fix: 'Validate file MIME type and max size before storing',
      })
    }
    if (features.includes('multi-tenant')) {
      featureGaps.push({
        description: 'Missing tenant context in every database query',
        area: 'backend', severity: 'high',
        fix: 'Enforce organizationId filter on all queries via middleware',
      })
    }

    return [...knownGaps, ...featureGaps]
  }

  /**
   * Post-build analysis: scan actual outputs for concrete missing pieces.
   *
   * @param {object} outputs        — { stepName: string }
   * @param {object} projectConfig
   * @param {string} expandedSpec   — JSON string of expanded spec
   * @returns {object[]} prioritized gap list
   */
  analyzeOutputs(outputs, projectConfig, expandedSpec) {
    const gaps = []

    // ── Static projects: skip all enterprise-level output detectors ──────
    // A "hello world" page should NEVER be flagged for missing .env.example,
    // health checks, CORS, auth middleware, etc.
    let isStatic = projectConfig?.projectType === 'static'
    if (!isStatic && expandedSpec) {
      try {
        const spec = JSON.parse(expandedSpec)
        isStatic = spec.isStatic === true || spec.projectType === 'static'
      } catch { /* ignore */ }
    }

    if (!isStatic) {
      for (const detector of OUTPUT_DETECTORS) {
        try {
          if (detector.check(outputs)) {
            gaps.push({
              description: detector.description,
              area:        detector.area,
              severity:    detector.severity,
              agent:       detector.agent,
              fix:         detector.fix,
            })
          }
        } catch {
          // detector threw — skip it
        }
      }
    }

    // Check spec coverage: did the agents cover everything in the expanded spec?
    if (expandedSpec) {
      try {
        const spec    = JSON.parse(expandedSpec)
        const missing = this._checkSpecCoverage(spec, outputs)
        gaps.push(...missing)
      } catch {
        // expandedSpec not parseable — skip
      }
    }

    // Sort by severity
    const order = { high: 0, medium: 1, low: 2 }
    return gaps.sort((a, b) => (order[a.severity] ?? 1) - (order[b.severity] ?? 1))
  }

  _checkSpecCoverage(spec, outputs) {
    const allOutput   = Object.values(outputs).join('\n').toLowerCase()
    const gaps        = []
    const isStatic    = spec.isStatic === true || spec.projectType === 'static'
    const outOfScope  = (spec.outOfScope || []).join(' ').toLowerCase()

    for (const feature of (spec.expandedFeatures || [])) {
      const featureLower = feature.toLowerCase()

      // Skip vague/generic features that are hard to verify via keyword matching
      if (/styling|clean|responsive|design|semantic|structure/i.test(featureLower) && isStatic) {
        continue
      }

      // Extract meaningful keywords (6+ chars, no common English filler words)
      const FILLER = new Set(['should', 'would', 'could', 'every', 'about', 'after', 'before', 'between', 'through', 'within', 'without', 'based', 'using', 'their', 'these', 'those', 'which', 'where', 'while', 'there', 'other', 'being', 'having', 'configurable', 'management', 'system', 'feature'])
      const keywords = featureLower
        .split(/[\s\-—,()\/]+/)
        .filter(w => w.length >= 6 && !FILLER.has(w))

      // Require at least 2 keywords to match (not just any 1) for higher confidence
      if (keywords.length === 0) continue
      const matchCount = keywords.filter(kw => allOutput.includes(kw)).length
      const threshold  = Math.max(1, Math.ceil(keywords.length * 0.4))  // 40% of keywords must appear

      if (matchCount < threshold) {
        // Check if feature is explicitly out of scope
        const isOutOfScope = keywords.some(kw => outOfScope.includes(kw))
        if (isOutOfScope) continue

        gaps.push({
          description: `Feature from expanded spec not found in outputs: "${feature.slice(0, 60)}"`,
          area:        'backend',
          severity:    'low',   // downgraded from 'medium' — spec coverage is advisory
          fix:         `Implement: ${feature}`,
        })
      }
    }

    // Return at most 3 spec gaps to avoid flooding
    return gaps.slice(0, 3)
  }
}
