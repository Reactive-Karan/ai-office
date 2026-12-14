/**
 * DecisionEngine — Analyzes the user's goal and produces a locked projectConfig.
 *
 * This runs ONCE before any agent touches the goal. It answers:
 *   - What language? (JS/TS/Python/Go)
 *   - What framework? (Express/FastAPI/Fastify/NestJS)
 *   - What database? (PostgreSQL/MongoDB/SQLite/MySQL/Redis)
 *   - What ORM? (Prisma/SQLAlchemy/TypeORM/Mongoose)
 *   - What auth strategy? (JWT/Session/OAuth/API Key)
 *   - What runtime? (Node/Python/Deno/Bun)
 *   - What deployment? (Docker/Railway/Vercel/AWS)
 *   - Is this API-only or fullstack?
 *
 * The config is then LOCKED. Every agent receives it. No agent may override it.
 *
 * Rule: If the user says FastAPI, the config says FastAPI. Done. Locked.
 *       No agent may produce Express code. The StackLock enforcer catches violations.
 */

// ── Detection patterns ────────────────────────────────────────────────────────

const DETECTORS = {
  // ── Language ──
  language: [
    { value: 'python',     patterns: [/\bpython\b/i, /\bfastapi\b/i, /\bflask\b/i, /\bdjango\b/i, /\buvicorn\b/i, /\.py\b/] },
    { value: 'typescript', patterns: [/\btypescript\b/i, /\btsx?\b/, /\bnest\.?js\b/i, /\bts\b.*node/i] },
    { value: 'go',         patterns: [/\bgolang\b/i, /\bgin\b.*framework/i, /\becho\b.*go/i, /\b\.go\b/] },
    { value: 'rust',       patterns: [/\brust\b/i, /\bactix\b/i, /\baxum\b/i] },
    { value: 'javascript', patterns: [/\bnode\.?js\b/i, /\bexpress\b/i, /\bjavascript\b/i, /\bnext\.?js\b/i] },
  ],

  // ── Backend framework ──
  framework: [
    { value: 'fastapi',  patterns: [/\bfastapi\b/i] },
    { value: 'flask',    patterns: [/\bflask\b/i] },
    { value: 'django',   patterns: [/\bdjango\b/i] },
    { value: 'nestjs',   patterns: [/\bnest\.?js\b/i, /\bnestjs\b/i] },
    { value: 'fastify',  patterns: [/\bfastify\b/i] },
    { value: 'express',  patterns: [/\bexpress\b/i, /\bexpress\.js\b/i] },
    { value: 'hono',     patterns: [/\bhono\b/i] },
    { value: 'gin',      patterns: [/\bgin\b/i, /\bgolang.*api/i] },
  ],

  // ── Database ──
  database: [
    { value: 'postgresql', patterns: [/\bpostgres(ql)?\b/i, /\bpg\b/i, /\bsupabase\b/i, /\bneon\b/i] },
    { value: 'mongodb',    patterns: [/\bmongodb\b/i, /\bmongo\b/i, /\bmongoose\b/i, /\batlas\b/i] },
    { value: 'mysql',      patterns: [/\bmysql\b/i, /\bmariadb\b/i, /\bplanetscale\b/i] },
    { value: 'sqlite',     patterns: [/\bsqlite\b/i, /\blite\b.*db/i] },
    { value: 'redis',      patterns: [/\bredis\b/i, /\bupstash\b/i] },
    { value: 'dynamodb',   patterns: [/\bdynamodb\b/i, /\baws.*db/i] },
  ],

  // ── ORM / query layer ──
  orm: [
    { value: 'prisma',       patterns: [/\bprisma\b/i] },
    { value: 'sqlalchemy',   patterns: [/\bsqlalchemy\b/i, /\balembic\b/i] },
    { value: 'typeorm',      patterns: [/\btypeorm\b/i] },
    { value: 'drizzle',      patterns: [/\bdrizzle\b/i] },
    { value: 'mongoose',     patterns: [/\bmongoose\b/i] },
    { value: 'sequelize',    patterns: [/\bsequelize\b/i] },
    { value: 'tortoise',     patterns: [/\btortoise\b/i] },
  ],

  // ── Auth ──
  auth: [
    { value: 'jwt',     patterns: [/\bjwt\b/i, /\bjson.*web.*token/i, /\bbcrypt\b/i] },
    { value: 'oauth2',  patterns: [/\boauth\b/i, /\bgoogle.*auth/i, /\bgithub.*auth/i, /\bauth0\b/i] },
    { value: 'session', patterns: [/\bsession\b.*auth/i, /\bcookie.*auth/i] },
    { value: 'apikey',  patterns: [/\bapi[-\s]?key\b/i, /\btoken.*header/i] },
    { value: 'clerk',   patterns: [/\bclerk\b/i] },
    { value: 'supabase-auth', patterns: [/\bsupabase\b.*auth/i, /\bauth.*supabase/i] },
  ],

  // ── Deployment target ──
  deployment: [
    { value: 'docker',   patterns: [/\bdocker\b/i, /\bcontainer\b/i, /\bkubernetes\b/i, /\bk8s\b/i] },
    { value: 'vercel',   patterns: [/\bvercel\b/i, /\bnext\.?js\b/i] },
    { value: 'railway',  patterns: [/\brailway\b/i] },
    { value: 'aws',      patterns: [/\baws\b/i, /\blambda\b/i, /\becs\b/i, /\bfargate\b/i] },
    { value: 'fly',      patterns: [/\bfly\.io\b/i, /\bflyio\b/i] },
    { value: 'render',   patterns: [/\brender\b/i] },
  ],

  // ── Frontend ──
  frontend: [
    { value: 'react',    patterns: [/\breact\b/i, /\bnext\.?js\b/i, /\breact.*app/i] },
    { value: 'vue',      patterns: [/\bvue\b/i, /\bnuxt\b/i] },
    { value: 'svelte',   patterns: [/\bsvelte\b/i, /\bsveltekit\b/i] },
    { value: 'htmx',     patterns: [/\bhtmx\b/i, /\bjinja\b/i, /\btemplate.*html/i] },
    { value: 'none',     patterns: [/\bapi[-\s]?only\b/i, /\bno.*frontend/i, /\bbackend.*only/i, /\brest.*api\b/i] },
  ],
}

