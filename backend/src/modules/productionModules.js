/**
 * Production Modules Reference
 *
 * Concrete implementation patterns for production-grade modules.
 * These get injected into agent prompts based on the architecture tier.
 *
 * Each module provides:
 *   - packages: exact npm packages + versions
 *   - description: what it does and why it's needed
 *   - pattern: production implementation pattern for agents to follow
 *
 * Agents use these as authoritative references — they MUST implement
 * these patterns exactly, not invent their own.
 */

export const PRODUCTION_MODULES = {

  // ── Structured Logging ──────────────────────────────────────────────────────
  logging: {
    packages: {
      'pino': '^9.4.0',
      'pino-http': '^10.3.0',
      'pino-pretty': '^13.0.0'
    },
    description: 'Structured JSON logging with request tracing. Every log line has level, timestamp, requestId, userId.',
    pattern: `
// src/utils/logger.js
import pino from 'pino'

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  base: { service: process.env.SERVICE_NAME || 'api' },
  timestamp: pino.stdTimeFunctions.isoTime,
  ...(process.env.NODE_ENV !== 'production' && {
    transport: { target: 'pino-pretty', options: { colorize: true } }
  })
})

export default logger

// src/middleware/requestLogger.js
import pinoHttp from 'pino-http'
import { randomUUID } from 'crypto'
import logger from '../utils/logger.js'

export const requestLogger = pinoHttp({
  logger,
  genReqId: () => randomUUID(),
  customLogLevel: (req, res, err) => {
    if (err || res.statusCode >= 500) return 'error'
    if (res.statusCode >= 400) return 'warn'
    return 'info'
  },
  serializers: {
    req: (req) => ({ method: req.method, url: req.url, id: req.id }),
    res: (res) => ({ statusCode: res.statusCode })
  }
})

// Usage in server.js
app.use(requestLogger)
// In routes: req.log.info({ userId }, 'User action')
`
  },

  // ── Input Validation ────────────────────────────────────────────────────────
  validation: {
    packages: { 'zod': '^3.23.8' },
    description: 'Zod validation middleware on every route. Never access req.body without validation.',
    pattern: `
// src/middleware/validate.js
import { ZodError } from 'zod'

export function validate(schema) {
  return (req, res, next) => {
    try {
      req.validated = schema.parse({
        body: req.body,
        query: req.query,
        params: req.params
      })
      next()
    } catch (err) {
      if (err instanceof ZodError) {
        return res.status(400).json({
          error: 'Validation failed',
          details: err.errors.map(e => ({ field: e.path.join('.'), message: e.message }))
        })
      }
      next(err)
    }
  }
}

// Usage:
import { z } from 'zod'
const CreateUserSchema = z.object({
  body: z.object({
    email: z.string().email(),
    name: z.string().min(1).max(100),
    password: z.string().min(8)
  })
})

router.post('/users', validate(CreateUserSchema), async (req, res) => {
  const { email, name, password } = req.validated.body
  // ...
})
`
  },

  // ── Centralized Error Handling ──────────────────────────────────────────────
  errorHandling: {
    packages: {},
    description: 'Centralized error handler. Clients never see stack traces. Errors are logged with context.',
    pattern: `
// src/middleware/errorHandler.js
import logger from '../utils/logger.js'

export class AppError extends Error {
  constructor(message, statusCode = 500, code = 'INTERNAL_ERROR') {
    super(message)
    this.statusCode = statusCode
    this.code = code
    this.isOperational = true
  }
}

export function errorHandler(err, req, res, next) {
  const statusCode = err.statusCode || 500
  const isOperational = err.isOperational === true

  // Log with full context
  const logFn = statusCode >= 500 ? 'error' : 'warn'
  ;(req.log || logger)[logFn]({
    err,
    requestId: req.id,
    userId: req.user?.id,
    path: req.path,
    method: req.method
  }, err.message)

  // Never expose internals to clients
  res.status(statusCode).json({
    error: isOperational ? err.message : 'Internal server error',
    code: err.code || 'INTERNAL_ERROR',
    requestId: req.id  // helps support track logs
  })
}

// Usage:
// throw new AppError('User not found', 404, 'USER_NOT_FOUND')
// next(new AppError('Unauthorized', 401, 'UNAUTHORIZED'))
`
  },

  // ── Health Checks ───────────────────────────────────────────────────────────
  healthCheck: {
    packages: {},
    description: 'Health check endpoints for load balancers, k8s, and monitoring. Always include.',
    pattern: `
// src/routes/health.js
import express from 'express'
import { prisma } from '../db/client.js'
import { redis } from '../cache/client.js'  // if Redis is used

const router = express.Router()

// Basic liveness check — used by load balancer
router.get('/', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() })
})

// Deep readiness check — verifies DB + cache connectivity
router.get('/ready', async (req, res) => {
  const checks = { database: false, cache: false }
  const errors = []

  try {
    await prisma.$queryRaw\`SELECT 1\`
    checks.database = true
  } catch (e) {
    errors.push(\`DB: \${e.message}\`)
  }

  // Only check Redis if it's part of the stack
  if (typeof redis !== 'undefined') {
    try {
      await redis.ping()
      checks.cache = true
    } catch (e) {
      errors.push(\`Cache: \${e.message}\`)
    }
  } else {
    checks.cache = true  // Not required for this tier
  }

  const ready = Object.values(checks).every(Boolean)
  res.status(ready ? 200 : 503).json({
    status: ready ? 'ready' : 'degraded',
    checks,
    errors: errors.length > 0 ? errors : undefined,
    uptime: process.uptime()
  })
})

export default router

// In server.js:
// app.use('/health', healthRouter)
`
  },

  // ── Rate Limiting ────────────────────────────────────────────────────────────
  rateLimit: {
    packages: {
      'express-rate-limit': '^7.4.0',
      'rate-limit-redis': '^4.2.0'
    },
    description: 'Rate limiting on ALL routes. Redis-backed for production (distributed), memory for basic.',
    pattern: `
// src/middleware/rateLimiter.js
import rateLimit from 'express-rate-limit'
import { RedisStore } from 'rate-limit-redis'
import { redis } from '../cache/client.js'  // for production tier

// Global rate limiter — all routes
export const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,  // 15 minutes
  max: 500,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests', code: 'RATE_LIMITED' },
  // Use Redis store for production (shared across instances)
  store: new RedisStore({ sendCommand: (...args) => redis.call(...args) })
})

// Strict limiter for auth routes
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { error: 'Too many auth attempts', code: 'AUTH_RATE_LIMITED' },
  store: new RedisStore({ sendCommand: (...args) => redis.call(...args) })
})

// API key limiter (per key, not per IP)
export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 100,
  keyGenerator: (req) => req.headers['x-api-key'] || req.ip,
  store: new RedisStore({ sendCommand: (...args) => redis.call(...args) })
})

// Usage in server.js:
// app.use(globalLimiter)
// app.use('/api/auth', authLimiter)
`
  },

  // ── Redis Cache ──────────────────────────────────────────────────────────────
  cache: {
    packages: {
      'ioredis': '^5.4.1'
    },
    description: 'Redis-backed caching for sessions, expensive queries, and computed data.',
    pattern: `
// src/cache/client.js
import Redis from 'ioredis'
import logger from '../utils/logger.js'

export const redis = new Redis({
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT) || 6379,
  password: process.env.REDIS_PASSWORD,
  tls: process.env.REDIS_TLS === 'true' ? {} : undefined,
  maxRetriesPerRequest: 3,
  enableReadyCheck: true,
  lazyConnect: false,
})

redis.on('error', (err) => logger.error({ err }, 'Redis error'))
redis.on('connect', () => logger.info('Redis connected'))

export default redis

// src/cache/helpers.js
export async function cacheGet(key) {
  const val = await redis.get(key)
  return val ? JSON.parse(val) : null
}

export async function cacheSet(key, value, ttlSeconds = 300) {
  await redis.setex(key, ttlSeconds, JSON.stringify(value))
}

export async function cacheDelete(key) {
  await redis.del(key)
}

// Cache middleware factory
export function withCache(keyFn, ttl = 300) {
  return async (req, res, next) => {
    const key = keyFn(req)
    const cached = await cacheGet(key)
    if (cached) {
      res.setHeader('X-Cache', 'HIT')
      return res.json(cached)
    }
    res.setHeader('X-Cache', 'MISS')
    const originalJson = res.json.bind(res)
    res.json = async (data) => {
      await cacheSet(key, data, ttl)
      return originalJson(data)
    }
    next()
  }
}

// Usage:
// router.get('/products', withCache(req => \`products:\${req.query.page}\`, 60), handler)
`
  },

  // ── Background Queue ─────────────────────────────────────────────────────────
  queue: {
    packages: {
      'bullmq': '^5.13.0',
      'ioredis': '^5.4.1'
    },
    description: 'BullMQ job queue for all async operations: emails, webhooks, exports, slow tasks.',
    pattern: `
// src/queue/client.js
import Redis from 'ioredis'

export const queueRedis = new Redis({
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT) || 6379,
  password: process.env.REDIS_PASSWORD,
  maxRetriesPerRequest: null,  // Required by BullMQ
  enableReadyCheck: false
})

// src/queue/queues.js
import { Queue } from 'bullmq'
import { queueRedis } from './client.js'

export const emailQueue = new Queue('email', {
  connection: queueRedis,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 2000 },
    removeOnComplete: { count: 100 },
    removeOnFail: { count: 50 }
  }
})

export const webhookQueue = new Queue('webhook', {
  connection: queueRedis,
  defaultJobOptions: {
    attempts: 5,
    backoff: { type: 'exponential', delay: 1000 },
  }
})

// src/workers/emailWorker.js
import { Worker } from 'bullmq'
import { queueRedis } from '../queue/client.js'
import logger from '../utils/logger.js'

export const emailWorker = new Worker('email', async (job) => {
  logger.info({ jobId: job.id, type: job.name }, 'Processing email job')
  const { to, subject, html } = job.data

  // Send email via SendGrid/Resend
  // await sendEmail({ to, subject, html })

  logger.info({ jobId: job.id }, 'Email job completed')
}, {
  connection: queueRedis,
  concurrency: 5
})

emailWorker.on('failed', (job, err) => {
  logger.error({ jobId: job?.id, err }, 'Email job failed')
})

// Usage in routes:
// await emailQueue.add('welcome', { to: user.email, subject: 'Welcome!', html })
`
  },

  // ── Retry Logic ──────────────────────────────────────────────────────────────
  retry: {
    packages: { 'p-retry': '^6.2.0' },
    description: 'Exponential backoff retry for all external API calls. Never let a flaky API crash a request.',
    pattern: `
// src/utils/retry.js
import pRetry from 'p-retry'
import logger from './logger.js'

export async function withRetry(fn, options = {}) {
  return pRetry(fn, {
    retries: options.retries ?? 3,
    minTimeout: options.minTimeout ?? 1000,
    maxTimeout: options.maxTimeout ?? 10000,
    factor: 2,  // Exponential backoff
    onFailedAttempt: (err) => {
      logger.warn({
        attempt: err.attemptNumber,
        retriesLeft: err.retriesLeft,
        message: err.message,
        service: options.service || 'unknown'
      }, 'Retrying failed request')
    }
  })
}

// Usage:
// const user = await withRetry(
//   () => stripe.customers.retrieve(customerId),
//   { retries: 3, service: 'stripe' }
// )
`
  },

  // ── Graceful Shutdown ────────────────────────────────────────────────────────
  gracefulShutdown: {
    packages: {},
    description: 'Drain connections before exit. Required for zero-downtime deployments.',
    pattern: `
// Add to src/server.js after server.listen()
async function shutdown(signal) {
  logger.info({ signal }, 'Received shutdown signal')

  // Stop accepting new connections
  server.close(async () => {
    try {
      // Close DB connections
      await prisma.$disconnect()

      // Close Redis
      redis.disconnect()

      // Drain queues (if using BullMQ)
      // await emailWorker.close()

      logger.info('Graceful shutdown complete')
      process.exit(0)
    } catch (err) {
      logger.error({ err }, 'Error during shutdown')
      process.exit(1)
    }
  })

  // Force exit after 30s
  setTimeout(() => {
    logger.error('Forced shutdown after timeout')
    process.exit(1)
  }, 30_000)
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
`
  },

  // ── Database Indexing Rules ──────────────────────────────────────────────────
  dbIndexing: {
    packages: {},
    description: 'Prisma index conventions. Every FK, status, and timestamp field must be indexed.',
    pattern: `
// Prisma schema indexing patterns:
model User {
  id        String   @id @default(cuid())
  email     String   @unique           // @@index not needed — @unique creates index
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  status    UserStatus @default(ACTIVE)

  posts     Post[]
  sessions  Session[]

  @@index([createdAt])               // Paginate by time
  @@index([status])                  // Filter by status
  @@index([status, createdAt])       // Compound: filter + sort
}

model Post {
  id        String   @id @default(cuid())
  userId    String
  status    PostStatus @default(DRAFT)
  createdAt DateTime @default(now())
  slug      String   @unique

  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])                  // Always index FK fields
  @@index([userId, status])          // User's posts by status
  @@index([status, createdAt])       // Public posts sorted by date
  @@index([slug])                    // Lookup by slug (unique covers this)
}

model Session {
  id        String   @id @default(cuid())
  userId    String
  token     String   @unique
  expiresAt DateTime
  createdAt DateTime @default(now())

  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])                  // Find user sessions
  @@index([expiresAt])               // Cleanup expired sessions
  @@index([token])                   // Token lookup (unique covers this)
}

// RULES:
// 1. ALWAYS index FK fields (userId, orderId, etc.)
// 2. ALWAYS index createdAt on large tables
// 3. ALWAYS index status/type fields used in WHERE clauses
// 4. CREATE compound indexes for common filter+sort combinations
// 5. Use @@unique for natural unique keys (email, slug, apiKey)
`
  },

  // ── API Versioning ───────────────────────────────────────────────────────────
  apiVersioning: {
    packages: {},
    description: 'Version all APIs from day one. Removes breaking change risk.',
    pattern: `
// src/routes/index.js — always prefix with /api/v1/
import express from 'express'
import usersRouter from './v1/users.js'
import authRouter from './v1/auth.js'

const router = express.Router()

router.use('/v1/users', usersRouter)
router.use('/v1/auth', authRouter)

// Future: router.use('/v2/users', usersV2Router)

export default router

// In server.js:
// app.use('/api', apiRouter)
`
  },

  // ── Correlation ID Tracing ───────────────────────────────────────────────────
  correlationId: {
    packages: {},
    description: 'Attach correlation IDs to all requests for distributed tracing through logs.',
    pattern: `
// src/middleware/correlationId.js
import { randomUUID } from 'crypto'

export function correlationId(req, res, next) {
  const id = req.headers['x-correlation-id'] || randomUUID()
  req.correlationId = id
  res.setHeader('X-Correlation-Id', id)
  next()
}

// In server.js:
// app.use(correlationId)
`
  },

  // ── Monitoring (Sentry) ──────────────────────────────────────────────────────
  monitoring: {
    packages: {
      '@sentry/node': '^8.33.0'
    },
    description: 'Sentry error tracking. Captures unhandled exceptions with user context.',
    pattern: `
// src/utils/sentry.js
import * as Sentry from '@sentry/node'

export function initSentry() {
  if (!process.env.SENTRY_DSN) return

  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV || 'development',
    tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.1 : 1.0,
    beforeSend: (event) => {
      // Strip sensitive data
      if (event.request?.data?.password) {
        delete event.request.data.password
      }
      return event
    }
  })
}

// In errorHandler.js:
// Sentry.captureException(err)
`
  }
}

/**
 * Get a combined prompt section for a set of modules.
 * Agents get this injected into their system prompt.
 */
export function getModulesPrompt(moduleNames) {
  const modules = moduleNames
    .filter(name => PRODUCTION_MODULES[name])
    .map(name => {
      const mod = PRODUCTION_MODULES[name]
      return `### ${name.toUpperCase()}
Packages: ${Object.entries(mod.packages || {}).map(([k, v]) => `${k}: "${v}"`).join(', ') || 'none'}
Purpose: ${mod.description}

Implementation pattern:
\`\`\`js${mod.pattern}\`\`\`
`
    })

  return `## REQUIRED PRODUCTION MODULES
You MUST implement ALL of the following modules. No exceptions. No TODOs.

${modules.join('\n---\n')}`
}

/**
 * Get package.json dependencies for a set of modules.
 */
export function getModulePackages(moduleNames) {
  const packages = {}
  for (const name of moduleNames) {
    const mod = PRODUCTION_MODULES[name]
    if (mod?.packages) {
      Object.assign(packages, mod.packages)
    }
  }
  return packages
}
