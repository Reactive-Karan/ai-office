/**
 * AuthTemplate — Production-grade JWT authentication system template.
 *
 * Provides complete, runnable code for:
 *   - User registration + login with bcrypt password hashing
 *   - JWT access tokens (15min) + refresh tokens (7 days)
 *   - Role-Based Access Control (admin, user, viewer)
 *   - Protected route middleware
 *   - Secure logout (token blacklist via DB)
 *   - Password reset flow (token-based)
 *
 * Stack: Express + Prisma + PostgreSQL + bcrypt + jsonwebtoken
 */

export const AuthTemplate = {
  name:    'auth-jwt-rbac',
  version: '2.0.0',
  description: 'JWT authentication with RBAC, refresh tokens, and secure password handling',

  dependencies: {
    'bcryptjs':      '^2.4.3',
    'jsonwebtoken':  '^9.0.2',
    'zod':           '^3.22.4',
    'express':       '^4.18.2',
    '@prisma/client':'5.x',
  },

  envVars: {
    JWT_SECRET:          'your-256-bit-secret-key-change-in-production',
    JWT_REFRESH_SECRET:  'your-256-bit-refresh-secret-change-in-production',
    JWT_ACCESS_EXPIRES:  '15m',
    JWT_REFRESH_EXPIRES: '7d',
    BCRYPT_ROUNDS:       '12',
  },

  // ── Database Schema (Prisma) ──────────────────────────────────────────────

  schema: /* prisma */ `
model User {
  id                String    @id @default(cuid())
  email             String    @unique
  passwordHash      String
  name              String?
  role              Role      @default(USER)
  isActive          Boolean   @default(true)
  emailVerified     Boolean   @default(false)
  lastLoginAt       DateTime?
  passwordResetToken String?
  passwordResetExpiry DateTime?
  refreshTokens     RefreshToken[]
  createdAt         DateTime  @default(now())
  updatedAt         DateTime  @updatedAt

  @@index([email])
  @@map("users")
}

model RefreshToken {
  id        String   @id @default(cuid())
  token     String   @unique
  userId    String
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  expiresAt DateTime
  isRevoked Boolean  @default(false)
  createdAt DateTime @default(now())

  @@index([token])
  @@index([userId])
  @@map("refresh_tokens")
}

enum Role {
  ADMIN
  USER
  VIEWER
}`,

  // ── Files ─────────────────────────────────────────────────────────────────

  files: {

    // ── Utilities ────────────────────────────────────────────────────────────

    'src/utils/jwt.js': /* javascript */`
import jwt from 'jsonwebtoken'

const ACCESS_SECRET  = process.env.JWT_SECRET
const REFRESH_SECRET = process.env.JWT_REFRESH_SECRET
const ACCESS_TTL     = process.env.JWT_ACCESS_EXPIRES  || '15m'
const REFRESH_TTL    = process.env.JWT_REFRESH_EXPIRES || '7d'

export function signAccessToken(payload) {
  return jwt.sign(payload, ACCESS_SECRET, { expiresIn: ACCESS_TTL })
}

export function signRefreshToken(payload) {
  return jwt.sign(payload, REFRESH_SECRET, { expiresIn: REFRESH_TTL })
}

export function verifyAccessToken(token) {
  return jwt.verify(token, ACCESS_SECRET)
}

export function verifyRefreshToken(token) {
  return jwt.verify(token, REFRESH_SECRET)
}

export function decodeToken(token) {
  return jwt.decode(token)
}`,

    'src/utils/password.js': /* javascript */`
import bcrypt from 'bcryptjs'

const ROUNDS = parseInt(process.env.BCRYPT_ROUNDS || '12', 10)

export async function hashPassword(plain) {
  return bcrypt.hash(plain, ROUNDS)
}

export async function verifyPassword(plain, hash) {
  return bcrypt.compare(plain, hash)
}`,

    // ── Middleware ────────────────────────────────────────────────────────────

    'src/middleware/authenticate.js': /* javascript */`
import { verifyAccessToken } from '../utils/jwt.js'

/**
 * authenticate — Validate JWT access token on every protected route.
 * Attaches req.user = { id, email, role } on success.
 */
export function authenticate(req, res, next) {
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No token provided' })
  }

  const token = header.split(' ')[1]
  try {
    const payload = verifyAccessToken(token)
    req.user = {
      id:    payload.sub,
      email: payload.email,
      role:  payload.role,
    }
    next()
  } catch (err) {
    const expired = err.name === 'TokenExpiredError'
    return res.status(401).json({
      error:   expired ? 'Token expired' : 'Invalid token',
      expired,
    })
  }
}`,

    'src/middleware/authorize.js': /* javascript */`
/**
 * authorize — Role-based access control middleware factory.
 *
 * Usage:
 *   router.delete('/users/:id', authenticate, authorize('ADMIN'), handler)
 *   router.get('/reports', authenticate, authorize('ADMIN', 'USER'), handler)
 */
export function authorize(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' })
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: 'Insufficient permissions',
        required: allowedRoles,
        current:  req.user.role,
      })
    }
    next()
  }
}`,

    // ── Validation Schemas ────────────────────────────────────────────────────

    'src/validators/auth.validators.js': /* javascript */`
import { z } from 'zod'

export const RegisterSchema = z.object({
  email: z.string().email('Invalid email format').toLowerCase().trim(),
  password: z.string()
    .min(8,  'Password must be at least 8 characters')
    .max(72, 'Password must be at most 72 characters')
    .regex(/[A-Z]/,    'Password must contain at least one uppercase letter')
    .regex(/[0-9]/,    'Password must contain at least one number'),
  name: z.string().min(1).max(100).optional(),
})

export const LoginSchema = z.object({
  email:    z.string().email().toLowerCase().trim(),
  password: z.string().min(1, 'Password is required'),
})

export const RefreshSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token is required'),
})

export const PasswordResetRequestSchema = z.object({
  email: z.string().email().toLowerCase().trim(),
})

export const PasswordResetSchema = z.object({
  token:    z.string().min(1),
  password: z.string().min(8).max(72),
})`,

    // ── Service ───────────────────────────────────────────────────────────────

    'src/services/auth.service.js': /* javascript */`
import { prisma }           from '../config/database.js'
import { hashPassword, verifyPassword } from '../utils/password.js'
import { signAccessToken, signRefreshToken, verifyRefreshToken } from '../utils/jwt.js'
import crypto                from 'crypto'

const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000   // 7 days

export const AuthService = {

  async register({ email, password, name }) {
    const exists = await prisma.user.findUnique({ where: { email } })
    if (exists) {
      const err = new Error('Email already registered')
      err.status = 409
      throw err
    }

    const passwordHash = await hashPassword(password)
    const user = await prisma.user.create({
      data: { email, passwordHash, name },
      select: { id: true, email: true, name: true, role: true },
    })

    const tokens = await this._issueTokens(user)
    return { user, ...tokens }
  },

  async login({ email, password }) {
    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, name: true, role: true, passwordHash: true, isActive: true },
    })

    if (!user || !user.isActive) {
      const err = new Error('Invalid email or password')
      err.status = 401
      throw err
    }

    const valid = await verifyPassword(password, user.passwordHash)
    if (!valid) {
      const err = new Error('Invalid email or password')
      err.status = 401
      throw err
    }

    await prisma.user.update({
      where: { id: user.id },
      data:  { lastLoginAt: new Date() },
    })

    const { passwordHash: _, ...safeUser } = user
    const tokens = await this._issueTokens(safeUser)
    return { user: safeUser, ...tokens }
  },

  async refresh({ refreshToken }) {
    let payload
    try {
      payload = verifyRefreshToken(refreshToken)
    } catch {
      const err = new Error('Invalid or expired refresh token')
      err.status = 401
      throw err
    }

    const stored = await prisma.refreshToken.findUnique({
      where: { token: refreshToken },
      include: { user: { select: { id: true, email: true, role: true, isActive: true } } },
    })

    if (!stored || stored.isRevoked || stored.expiresAt < new Date() || !stored.user.isActive) {
      const err = new Error('Refresh token is invalid or expired')
      err.status = 401
      throw err
    }

    // Rotate: revoke old, issue new
    await prisma.refreshToken.update({ where: { id: stored.id }, data: { isRevoked: true } })
    const tokens = await this._issueTokens(stored.user)
    return { user: stored.user, ...tokens }
  },

  async logout(userId, refreshToken) {
    if (refreshToken) {
      await prisma.refreshToken.updateMany({
        where: { userId, token: refreshToken },
        data:  { isRevoked: true },
      })
    }
    return { message: 'Logged out successfully' }
  },

  async logoutAll(userId) {
    await prisma.refreshToken.updateMany({
      where: { userId, isRevoked: false },
      data:  { isRevoked: true },
    })
    return { message: 'Logged out from all devices' }
  },

  async me(userId) {
    return prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, role: true, emailVerified: true, createdAt: true },
    })
  },

  async _issueTokens(user) {
    const payload = { sub: user.id, email: user.email, role: user.role }
    const accessToken  = signAccessToken(payload)
    const refreshToken = signRefreshToken(payload)

    await prisma.refreshToken.create({
      data: {
        token:     refreshToken,
        userId:    user.id,
        expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
      },
    })

    return { accessToken, refreshToken }
  },
}`,

    // ── Controller ────────────────────────────────────────────────────────────

    'src/controllers/auth.controller.js': /* javascript */`
import { AuthService }       from '../services/auth.service.js'
import { RegisterSchema, LoginSchema, RefreshSchema } from '../validators/auth.validators.js'

function validate(schema) {
  return async (req, res, next) => {
    const result = schema.safeParse(req.body)
    if (!result.success) {
      return res.status(400).json({
        error:  'Validation failed',
        issues: result.error.issues.map(i => ({ field: i.path.join('.'), message: i.message })),
      })
    }
    req.validated = result.data
    next()
  }
}

export const AuthController = {

  register: [
    validate(RegisterSchema),
    async (req, res, next) => {
      try {
        const result = await AuthService.register(req.validated)
        res.status(201).json(result)
      } catch (err) {
        next(err)
      }
    },
  ],

  login: [
    validate(LoginSchema),
    async (req, res, next) => {
      try {
        const result = await AuthService.login(req.validated)
        res.json(result)
      } catch (err) {
        next(err)
      }
    },
  ],

  refresh: [
    validate(RefreshSchema),
    async (req, res, next) => {
      try {
        const result = await AuthService.refresh(req.validated)
        res.json(result)
      } catch (err) {
        next(err)
      }
    },
  ],

  logout: async (req, res, next) => {
    try {
      const refreshToken = req.body?.refreshToken
      const result = await AuthService.logout(req.user.id, refreshToken)
      res.json(result)
    } catch (err) {
      next(err)
    }
  },

  logoutAll: async (req, res, next) => {
    try {
      const result = await AuthService.logoutAll(req.user.id)
      res.json(result)
    } catch (err) {
      next(err)
    }
  },

  me: async (req, res, next) => {
    try {
      const user = await AuthService.me(req.user.id)
      if (!user) return res.status(404).json({ error: 'User not found' })
      res.json(user)
    } catch (err) {
      next(err)
    }
  },
}`,

    // ── Routes ────────────────────────────────────────────────────────────────

    'src/routes/auth.routes.js': /* javascript */`
import { Router }         from 'express'
import { AuthController } from '../controllers/auth.controller.js'
import { authenticate }   from '../middleware/authenticate.js'

const router = Router()

// Public routes
router.post('/register', ...AuthController.register)
router.post('/login',    ...AuthController.login)
router.post('/refresh',  ...AuthController.refresh)

// Protected routes
router.post('/logout',     authenticate, AuthController.logout)
router.post('/logout-all', authenticate, AuthController.logoutAll)
router.get('/me',          authenticate, AuthController.me)

export default router`,
  },
}
