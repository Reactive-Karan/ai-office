/**
 * ProblemClassifier — Classifies every task before any architecture is chosen.
 *
 * Answers three questions before a single agent runs:
 *   1. complexity:  trivial | simple | moderate | complex
 *   2. type:        static | dynamic | system | automation
 *   3. scale:       single-user | small | medium | large
 *
 * This drives ArchitectureGovernor's decisions. The system behaves like a
 * senior engineer who knows WHEN to build big and WHEN to keep it simple.
 *
 * Classification is pure heuristics — fast, zero-LLM, zero-cost.
 *
 * Examples:
 *   "make a landing page"               → trivial / static  / single-user
 *   "build a todo app"                  → simple  / dynamic / single-user
 *   "build a SaaS platform"             → complex / system  / large
 *   "create a script to rename files"   → simple  / automation / single-user
 */

// ── Signal dictionaries ───────────────────────────────────────────────────────

const TRIVIAL_SIGNALS = [
  'landing page', 'html page', 'static page', 'portfolio', 'one-page', 'single page',
  'coming soon', 'under construction', 'maintenance page', 'website template',
  'css animation', 'hover effect', 'simple form', 'contact form',
  // Pure static / hello-world requests — never need backend or auth
  'hello world', 'says hello', 'static website', 'static web page', 'simple website',
  'simple webpage', 'just html', 'plain html', 'pure html', 'only html',
  'html only', 'no backend', 'no server', 'no database',
]

const SIMPLE_SIGNALS = [
  'todo', 'notes app', 'calculator', 'quiz', 'countdown', 'weather app',
  'expense tracker', 'habit tracker', 'bookmarks', 'url shortener',
  'simple crud', 'basic app', 'small app', 'quick app', 'cli tool',
  'script', 'utility', 'automation', 'batch', 'rename', 'convert',
  'simple api', 'rest endpoint', 'webhook',
]

const MODERATE_SIGNALS = [
  'blog', 'cms', 'admin panel', 'dashboard', 'inventory', 'booking',
  'chat app', 'task manager', 'project management', 'kanban',
  'e-commerce', 'shop', 'store', 'cart', 'checkout',
  'authentication', 'user management', 'role', 'permission',
  'api with auth', 'rest api', 'backend',
]

const COMPLEX_SIGNALS = [
  'saas', 'platform', 'marketplace', 'multi-tenant', 'enterprise',
  'microservice', 'real-time', 'streaming', 'live', 'collaborative',
  'payment', 'subscription', 'billing', 'stripe', 'financial',
  'social network', 'social media', 'community', 'forum',
  'ai', 'ml', 'machine learning', 'recommendation', 'analytics',
  'scale', 'high traffic', 'millions', 'large scale', 'production grade',
  'mobile app', 'ios', 'android', 'react native',
]

const STATIC_SIGNALS = [
  'landing page', 'portfolio', 'html', 'css', 'static', 'showcase',
  'marketing page', 'one-page', 'presentation', 'brochure',
  'hello world', 'says hello', 'plain html', 'pure html', 'no backend', 'no server',
]

const DYNAMIC_SIGNALS = [
  'app', 'tool', 'system', 'platform', 'crud', 'user', 'login',
  'register', 'dashboard', 'real-time', 'upload',
]

const AUTOMATION_SIGNALS = [
  'script', 'automate', 'automation', 'batch', 'scheduled', 'cron',
  'pipeline', 'workflow', 'process', 'convert', 'rename', 'migrate',
  'cli', 'command line', 'export', 'import', 'sync',
]

const SYSTEM_SIGNALS = [
  'api', 'backend', 'server', 'microservice', 'service', 'platform',
  'infrastructure', 'database', 'architecture', 'distributed',
]

const LARGE_SCALE_SIGNALS = [
  'saas', 'enterprise', 'platform', 'marketplace', 'multi-tenant',
  'millions', 'thousands', 'high traffic', 'scale', 'global',
]

const SMALL_SCALE_SIGNALS = [
  'personal', 'my', 'single user', 'just me', 'prototype', 'poc',
  'demo', 'test', 'mvp', 'small team',
]

// ── ProblemClassifier ─────────────────────────────────────────────────────────

export class ProblemClassifier {

