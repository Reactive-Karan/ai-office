/**
 * BackendStructureTemplate — Production-ready modular Express backend.
 *
 * Generates a complete backend skeleton with:
 *   - Modular architecture: routes → controllers → services → models
 *   - Winston structured logging (file + console transport)
 *   - Zod request validation middleware
 *   - Global error handler (classify, log, respond)
 *   - Environment config management (dotenv + validation)
 *   - Security headers (helmet), CORS, rate limiting
 *   - Health check endpoint
 *   - Prisma ORM integration
 *   - Jest + Supertest testing scaffold
 *
 * ── FILE STRUCTURE ────────────────────────────────────────────────────────────
 *
 *   src/
 *     app.js                — Express app factory (no listen)
 *     server.js             — Entry point (app + listen + graceful shutdown)
 *     config/
 *       env.js              — Validated environment config (Zod)
 *       database.js         — Prisma client singleton
 *       logger.js           — Winston logger instance
 *     middleware/
 *       validate.js         — Zod request validation middleware factory
 *       errorHandler.js     — Global error handler middleware
 *       rateLimiter.js      — express-rate-limit presets
 *       requestLogger.js    — HTTP request/response logging
 *     utils/
 *       AppError.js         — Typed application error class
 *       asyncHandler.js     — Async route wrapper (eliminates try/catch)
 *       pagination.js       — Cursor + offset pagination helpers
 *       response.js         — Consistent JSON response helpers
 *     routes/
 *       index.js            — Route aggregator
 *       health.routes.js    — Health check
 *     prisma/
 *       schema.prisma       — Base schema (extend per project)
 *
 * ── CONVENTIONS ──────────────────────────────────────────────────────────────
 *
 *   controller: thin — validate input, call service, call res.success()
 *   service:    pure business logic, throws AppError on failure
 *   model:      Prisma queries only, no business logic
 */

// ── Template files ────────────────────────────────────────────────────────────

