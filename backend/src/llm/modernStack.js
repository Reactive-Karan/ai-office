/**
 * Modern Tech Stack Reference — injected into coding agents' system prompts.
 *
 * This ensures LLMs (especially local models like Mistral) produce code
 * with real, current packages and patterns instead of hallucinated or
 * deprecated ones.
 *
 * Updated: 2025-Q4
 */

export const MODERN_PACKAGES = {
  // ── Node.js Backend ────────────────────────────────────────
  backend: {
    framework: { name: 'express', version: '^4.21.0', note: 'Still the standard. Fastify (^5.0.0) is the modern alternative.' },
    validation: { name: 'zod', version: '^3.23.8', note: 'Preferred over joi/yup. TypeScript-first schema validation.' },
    orm: [
      { name: 'prisma', version: '^5.20.0', client: '@prisma/client ^5.20.0', note: 'Best for SQL. Use with PostgreSQL.' },
      { name: 'drizzle-orm', version: '^0.33.0', note: 'Lightweight SQL ORM alternative to Prisma.' },
      { name: 'mongoose', version: '^8.7.0', note: 'Only for MongoDB projects.' }
    ],
    auth: [
      { name: 'jsonwebtoken', version: '^9.0.2' },
      { name: 'bcryptjs', version: '^2.4.3' },
      { name: 'passport', version: '^0.7.0', note: 'For OAuth flows.' },
      { name: '@auth/core', version: '^0.35.0', note: 'Auth.js — modern auth framework.' }
    ],
    http: { name: 'cors', version: '^2.8.5' },
    env: { name: 'dotenv', version: '^16.4.5' },
    websocket: { name: 'socket.io', version: '^4.8.0' },
    testing: [
      { name: 'vitest', version: '^2.1.0', note: 'Preferred over Jest for modern projects.' },
      { name: 'supertest', version: '^7.0.0', note: 'For API endpoint testing.' }
    ],
    logging: { name: 'pino', version: '^9.4.0', note: 'Fast structured logging. Alternative: winston ^3.14.0' },
    uuid: { name: 'uuid', version: '^10.0.0' },
    fileUpload: { name: 'multer', version: '^1.4.5-lts.1' },
    rateLimiting: { name: 'express-rate-limit', version: '^7.4.0' },
    scheduler: { name: 'node-cron', version: '^3.0.3' },
  },

  // ── Frontend ───────────────────────────────────────────────
  frontend: {
    framework: { name: 'react', version: '^18.3.1', dom: 'react-dom ^18.3.1' },
    buildTool: { name: 'vite', version: '^5.4.0', plugin: '@vitejs/plugin-react ^4.3.2' },
    stateManagement: [
      { name: 'zustand', version: '^4.5.5', note: 'Lightweight. Preferred for most cases.' },
      { name: '@tanstack/react-query', version: '^5.59.0', note: 'For server state/data fetching.' }
    ],
    routing: { name: 'react-router-dom', version: '^6.27.0' },
    styling: [
      { name: 'tailwindcss', version: '^3.4.13', note: 'With @tailwindcss/forms, @tailwindcss/typography' },
      { name: '@emotion/react', version: '^11.13.3', note: 'CSS-in-JS alternative.' }
    ],
    forms: { name: 'react-hook-form', version: '^7.53.0', note: 'With @hookform/resolvers for zod integration.' },
    http: { name: 'axios', version: '^1.7.7', note: 'Or use native fetch — both are fine.' },
    icons: { name: 'lucide-react', version: '^0.447.0' },
    ui: [
      { name: '@radix-ui/react-dialog', version: '^1.1.2', note: 'Headless UI primitives.' },
      { name: 'shadcn/ui', note: 'Copy-paste components built on Radix. Not an npm package — use CLI.' }
    ],
    testing: { name: 'vitest', version: '^2.1.0', note: 'With @testing-library/react ^16.0.1' },
    charts: { name: 'recharts', version: '^2.12.7' },
  },

  // ── Database ───────────────────────────────────────────────
  database: {
    sql: { name: 'PostgreSQL', note: 'Primary choice for most projects. Use with Prisma or Drizzle.' },
    nosql: { name: 'MongoDB', note: 'Use only when document model is genuinely needed.' },
    cache: { name: 'Redis (ioredis ^5.4.1)', note: 'For caching, sessions, rate limiting.' },
    sqlite: { name: 'better-sqlite3', version: '^11.3.0', note: 'For embedded/serverless.' }
  },

  // ── DevOps / Deployment ────────────────────────────────────
  devops: {
    containerization: 'Docker with multi-stage builds. Node 20-alpine base image.',
    ci: 'GitHub Actions with actions/setup-node@v4',
    hosting: [
      'Vercel — best for frontend + serverless',
      'Railway — best for full-stack with database',
      'Render — good free tier alternative',
      'Fly.io — good for containers'
    ],
    monitoring: 'Sentry (@sentry/node ^8.33.0) for error tracking'
  },

  // ── DEPRECATED / DO NOT USE ────────────────────────────────
  deprecated: [
    'body-parser — built into express since 4.16. Use express.json() instead.',
    'request — use native fetch or axios instead.',
    'moment — use date-fns (^4.1.0) or dayjs (^1.11.13) instead.',
    'lodash — use native JS methods. Only import specific functions if truly needed.',
    'create-react-app — dead project. Use Vite instead.',
    'enzyme — use @testing-library/react instead.',
    'node-sass — use sass (dart-sass) ^1.79.0 instead.',
    'mongoose-unique-validator — DOES NOT EXIST. Use mongoose built-in unique:true.',
    'express-validator — use zod instead for modern validation.',
    'sequelize — use prisma or drizzle-orm instead.',
    'morgan — use pino-http instead for structured logging.',
    'nodemon — use --watch flag (Node 18+) or tsx --watch for TypeScript.',
  ]
}