// ── Smart defaults per stack ─────────────────────────────────────────────────

const STACK_DEFAULTS = {
  fastapi: {
    language: 'python',
    orm: 'sqlalchemy',
    database: 'postgresql',
    auth: 'jwt',
    runtime: 'uvicorn',
    packageManager: 'pip',
    testFramework: 'pytest',
    linter: 'ruff',
  },
  flask: {
    language: 'python',
    orm: 'sqlalchemy',
    database: 'postgresql',
    auth: 'jwt',
    runtime: 'gunicorn',
    packageManager: 'pip',
    testFramework: 'pytest',
    linter: 'ruff',
  },
  django: {
    language: 'python',
    orm: 'django-orm',
    database: 'postgresql',
    auth: 'session',
    runtime: 'gunicorn',
    packageManager: 'pip',
    testFramework: 'pytest-django',
    linter: 'ruff',
  },
  express: {
    language: 'javascript',
    orm: 'prisma',
    database: 'postgresql',
    auth: 'jwt',
    runtime: 'node',
    packageManager: 'npm',
    testFramework: 'vitest',
    linter: 'eslint',
  },
  fastify: {
    language: 'javascript',
    orm: 'prisma',
    database: 'postgresql',
    auth: 'jwt',
    runtime: 'node',
    packageManager: 'npm',
    testFramework: 'vitest',
    linter: 'eslint',
  },
  nestjs: {
    language: 'typescript',
    orm: 'prisma',
    database: 'postgresql',
    auth: 'jwt',
    runtime: 'node',
    packageManager: 'npm',
    testFramework: 'jest',
    linter: 'eslint',
  },
  gin: {
    language: 'go',
    orm: 'gorm',
    database: 'postgresql',
    auth: 'jwt',
    runtime: 'go',
    packageManager: 'go mod',
    testFramework: 'go test',
    linter: 'golangci-lint',
  },
}

