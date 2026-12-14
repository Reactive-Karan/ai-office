/**
 * FeatureExpander — Completes the product thinking before any code is written.
 *
 * Given a brief user goal like "build a task management app",
 * the expander produces:
 *   - The full feature set a production app needs
 *   - Implied requirements the user didn't mention
 *   - Acceptance criteria for each feature
 *   - What is explicitly OUT OF SCOPE (to prevent over-engineering)
 *
 * This runs in THINK MODE, before any agent starts coding.
 * The expanded spec is stored in memory and referenced by all agents.
 *
 * The expander does NOT call the LLM — it's a deterministic rule engine
 * so it's fast, free, and consistent.
 */

// ── Universal features every production app needs ────────────────────────────

const UNIVERSAL_FEATURES = [
  'User authentication (register, login, logout, JWT refresh)',
  'Input validation on all API endpoints',
  'Structured error responses with consistent error schema',
  'Health check endpoint GET /health',
  'Environment-based configuration (no hardcoded values)',
  'Request logging with duration and status codes',
  'CORS configuration for frontend origin',
  'Rate limiting on auth endpoints',
  'Graceful shutdown handling',
]

// ── Feature sets by project type ─────────────────────────────────────────────

const FEATURES_BY_TYPE = {
  saas: [
    'Organization/workspace management (create, switch, invite)',
    'Role-based access control (admin, member, viewer)',
    'Subscription plan management with feature gates',
    'Billing integration with Stripe (checkout, webhooks, portal)',
    'Usage metering and plan limits enforcement',
    'Team member invitations via email',
    'Audit log of all organization actions',
    'Single sign-on preparation (OAuth2 provider)',
  ],
  ecommerce: [
    'Product catalog with categories and search',
    'Shopping cart with session persistence',
    'Checkout flow with address and payment',
    'Order management with status tracking',
    'Inventory management with stock alerts',
    'Customer account and order history',
    'Product reviews and ratings',
    'Discount codes and promotions',
  ],
  realtime: [
    'WebSocket connection management',
    'Room/channel system with join/leave',
    'Message history with pagination',
    'User presence (online/offline/typing indicators)',
    'Message delivery receipts (sent/delivered/read)',
    'File/media sharing support',
    'Message search and filtering',
    'Notification system for offline users',
  ],
  api: [
    'API key management (create, rotate, revoke)',
    'Request/response logging for all endpoints',
    'API versioning with /v1/ prefix',
    'Webhook delivery system with retry logic',
    'Rate limiting per API key',
    'Usage analytics and quota tracking',
    'SDK-friendly error codes and messages',
    'OpenAPI/Swagger documentation',
  ],
  dashboard: [
    'Metrics aggregation and caching',
    'Date range filtering on all data queries',
    'Chart data endpoints (time-series, aggregates)',
    'Data export to CSV and JSON',
    'Report scheduling and email delivery',
    'Dashboard layout persistence per user',
    'Real-time data refresh via polling or WebSocket',
    'Alert thresholds and notification rules',
  ],
  cms: [
    'Content types with custom fields',
    'Rich text editing with media uploads',
    'Draft / Published / Archived workflow',
    'Content versioning and revision history',
    'SEO metadata fields (title, description, og:image)',
    'Media library with image optimization',
    'Content scheduling (publish at date)',
    'Content search and filtering by tags',
  ],
  'auth-service': [
    'Registration with email verification',
    'Login with JWT access + refresh tokens',
    'Forgot password with time-limited reset tokens',
    'Change password with current password confirmation',
    'OAuth2 provider (Google, GitHub)',
    'Multi-factor authentication (TOTP)',
    'Session management with device tracking',
    'Account lockout after failed attempts',
  ],
  'web-app': [
    'User profile management (name, avatar, preferences)',
    'Notification center (in-app and email)',
    'Search functionality across main entities',
    'Soft delete with data recovery',
    'Pagination on all list endpoints',
    'Sorting and filtering on list endpoints',
    'Activity feed / audit trail',
    'Data export capability',
  ],
}

// ── Implied requirements by feature ──────────────────────────────────────────