/**
 * Generate a condensed tech reference string for injection into agent system prompts.
 */
export function getBackendStackPrompt() {
  return `MANDATORY PACKAGE VERSIONS (use ONLY these — never invent packages):
- express: ^4.21.0  |  cors: ^2.8.5  |  dotenv: ^16.4.5
- zod: ^3.23.8 (validation — NOT joi, NOT express-validator)
- prisma: ^5.20.0 + @prisma/client: ^5.20.0 (SQL ORM)
- mongoose: ^8.7.0 (MongoDB only)
- jsonwebtoken: ^9.0.2  |  bcryptjs: ^2.4.3
- socket.io: ^4.8.0  |  uuid: ^10.0.0  |  pino: ^9.4.0
- vitest: ^2.1.0  |  supertest: ^7.0.0

DO NOT USE (deprecated/fake):
- body-parser (use express.json()), request (use fetch/axios), moment (use date-fns),
- create-react-app, mongoose-unique-validator, sequelize, nodemon (use node --watch)

PATTERNS:
- Use ES modules (import/export), NOT CommonJS (require)
- Use express.json() middleware, NOT body-parser
- Use async/await, NOT callbacks
- Use zod schemas for request validation
- Use structured error handling with try/catch
- Always include a proper package.json with scripts: { start, dev, test }
- Use Node.js 20+ features (native fetch, --watch flag, structuredClone)`
}

export function getFrontendStackPrompt() {
  return `MANDATORY PACKAGE VERSIONS (use ONLY these):
- react: ^18.3.1  |  react-dom: ^18.3.1
- vite: ^5.4.0  |  @vitejs/plugin-react: ^4.3.2
- react-router-dom: ^6.27.0
- zustand: ^4.5.5 (state management)
- @tanstack/react-query: ^5.59.0 (server state)
- axios: ^1.7.7 (or native fetch)
- tailwindcss: ^3.4.13  |  lucide-react: ^0.447.0
- react-hook-form: ^7.53.0 + @hookform/resolvers
- vitest: ^2.1.0  |  @testing-library/react: ^16.0.1

DO NOT USE: create-react-app, enzyme, moment, lodash (use native JS)

PATTERNS:
- Use functional components with hooks (never class components)
- Use React.lazy() for code splitting
- Use Vite for build tooling (vite.config.js, NOT webpack)
- CSS: Tailwind CSS utility classes preferred, CSS modules acceptable
- State: Zustand for client state, React Query for server state
- Forms: react-hook-form + zod resolver`
}

