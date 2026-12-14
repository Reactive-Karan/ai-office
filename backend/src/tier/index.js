/**
 * Architecture Tier System
 *
 * Intelligently selects the right complexity tier for a project.
 * This prevents over-engineering simple apps AND under-engineering production ones.
 *
 * Tiers:
 *   static     — Pure HTML/CSS/JS, no backend, no database, no auth
 *   basic      — Simple CRUD, <100 users, no queue/cache needed
 *   production — 100–10k users, needs caching, rate limiting, proper logging
 *   scale      — 10k+ users, needs queues, Redis, connection pooling, HA patterns
 *
 * Tier is detected from the project brief and injected into agent prompts
 * so every agent (Architect, Backend, DevOps) makes tier-appropriate decisions.
 */

// ─── Signal tables ─────────────────────────────────────────────────────────────

/**
 * Static signals — detected FIRST, short-circuits all other tier logic.
 * Any match here means pure HTML/CSS/JS with no backend at all.
 */
const STATIC_SIGNALS = [
  'html only', 'css only', 'js only', 'html css js', 'static site', 'static website',
  'static page', 'static html', 'static web', 'no backend', 'no server', 'no database',
  'no db', 'no node', 'no framework', 'plain html', 'just html', 'simple html',
  'pure html', 'only html', 'single html', 'single page html', 'hello world',
  'says hello', 'just a webpage', 'simple webpage', 'simple website',
  'landing page html', 'html file', 'html page',
]

const BASIC_SIGNALS = [
  'simple', 'prototype', 'mvp', 'personal', 'small', 'demo', 'portfolio',
  'todo app', 'notes app', 'blog', 'landing page', 'static', 'proof of concept',
  'single user', 'internal tool', 'weekend project', 'learning', 'test project',
  'just need', 'quick', 'basic'
]

const PRODUCTION_SIGNALS = [
  'saas', 'startup', 'business', 'users', 'customers', 'clients', 'multi-tenant',
  'subscriptions', 'payments', 'stripe', 'authentication', 'dashboard', 'admin panel',
  'notifications', 'email', 'team', 'collaboration', 'roles', 'permissions',
  'analytics', 'reporting', 'api', 'mobile app', 'web app', 'production', 'real users',
  'launch', 'deploy', 'client project', 'agency', 'b2b', 'b2c', 'marketplace small',
  'e-commerce', 'store', 'shop', 'booking', 'scheduling', 'crm', 'erp'
]

const SCALE_SIGNALS = [
  'millions', 'thousands of users', 'high traffic', 'enterprise', 'platform',
  'marketplace', 'social network', 'real-time', 'streaming', 'video', 'media',
  'microservices', 'distributed', 'global', 'multi-region', 'horizontal scaling',
  'load balancing', 'message queue', 'event-driven', 'cqrs', 'kafka', 'rabbitmq',
  'high availability', 'zero downtime', 'millions of requests', '10k users',
  '100k users', '1m users', 'concurrent', 'websocket heavy', 'live updates'
]

// ─── Tier definitions ──────────────────────────────────────────────────────────