export const BACKEND_FILES = {

  // ── Entry points ─────────────────────────────────────────────────────────────

  'src/server.js': `
import { createApp } from './app.js'
import { env }       from './config/env.js'
import { logger }    from './config/logger.js'
import { prisma }    from './config/database.js'

async function start() {
  const app = createApp()

  // Verify DB connectivity before accepting traffic
  await prisma.$connect()
  logger.info('Database connected')

  const server = app.listen(env.PORT, () => {
    logger.info(\`Server running on port \${env.PORT} [\${env.NODE_ENV}]\`)
  })

  // ── Graceful shutdown ───────────────────────────────────────────────────────
  const shutdown = async (signal) => {
    logger.info(\`\${signal} received — shutting down gracefully\`)
    server.close(async () => {
      await prisma.$disconnect()
      logger.info('Shutdown complete')
      process.exit(0)
    })
    // Force kill after 10s
    setTimeout(() => process.exit(1), 10_000)
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'))
  process.on('SIGINT',  () => shutdown('SIGINT'))

  process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled rejection', { reason })
  })

  process.on('uncaughtException', (err) => {
    logger.error('Uncaught exception', { err })
    process.exit(1)
  })

  return server
}

start().catch(err => {
  console.error('Failed to start server:', err)
  process.exit(1)
})
`.trim(),

  'src/app.js': `
import express    from 'express'
import helmet     from 'helmet'
import cors       from 'cors'
import compression from 'compression'
import { env }          from './config/env.js'
import { router }       from './routes/index.js'
import { errorHandler } from './middleware/errorHandler.js'
import { requestLogger } from './middleware/requestLogger.js'
import { globalLimiter } from './middleware/rateLimiter.js'

export function createApp() {
  const app = express()

  // ── Security ────────────────────────────────────────────────────────────────
  app.use(helmet())
  app.use(cors({
    origin:      env.CORS_ORIGIN,
    credentials: true,
    methods:     ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  }))

  // ── Body parsing ────────────────────────────────────────────────────────────
  // IMPORTANT: Stripe webhooks need raw body — applied per-route before JSON middleware
  app.use(express.json({ limit: '1mb' }))
  app.use(express.urlencoded({ extended: true, limit: '1mb' }))
  app.use(compression())

  // ── Middleware ──────────────────────────────────────────────────────────────
  app.use(requestLogger)
  app.use(globalLimiter)

  // ── Routes ──────────────────────────────────────────────────────────────────
  app.use('/api', router)

  // ── Error handler (must be last) ────────────────────────────────────────────
  app.use(errorHandler)

  return app
}
`.trim(),

  // ── Config ───────────────────────────────────────────────────────────────────

  'src/config/env.js': `
import { z } from 'zod'
import 'dotenv/config'

const EnvSchema = z.object({
  NODE_ENV:             z.enum(['development', 'test', 'production']).default('development'),
  PORT:                 z.coerce.number().default(3001),

  // Database
  DATABASE_URL:         z.string().min(1, 'DATABASE_URL is required'),

  // Auth
  JWT_SECRET:           z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET:   z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  JWT_ACCESS_EXPIRES:   z.string().default('15m'),
  JWT_REFRESH_EXPIRES:  z.string().default('7d'),

  // CORS
  CORS_ORIGIN:          z.string().default('http://localhost:5173'),

  // Stripe (optional — only if billing is included)
  STRIPE_SECRET_KEY:         z.string().optional(),
  STRIPE_WEBHOOK_SECRET:     z.string().optional(),
  STRIPE_PUBLISHABLE_KEY:    z.string().optional(),

  // Email (optional)
  SMTP_HOST:   z.string().optional(),
  SMTP_PORT:   z.coerce.number().default(587),
  SMTP_USER:   z.string().optional(),
  SMTP_PASS:   z.string().optional(),
  FROM_EMAIL:  z.string().email().optional().default('noreply@example.com'),
})

const parsed = EnvSchema.safeParse(process.env)

if (!parsed.success) {
  console.error('❌  Invalid environment variables:')
  for (const issue of parsed.error.issues) {
    console.error(\`   \${issue.path.join('.')}: \${issue.message}\`)
  }
  process.exit(1)
}

export const env = parsed.data
export const isProd = env.NODE_ENV === 'production'
export const isDev  = env.NODE_ENV === 'development'
export const isTest = env.NODE_ENV === 'test'
`.trim(),

  'src/config/database.js': `
import { PrismaClient } from '@prisma/client'
import { logger }       from './logger.js'

const globalForPrisma = globalThis

export const prisma = globalForPrisma.prisma ?? new PrismaClient({
  log: [
    { emit: 'event', level: 'query'  },
    { emit: 'event', level: 'error'  },
    { emit: 'event', level: 'warn'   },
  ],
})

// Log slow queries in development
prisma.$on('query', (e) => {
  if (e.duration > 500) {
    logger.warn('Slow query detected', { duration: e.duration, query: e.query })
  }
})

prisma.$on('error', (e) => {
  logger.error('Prisma error', { message: e.message, target: e.target })
})

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma
}
`.trim(),

  'src/config/logger.js': `
import winston from 'winston'
import path    from 'path'
import { env } from './env.js'

const { combine, timestamp, errors, json, colorize, printf } = winston.format

const consoleFormat = printf(({ level, message, timestamp, stack, ...meta }) => {
  const metaStr = Object.keys(meta).length ? \` \${JSON.stringify(meta)}\` : ''
  return \`\${timestamp} [\${level}]: \${stack || message}\${metaStr}\`
})

const transports = [
  new winston.transports.Console({
    format: combine(colorize(), timestamp({ format: 'HH:mm:ss' }), errors({ stack: true }), consoleFormat),
  }),
]

if (env.NODE_ENV === 'production') {
  transports.push(
    new winston.transports.File({
      filename: path.join('logs', 'error.log'),
      level:    'error',
      format:   combine(timestamp(), errors({ stack: true }), json()),
    }),
    new winston.transports.File({
      filename: path.join('logs', 'combined.log'),
      format:   combine(timestamp(), errors({ stack: true }), json()),
    })
  )
}

export const logger = winston.createLogger({
  level:       env.NODE_ENV === 'production' ? 'info' : 'debug',
  defaultMeta: { service: '{{PROJECT_SLUG}}-api' },
  transports,
})
`.trim(),

  // ── Middleware ────────────────────────────────────────────────────────────────

  'src/middleware/validate.js': `
import { ZodError } from 'zod'
import { AppError } from '../utils/AppError.js'

/**
 * Zod validation middleware factory.
 *
 * Usage:
 *   router.post('/users', validate(CreateUserSchema), createUser)
 *
 * @param {z.ZodSchema} schema  — Zod schema for req.body
 * @param {'body'|'query'|'params'} source  — where to validate
 */
export function validate(schema, source = 'body') {
  return (req, res, next) => {
    try {
      req[source] = schema.parse(req[source])
      next()
    } catch (err) {
      if (err instanceof ZodError) {
        const details = err.issues.map(i => ({
          field:   i.path.join('.'),
          message: i.message,
        }))
        return next(new AppError('Validation failed', 422, 'VALIDATION_ERROR', details))
      }
      next(err)
    }
  }
}
`.trim(),

  'src/middleware/errorHandler.js': `
import { AppError } from '../utils/AppError.js'
import { logger }   from '../config/logger.js'
import { isProd }   from '../config/env.js'

/**
 * Global error handler middleware.
 * Must be the LAST app.use() in app.js.
 */
export function errorHandler(err, req, res, next) {
  // Normalise to AppError
  const error = err instanceof AppError
    ? err
    : _normaliseUnknown(err)

  // Log unexpected errors at error level
  if (error.statusCode >= 500) {
    logger.error('Unhandled error', {
      message:  error.message,
      stack:    err.stack,
      method:   req.method,
      url:      req.url,
      userId:   req.user?.id,
    })
  } else {
    logger.warn('Client error', {
      code:   error.code,
      method: req.method,
      url:    req.url,
    })
  }

  const body = {
    success: false,
    error: {
      message: error.message,
      code:    error.code || 'INTERNAL_ERROR',
      ...(error.details ? { details: error.details } : {}),
      ...((!isProd && err.stack) ? { stack: err.stack } : {}),
    },
  }

  res.status(error.statusCode).json(body)
}

function _normaliseUnknown(err) {
  // Prisma errors
  if (err.code === 'P2002') {
    const field = err.meta?.target?.[0] || 'field'
    return new AppError(\`\${field} already exists\`, 409, 'CONFLICT')
  }
  if (err.code === 'P2025') {
    return new AppError('Record not found', 404, 'NOT_FOUND')
  }
  // JWT errors
  if (err.name === 'JsonWebTokenError')  return new AppError('Invalid token', 401, 'INVALID_TOKEN')
  if (err.name === 'TokenExpiredError')  return new AppError('Token expired', 401, 'TOKEN_EXPIRED')

  // Default 500
  return new AppError(
    isProd ? 'Internal server error' : err.message,
    500,
    'INTERNAL_ERROR'
  )
}
`.trim(),

  'src/middleware/rateLimiter.js': `
import rateLimit from 'express-rate-limit'

/** Applied globally — protects all routes */
export const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,   // 15 minutes
  max:      300,
  standardHeaders: true,
  legacyHeaders:   false,
  message: { success: false, error: { message: 'Too many requests', code: 'RATE_LIMITED' } },
})

/** Tighter limiter for auth endpoints */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max:      20,
  standardHeaders: true,
  legacyHeaders:   false,
  message: { success: false, error: { message: 'Too many auth attempts', code: 'RATE_LIMITED' } },
})

/** API key endpoints */
export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,   // 1 minute
  max:      60,
  keyGenerator: (req) => req.headers['x-api-key'] || req.ip,
  standardHeaders: true,
  legacyHeaders:   false,
  message: { success: false, error: { message: 'API rate limit exceeded', code: 'RATE_LIMITED' } },
})
`.trim(),

  'src/middleware/requestLogger.js': `
import { logger } from '../config/logger.js'

/** Log every HTTP request + response status + duration */
export function requestLogger(req, res, next) {
  const start = Date.now()

  // Skip health checks to reduce log noise
  if (req.path === '/api/health') return next()

  res.on('finish', () => {
    const duration = Date.now() - start
    const level    = res.statusCode >= 500 ? 'error'
                   : res.statusCode >= 400 ? 'warn'
                   : 'info'

    logger[level](\`\${req.method} \${req.path} → \${res.statusCode}\`, {
      method:   req.method,
      path:     req.path,
      status:   res.statusCode,
      duration: \`\${duration}ms\`,
      userId:   req.user?.id,
      ip:       req.ip,
    })
  })

  next()
}
`.trim(),

  // ── Utils ─────────────────────────────────────────────────────────────────────

  'src/utils/AppError.js': `
/**
 * Typed application error.
 * Throw this from services and controllers — errorHandler will catch it.
 *
 * Usage:
 *   throw new AppError('User not found', 404, 'NOT_FOUND')
 *   throw new AppError('Email taken',    409, 'CONFLICT')
 *   throw new AppError('Bad input',      422, 'VALIDATION_ERROR', details)
 */
export class AppError extends Error {
  /**
   * @param {string}  message     — human-readable message
   * @param {number}  statusCode  — HTTP status code
   * @param {string}  [code]      — machine-readable code (e.g. NOT_FOUND)
   * @param {*}       [details]   — optional structured details (e.g. validation issues)
   */
  constructor(message, statusCode = 500, code = 'INTERNAL_ERROR', details = null) {
    super(message)
    this.name       = 'AppError'
    this.statusCode = statusCode
    this.code       = code
    this.details    = details
    Error.captureStackTrace(this, this.constructor)
  }

  // ── Common factories ────────────────────────────────────────────────────────

  static notFound(resource = 'Resource') {
    return new AppError(\`\${resource} not found\`, 404, 'NOT_FOUND')
  }

  static unauthorized(message = 'Unauthorized') {
    return new AppError(message, 401, 'UNAUTHORIZED')
  }

  static forbidden(message = 'Forbidden') {
    return new AppError(message, 403, 'FORBIDDEN')
  }

  static conflict(message = 'Conflict') {
    return new AppError(message, 409, 'CONFLICT')
  }

  static badRequest(message = 'Bad request', details = null) {
    return new AppError(message, 400, 'BAD_REQUEST', details)
  }

  static tooManyRequests() {
    return new AppError('Too many requests', 429, 'RATE_LIMITED')
  }
}
`.trim(),

  'src/utils/asyncHandler.js': `
/**
 * Wrap async route handlers to avoid repetitive try/catch.
 *
 * Usage:
 *   router.get('/users', asyncHandler(async (req, res) => {
 *     const users = await UserService.list()
 *     res.success(users)
 *   }))
 *
 * @param {Function} fn  — async (req, res, next) => void
 */
export const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next)
`.trim(),

  'src/utils/response.js': `
/**
 * Attach success/paginated response helpers to res.
 *
 * Usage (after adding app.use(responseHelpers)):
 *   res.success(data)
 *   res.created(data)
 *   res.paginated(items, total, page, limit)
 *   res.noContent()
 */
export function responseHelpers(req, res, next) {
  /** Send a 200 success response */
  res.success = (data = null, message = 'OK') => {
    res.json({ success: true, message, data })
  }

  /** Send a 201 created response */
  res.created = (data = null, message = 'Created') => {
    res.status(201).json({ success: true, message, data })
  }

  /** Send a paginated list response */
  res.paginated = (items, total, page, limit) => {
    res.json({
      success: true,
      data: items,
      pagination: {
        total,
        page:       Number(page),
        limit:      Number(limit),
        totalPages: Math.ceil(total / limit),
        hasNext:    page * limit < total,
        hasPrev:    page > 1,
      },
    })
  }

  /** Send a 204 no-content response */
  res.noContent = () => res.status(204).end()

  next()
}
`.trim(),

  'src/utils/pagination.js': `
/**
 * Extract and validate pagination params from req.query.
 *
 * @param {object} query      — req.query
 * @param {number} maxLimit   — cap on page size
 * @returns {{ page, limit, skip }}
 */
export function getPaginationParams(query, maxLimit = 100) {
  const page  = Math.max(1, parseInt(query.page  || '1', 10))
  const limit = Math.min(maxLimit, Math.max(1, parseInt(query.limit || '20', 10)))
  const skip  = (page - 1) * limit
  return { page, limit, skip }
}

/**
 * Build a Prisma-compatible orderBy from req.query sort params.
 *
 * @param {object} query      — req.query
 * @param {string[]} allowed  — allowed field names
 * @param {string} defaultField
 * @param {string} defaultDir
 * @returns {object}          — Prisma orderBy object
 */
export function getOrderBy(query, allowed = [], defaultField = 'createdAt', defaultDir = 'desc') {
  const field = allowed.includes(query.sortBy) ? query.sortBy : defaultField
  const dir   = query.sortDir === 'asc' ? 'asc' : defaultDir
  return { [field]: dir }
}
`.trim(),

  // ── Routes ────────────────────────────────────────────────────────────────────

  'src/routes/index.js': `
import { Router }  from 'express'
import { healthRouter }  from './health.routes.js'
import { responseHelpers } from '../utils/response.js'

// ── Import your feature routers here ────────────────────────────────────────
// import { authRouter }    from './auth.routes.js'
// import { usersRouter }   from './users.routes.js'
// import { billingRouter } from './billing.routes.js'

export const router = Router()

// Attach response helpers to all routes
router.use(responseHelpers)

// ── Register routes ──────────────────────────────────────────────────────────
router.use('/health', healthRouter)
// router.use('/auth',    authRouter)
// router.use('/users',   usersRouter)
// router.use('/billing', billingRouter)

// ── 404 handler ──────────────────────────────────────────────────────────────
router.use((req, res) => {
  res.status(404).json({
    success: false,
    error: { message: \`Route \${req.method} \${req.path} not found\`, code: 'NOT_FOUND' },
  })
})
`.trim(),

  'src/routes/health.routes.js': `
import { Router } from 'express'
import { prisma } from '../config/database.js'
import { logger } from '../config/logger.js'

export const healthRouter = Router()

healthRouter.get('/', async (req, res) => {
  const start = Date.now()
  let dbStatus = 'ok'

  try {
    await prisma.$queryRaw\`SELECT 1\`
  } catch (err) {
    dbStatus = 'error'
    logger.error('Health check DB error', { err })
  }

  const status = dbStatus === 'ok' ? 200 : 503

  res.status(status).json({
    status:    dbStatus === 'ok' ? 'healthy' : 'degraded',
    timestamp: new Date().toISOString(),
    uptime:    Math.floor(process.uptime()),
    checks: {
      database: { status: dbStatus, latencyMs: Date.now() - start },
    },
  })
})
`.trim(),

  // ── Prisma schema ─────────────────────────────────────────────────────────────

  'prisma/schema.prisma': `
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

// ── Base models (extend per project) ──────────────────────────────────────────

model User {
  id           String    @id @default(cuid())
  email        String    @unique
  name         String?
  passwordHash String
  role         Role      @default(USER)
  status       UserStatus @default(ACTIVE)
  createdAt    DateTime  @default(now())
  updatedAt    DateTime  @updatedAt

  refreshTokens RefreshToken[]
  subscription  Subscription?

  @@index([email])
}

model RefreshToken {
  id        String   @id @default(cuid())
  token     String   @unique
  userId    String
  expiresAt DateTime
  createdAt DateTime @default(now())

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
  @@index([token])
}

model Subscription {
  id                   String          @id @default(cuid())
  userId               String          @unique
  stripeCustomerId     String          @unique
  stripeSubscriptionId String?         @unique
  plan                 Plan            @default(FREE)
  status               SubStatus       @default(ACTIVE)
  currentPeriodStart   DateTime?
  currentPeriodEnd     DateTime?
  cancelAtPeriodEnd    Boolean         @default(false)
  createdAt            DateTime        @default(now())
  updatedAt            DateTime        @updatedAt

  user         User          @relation(fields: [userId], references: [id], onDelete: Cascade)
  usageRecords UsageRecord[]

  @@index([userId])
  @@index([stripeCustomerId])
}

model UsageRecord {
  id             String   @id @default(cuid())
  subscriptionId String
  event          String
  quantity       Int      @default(1)
  metadata       Json?
  recordedAt     DateTime @default(now())

  subscription Subscription @relation(fields: [subscriptionId], references: [id], onDelete: Cascade)

  @@index([subscriptionId])
  @@index([recordedAt])
}

// ── Enums ─────────────────────────────────────────────────────────────────────

enum Role {
  ADMIN
  USER
  VIEWER
}

enum UserStatus {
  ACTIVE
  INACTIVE
  SUSPENDED
}

enum Plan {
  FREE
  PRO
  ENTERPRISE
}

enum SubStatus {
  ACTIVE
  PAST_DUE
  CANCELED
  TRIALING
  INCOMPLETE
}
`.trim(),

  // ── Package.json ─────────────────────────────────────────────────────────────

  'package.json': `
{
  "name": "{{PROJECT_SLUG}}-api",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev":      "node --watch src/server.js",
    "start":    "node src/server.js",
    "build":    "echo 'No build step for pure Node'",
    "lint":     "eslint src --ext .js",
    "test":     "jest --runInBand",
    "test:watch": "jest --watch",
    "db:push":  "prisma db push",
    "db:migrate": "prisma migrate dev",
    "db:studio": "prisma studio",
    "db:generate": "prisma generate"
  },
  "dependencies": {
    "@prisma/client":     "^5.8.0",
    "bcryptjs":           "^2.4.3",
    "compression":        "^1.7.4",
    "cors":               "^2.8.5",
    "dotenv":             "^16.4.1",
    "express":            "^4.18.2",
    "express-rate-limit": "^7.1.5",
    "helmet":             "^7.1.0",
    "jsonwebtoken":       "^9.0.2",
    "winston":            "^3.11.0",
    "zod":                "^3.22.4"
  },
  "devDependencies": {
    "eslint":        "^8.56.0",
    "jest":          "^29.7.0",
    "prisma":        "^5.8.0",
    "supertest":     "^6.3.4"
  }
}
`.trim(),

  // ── Environment template ──────────────────────────────────────────────────────

  '.env.example': `
# ── Server ────────────────────────────────────────────────────────────────────
NODE_ENV=development
PORT=3001

# ── Database ──────────────────────────────────────────────────────────────────
DATABASE_URL="postgresql://postgres:password@localhost:5432/{{PROJECT_SLUG}}_dev"

# ── Auth ──────────────────────────────────────────────────────────────────────
JWT_SECRET=change-me-to-a-random-32-plus-char-string-in-production
JWT_REFRESH_SECRET=change-me-to-another-random-32-plus-char-string
JWT_ACCESS_EXPIRES=15m
JWT_REFRESH_EXPIRES=7d

# ── CORS ──────────────────────────────────────────────────────────────────────
CORS_ORIGIN=http://localhost:5173

# ── Stripe (optional) ─────────────────────────────────────────────────────────
# STRIPE_SECRET_KEY=sk_test_...
# STRIPE_WEBHOOK_SECRET=whsec_...
# STRIPE_PUBLISHABLE_KEY=pk_test_...

# ── Email (optional) ──────────────────────────────────────────────────────────
# SMTP_HOST=smtp.sendgrid.net
# SMTP_PORT=587
# SMTP_USER=apikey
# SMTP_PASS=your-sendgrid-api-key
# FROM_EMAIL=noreply@yourdomain.com
`.trim(),

  // ── Docker support ────────────────────────────────────────────────────────────

  'Dockerfile': `
FROM node:20-alpine AS base
WORKDIR /app

# Install deps
FROM base AS deps
COPY package*.json ./
RUN npm ci --only=production

# Production image
FROM base AS production
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate

EXPOSE 3001
CMD ["node", "src/server.js"]
`.trim(),

  'docker-compose.yml': `
version: '3.9'

services:
  api:
    build: .
    ports:
      - "3001:3001"
    environment:
      - NODE_ENV=production
      - DATABASE_URL=postgresql://postgres:\${POSTGRES_PASSWORD}@db:5432/{{PROJECT_SLUG}}
    depends_on:
      db:
        condition: service_healthy
    restart: unless-stopped

  db:
    image: postgres:16-alpine
    volumes:
      - postgres_data:/var/lib/postgresql/data
    environment:
      POSTGRES_DB: {{PROJECT_SLUG}}
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD:-changeme}
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U postgres"]
      interval: 5s
      timeout: 5s
      retries: 5
    restart: unless-stopped

volumes:
  postgres_data:
`.trim(),

  // ── Test scaffold ─────────────────────────────────────────────────────────────

  'jest.config.js': `
export default {
  testEnvironment:  'node',
  transform:        {},
  extensionsToTreatAsEsm: ['.js'],
  testMatch:        ['**/__tests__/**/*.test.js', '**/*.test.js'],
  setupFilesAfterFramework: ['./tests/setup.js'],
  coverageThreshold: {
    global: { branches: 70, functions: 70, lines: 70, statements: 70 },
  },
}
`.trim(),

  'tests/setup.js': `
import { prisma } from '../src/config/database.js'

afterAll(async () => {
  await prisma.$disconnect()
})
`.trim(),

  'tests/helpers/testApp.js': `
import { createApp } from '../../src/app.js'
import supertest     from 'supertest'

export function createTestApp() {
  return supertest(createApp())
}
`.trim(),

  'tests/health.test.js': `
import { createTestApp } from './helpers/testApp.js'

describe('GET /api/health', () => {
  it('returns 200 with status healthy', async () => {
    const res = await createTestApp().get('/api/health')
    expect(res.status).toBe(200)
    expect(res.body.status).toBe('healthy')
    expect(res.body.checks.database).toBeDefined()
  })
})
`.trim(),
}