export function getDevOpsStackPrompt() {
  return `DEPLOYMENT STACK (current best practices):
- Docker: Multi-stage builds with node:20-alpine base
- CI/CD: GitHub Actions with actions/setup-node@v4, actions/checkout@v4
- Hosting: Vercel (frontend), Railway/Render (fullstack), Fly.io (containers)
- Monitoring: Sentry (@sentry/node ^8.33.0)
- Secrets: Never commit .env files. Use platform secret management.

Dockerfile patterns:
- FROM node:20-alpine AS builder → npm ci → npm run build
- FROM node:20-alpine AS runner → COPY --from=builder
- EXPOSE port → CMD ["node", "dist/server.js"]
- Always include .dockerignore (node_modules, .git, .env)

GitHub Actions:
- Use actions/setup-node@v4 with node-version: 20
- Cache node_modules with actions/cache@v4
- Run: npm ci → npm test → npm run build → deploy`
}

/**
 * Get a tier-specific stack prompt that restricts and guides
 * the agent to the right complexity level.
 *
 * @param {'basic'|'production'|'scale'} tier
 */
export function getTierStackPrompt(tier) {
  const base = {
    basic: `
TIER: BASIC — Keep it simple. No distributed systems.
REQUIRED:
- Express + Zod validation + Pino logging
- PostgreSQL with Prisma (or SQLite for truly small)
- JWT auth + bcrypt
- express-rate-limit (memory store, public routes only)
- Centralized error handler
- GET /health endpoint
- DB: index FK fields and createdAt
AVOID:
- Redis (unless session storage is explicitly required)
- BullMQ / job queues
- Microservices
- Over-engineered abstractions`,

    production: `
TIER: PRODUCTION — SaaS-grade. Real users. No shortcuts.
REQUIRED (all of these — no exceptions):
- Express + Zod validation on EVERY route
- PostgreSQL + Prisma with proper DB indexes
- Redis (ioredis) for caching + rate limit state
- BullMQ for any async operation >2s (emails, webhooks)
- express-rate-limit with Redis store on ALL routes
- Pino + pino-http structured request logging
- Centralized error handler (never expose stack traces)
- GET /health + GET /health/ready
- p-retry on all external API calls
- Graceful shutdown (drain connections on SIGTERM)
- Sentry for error tracking
- API versioning: /api/v1/
- .env.example with ALL required environment variables
AVOID:
- Microservices (premature for this scale)
- Custom queue implementations (use BullMQ)
- Synchronous operations for slow tasks`,

    scale: `
TIER: SCALE — Platform-grade. HA required. Zero-downtime.
REQUIRED (all of these — platform-grade):
- Everything in PRODUCTION tier, PLUS:
- Redis Cluster (not single-node Redis)
- BullMQ with separate worker processes
- Dead letter queues for failed jobs
- Circuit breaker pattern (opossum) for external calls
- Correlation ID tracing across all requests
- DB read replicas for analytics/reporting
- Connection pooling: PgBouncer or Prisma pool config
- Idempotency keys on payment and mutation endpoints
- Horizontal scaling: fully stateless API
- Event-driven updates via webhooks
- Load shedding and graceful degradation
PACKAGES:
- opossum: ^8.1.4 (circuit breaker)
- @opentelemetry/sdk-node: latest (distributed tracing)`
  }

  return base[tier] || base.production
}

/**
 * Get the production package additions for a given tier.
 */
export function getTierPackages(tier) {
  const base = {
    'express': '^4.21.0',
    'zod': '^3.23.8',
    'pino': '^9.4.0',
    'pino-http': '^10.3.0',
    'express-rate-limit': '^7.4.0',
    'dotenv': '^16.4.5',
    'cors': '^2.8.5',
    'uuid': '^10.0.0'
  }

  const production = {
    ...base,
    'ioredis': '^5.4.1',
    'bullmq': '^5.13.0',
    'rate-limit-redis': '^4.2.0',
    'p-retry': '^6.2.0',
    '@sentry/node': '^8.33.0',
    'pino-pretty': '^13.0.0'
  }

  const scale = {
    ...production,
    'opossum': '^8.1.4',
    '@opentelemetry/sdk-node': '^0.54.0',
    '@opentelemetry/auto-instrumentations-node': '^0.50.0'
  }

  return { basic: base, production, scale }[tier] || production
}