export const TIER_CONFIG = {
  static: {
    name: 'static',
    label: '⚪ Static',
    description: 'Pure HTML/CSS/JS — no backend, no database, no auth needed',
    maxUsers: 'N/A — static files served directly',
    modules: [],
    stack: {
      database: 'None — static files only',
      cache: 'None',
      queue: 'None',
      auth: 'None',
      deployment: 'Netlify / Vercel static hosting / GitHub Pages / simple HTTP server',
      monitoring: 'None required'
    },
    rules: [
      'DELIVER pure HTML, CSS, and JavaScript files ONLY — no backend whatsoever',
      'NO Express, Node.js, Fastify, or any server framework',
      'NO database, ORM, auth, JWT, bcrypt, or session management',
      'NO package.json or node_modules unless a build tool was explicitly requested',
      'Output files: index.html, style.css (or styles.css), script.js (or main.js)',
      'Keep it MINIMAL — deliver exactly what the user asked for, nothing more',
      'If the user said "hello world", the output should literally just say hello world',
    ]
  },

  basic: {
    name: 'basic',
    label: '🟢 Basic',
    description: 'Simple app, <100 users, no distributed systems needed',
    maxUsers: '~100 concurrent',
    modules: ['logging', 'validation', 'errorHandling', 'healthCheck'],
    stack: {
      database: 'PostgreSQL (or SQLite for truly simple)',
      cache: 'None required',
      queue: 'None required',
      auth: 'JWT + bcrypt',
      deployment: 'Single container on Railway/Render',
      monitoring: 'Console + Sentry (optional)'
    },
    rules: [
      'No Redis unless explicitly needed for sessions',
      'No BullMQ/queue system',
      'Simple rate limiting with express-rate-limit on public routes',
      'Pino logger for structured logging',
      'Zod validation on all inputs',
      'Centralized error handler middleware',
      'GET /health endpoint',
      'DB: include indexes on frequently queried fields'
    ]
  },

  production: {
    name: 'production',
    label: '🔵 Production',
    description: '100–10k users, SaaS/startup grade, needs caching + queues',
    maxUsers: '~10k concurrent',
    modules: ['logging', 'validation', 'errorHandling', 'healthCheck', 'rateLimit', 'cache', 'queue', 'retry', 'monitoring'],
    stack: {
      database: 'PostgreSQL with connection pooling (Prisma + pg pool)',
      cache: 'Redis (ioredis) — sessions, rate limiting, query caching',
      queue: 'BullMQ — email, webhooks, exports, slow operations',
      auth: 'JWT + bcrypt + refresh tokens',
      deployment: 'Docker + Railway/Fly.io, managed DB, Redis add-on',
      monitoring: 'Sentry + Pino structured logging + health checks'
    },
    rules: [
      'Redis for session storage and rate limit state',
      'BullMQ for any operation >2s (email, PDF gen, webhooks, imports)',
      'express-rate-limit on ALL API routes (global + per-endpoint)',
      'Pino-http for request logging (method, url, status, duration)',
      'Zod validation on every route — no raw req.body access',
      'Centralized error handler — never send stack traces to clients',
      'GET /health + GET /health/ready endpoints',
      'DB: indexes on all foreign keys, created_at, status, user_id fields',
      'Connection pooling: min:2 max:10 for DB',
      'p-retry on all external API calls (3 retries, exponential backoff)',
      'Graceful shutdown: drain connections before exit',
      'API versioning: /api/v1/',
      'Correlation ID header for tracing requests across logs'
    ]
  },

  scale: {
    name: 'scale',
    label: '🔴 Scale',
    description: '10k+ users, platform-grade, distributed, HA required',
    maxUsers: '10k+ concurrent',
    modules: ['logging', 'validation', 'errorHandling', 'healthCheck', 'rateLimit', 'cache', 'queue', 'retry', 'monitoring', 'circuitBreaker', 'tracing'],
    stack: {
      database: 'PostgreSQL with read replicas + PgBouncer, connection pooling',
      cache: 'Redis Cluster — L1 in-memory + L2 Redis, cache-aside pattern',
      queue: 'BullMQ with worker processes, dead letter queues, priority queues',
      auth: 'JWT + refresh token rotation, Redis-backed session store',
      deployment: 'Kubernetes (K8s) or Fly.io multi-region, managed DB, Redis Cluster',
      monitoring: 'OpenTelemetry + Pino + Sentry + custom metrics dashboard'
    },
    rules: [
      'Redis Cluster for distributed caching and pub/sub',
      'BullMQ with separate worker processes (not inline with API)',
      'Dead letter queues for failed jobs',
      'Rate limiting with Redis-backed sliding window algorithm',
      'Circuit breaker pattern for all external service calls (opossum)',
      'OpenTelemetry tracing for distributed request tracing',
      'Horizontal scaling: stateless API, shared Redis, shared DB pool',
      'DB: composite indexes, partial indexes, explain analyze queries',
      'Read replicas for analytics/reporting queries',
      'Event-driven updates: webhooks over polling',
      'Message acknowledgment: never fire-and-forget on critical paths',
      'Idempotency keys on payment and critical mutation endpoints',
      'CQRS-lite: separate read/write models for complex aggregates',
      'Graceful degradation: circuit break → fallback → cached response',
      'Load shedding: reject excess traffic at gateway level'
    ]
  }
}