// ── BackendStructureTemplate ──────────────────────────────────────────────────

export class BackendStructureTemplate {
  /**
   * Generate the full backend file map with project-specific substitutions.
   *
   * @param {object} config   — { projectName, projectSlug, port }
   * @returns {{ files: Record<string, string>, installCommand: string, startCommand: string }}
   */
  generate(config = {}) {
    const {
      projectName = 'MyApp',
      projectSlug = 'myapp',
      port        = 3001,
    } = config

    const substitutions = {
      '{{PROJECT_NAME}}': projectName,
      '{{PROJECT_SLUG}}': projectSlug,
      '{{PORT}}':         String(port),
    }

    const files = {}
    for (const [filePath, content] of Object.entries(BACKEND_FILES)) {
      files[filePath] = this._substitute(content, substitutions)
    }

    return {
      files,
      installCommand: 'npm install && npx prisma generate',
      startCommand:   'npm run dev',
      buildCommand:   'npm start',
      port,
      framework:      'express',
      runtime:        'node',
      database:       'postgresql',
      orm:            'prisma',
      dependencies: [
        '@prisma/client', 'bcryptjs', 'compression', 'cors',
        'dotenv', 'express', 'express-rate-limit', 'helmet',
        'jsonwebtoken', 'winston', 'zod',
      ],
      setupSteps: [
        'Copy .env.example to .env and fill required values',
        'npm install',
        'npx prisma db push   # or npx prisma migrate dev',
        'npm run dev',
      ],
    }
  }

  /**
   * Return list of files this template generates.
   * @returns {string[]}
   */
  getFileList() {
    return Object.keys(BACKEND_FILES)
  }

  /**
   * Return raw file content for a specific path.
   * @param {string} filePath
   * @returns {string|null}
   */
  getFile(filePath) {
    return BACKEND_FILES[filePath] || null
  }

  // ── Private ────────────────────────────────────────────────────────────────

  _substitute(content, substitutions) {
    let out = content
    for (const [placeholder, value] of Object.entries(substitutions)) {
      out = out.replaceAll(placeholder, value)
    }
    return out
  }
}

export const backendStructureTemplate = new BackendStructureTemplate()
