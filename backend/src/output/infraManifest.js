/**
 * InfraManifest — Infrastructure Visibility
 *
 * Parses generated project outputs to produce a human-readable and
 * machine-readable infrastructure manifest:
 *
 *   - Services required (PostgreSQL, Redis, etc.) with ports
 *   - Environment variables the project needs
 *   - Estimated resource requirements (RAM, CPU)
 *   - Deployment notes and gotchas
 *   - docker-compose service summary
 *
 * This is emitted to the frontend so agencies can understand
 * "what infrastructure does this project need to run?" at a glance.
 */

// ─── Service detection patterns ───────────────────────────────────────────────

const SERVICE_PATTERNS = [
  {
    name: 'PostgreSQL',
    emoji: '🐘',
    port: 5432,
    patterns: ['postgresql', 'postgres', 'pg.connect', 'prisma', 'drizzle', 'pg pool', 'DATABASE_URL'],
    required: true,
    category: 'database',
    resources: { ram: '256MB', cpu: '0.25 vCPU' },
    notes: 'Use managed PostgreSQL: Railway, Supabase, or Neon in production'
  },
  {
    name: 'MySQL',
    emoji: '🐬',
    port: 3306,
    patterns: ['mysql', 'mysql2', 'MYSQL_URL', 'mysql://'],
    required: true,
    category: 'database',
    resources: { ram: '256MB', cpu: '0.25 vCPU' },
    notes: 'Use managed MySQL: PlanetScale or Railway in production'
  },
  {
    name: 'MongoDB',
    emoji: '🍃',
    port: 27017,
    patterns: ['mongodb', 'mongoose', 'MONGODB_URI', 'mongo.connect'],
    required: true,
    category: 'database',
    resources: { ram: '256MB', cpu: '0.25 vCPU' },
    notes: 'Use MongoDB Atlas in production. Minimum M0 free tier or M10 for production.'
  },
  {
    name: 'Redis',
    emoji: '🔴',
    port: 6379,
    patterns: ['ioredis', 'redis', 'REDIS_URL', 'REDIS_HOST', 'redis.connect', 'bullmq', 'bull'],
    required: false,
    category: 'cache',
    resources: { ram: '64MB', cpu: '0.1 vCPU' },
    notes: 'Use Redis Cloud or Railway Redis add-on in production'
  },
  {
    name: 'BullMQ / Job Queue',
    emoji: '📬',
    port: null,
    patterns: ['bullmq', 'BullMQ', 'new Queue(', 'new Worker(', 'emailQueue', 'jobQueue'],
    required: false,
    category: 'queue',
    resources: { ram: '128MB', cpu: '0.25 vCPU' },
    notes: 'Workers should run as separate processes/containers from the API'
  },
  {
    name: 'SMTP / Email',
    emoji: '📧',
    port: 587,
    patterns: ['nodemailer', 'sendgrid', '@sendgrid', 'resend', 'Resend', 'SMTP', 'EMAIL_FROM', 'SENDGRID_API_KEY'],
    required: false,
    category: 'messaging',
    resources: null,
    notes: 'Use Resend (recommended) or SendGrid. Never self-host SMTP in production.'
  },
  {
    name: 'Stripe',
    emoji: '💳',
    port: null,
    patterns: ['stripe', 'Stripe(', 'STRIPE_SECRET', 'STRIPE_WEBHOOK'],
    required: false,
    category: 'payment',
    resources: null,
    notes: 'Configure webhook endpoint. Enable HTTPS before testing payments.'
  },
  {
    name: 'S3 / Object Storage',
    emoji: '🪣',
    port: null,
    patterns: ['@aws-sdk/client-s3', 's3.upload', 'S3Client', 'AWS_S3', 'cloudinary', 'Cloudinary'],
    required: false,
    category: 'storage',
    resources: null,
    notes: 'Use AWS S3, Cloudflare R2, or Cloudinary. Never store uploads on server disk.'
  },
  {
    name: 'Sentry',
    emoji: '🔍',
    port: null,
    patterns: ['@sentry/node', 'Sentry.init', 'SENTRY_DSN'],
    required: false,
    category: 'monitoring',
    resources: null,
    notes: 'Set up Sentry project and configure DSN in environment variables'
  },
  {
    name: 'OpenAI / AI API',
    emoji: '🤖',
    port: null,
    patterns: ['openai', 'OpenAI(', 'OPENAI_API_KEY', 'anthropic', 'Anthropic('],
    required: false,
    category: 'ai',
    resources: null,
    notes: 'Set API keys in environment. Add usage limits and error handling for rate limits.'
  }
]

