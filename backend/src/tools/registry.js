/**
 * Tool Registry — Database of real-world APIs, services, and infrastructure tools.
 *
 * Injected into agent prompts so that agents suggest and use REAL tools
 * instead of inventing generic placeholders like "use a database" or
 * "send a notification" without naming the actual service.
 *
 * Usage:
 *   import { getToolsPrompt, getToolsByCategory, TOOLS } from '../tools/registry.js'
 *   const toolSection = getToolsPrompt(['messaging', 'database'])
 */

export const TOOLS = [
  // ── Messaging & Communication ────────────────────────────────────────────
  {
    name: 'Twilio SMS',
    category: 'messaging',
    npm: 'twilio',
    use: 'Send and receive SMS messages programmatically',
    example: 'Verification codes, alerts, appointment reminders'
  },
  {
    name: 'Twilio WhatsApp API',
    category: 'messaging',
    npm: 'twilio',
    use: 'Send and receive WhatsApp messages via Business API',
    example: 'WhatsApp bots, customer support, employee reporting'
  },
  {
    name: 'SendGrid',
    category: 'email',
    npm: '@sendgrid/mail',
    use: 'Transactional email delivery at scale',
    example: 'Welcome emails, password resets, weekly reports'
  },
  {
    name: 'Resend',
    category: 'email',
    npm: 'resend',
    use: 'Developer-friendly email API with React Email templates',
    example: 'Modern transactional emails, HTML templates'
  },
  {
    name: 'Nodemailer',
    category: 'email',
    npm: 'nodemailer',
    use: 'Send emails via SMTP (no external service required)',
    example: 'Self-hosted email, Gmail SMTP relay'
  },
  {
    name: 'Vonage (Nexmo)',
    category: 'messaging',
    npm: '@vonage/server-sdk',
    use: 'SMS, voice calls, and WhatsApp messaging',
    example: 'Multi-channel messaging, 2FA, OTP'
  },

  // ── Payments ─────────────────────────────────────────────────────────────
  {
    name: 'Stripe',
    category: 'payments',
    npm: 'stripe',
    use: 'Payment processing, subscriptions, invoicing',
    example: 'SaaS subscriptions, one-time payments, marketplace payouts'
  },
  {
    name: 'PayPal SDK',
    category: 'payments',
    npm: '@paypal/checkout-server-sdk',
    use: 'PayPal checkout and payment processing',
    example: 'E-commerce checkout, recurring billing'
  },

  // ── Authentication ────────────────────────────────────────────────────────
  {
    name: 'Firebase Authentication',
    category: 'auth',
    npm: 'firebase-admin',
    use: 'Google, email, phone-based authentication with Firebase',
    example: 'Social login, phone OTP, custom tokens'
  },
  {
    name: 'Auth0',
    category: 'auth',
    npm: 'auth0',
    use: 'Enterprise SSO, social logins, JWT management',
    example: 'Multi-tenant SaaS auth, enterprise SAML/OIDC'
  },
  {
    name: 'Clerk',
    category: 'auth',
    npm: '@clerk/clerk-sdk-node',
    use: 'Drop-in auth UI with organizations and multi-session support',
    example: 'B2B apps with organization management'
  },
  {
    name: 'JWT (jsonwebtoken)',
    category: 'auth',
    npm: 'jsonwebtoken',
    use: 'Sign and verify JSON Web Tokens for stateless auth',
    example: 'Custom auth systems, API key management'
  },

  // ── Database & Storage ────────────────────────────────────────────────────
  {
    name: 'Supabase',
    category: 'database',
    npm: '@supabase/supabase-js',
    use: 'PostgreSQL database + real-time subscriptions + storage + auth',
    example: 'Full-stack apps, real-time dashboards, file uploads'
  },
  {
    name: 'MongoDB Atlas',
    category: 'database',
    npm: 'mongoose',
    use: 'Flexible document database, ideal for unstructured/nested data',
    example: 'Content platforms, IoT data, user preferences'
  },
  {
    name: 'PostgreSQL (via Prisma)',
    category: 'database',
    npm: 'prisma',
    use: 'Relational database with type-safe ORM and migrations',
    example: 'Transactional data, reporting, multi-table relationships'
  },
  {
    name: 'Redis',
    category: 'database',
    npm: 'ioredis',
    use: 'In-memory cache, pub/sub, rate limiting, session storage',
    example: 'Caching API responses, leaderboards, job queues'
  },
  {
    name: 'Google Sheets API',
    category: 'storage',
    npm: 'googleapis',
    use: 'Read and write data to Google Sheets as a simple database',
    example: 'Employee reports, lightweight dashboards, form submissions'
  },
  {
    name: 'Cloudinary',
    category: 'storage',
    npm: 'cloudinary',
    use: 'Image and video upload, transformation, CDN delivery',
    example: 'User avatars, product images, video hosting'
  },
  {
    name: 'AWS S3 (via @aws-sdk)',
    category: 'storage',
    npm: '@aws-sdk/client-s3',
    use: 'Object storage for files, backups, and large assets',
    example: 'Document storage, CSV exports, log archives'
  },

  // ── Scheduling & Queues ───────────────────────────────────────────────────
  {
    name: 'node-cron',
    category: 'scheduling',
    npm: 'node-cron',
    use: 'Cron-style task scheduling within Node.js process',
    example: 'Daily reports, cleanup jobs, periodic pings'
  },
  {
    name: 'BullMQ',
    category: 'scheduling',
    npm: 'bullmq',
    use: 'Production-grade job queue with retries, priorities, and delays',
    example: 'Email queues, video processing, webhook delivery'
  },
  {
    name: 'Agenda',
    category: 'scheduling',
    npm: 'agenda',
    use: 'MongoDB-backed job scheduler with human-readable intervals',
    example: 'Scheduled notifications, deferred tasks'
  },

  // ── AI & LLM ─────────────────────────────────────────────────────────────
  {
    name: 'OpenAI API',
    category: 'ai',
    npm: 'openai',
    use: 'GPT-4o for text, vision, code generation, embeddings',
    example: 'Chatbots, document Q&A, code assistants'
  },
  {
    name: 'Anthropic (Claude)',
    category: 'ai',
    npm: '@anthropic-ai/sdk',
    use: 'Claude for nuanced reasoning, long context, code review',
    example: 'Document analysis, complex reasoning chains'
  },
  {
    name: 'Ollama',
    category: 'ai',
    npm: null,
    use: 'Run open-source LLMs locally (llama3, mistral, etc.)',
    example: 'Private AI without sending data to external APIs'
  },
  {
    name: 'LangChain.js',
    category: 'ai',
    npm: 'langchain',
    use: 'Chains, agents, RAG pipelines, and tool use for LLMs',
    example: 'Multi-step AI workflows, document Q&A, tool-using agents'
  },

  // ── Real-time ─────────────────────────────────────────────────────────────
  {
    name: 'Socket.io',
    category: 'realtime',
    npm: 'socket.io',
    use: 'WebSocket server for real-time bidirectional communication',
    example: 'Chat apps, live dashboards, collaborative tools'
  },
  {
    name: 'Pusher Channels',
    category: 'realtime',
    npm: 'pusher',
    use: 'Hosted WebSocket service with channels and presence',
    example: 'Live notifications, real-time feeds, online presence'
  },
  {
    name: 'Ably',
    category: 'realtime',
    npm: 'ably',
    use: 'Real-time messaging platform with pub/sub and history',
    example: 'Live auctions, collaborative editing, IoT telemetry'
  },

  // ── Analytics & Monitoring ────────────────────────────────────────────────
  {
    name: 'Sentry',
    category: 'monitoring',
    npm: '@sentry/node',
    use: 'Error tracking and performance monitoring',
    example: 'Catch and diagnose production errors in real-time'
  },
  {
    name: 'PostHog',
    category: 'analytics',
    npm: 'posthog-node',
    use: 'Product analytics, feature flags, session recording',
    example: 'Track user behaviour, A/B test features'
  },

  // ── Maps & Location ───────────────────────────────────────────────────────
  {
    name: 'Google Maps API',
    category: 'maps',
    npm: '@googlemaps/google-maps-services-js',
    use: 'Geocoding, directions, places, and map rendering',
    example: 'Delivery tracking, store locators, route planning'
  },

  // ── Webhooks & Integration ────────────────────────────────────────────────
  {
    name: 'n8n',
    category: 'automation',
    npm: null,
    use: 'Self-hosted workflow automation connecting 200+ apps',
    example: 'Zapier alternative, data pipelines, webhook orchestration'
  },
  {
    name: 'Zapier Webhooks',
    category: 'automation',
    npm: null,
    use: 'Trigger automation workflows via HTTP POST',
    example: 'CRM updates, Slack notifications, form processing'
  },

  // ── Hosting & Deployment ──────────────────────────────────────────────────
  {
    name: 'Railway',
    category: 'hosting',
    npm: null,
    use: 'Deploy Node.js, Python, PostgreSQL, Redis in one platform',
    example: 'Full-stack apps with managed databases'
  },
  {
    name: 'Vercel',
    category: 'hosting',
    npm: null,
    use: 'Deploy frontend and serverless APIs with zero config',
    example: 'React/Next.js apps, edge functions'
  },
  {
    name: 'Render',
    category: 'hosting',
    npm: null,
    use: 'Deploy web services, workers, and databases with auto-scaling',
    example: 'API servers, background workers, cron jobs'
  },

  // ── Web Search (internal tool) ─────────────────────────────────────────────
  {
    name: 'ForgeAI Web Search',
    category: 'internal',
    npm: null,
    use: 'Search the web for latest documentation and best practices',
    example: 'Fetching current API docs, checking latest package versions'
  },
]

