/**
 * StackLock — Enforces the projectConfig across all agents.
 *
 * Every agent gets a LOCKED CONTEXT block prepended to their prompt.
 * This block is non-negotiable. It names the exact stack, forbids
 * alternatives, and tells the agent exactly what packages to use.
 *
 * The agent cannot override the stack. If it tries to, the
 * OutputContract validator catches the violation and marks the
 * output as FAIL.
 *
 * Stack Violation Examples:
 *   - Config says FastAPI → agent outputs Express → VIOLATION
 *   - Config says Prisma → agent outputs Sequelize → VIOLATION
 *   - Config says PostgreSQL → agent outputs SQLite → VIOLATION
 *   - Config says TypeScript → agent outputs .js files → VIOLATION
 */

// ── Package maps — the exact packages to use per stack ───────────────────────

const STACK_PACKAGES = {
  express: {
    core: ['express', 'cors', 'helmet', 'dotenv'],
    validation: ['zod', '@hono/zod-validator'],
    logging: ['pino', 'pino-http'],
    testing: ['vitest', 'supertest'],
    types: [],
  },
  fastify: {
    core: ['fastify', '@fastify/cors', '@fastify/helmet', '@fastify/rate-limit', 'dotenv'],
    validation: ['zod', 'fastify-zod'],
    logging: ['pino'],
    testing: ['vitest', 'supertest'],
    types: [],
  },
  nestjs: {
    core: ['@nestjs/core', '@nestjs/common', '@nestjs/platform-fastify', 'reflect-metadata', 'rxjs'],
    validation: ['class-validator', 'class-transformer', 'zod'],
    logging: ['nestjs-pino', 'pino'],
    testing: ['@nestjs/testing', 'jest', 'supertest'],
    types: ['@types/node', 'typescript'],
  },
  fastapi: {
    core: ['fastapi', 'uvicorn[standard]', 'python-dotenv', 'pydantic', 'pydantic-settings'],
    validation: ['pydantic'],
    logging: ['loguru'],
    testing: ['pytest', 'httpx', 'pytest-asyncio'],
    types: [],
  },
  flask: {
    core: ['flask', 'flask-cors', 'python-dotenv', 'gunicorn'],
    validation: ['marshmallow', 'pydantic'],
    logging: ['loguru'],
    testing: ['pytest', 'flask-testing'],
    types: [],
  },
  django: {
    core: ['django', 'djangorestframework', 'django-cors-headers', 'gunicorn', 'python-dotenv'],
    validation: ['pydantic', 'django-filter'],
    logging: ['loguru'],
    testing: ['pytest-django', 'factory-boy'],
    types: [],
  },
  gin: {
    core: ['github.com/gin-gonic/gin', 'github.com/joho/godotenv'],
    validation: ['github.com/go-playground/validator/v10'],
    logging: ['go.uber.org/zap'],
    testing: ['testing', 'github.com/stretchr/testify'],
    types: [],
  },
}

const DB_PACKAGES = {
  postgresql: {
    prisma:       ['prisma', '@prisma/client'],
    typeorm:      ['typeorm', 'pg', 'reflect-metadata'],
    drizzle:      ['drizzle-orm', 'drizzle-kit', 'postgres'],
    sequelize:    ['sequelize', 'pg', 'pg-hstore'],
    sqlalchemy:   ['sqlalchemy', 'asyncpg', 'alembic'],
    'django-orm': ['psycopg2-binary'],
    gorm:         ['gorm.io/gorm', 'gorm.io/driver/postgres'],
  },
  mongodb: {
    mongoose:  ['mongoose'],
    motor:     ['motor', 'beanie'],
    prisma:    ['prisma', '@prisma/client'],
  },
  mysql: {
    prisma:     ['prisma', '@prisma/client'],
    drizzle:    ['drizzle-orm', 'drizzle-kit', 'mysql2'],
    sqlalchemy: ['sqlalchemy', 'aiomysql'],
    gorm:       ['gorm.io/driver/mysql'],
  },
  sqlite: {
    prisma:     ['prisma', '@prisma/client'],
    drizzle:    ['drizzle-orm', 'drizzle-kit', 'better-sqlite3'],
    sqlalchemy: ['sqlalchemy', 'aiosqlite'],
  },
}