// ── Decision Engine ──────────────────────────────────────────────────────────

export class DecisionEngine {
  /**
   * Analyze the goal text and produce a fully resolved, locked projectConfig.
   *
   * @param {string} goal — raw user goal string
   * @returns {ProjectConfig}
   */
  static analyze(goal) {
    const text = goal.toLowerCase()

    // ── Static shortcut — no framework, no DB, no auth ─────────────────────
    const projectType = this._detectProjectType(text)
    if (projectType === 'static') {
      return {
        framework:      'none',
        language:       'html',
        database:       'none',
        orm:            'none',
        auth:           'none',
        frontend:       'html',
        deployment:     'static',
        runtime:        'none',
        packageManager: 'none',
        testFramework:  'none',
        linter:         'none',
        projectType:    'static',
        features:       [],
        locked:         true,
        analyzedAt:     new Date().toISOString(),
      }
    }

    // Detect all explicit mentions
    const detected = {}
    for (const [category, detectors] of Object.entries(DETECTORS)) {
      for (const d of detectors) {
        if (d.patterns.some(p => p.test(text))) {
          detected[category] = d.value
          break
        }
      }
    }

    // Resolve framework first — it drives all defaults
    const framework = detected.framework || this._inferFramework(detected, text)

    // Apply stack defaults for this framework
    const defaults = STACK_DEFAULTS[framework] || STACK_DEFAULTS.express

    // Build the final config — explicit detections override defaults
    let config = {
      framework,
      language:        detected.language        || defaults.language        || 'javascript',
      database:        detected.database        || defaults.database        || 'postgresql',
      orm:             detected.orm             || defaults.orm             || 'prisma',
      auth:            detected.auth            || defaults.auth            || 'jwt',
      frontend:        detected.frontend        || this._inferFrontend(text),
      deployment:      detected.deployment      || this._inferDeployment(text, framework),
      runtime:         defaults.runtime         || 'node',
      packageManager:  defaults.packageManager  || 'npm',
      testFramework:   defaults.testFramework   || 'vitest',
      linter:          defaults.linter          || 'eslint',
      projectType,
      features:        this._detectFeatures(text),
      locked:          true,
      analyzedAt:      new Date().toISOString(),
    }

    // Consistency corrections
    config = this._resolveConflicts(config)

    return config
  }

  static _inferFramework(detected, text) {
    // If language is Python and no framework detected → default to FastAPI
    if (detected.language === 'python') return 'fastapi'
    // If Go → Gin
    if (detected.language === 'go') return 'gin'
    // If TypeScript → Fastify (lighter than Nest by default)
    if (detected.language === 'typescript') return 'fastify'
    // Default: Express for JS
    return 'express'
  }

  static _inferFrontend(text) {
    // If explicit API / backend-only keywords → no frontend
    if (/\bapi\b|\bbackend\b|\bmicroservice\b|\brest\b/.test(text)) return 'none'
    if (/\bfullstack\b|\bfull.stack\b|\bweb app\b|\bdashboard\b/.test(text)) return 'react'
    return 'none'
  }

  static _inferDeployment(text, framework) {
    if (framework === 'fastapi' || framework === 'flask') return 'docker'
    if (/\bnext\.?js\b/i.test(text)) return 'vercel'
    return 'docker'
  }