// ── Query helpers ─────────────────────────────────────────────────────────────

/**
 * Get all tools in specific categories, formatted as a prompt section.
 * @param {string[]} categories - e.g. ['messaging', 'database', 'auth']
 */
export function getToolsPrompt(categories = []) {
  const filtered = categories.length > 0
    ? TOOLS.filter(t => categories.includes(t.category))
    : TOOLS

  if (filtered.length === 0) return ''

  const lines = filtered.map(t =>
    `- **${t.name}** (${t.npm ? `npm: ${t.npm}` : 'external service'}) — ${t.use}\n  Example: ${t.example}`
  )

  return `## AVAILABLE REAL TOOLS & SERVICES\nUse these specific tools — do NOT invent generic placeholders:\n\n${lines.join('\n')}`
}

/**
 * Get the full tool list as a compact one-liner per tool (for injecting into shorter prompts).
 */
export function getCompactToolsPrompt(categories = []) {
  const filtered = categories.length > 0
    ? TOOLS.filter(t => categories.includes(t.category))
    : TOOLS

  return filtered
    .map(t => `${t.name} (${t.category}): ${t.use}`)
    .join('\n')
}

/**
 * Get tools for a specific category.
 */
export function getToolsByCategory(category) {
  return TOOLS.filter(t => t.category === category)
}

/**
 * Full prompt section for architecture-level agents.
 * Includes all categories with examples.
 */
export function getFullToolsPrompt() {
  return getToolsPrompt([])
}

/**
 * Prompt section for developer agents (messaging, payments, auth, database, scheduling).
 */
export function getDeveloperToolsPrompt() {
  return getToolsPrompt(['messaging', 'email', 'payments', 'auth', 'database', 'storage', 'scheduling', 'realtime'])
}

/**
 * Prompt section for architect/CEO agents (all categories).
 */
export function getArchitectToolsPrompt() {
  return getFullToolsPrompt()
}