const FEATURE_IMPLICATIONS = {
  authentication: [
    'Password hashing with bcrypt (cost factor >= 12)',
    'JWT secret rotation strategy',
    'Token blacklist for logout',
    'Secure cookie handling (httpOnly, sameSite)',
  ],
  fileUpload: [
    'File type whitelist validation (MIME + extension)',
    'Maximum file size enforcement (configurable)',
    'Virus scan integration hook',
    'Storage bucket organization (user-scoped paths)',
    'Signed URLs for private file access',
  ],
  payments: [
    'Idempotency keys on payment requests',
    'Webhook signature verification',
    'Payment failure retry strategy',
    'Refund flow',
    'Audit log of all payment events',
  ],
  realtime: [
    'Connection state recovery after disconnect',
    'Message ordering guarantees',
    'Duplicate message deduplication',
    'Server-side message persistence before delivery',
  ],
  multiTenant: [
    'Tenant context middleware injected into every request',
    'Row-level security on all database queries',
    'Data isolation validation in test suite',
    'Cross-tenant data leak prevention',
  ],
}

// ── Acceptance criteria templates ─────────────────────────────────────────────

function buildAcceptanceCriteria(features, projectType) {
  const criteria = [
    `All API routes return consistent JSON: { success, data, error, meta }`,
    `Authentication required routes return 401 when token missing/invalid`,
    `Input validation returns 422 with field-level error messages`,
    `Server errors return 500 with error ID (not stack traces in production)`,
    `All list endpoints support pagination (?page=1&limit=20)`,
    `Health check GET /health returns 200 within 200ms`,
    `Docker Compose starts the full stack with docker compose up`,
    `All environment variables documented in .env.example`,
  ]

  if (projectType === 'saas') {
    criteria.push(
      'Multi-tenant: user A cannot access user B\'s organization data',
      'Feature gates: premium features return 403 on free plan',
    )
  }
  if (projectType === 'ecommerce') {
    criteria.push(
      'Cart updates are atomic — no partial order state',
      'Inventory decrements only on confirmed payment',
    )
  }

  return criteria
}

// ── Static project detection ──────────────────────────────────────────────────

const STATIC_PROJECT_SIGNALS = [
  'html only', 'css only', 'js only', 'html css js', 'static site', 'static website',
  'static page', 'static html', 'static web', 'no backend', 'no server', 'no database',
  'no db', 'no node', 'no framework', 'plain html', 'just html', 'simple html',
  'pure html', 'only html', 'single html', 'single page html', 'hello world',
  'says hello', 'just a webpage', 'simple webpage', 'simple website',
  'landing page html', 'html file', 'html page',
]

/**
 * Returns true if the goal describes a pure static HTML/CSS/JS project.
 * These projects should NOT get any backend features injected.
 */
function isStaticProject(goalText, projectType) {
  if (projectType === 'static') return true
  const lower = goalText.toLowerCase()
  return STATIC_PROJECT_SIGNALS.some(s => lower.includes(s))
}

// ── FeatureExpander ──────────────────────────────────────────────────────────

