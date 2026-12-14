/**
 * SaaSEngine — CTO-level product thinking for ForgeAI.
 *
 * Takes a user goal ("build a project management SaaS") and decomposes it
 * into a structured SaaS product plan with:
 *   - Module identification (what this product needs)
 *   - MVP scope (what ships in v1 vs later)
 *   - Template selection (which pre-built templates apply)
 *   - Architecture decisions (monolith vs micro, auth strategy, billing model)
 *   - Task sequencing (what to build in what order)
 *
 * ── PRODUCT MODULES ──────────────────────────────────────────────────────────
 *
 *   Every SaaS product is composed of these universal modules:
 *
 *   CORE     — the product's unique value (e.g. task management, analytics)
 *   AUTH     — user registration, login, RBAC, JWT
 *   BILLING  — subscriptions, plans, Stripe, usage metering
 *   DASHBOARD— admin UI, user UI, charts, settings
 *   INFRA    — deployment, CI/CD, monitoring, env management
 *   COMMS    — email (transactional), notifications, webhooks
 *
 * ── TEMPLATE MAPPING ─────────────────────────────────────────────────────────
 *
 *   Goal keywords → SaaS category → module selection:
 *   "team", "collaboration" → B2B SaaS → AUTH(teams) + BILLING(seats)
 *   "analytics"             → Data SaaS → CORE(charts) + BILLING(usage)
 *   "marketplace"           → Multi-sided → AUTH(multi-role) + BILLING(split)
 *   "blog", "content"       → Content SaaS → CORE(CMS) + COMMS(email)
 *
 * ── OUTPUT ───────────────────────────────────────────────────────────────────
 *
 *   {
 *     category:     'b2b-saas',
 *     modules:      ['auth', 'billing', 'core', 'dashboard'],
 *     mvpModules:   ['auth', 'core'],
 *     templates:    ['auth-jwt-rbac', 'billing-stripe-sub', 'dashboard-react'],
 *     archDecisions: { ... },
 *     buildOrder:   [['auth', 'core'], ['billing'], ['dashboard']],
 *     scopeDoc:     '...',
 *   }
 */

import path    from 'path'
import fs      from 'fs/promises'
import os      from 'os'

// ── SaaS Categories ────────────────────────────────────────────────────────────

const SAAS_CATEGORIES = {
  'b2b-saas': {
    label:    'B2B SaaS',
    keywords: ['team', 'workspace', 'organization', 'collaboration', 'enterprise', 'company', 'business', 'crm', 'hr', 'project management', 'workflow'],
    modules:  ['auth', 'billing', 'core', 'dashboard', 'infra'],
    billing:  'per-seat',
    auth:     'team-workspace',
  },
  'b2c-saas': {
    label:    'B2C SaaS',
    keywords: ['user', 'personal', 'individual', 'consumer', 'social', 'fitness', 'health', 'learning', 'productivity'],
    modules:  ['auth', 'core', 'dashboard', 'infra'],
    billing:  'subscription',
    auth:     'social-email',
  },
  'api-saas': {
    label:    'API / Developer SaaS',
    keywords: ['api', 'sdk', 'developer', 'integration', 'webhook', 'platform', 'service', 'microservice', 'data pipeline'],
    modules:  ['auth', 'billing', 'core', 'infra'],
    billing:  'usage-metered',
    auth:     'api-key',
  },
  'marketplace': {
    label:    'Marketplace',
    keywords: ['marketplace', 'multi-sided', 'seller', 'buyer', 'vendor', 'listing', 'gig', 'freelance'],
    modules:  ['auth', 'billing', 'core', 'dashboard', 'comms', 'infra'],
    billing:  'revenue-split',
    auth:     'multi-role',
  },
  'content-saas': {
    label:    'Content / Media SaaS',
    keywords: ['blog', 'content', 'cms', 'newsletter', 'media', 'publishing', 'editorial', 'creator'],
    modules:  ['auth', 'core', 'dashboard', 'comms', 'infra'],
    billing:  'subscription',
    auth:     'email',
  },
  'data-saas': {
    label:    'Analytics / Data SaaS',
    keywords: ['analytics', 'dashboard', 'reporting', 'metrics', 'tracking', 'insights', 'bi', 'data', 'monitoring'],
    modules:  ['auth', 'billing', 'core', 'dashboard', 'infra'],
    billing:  'usage-metered',
    auth:     'email-google',
  },
  'ecommerce': {
    label:    'E-commerce / Retail SaaS',
    keywords: ['shop', 'store', 'ecommerce', 'product', 'inventory', 'order', 'cart', 'checkout', 'payment'],
    modules:  ['auth', 'billing', 'core', 'dashboard', 'comms', 'infra'],
    billing:  'transaction-fee',
    auth:     'email',
  },
}