// ─── TierSelector class ───────────────────────────────────────────────────────

export class TierSelector {
  /**
   * Detect the appropriate tier from task/brief text.
   * Returns { tier, reason, config }
   */
  static detect(taskText) {
    const text = taskText.toLowerCase()

    // ── Static check FIRST — pure HTML/CSS/JS, no backend at all ────────────
    const staticMatches = STATIC_SIGNALS.filter(s => text.includes(s))
    if (staticMatches.length >= 1) {
      return {
        tier: 'static',
        reason: `Static project signals: ${staticMatches.slice(0, 3).join(', ')}`,
        config: TIER_CONFIG.static
      }
    }

    let basicScore = 0
    let productionScore = 0
    let scaleScore = 0

    for (const signal of BASIC_SIGNALS) {
      if (text.includes(signal)) basicScore++
    }
    for (const signal of PRODUCTION_SIGNALS) {
      if (text.includes(signal)) productionScore++
    }
    for (const signal of SCALE_SIGNALS) {
      if (text.includes(signal)) scaleScore++
    }

    // Scale signals are strong — two is enough to push to scale
    if (scaleScore >= 2) {
      return {
        tier: 'scale',
        reason: `Scale signals detected: ${SCALE_SIGNALS.filter(s => text.includes(s)).slice(0, 3).join(', ')}`,
        config: TIER_CONFIG.scale
      }
    }

    // Production signals dominate basic
    if (productionScore >= basicScore + 1 || productionScore >= 3) {
      return {
        tier: 'production',
        reason: `Production signals: ${PRODUCTION_SIGNALS.filter(s => text.includes(s)).slice(0, 3).join(', ')}`,
        config: TIER_CONFIG.production
      }
    }

    // Basic: even ONE basic signal with no production signals is enough
    if (basicScore >= 1 && productionScore === 0) {
      return {
        tier: 'basic',
        reason: `Simple project signals: ${BASIC_SIGNALS.filter(s => text.includes(s)).slice(0, 3).join(', ')}`,
        config: TIER_CONFIG.basic
      }
    }

    // Default: production (safe middle ground for agencies)
    return {
      tier: 'production',
      reason: 'Defaulting to production tier — no strong basic signals, agency-safe default',
      config: TIER_CONFIG.production
    }
  }

  /**
   * Generate a prompt section to inject into agent system prompts.
   * This tells the agent EXACTLY what to build for the given tier.
   */
  static getPromptSection(tierResult) {
    const { tier, reason, config } = tierResult

    const rulesText = config.rules.map(r => `- ${r}`).join('\n')
    const modulesText = config.modules.join(', ')

    return `
## ARCHITECTURE TIER: ${config.label}
**Why:** ${reason}
**Scale:** ${config.maxUsers}
**Required Modules:** ${modulesText}

### STACK FOR THIS TIER
- Database: ${config.stack.database}
- Cache: ${config.stack.cache}
- Queue: ${config.stack.queue}
- Auth: ${config.stack.auth}
- Deployment: ${config.stack.deployment}
- Monitoring: ${config.stack.monitoring}

### NON-NEGOTIABLE RULES FOR THIS TIER
${rulesText}

Do NOT add complexity beyond what the tier requires.
Do NOT skip required modules for this tier.
`
  }

  /**
   * Get a compact one-line tier summary for memory storage.
   */
  static getSummary(tierResult) {
    return `TIER:${tierResult.tier} | ${tierResult.reason}`
  }
}