// ─── Environment variable extraction ─────────────────────────────────────────

function extractEnvVars(text) {
  const matches = new Set()

  // Match process.env.VARIABLE_NAME patterns
  const processEnvPattern = /process\.env\.([A-Z][A-Z0-9_]+)/g
  let m
  while ((m = processEnvPattern.exec(text)) !== null) {
    matches.add(m[1])
  }

  // Match .env file KEY=VALUE patterns
  const envFilePattern = /^([A-Z][A-Z0-9_]{2,})\s*=/gm
  while ((m = envFilePattern.exec(text)) !== null) {
    matches.add(m[1])
  }

  return [...matches].sort()
}

// ─── Categorized env var descriptions ────────────────────────────────────────

const ENV_DESCRIPTIONS = {
  DATABASE_URL: 'PostgreSQL connection string (postgres://user:pass@host:5432/dbname)',
  REDIS_URL: 'Redis connection string (redis://default:pass@host:6379)',
  REDIS_HOST: 'Redis hostname',
  REDIS_PORT: 'Redis port (default: 6379)',
  REDIS_PASSWORD: 'Redis authentication password',
  JWT_SECRET: 'Secret key for JWT signing (use 256-bit random string)',
  JWT_REFRESH_SECRET: 'Secret key for refresh token signing',
  SESSION_SECRET: 'Express session secret',
  STRIPE_SECRET_KEY: 'Stripe secret API key (sk_live_... or sk_test_...)',
  STRIPE_PUBLISHABLE_KEY: 'Stripe publishable key (pk_live_... or pk_test_...)',
  STRIPE_WEBHOOK_SECRET: 'Stripe webhook endpoint signing secret (whsec_...)',
  SENDGRID_API_KEY: 'SendGrid API key for transactional emails',
  RESEND_API_KEY: 'Resend API key for transactional emails',
  SMTP_HOST: 'SMTP server hostname',
  SMTP_PORT: 'SMTP server port (587 for TLS, 465 for SSL)',
  SMTP_USER: 'SMTP authentication username',
  SMTP_PASS: 'SMTP authentication password',
  EMAIL_FROM: 'Default sender email address',
  OPENAI_API_KEY: 'OpenAI API key (sk-...)',
  ANTHROPIC_API_KEY: 'Anthropic/Claude API key',
  AWS_ACCESS_KEY_ID: 'AWS access key for S3/services',
  AWS_SECRET_ACCESS_KEY: 'AWS secret key',
  AWS_REGION: 'AWS region (e.g., us-east-1)',
  AWS_S3_BUCKET: 'S3 bucket name for file storage',
  SENTRY_DSN: 'Sentry Data Source Name for error tracking',
  PORT: 'HTTP server port (default: 3000)',
  NODE_ENV: 'Environment: development | test | production',
  FRONTEND_URL: 'Frontend URL for CORS configuration',
  API_URL: 'API base URL',
  LOG_LEVEL: 'Pino log level: trace | debug | info | warn | error',
  SERVICE_NAME: 'Service identifier in logs'
}

// ─── Resource estimation ──────────────────────────────────────────────────────

function estimateResources(services, tier) {
  let ram = 256  // API base
  let cpu = 0.5  // API base

  for (const svc of services) {
    if (svc.resources) {
      ram += parseInt(svc.resources.ram) || 0
      cpu += parseFloat(svc.resources.cpu) || 0
    }
  }

  const tierMultiplier = { basic: 1, production: 2, scale: 4 }
  ram = ram * (tierMultiplier[tier] || 1)

  return {
    api: `${256 * (tierMultiplier[tier] || 1)}MB RAM, ${0.5 * (tierMultiplier[tier] || 1)} vCPU`,
    total: `~${ram}MB RAM, ~${cpu.toFixed(1)} vCPU (all services)`,
    recommendation: tier === 'basic'
      ? 'Railway Starter ($5/mo) or Render Free Tier'
      : tier === 'production'
        ? 'Railway Pro ($20/mo) or Fly.io Shared CPU'
        : 'Fly.io Performance or Kubernetes'
  }
}

// ─── InfraManifest class ──────────────────────────────────────────────────────