// ── Module → Template mapping ─────────────────────────────────────────────────

const MODULE_TEMPLATES = {
  auth: {
    'email':         'auth-jwt-email',
    'social-email':  'auth-jwt-social',
    'team-workspace':'auth-jwt-rbac-workspace',
    'api-key':       'auth-api-key-jwt',
    'multi-role':    'auth-jwt-multi-role',
    'email-google':  'auth-jwt-google',
  },
  billing: {
    'subscription':      'billing-stripe-subscription',
    'per-seat':          'billing-stripe-per-seat',
    'usage-metered':     'billing-stripe-metered',
    'revenue-split':     'billing-stripe-connect',
    'transaction-fee':   'billing-stripe-checkout',
  },
  dashboard: {
    default: 'dashboard-react-sidebar',
  },
  core: {
    default: 'core-express-rest',
  },
  infra: {
    default: 'infra-docker-compose',
  },
  comms: {
    default: 'comms-nodemailer-sendgrid',
  },
}

// ── MVP scoping rules ─────────────────────────────────────────────────────────

// Which modules are required for MVP vs nice-to-have
const MVP_REQUIRED  = ['auth', 'core']
const MVP_OPTIONAL  = ['billing', 'dashboard']
const MVP_DEFERRED  = ['comms', 'infra']

// Build order: parallel groups where independent modules run together
const BUILD_STAGES = [
  ['auth', 'core'],          // Stage 1: auth + core can be built independently
  ['billing'],               // Stage 2: billing depends on auth
  ['dashboard'],             // Stage 3: dashboard depends on auth + core + billing
  ['comms', 'infra'],        // Stage 4: comms + infra last
]

// ── SaaSEngine ────────────────────────────────────────────────────────────────

export class SaaSEngine {

  constructor() {
    this._storePath = path.join(os.homedir(), '.ai-office', 'saas-engine')
    this._productHistory = []   // past product decompositions
  }

  // ── Public API ───────────────────────────────────────────────────────────────

  /**
   * Decompose a user goal into a structured SaaS product plan.
   *
   * @param {string} goal           — raw user goal
   * @param {object} projectConfig  — from DecisionEngine.analyze()
   * @returns {SaaSProductPlan}
   */
  decompose(goal, projectConfig = {}) {
    const goalLower   = goal.toLowerCase()
    const category    = this._detectCategory(goalLower)
    const catConfig   = SAAS_CATEGORIES[category]

    const modules     = this._selectModules(catConfig, projectConfig)
    const mvpModules  = this._scopeMVP(modules, catConfig)
    const templates   = this._selectTemplates(catConfig, modules)
    const archDecisions = this._makeArchDecisions(category, catConfig, projectConfig)
    const buildOrder  = this._buildOrder(modules)
    const scopeDoc    = this._generateScopeDoc(goal, category, catConfig, mvpModules, modules)

    const plan = {
      goal,
      category,
      categoryLabel: catConfig.label,
      modules,
      mvpModules,
      deferredModules: modules.filter(m => !mvpModules.includes(m)),
      templates,
      archDecisions,
      buildOrder,
      scopeDoc,
      billingModel:  catConfig.billing,
      authStrategy:  catConfig.auth,
    }

    this._productHistory.push({ goal, category, timestamp: Date.now() })
    return plan
  }

  /**
   * Generate a detailed product spec string for injection into agent prompts.
   *
   * @param {SaaSProductPlan} plan
   * @returns {string}
   */
  buildPromptSection(plan) {
    const lines = [
      `[SAAS PRODUCT PLAN]`,
      `Category: ${plan.categoryLabel}`,
      ``,
      `MODULES TO BUILD:`,
      plan.modules.map(m => `  • ${m.toUpperCase()}${plan.mvpModules.includes(m) ? ' [MVP]' : ' [defer]'}`).join('\n'),
      ``,
      `ARCHITECTURE DECISIONS:`,
      Object.entries(plan.archDecisions).map(([k, v]) => `  ${k}: ${v}`).join('\n'),
      ``,
      `BILLING MODEL: ${plan.billingModel}`,
      `AUTH STRATEGY: ${plan.authStrategy}`,
      ``,
      `TEMPLATES SELECTED:`,
      plan.templates.map(t => `  • ${t}`).join('\n'),
      ``,
      `BUILD ORDER (stages):`,
      plan.buildOrder.map((stage, i) => `  Stage ${i + 1}: [${stage.join(' + ')}]`).join('\n'),
      ``,
      `MVP SCOPE:`,
      plan.scopeDoc,
    ]
    return lines.join('\n')
  }