  /**
   * Classify a goal into complexity, type, and scale.
   *
   * @param {string} goal
   * @returns {Classification}
   */
  static classify(goal) {
    const text = goal.toLowerCase()

    const complexity = this._classifyComplexity(text)
    const type       = this._classifyType(text)
    const scale      = this._classifyScale(text)

    return {
      complexity,
      type,
      scale,
      // Derived: how many agents and what tier of architecture
      agentBudget:         this._agentBudget(complexity),
      architectureTier:    this._archTier(complexity, scale),
      needsDatabase:       this._needsDatabase(text, complexity),
      needsBackend:        this._needsBackend(text, type, complexity),
      needsFrontend:       this._needsFrontend(text, type),
      needsAuth:           this._needsAuth(text),
      needsTests:          complexity !== 'trivial',
      needsDevOps:         complexity === 'complex' || scale === 'large',
      reasoning:           this._explain(complexity, type, scale),
    }
  }

  /**
   * Build the classifier summary string for agent prompts and logs.
   */
  static toSummary(classification) {
    return (
      `complexity:${classification.complexity} | ` +
      `type:${classification.type} | ` +
      `scale:${classification.scale} | ` +
      `tier:${classification.architectureTier} | ` +
      `agents:${classification.agentBudget}`
    )
  }

  // ── Private classifiers ───────────────────────────────────────────────────

  static _classifyComplexity(text) {
    if (TRIVIAL_SIGNALS.some(s => text.includes(s))) return 'trivial'
    if (COMPLEX_SIGNALS.some(s => text.includes(s))) return 'complex'
    if (MODERATE_SIGNALS.some(s => text.includes(s))) return 'moderate'
    if (SIMPLE_SIGNALS.some(s => text.includes(s)))   return 'simple'

    // Fallback: word count heuristic
    const wordCount = text.split(/\s+/).length
    if (wordCount <= 6)  return 'simple'
    if (wordCount <= 15) return 'moderate'
    return 'moderate'
  }

  static _classifyType(text) {
    if (STATIC_SIGNALS.some(s => text.includes(s)))     return 'static'
    if (AUTOMATION_SIGNALS.some(s => text.includes(s))) return 'automation'
    if (SYSTEM_SIGNALS.some(s => text.includes(s)))     return 'system'
    if (DYNAMIC_SIGNALS.some(s => text.includes(s)))    return 'dynamic'
    return 'dynamic'
  }

  static _classifyScale(text) {
    if (LARGE_SCALE_SIGNALS.some(s => text.includes(s))) return 'large'
    if (SMALL_SCALE_SIGNALS.some(s => text.includes(s))) return 'single-user'
    // Default to small unless markers say otherwise
    return 'small'
  }

  static _agentBudget(complexity) {
    return { trivial: 2, simple: 3, moderate: 5, complex: 8 }[complexity] || 5
  }

  static _archTier(complexity, scale) {
    if (complexity === 'trivial')                       return 'minimal'
    if (complexity === 'simple')                        return 'basic'
    if (complexity === 'moderate' && scale !== 'large') return 'standard'
    return 'production'
  }

  static _needsDatabase(text, complexity) {
    if (complexity === 'trivial') return false
    if (complexity === 'simple' && STATIC_SIGNALS.some(s => text.includes(s))) return false
    const dbSignals = ['save', 'store', 'persist', 'user', 'login', 'register', 'data', 'record', 'history', 'crud']
    return dbSignals.some(s => text.includes(s)) || complexity === 'complex' || complexity === 'moderate'
  }

  static _needsBackend(text, type, complexity) {
    if (type === 'static') return false
    if (complexity === 'trivial' && type !== 'automation') return false
    const backendSignals = ['api', 'backend', 'server', 'user', 'auth', 'database', 'crud', 'login']
    return backendSignals.some(s => text.includes(s)) || complexity !== 'trivial'
  }

  static _needsFrontend(text, type) {
    if (type === 'automation') return false
    const cliSignals = ['cli', 'script', 'command line', 'terminal', 'batch']
    if (cliSignals.some(s => text.includes(s))) return false
    return true
  }

  static _needsAuth(text) {
    const authSignals = ['login', 'register', 'auth', 'user account', 'sign in', 'sign up', 'password', 'session', 'jwt']
    return authSignals.some(s => text.includes(s))
  }

  static _explain(complexity, type, scale) {
    const reasons = []
    if (complexity === 'trivial') reasons.push('minimal scope — no database or auth needed')
    if (complexity === 'simple')  reasons.push('lightweight app — basic data layer sufficient')
    if (complexity === 'complex') reasons.push('full production architecture required')
    if (type === 'static')        reasons.push('static output only — no server needed')
    if (type === 'automation')    reasons.push('CLI/script — no UI or backend needed')
    if (scale === 'large')        reasons.push('large scale — production-grade infrastructure')
    return reasons.join('; ') || 'standard assessment'
  }
}