const AUTH_PACKAGES = {
  jwt: {
    javascript: ['jose', 'bcryptjs'],
    typescript: ['jose', 'bcryptjs', '@types/bcryptjs'],
    python:     ['python-jose[cryptography]', 'passlib[bcrypt]', 'python-multipart'],
    go:         ['github.com/golang-jwt/jwt/v5'],
  },
  oauth2: {
    javascript: ['passport', 'passport-google-oauth20', 'express-session'],
    python:     ['authlib', 'httpx'],
    go:         ['golang.org/x/oauth2'],
  },
  session: {
    javascript: ['express-session', 'connect-redis', 'bcryptjs'],
    python:     ['itsdangerous', 'flask-session'],
  },
  clerk: {
    javascript: ['@clerk/clerk-sdk-node'],
    typescript: ['@clerk/nextjs'],
  },
}

// ── Forbidden patterns per stack ────────────────────────────────────────────

const STACK_FORBIDDEN = {
  fastapi: {
    packages: ['express', 'fastify', 'flask', 'django', 'nestjs', 'body-parser', 'axios'],
    patterns: [
      /require\(['"]express['"]\)/,
      /from ['"]flask['"]/,
      /app\.get\([^)]+req,\s*res\)/,  // Express-style route handler
    ],
    reason: 'Stack is FastAPI (Python). Express/Flask/Django patterns are forbidden.',
  },
  flask: {
    packages: ['express', 'fastapi', 'django'],
    patterns: [/require\(['"]express['"]\)/, /from ['"]fastapi['"]/],
    reason: 'Stack is Flask (Python). Express/FastAPI patterns are forbidden.',
  },
  express: {
    packages: ['fastapi', 'flask', 'django', 'nest', '@nestjs/core'],
    patterns: [/from ['"]fastapi['"]/],
    reason: 'Stack is Express (Node.js). Python framework patterns are forbidden.',
  },
  nestjs: {
    packages: ['express', 'fastapi', 'flask'],
    patterns: [/from ['"]fastapi['"]/],
    reason: 'Stack is NestJS (TypeScript). Python/plain Express patterns are forbidden.',
  },
  fastify: {
    packages: ['express', 'fastapi', 'flask', 'body-parser'],
    patterns: [/from ['"]fastapi['"]/],
    reason: 'Stack is Fastify (Node.js). Other frameworks are forbidden.',
  },
}

// ── StackLock class ──────────────────────────────────────────────────────────

export class StackLock {
  /**
   * Generate the LOCKED CONTEXT block to prepend to every agent's system prompt.
   *
   * @param {object} projectConfig — from DecisionEngine.analyze()
   * @returns {string} markdown context block
   */
  static getLockedContext(projectConfig) {
    const {
      framework, language, database, orm, auth, frontend,
      deployment, runtime, packageManager, testFramework,
      linter, features = [], projectType,
    } = projectConfig

    const frameworkPkgs = STACK_PACKAGES[framework] || STACK_PACKAGES.express
    const dbPkgs = DB_PACKAGES[database]?.[orm] || []
    const authPkgs = AUTH_PACKAGES[auth]?.[language] || AUTH_PACKAGES[auth]?.javascript || []

    const forbidden = STACK_FORBIDDEN[framework]
    const forbiddenStr = forbidden
      ? `FORBIDDEN (will fail validation): ${forbidden.packages.join(', ')}`
      : ''

    const featuresStr = features.length
      ? `\nEnabled Features: ${features.join(', ')}`
      : ''

    // Static projects get a completely different lock context
    if (projectType === 'static') {
      return `
═══════════════════════════════════════════════════════════
  🔒 LOCKED PROJECT CONFIGURATION — STATIC HTML PROJECT
═══════════════════════════════════════════════════════════

Project Type:    STATIC (plain HTML/CSS/JS — NO frameworks, NO server)
Language:        HTML/CSS/JavaScript (vanilla)
Frontend:        Plain HTML (no React, no Vue, no Angular, no Vite, no npm)
Backend:         NONE — do NOT create any server
Database:        NONE
Auth:            NONE
Deployment:      Static file hosting

HARD CONSTRAINTS:
1. Output plain HTML, CSS, and vanilla JavaScript ONLY.
2. Do NOT use React, Vue, Angular, Svelte, or any framework.
3. Do NOT use npm, node_modules, package.json, or any build tools.
4. Do NOT create API calls, fetch to localhost, or any backend communication.
5. Do NOT add axios, zod, express, or any npm packages.
6. The output must work by opening the HTML file directly in a browser.
7. No placeholder code. No "TODO: implement this" comments.
8. Keep it simple — match the scope of what was asked.

═══════════════════════════════════════════════════════════
`.trim()
    }

    return `
═══════════════════════════════════════════════════════════
  🔒 LOCKED PROJECT CONFIGURATION — DO NOT DEVIATE
═══════════════════════════════════════════════════════════

Framework:       ${framework}
Language:        ${language}
Database:        ${database}
ORM/Query Layer: ${orm}
Auth Strategy:   ${auth}
Frontend:        ${frontend}
Deployment:      ${deployment}
Runtime:         ${runtime}
Package Manager: ${packageManager}
Test Framework:  ${testFramework}
Linter:          ${linter}
Project Type:    ${projectType}${featuresStr}

REQUIRED PACKAGES:
  Core:       ${frameworkPkgs.core?.join(', ')}
  DB/ORM:     ${dbPkgs.join(', ') || '(none)'}
  Auth:       ${authPkgs.join(', ') || '(none)'}
  Validation: ${frameworkPkgs.validation?.join(', ')}
  Logging:    ${frameworkPkgs.logging?.join(', ')}
  Testing:    ${frameworkPkgs.testing?.join(', ')}

${forbiddenStr ? `FORBIDDEN PACKAGES: ${forbiddenStr}` : ''}

ENFORCEMENT RULES:
1. Every file you produce MUST use ${framework} — no exceptions.
2. Every database query MUST use ${orm} — never raw SQL unless forced.
3. All ${language} code must use modern patterns (${language === 'python' ? 'async/await, type hints' : language === 'go' ? 'idiomatic Go' : 'ES modules, async/await'}).
4. No placeholder code. No "TODO: implement this" comments.
5. No explanatory text inside code blocks.
6. Every route must have: validation, error handling, logging.
7. Return PRODUCTION-READY code only.

═══════════════════════════════════════════════════════════
`.trim()
  }

  /**
   * Check if agent output violates the locked stack.
   *
   * @param {string} output — agent's raw output text
   * @param {object} projectConfig
   * @returns {{ ok: boolean, violations: string[] }}
   */
  static checkViolations(output, projectConfig) {
    if (!output || !projectConfig) return { ok: true, violations: [] }

    const violations = []
    const forbidden = STACK_FORBIDDEN[projectConfig.framework]

    if (!forbidden) return { ok: true, violations: [] }

    // Check forbidden packages
    for (const pkg of forbidden.packages) {
      // Look for import/require patterns with the package name
      const patterns = [
        new RegExp(`(require|import).*['"]${pkg.replace('/', '\\/')}['"]`, 'i'),
        new RegExp(`pip install ${pkg}`, 'i'),
        new RegExp(`"${pkg}"\\s*:`, 'i'),  // package.json dependency
      ]
      if (patterns.some(p => p.test(output))) {
        violations.push(`Forbidden package "${pkg}" found in output. Stack is ${projectConfig.framework}.`)
      }
    }

    // Check forbidden code patterns
    for (const pattern of forbidden.patterns) {
      if (pattern.test(output)) {
        violations.push(`Forbidden code pattern detected: ${pattern}. ${forbidden.reason}`)
      }
    }

    return { ok: violations.length === 0, violations }
  }

  /**
   * Get a concise one-line stack summary for embedding in agent intent headers.
   * @param {object} projectConfig
   * @returns {string}
   */
  static getIntentLine(projectConfig) {
    return `[STACK: ${projectConfig.framework} + ${projectConfig.database} + ${projectConfig.orm} | ${projectConfig.language} | auth:${projectConfig.auth}]`
  }
}