  static _detectProjectType(text) {
    // Static must be checked first — pure HTML/CSS/JS, no backend
    if (
      /\bstatic\b.*(site|website|page|web)/i.test(text) ||
      /\bno\s+backend\b|\bno\s+server\b|\bno\s+database\b/i.test(text) ||
      /\bhtml\s+(only|css|file|page)\b/i.test(text) ||
      /\b(plain|pure|simple|just|only)\s+html\b/i.test(text) ||
      /\bhello\s+world\b/i.test(text) ||
      (/\bstatic\b/i.test(text) && !/\bstatic.*analysis\b|\bstatic.*type/i.test(text))
    ) return 'static'
    if (/\bsaas\b/i.test(text)) return 'saas'
    if (/\be-?commerce\b/i.test(text)) return 'ecommerce'
    if (/\bchat\b|\bmessag/i.test(text)) return 'realtime'
    if (/\bapi\b.*only|rest.*api\b/i.test(text)) return 'api'
    if (/\bcms\b|content.*manag/i.test(text)) return 'cms'
    if (/\bdashboard\b/i.test(text)) return 'dashboard'
    if (/\bauth\b.*service|identity/i.test(text)) return 'auth-service'
    return 'web-app'
  }

  static _detectFeatures(text) {
    const features = []
    if (/\breal.?time\b|\bwebsocket\b|\bsocket\.io\b/i.test(text)) features.push('realtime')
    if (/\bfile.*upload\b|\bimage.*upload\b|\bs3\b/i.test(text)) features.push('file-upload')
    if (/\bemail\b|\bsmtp\b|\bsendgrid\b|\bresend\b/i.test(text)) features.push('email')
    if (/\bpayment\b|\bstripe\b|\bpaypal\b/i.test(text)) features.push('payments')
    if (/\bnotif\b|\bpush.*notif\b/i.test(text)) features.push('notifications')
    if (/\bsearch\b|\belastic\b|\btypesense\b/i.test(text)) features.push('search')
    if (/\bcach\b|\bredis\b/i.test(text)) features.push('caching')
    if (/\bqueue\b|\bjob\b|\bbullmq\b|\bcelery\b/i.test(text)) features.push('queue')
    if (/\badmin\b|\bdashboard\b/i.test(text)) features.push('admin-panel')
    if (/\bmulti.?tenant\b|\borganiz/i.test(text)) features.push('multi-tenant')
    if (/\bwebhook\b/i.test(text)) features.push('webhooks')
    if (/\brapid\b|\bmvp\b|\bquick\b|\bfast\b.*build/i.test(text)) features.push('mvp-mode')
    return features
  }

  static _resolveConflicts(config) {
    // Python stacks can't use Prisma
    if (config.language === 'python' && config.orm === 'prisma') {
      config.orm = 'sqlalchemy'
    }
    // Go stacks don't use Prisma or SQLAlchemy
    if (config.language === 'go' && ['prisma', 'sqlalchemy'].includes(config.orm)) {
      config.orm = 'gorm'
    }
    // MongoDB doesn't use Prisma (no native support without adapter)
    if (config.database === 'mongodb' && config.orm === 'prisma') {
      config.orm = 'mongoose'
      if (config.language !== 'javascript' && config.language !== 'typescript') {
        config.orm = 'motor'
      }
    }
    // SQLite in production contexts → upgrade to PostgreSQL
    if (config.database === 'sqlite' && config.tier === 'production') {
      config.database = 'postgresql'
    }
    return config
  }

  /**
   * Produce a compact, human-readable summary for logging.
   * @param {ProjectConfig} config
   * @returns {string}
   */
  static toSummary(config) {
    const parts = [
      `framework:${config.framework}`,
      `lang:${config.language}`,
      `db:${config.database}`,
      `orm:${config.orm}`,
      `auth:${config.auth}`,
      `frontend:${config.frontend}`,
    ]
    if (config.features?.length) parts.push(`features:[${config.features.join(',')}]`)
    return parts.join(' | ')
  }
}