export class FeatureExpander {
  /**
   * Expand a goal into a complete product specification.
   *
   * @param {string} goal          — original user goal text
   * @param {object} projectConfig — from DecisionEngine
   * @returns {object} expanded spec
   */
  expand(goal, projectConfig) {
    const { projectType = 'web-app', features: configFeatures = [] } = projectConfig
    const goalLower = goal.toLowerCase()

    // ── Static shortcut — no backend features, ever ────────────────────────
    if (isStaticProject(goalLower, projectType)) {
      // Scale features to match actual goal complexity
      const features = ['HTML structure with semantic elements']

      // Only add CSS/JS if the goal implies visual design or interactivity
      const wantsDesign = /style|css|design|beautiful|pretty|responsive|layout|theme|color/i.test(goal)
      const wantsJS     = /interactive|dynamic|click|button|form|animation|toggle|javascript|js/i.test(goal)
      const isTrivial   = /hello world|says hello|just a page|simple page/i.test(goalLower)

      if (wantsDesign || !isTrivial) {
        features.push('CSS styling for clean presentation')
      }
      if (wantsJS) {
        features.push('JavaScript for requested interactivity')
      }

      return {
        features,
        implied: [],
        acceptanceCriteria: [
          'Opens correctly in a browser without any server',
          'index.html is the entry point',
        ],
        outOfScope: [
          'Backend server — static HTML only',
          'Database, auth, JWT, sessions — not needed',
          'npm packages / node_modules — not needed',
          'Docker, CI/CD, deployment config — not needed',
          'Test suites — not needed for static HTML',
          'Health check endpoints — no server',
          '.env files — no configuration needed',
        ],
        projectType: 'static',
        expandedAt: new Date().toISOString(),
        isStatic: true,
      }
    }

    // Build feature list: universal + type-specific + feature-flag additions
    const typeFeatures  = FEATURES_BY_TYPE[projectType] || FEATURES_BY_TYPE['web-app']
    const extraFeatures = this._detectGoalFeatures(goalLower)

    const features = [
      ...UNIVERSAL_FEATURES,
      ...typeFeatures,
      ...extraFeatures,
    ]

    // Deduplicate
    const seen = new Set()
    const dedupedFeatures = features.filter(f => {
      const key = f.toLowerCase().slice(0, 30)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })

    // Build implied requirements
    const implied = []
    if (/auth|user|login|register/i.test(goal)) implied.push(...(FEATURE_IMPLICATIONS.authentication || []))
    if (configFeatures.includes('file-upload'))  implied.push(...(FEATURE_IMPLICATIONS.fileUpload || []))
    if (configFeatures.includes('payments'))     implied.push(...(FEATURE_IMPLICATIONS.payments || []))
    if (configFeatures.includes('realtime'))     implied.push(...(FEATURE_IMPLICATIONS.realtime || []))
    if (configFeatures.includes('multi-tenant')) implied.push(...(FEATURE_IMPLICATIONS.multiTenant || []))

    // Acceptance criteria
    const acceptanceCriteria = buildAcceptanceCriteria(dedupedFeatures, projectType)

    // Out of scope (prevents over-engineering)
    const outOfScope = this._inferOutOfScope(goal, projectType, configFeatures)

    return {
      features:            dedupedFeatures,
      implied:             [...new Set(implied)],
      acceptanceCriteria,
      outOfScope,
      projectType,
      expandedAt:          new Date().toISOString(),
    }
  }

  _detectGoalFeatures(goalLower) {
    const extras = []
    if (/search/i.test(goalLower)) {
      extras.push('Full-text search with relevance scoring')
    }
    if (/notification|alert/i.test(goalLower)) {
      extras.push('In-app notification system with read/unread tracking')
      extras.push('Email notification delivery with templates')
    }
    if (/analytics|metric|report|stat/i.test(goalLower)) {
      extras.push('Metrics aggregation API for dashboard consumption')
      extras.push('Time-series data retention with configurable granularity')
    }
    if (/admin/i.test(goalLower)) {
      extras.push('Admin panel: user management, data overview, system health')
    }
    if (/export|download|csv/i.test(goalLower)) {
      extras.push('Async data export with download link delivery')
    }
    if (/import|upload.*data|bulk/i.test(goalLower)) {
      extras.push('Bulk data import with validation errors returned per row')
    }
    if (/role|permission|rbac/i.test(goalLower)) {
      extras.push('Role-based access control with permission inheritance')
    }
    return extras
  }

  _inferOutOfScope(goal, projectType, features) {
    const outOfScope = []

    // Never build these unless explicitly requested
    if (!features.includes('payments') && !/payment|billing|stripe|checkout/i.test(goal)) {
      outOfScope.push('Payment processing (Stripe, PayPal) — not in scope')
    }
    if (projectType !== 'saas' && !/multi.?tenant|organization|workspace/i.test(goal)) {
      outOfScope.push('Multi-tenancy — single-tenant architecture only')
    }
    if (!/mobile|ios|android|react.?native|flutter/i.test(goal)) {
      outOfScope.push('Mobile application — web only')
    }
    if (!/ai|ml|model|embedding|vector/i.test(goal)) {
      outOfScope.push('AI/ML features — rule-based logic only')
    }

    return outOfScope
  }
}