  /**
   * Return the SaaS module list for a goal without full decomposition.
   * Lightweight — no file I/O.
   *
   * @param {string} goal
   * @returns {string[]}
   */
  getModules(goal) {
    const cat = SAAS_CATEGORIES[this._detectCategory(goal.toLowerCase())]
    return cat?.modules || ['auth', 'core', 'dashboard']
  }

  // ── Category detection ────────────────────────────────────────────────────────

  _detectCategory(goalLower) {
    const scores = {}
    for (const [cat, config] of Object.entries(SAAS_CATEGORIES)) {
      scores[cat] = config.keywords.filter(kw => goalLower.includes(kw)).length
    }
    const best = Object.entries(scores).sort((a, b) => b[1] - a[1])[0]
    return (best && best[1] > 0) ? best[0] : 'b2b-saas'   // default to B2B
  }

  // ── Module selection ──────────────────────────────────────────────────────────

  _selectModules(catConfig, projectConfig) {
    const base = [...catConfig.modules]

    // If user explicitly mentioned billing-related terms → always include billing
    if (!base.includes('billing') && projectConfig.hasBilling) {
      base.push('billing')
    }

    return base
  }

  _scopeMVP(modules, catConfig) {
    return modules.filter(m => MVP_REQUIRED.includes(m) || MVP_OPTIONAL.includes(m))
  }

  // ── Template selection ────────────────────────────────────────────────────────

  _selectTemplates(catConfig, modules) {
    const templates = []

    for (const module of modules) {
      const strategy = module === 'auth'    ? catConfig.auth
                     : module === 'billing' ? catConfig.billing
                     : 'default'

      const tmpl = MODULE_TEMPLATES[module]?.[strategy]
               || MODULE_TEMPLATES[module]?.default

      if (tmpl) templates.push(tmpl)
    }

    return templates
  }

  // ── Architecture decisions ────────────────────────────────────────────────────

  _makeArchDecisions(category, catConfig, projectConfig) {
    const decisions = {
      architecture:       'monolith-modular',
      apiStyle:           'REST',
      authMechanism:      'JWT (access + refresh tokens)',
      database:           'PostgreSQL',
      orm:                'Prisma',
      sessionStorage:     'stateless (JWT)',
      fileStorage:        category === 'marketplace' || category === 'content-saas' ? 'S3' : 'local (upgradeable)',
      caching:            'in-memory (Redis optional)',
      emailService:       'Nodemailer + SMTP (SendGrid-compatible)',
      monitoring:         'Winston logging + health endpoints',
      testFramework:      'Jest + Supertest',
    }

    // Billing-specific decisions
    if (SAAS_CATEGORIES[category].modules.includes('billing')) {
      decisions.paymentProvider = 'Stripe'
      decisions.webhookValidation = 'Stripe webhook signature verification'
      decisions.subscriptionManagement = `Stripe ${catConfig.billing}`
    }

    // B2B-specific
    if (category === 'b2b-saas') {
      decisions.multiTenancy = 'workspace-based isolation'
      decisions.rbac = 'admin, member, viewer per workspace'
    }

    return decisions
  }

  // ── Build order ───────────────────────────────────────────────────────────────

  _buildOrder(modules) {
    return BUILD_STAGES
      .map(stage => stage.filter(m => modules.includes(m)))
      .filter(stage => stage.length > 0)
  }

  // ── Scope document ────────────────────────────────────────────────────────────

  _generateScopeDoc(goal, category, catConfig, mvpModules, allModules) {
    const deferred = allModules.filter(m => !mvpModules.includes(m))

    const lines = [
      `Goal: ${goal}`,
      ``,
      `v1 (MVP — ship these):`,
      mvpModules.map(m => `  ✅ ${m.toUpperCase()} — ${_moduleDescription(m, catConfig)}`).join('\n'),
    ]

    if (deferred.length) {
      lines.push(`\nv2+ (defer — do not block MVP):`)
      deferred.forEach(m => lines.push(`  📋 ${m.toUpperCase()} — ${_moduleDescription(m, catConfig)}`))
    }

    lines.push(`\nOut of scope:`)
    lines.push(`  ❌ Mobile apps`)
    lines.push(`  ❌ Real-time (WebSockets) unless core feature requires it`)
    lines.push(`  ❌ AI features unless explicitly requested`)

    return lines.join('\n')
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function _moduleDescription(module, catConfig) {
  const descriptions = {
    auth:      `User registration, JWT auth, RBAC (${catConfig.auth})`,
    billing:   `Stripe ${catConfig.billing} billing with webhook handling`,
    core:      'Core product features and REST API',
    dashboard: 'React frontend with sidebar, charts, user management',
    infra:     'Docker, CI/CD, health checks, environment config',
    comms:     'Transactional email (welcome, password reset, invoices)',
  }
  return descriptions[module] || module
}

// Export singleton
export const saasEngine = new SaaSEngine()