export class InfraManifest {
  /**
   * Build a complete infrastructure manifest from job outputs.
   *
   * @param {object} outputs - { architecture, backendCode, devopsConfig, etc. }
   * @param {string} tier - 'basic' | 'production' | 'scale'
   * @param {string} goal - original project goal
   * @returns {object} manifest
   */
  static build(outputs, tier = 'production', goal = '') {
    const allText = Object.values(outputs)
      .filter(v => typeof v === 'string')
      .join('\n')

    // Detect required services
    const detectedServices = SERVICE_PATTERNS.filter(svc =>
      svc.patterns.some(pattern => allText.toLowerCase().includes(pattern.toLowerCase()))
    )

    // Extract environment variables
    const envVars = extractEnvVars(allText)
    const annotatedEnvVars = envVars.map(key => ({
      key,
      description: ENV_DESCRIPTIONS[key] || 'Set as needed',
      required: !['LOG_LEVEL', 'SERVICE_NAME', 'PORT'].includes(key),
      example: getEnvExample(key)
    }))

    // Estimate resources
    const resources = estimateResources(detectedServices, tier)

    // Generate deployment notes
    const deploymentNotes = generateDeploymentNotes(detectedServices, tier)

    // Generate docker-compose service list
    const dockerServices = generateDockerServices(detectedServices)

    const manifest = {
      tier,
      goal: goal.slice(0, 120),
      generatedAt: new Date().toISOString(),
      services: detectedServices.map(s => ({
        name: s.name,
        emoji: s.emoji,
        port: s.port,
        category: s.category,
        required: s.required,
        notes: s.notes
      })),
      envVars: annotatedEnvVars,
      resources,
      dockerServices,
      deploymentNotes,
      quickstart: generateQuickstart(detectedServices, envVars)
    }

    return manifest
  }

  /**
   * Format manifest as a readable markdown document.
   */
  static toMarkdown(manifest) {
    const serviceList = manifest.services
      .map(s => `| ${s.emoji} ${s.name} | ${s.category} | ${s.port || 'N/A'} | ${s.required ? '✅ Required' : '⚡ Optional'} | ${s.notes} |`)
      .join('\n')

    const envList = manifest.envVars
      .map(e => `| \`${e.key}\` | ${e.required ? '✅' : '⚪'} | ${e.description} | \`${e.example}\` |`)
      .join('\n')

    const notesList = manifest.deploymentNotes.map(n => `- ${n}`).join('\n')

    return `# 🏗 Infrastructure Manifest
**Project:** ${manifest.goal}
**Architecture Tier:** ${manifest.tier.toUpperCase()}
**Generated:** ${manifest.generatedAt}

---

## Services Required
| Service | Category | Port | Status | Notes |
|---------|----------|------|--------|-------|
${serviceList || '| None detected | — | — | — | Check output manually |'}

---

## Environment Variables
| Variable | Required | Description | Example |
|----------|----------|-------------|---------|
${envList || '| None detected | — | — | — |'}

---

## Resource Estimate
- **API Server:** ${manifest.resources.api}
- **Total (all services):** ${manifest.resources.total}
- **Recommended hosting:** ${manifest.resources.recommendation}

---

## Deployment Notes
${notesList || '- Review generated docker-compose.yml for deployment instructions'}

---

## Quick Start
\`\`\`bash
${manifest.quickstart}
\`\`\`

---

## docker-compose Services
\`\`\`yaml
${manifest.dockerServices}
\`\`\`
`
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getEnvExample(key) {
  const examples = {
    DATABASE_URL: 'postgres://user:pass@localhost:5432/mydb',
    REDIS_URL: 'redis://default:pass@localhost:6379',
    JWT_SECRET: 'super-secret-256-bit-key-here',
    STRIPE_SECRET_KEY: 'sk_test_...',
    SENDGRID_API_KEY: 'SG.xxxx',
    RESEND_API_KEY: 're_xxxx',
    OPENAI_API_KEY: 'sk-...',
    PORT: '3000',
    NODE_ENV: 'production',
    FRONTEND_URL: 'https://myapp.com'
  }
  return examples[key] || `your_${key.toLowerCase()}_here`
}

function generateDeploymentNotes(services, tier) {
  const notes = []

  const hasDB = services.some(s => s.category === 'database')
  const hasRedis = services.some(s => s.name === 'Redis')
  const hasQueue = services.some(s => s.name === 'BullMQ / Job Queue')
  const hasStripe = services.some(s => s.name === 'Stripe')
  const hasEmail = services.some(s => s.category === 'messaging')

  if (hasDB) {
    notes.push('Run database migrations before deploying: `npx prisma migrate deploy`')
    notes.push('Seed production database separately: do NOT run seed in migration CI step')
    if (tier === 'production') notes.push('Enable automated daily database backups on your DB provider')
    if (tier === 'scale') notes.push('Configure read replica and point analytics queries at replica URL')
  }

  if (hasRedis) {
    notes.push('Redis must be running before API starts — add depends_on in docker-compose')
    notes.push('Set `maxmemory-policy allkeys-lru` in Redis config for cache-only usage')
  }

  if (hasQueue) {
    notes.push('BullMQ workers should run as SEPARATE containers from the API server')
    notes.push('Configure dead letter queues — monitor failed jobs via BullMQ Board UI')
    notes.push('Worker concurrency should match available CPU cores')
  }

  if (hasStripe) {
    notes.push('Configure Stripe webhook URL: `{YOUR_DOMAIN}/api/webhooks/stripe`')
    notes.push('Use Stripe CLI to test webhooks locally: `stripe listen --forward-to localhost:3000/api/webhooks/stripe`')
    notes.push('Enable HTTPS before going live with Stripe payments')
  }

  if (hasEmail) {
    notes.push('Verify sender domain in your email provider dashboard before sending transactional emails')
    notes.push('Set up SPF, DKIM, and DMARC DNS records to avoid spam filters')
  }

  if (tier !== 'basic') {
    notes.push('Set NODE_ENV=production — this enables error sanitization and performance optimizations')
    notes.push('Configure CORS for your exact frontend domain — never use wildcard * in production')
    notes.push('Enable HTTPS with TLS certificate before go-live')
  }

  if (tier === 'scale') {
    notes.push('Implement horizontal pod autoscaling based on CPU/memory metrics')
    notes.push('Configure health check probes: liveness → /health, readiness → /health/ready')
    notes.push('Set up distributed tracing with OpenTelemetry before scaling to multiple instances')
  }

  return notes
}

function generateDockerServices(services) {
  const lines = ['services:']

  lines.push('  api:')
  lines.push('    build: .')
  lines.push('    ports: ["3000:3000"]')
  lines.push('    env_file: .env')
  lines.push('    depends_on: [' + services.filter(s => s.port).map(s => s.name.toLowerCase().replace(/[^a-z]/g, '')).join(', ') + ']')
  lines.push('    restart: unless-stopped')

  for (const svc of services) {
    if (svc.name === 'PostgreSQL') {
      lines.push('  postgres:')
      lines.push('    image: postgres:16-alpine')
      lines.push('    environment: { POSTGRES_DB: app, POSTGRES_USER: app, POSTGRES_PASSWORD: secret }')
      lines.push('    volumes: [pgdata:/var/lib/postgresql/data]')
      lines.push('    ports: ["5432:5432"]')
    }
    if (svc.name === 'Redis') {
      lines.push('  redis:')
      lines.push('    image: redis:7-alpine')
      lines.push('    command: redis-server --maxmemory 128mb --maxmemory-policy allkeys-lru')
      lines.push('    ports: ["6379:6379"]')
      lines.push('    volumes: [redisdata:/data]')
    }
    if (svc.name === 'MongoDB') {
      lines.push('  mongodb:')
      lines.push('    image: mongo:7')
      lines.push('    ports: ["27017:27017"]')
      lines.push('    volumes: [mongodata:/data/db]')
    }
  }

  const volumes = []
  if (services.some(s => s.name === 'PostgreSQL')) volumes.push('  pgdata:')
  if (services.some(s => s.name === 'Redis')) volumes.push('  redisdata:')
  if (services.some(s => s.name === 'MongoDB')) volumes.push('  mongodata:')

  if (volumes.length > 0) {
    lines.push('')
    lines.push('volumes:')
    lines.push(...volumes)
  }

  return lines.join('\n')
}

function generateQuickstart(services, envVars) {
  const lines = [
    '# 1. Copy environment variables',
    'cp .env.example .env',
    '',
    '# 2. Install dependencies',
    'npm install',
    '',
    '# 3. Start infrastructure',
    'docker compose up -d ' + services.filter(s => s.port && s.category !== 'monitoring').map(s => s.name.toLowerCase().replace(/[^a-z]/g, '')).join(' '),
    '',
    '# 4. Run database migrations',
    'npx prisma migrate dev',
    '',
    '# 5. Start the API',
    'npm run dev',
    '',
    '# OR: Start everything with Docker',
    'docker compose up --build'
  ]
  return lines.join('\n')
}
