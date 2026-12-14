/**
 * GlobalBrain — Cross-project shared intelligence for ForgeAI.
 *
 * Extends ForgeIntelligence with three capabilities the existing system lacks:
 *
 *   1. PATTERN PROMOTION
 *      When a code pattern is used successfully across 3+ projects → promoted
 *      to "golden pattern" status and injected into every relevant build.
 *
 *   2. FAILURE CORRELATION
 *      Tracks which errors co-occur across projects. If "EADDRINUSE always
 *      follows docker-compose port conflicts" → preemptively warn the DevOps agent.
 *
 *   3. REUSABLE MODULE LIBRARY
 *      Complete, tested, production-grade modules that have been extracted
 *      from successful builds. When a new project needs auth, the GlobalBrain
 *      injects the proven auth module instead of generating from scratch.
 *
 * ── PERSISTENCE ─────────────────────────────────────────────────────────────
 *   ~/.ai-office/global-brain/
 *     patterns.json        — all tracked patterns with usage metadata
 *     failures.json        — co-occurring error pairs
 *     modules.json         — proven reusable module signatures
 *     correlations.json    — cross-project decision correlations
 *
 * ── PROMOTION THRESHOLDS ────────────────────────────────────────────────────
 *   GOLDEN_THRESHOLD     = 3 successful uses → promote to golden
 *   DEPRECATION_THRESHOLD= 2 consecutive failures → deprecate
 *   CORRELATION_MIN_SUPPORT = 3 occurrences to establish a correlation
 */

import path   from 'path'
import fs     from 'fs/promises'
import { existsSync } from 'fs'
import os     from 'os'
import crypto from 'crypto'

// ── Config ─────────────────────────────────────────────────────────────────────

const STORE_DIR              = path.join(os.homedir(), '.ai-office', 'global-brain')
const GOLDEN_THRESHOLD       = 3
const DEPRECATION_THRESHOLD  = 2
const CORRELATION_MIN_SUPPORT= 3
const MAX_PATTERNS           = 500
const MAX_FAILURES           = 200

// ── GlobalBrain ────────────────────────────────────────────────────────────────

export class GlobalBrain {
  constructor() {
    this._patterns     = new Map()   // patternId → PatternRecord
    this._failures     = new Map()   // errorFingerprint → FailureRecord
    this._modules      = new Map()   // moduleKey → ModuleRecord
    this._correlations = new Map()   // 'A→B' → CorrelationRecord
    this._loaded       = false
  }

  // ── Init ─────────────────────────────────────────────────────────────────────

  async initialize() {
    if (this._loaded) return
    try {
      await fs.mkdir(STORE_DIR, { recursive: true })
      await Promise.all([
        this._loadFile('patterns',     this._patterns),
        this._loadFile('failures',     this._failures),
        this._loadFile('modules',      this._modules),
        this._loadFile('correlations', this._correlations),
      ])
      this._loaded = true
    } catch { /* start fresh if load fails */ }
  }

  // ── Pattern tracking ──────────────────────────────────────────────────────────

  /**
   * Record that a code pattern was used in a build.
   *
   * @param {string} patternKey   — e.g. 'jwt-auth-middleware', 'prisma-pagination'
   * @param {string} role         — 'backend' | 'frontend' | ...
   * @param {string} framework    — 'express' | 'react' | ...
   * @param {boolean} succeeded   — did this build ultimately pass QA?
   * @param {number}  score       — final quality score (0–10)
   */
  recordPatternUsage(patternKey, role, framework, succeeded, score = 0) {
    const id      = _patternId(patternKey, role, framework)
    const existing = this._patterns.get(id)

    if (existing) {
      existing.usageCount++
      existing.lastUsed = Date.now()
      if (succeeded) {
        existing.successCount++
        existing.consecutiveFailures = 0
        if (score > 0) {
          existing.avgScore = ((existing.avgScore * (existing.successCount - 1)) + score) / existing.successCount
        }
      } else {
        existing.consecutiveFailures = (existing.consecutiveFailures || 0) + 1
      }
      existing.status = this._computeStatus(existing)
    } else {
      this._patterns.set(id, {
        id, patternKey, role, framework,
        usageCount:           1,
        successCount:         succeeded ? 1 : 0,
        consecutiveFailures:  succeeded ? 0 : 1,
        avgScore:             score,
        status:               'candidate',   // candidate → stable → golden | deprecated
        promotedAt:           null,
        firstUsed:            Date.now(),
        lastUsed:             Date.now(),
      })
    }

    this._save('patterns').catch(() => {})
  }

  /**
   * Get all golden patterns for a given role.
   * Returns patterns sorted by avgScore DESC.
   *
   * @param {string} role
   * @param {string} [framework]
   * @returns {PatternRecord[]}
   */
  getGoldenPatterns(role, framework = null) {
    return [...this._patterns.values()]
      .filter(p =>
        p.status === 'golden' &&
        p.role   === role &&
        (!framework || p.framework === framework)
      )
      .sort((a, b) => b.avgScore - a.avgScore)
      .slice(0, 10)
  }

  /**
   * Get candidate + stable patterns suitable for a role.
   * Used when golden patterns aren't available yet.
   */
  getRelevantPatterns(role, framework = null, limit = 5) {
    return [...this._patterns.values()]
      .filter(p =>
        p.status !== 'deprecated' &&
        p.role === role &&
        (!framework || p.framework === framework) &&
        p.usageCount >= 1
      )
      .sort((a, b) => {
        const scoreA = (b.successCount / Math.max(b.usageCount, 1)) * b.avgScore
        const scoreB = (a.successCount / Math.max(a.usageCount, 1)) * a.avgScore
        return scoreA - scoreB
      })
      .slice(0, limit)
  }

  // ── Failure correlation ───────────────────────────────────────────────────────

  /**
   * Record a runtime error that occurred in a build.
   *
   * @param {string} errorType     — 'import' | 'runtime' | 'network' | ...
   * @param {string} errorCode     — 'TypeError' | 'EADDRINUSE' | ...
   * @param {string} context       — what was being built (e.g. 'docker-compose-setup')
   * @param {string} [prevContext] — what was built just before (correlation)
   */
  recordFailure(errorType, errorCode, context, prevContext = null) {
    const fp = _failureFingerprint(errorType, errorCode)
    const existing = this._failures.get(fp)

    if (existing) {
      existing.count++
      existing.lastSeen = Date.now()
      existing.contexts.push(context)
      if (existing.contexts.length > 20) existing.contexts.shift()
    } else {
      this._failures.set(fp, {
        fp, errorType, errorCode, context,
        count:    1,
        firstSeen: Date.now(),
        lastSeen:  Date.now(),
        contexts:  [context],
        correlates: {},
      })
    }

    // Track correlation: prevContext → this error
    if (prevContext) {
      const corrKey = `${prevContext}→${fp}`
      const corr    = this._correlations.get(corrKey)
      if (corr) {
        corr.support++
        corr.lastSeen = Date.now()
      } else {
        this._correlations.set(corrKey, {
          antecedent: prevContext,
          consequent: fp,
          support:    1,
          confidence: 0,
          firstSeen:  Date.now(),
          lastSeen:   Date.now(),
        })
      }
    }

    this._save('failures').catch(() => {})
    this._save('correlations').catch(() => {})
  }

  /**
   * Get preemptive warnings based on what is about to be built.
   * E.g. if building docker-compose, warn about common port conflicts.
   *
   * @param {string} context    — what is about to be built
   * @returns {PreemptiveWarning[]}
   */
  getPreemptiveWarnings(context) {
    const warnings = []

    for (const [key, corr] of this._correlations.entries()) {
      if (corr.antecedent !== context) continue
      if (corr.support < CORRELATION_MIN_SUPPORT) continue

      const failure = this._failures.get(corr.consequent)
      if (!failure) continue

      warnings.push({
        message:    `⚠️ Preemptive warning: ${failure.errorCode} (${failure.errorType}) often follows ${context} [seen ${corr.support}× across projects]`,
        errorType:  failure.errorType,
        errorCode:  failure.errorCode,
        support:    corr.support,
        suggestion: _getFailureSuggestion(failure.errorType, failure.errorCode),
      })
    }

    return warnings.sort((a, b) => b.support - a.support)
  }

  // ── Reusable module library ───────────────────────────────────────────────────

  /**
   * Register a proven module extracted from a successful build.
   *
   * @param {string} moduleKey     — 'auth:jwt-rbac', 'billing:stripe-sub'
   * @param {string} description   — human-readable description
   * @param {number} qualityScore  — 0–10 quality score from QA
   * @param {object} metadata      — { framework, dependencies, patterns }
   */
  registerModule(moduleKey, description, qualityScore, metadata = {}) {
    const existing = this._modules.get(moduleKey)

    if (existing) {
      existing.usageCount++
      existing.avgQuality = ((existing.avgQuality * (existing.usageCount - 1)) + qualityScore) / existing.usageCount
      existing.lastUsed   = Date.now()
    } else {
      this._modules.set(moduleKey, {
        moduleKey, description,
        avgQuality:  qualityScore,
        usageCount:  1,
        metadata,
        firstSeen:   Date.now(),
        lastUsed:    Date.now(),
      })
    }

    this._save('modules').catch(() => {})
  }

  /**
   * Get proven modules matching a module type.
   *
   * @param {string} moduleType  — 'auth' | 'billing' | 'dashboard' | ...
   * @param {string} [framework]
   * @returns {ModuleRecord[]}
   */
  getProvenModules(moduleType, framework = null) {
    return [...this._modules.values()]
      .filter(m => {
        const keyMatch = m.moduleKey.startsWith(moduleType)
        const fwMatch  = !framework || m.metadata?.framework === framework
        return keyMatch && fwMatch && m.avgQuality >= 7.0 && m.usageCount >= 2
      })
      .sort((a, b) => b.avgQuality - a.avgQuality)
  }

  // ── Prompt section builder ────────────────────────────────────────────────────

  /**
   * Build a context section for injection into agent prompts.
   *
   * @param {string} role       — agent role
   * @param {string} framework  — locked framework
   * @param {string} module     — current module being built (e.g. 'auth')
   * @returns {string}
   */
  buildPromptSection(role, framework, module) {
    const sections = []

    // Golden patterns
    const golden = this.getGoldenPatterns(role, framework)
    if (golden.length > 0) {
      sections.push(
        `[GLOBAL BRAIN — GOLDEN PATTERNS for ${role.toUpperCase()}]\n` +
        golden.slice(0, 3).map(p =>
          `  • ${p.patternKey} — used ${p.usageCount}× | avg score: ${p.avgScore.toFixed(1)}/10`
        ).join('\n')
      )
    }

    // Preemptive warnings
    const warnings = this.getPreemptiveWarnings(`${role}-${module}`)
    if (warnings.length > 0) {
      sections.push(
        `[GLOBAL BRAIN — PREEMPTIVE WARNINGS]\n` +
        warnings.slice(0, 3).map(w => `  ${w.message}\n  Fix: ${w.suggestion}`).join('\n\n')
      )
    }

    // Proven modules
    const provenMods = this.getProvenModules(module, framework)
    if (provenMods.length > 0) {
      sections.push(
        `[GLOBAL BRAIN — PROVEN MODULE: ${module.toUpperCase()}]\n` +
        `  This module has been built successfully ${provenMods[0].usageCount}× (avg quality: ${provenMods[0].avgQuality.toFixed(1)}/10)\n` +
        `  Known working approach: ${provenMods[0].description}`
      )
    }

    return sections.join('\n\n')
  }

  // ── Statistics ────────────────────────────────────────────────────────────────

  getStats() {
    const patterns     = [...this._patterns.values()]
    const golden       = patterns.filter(p => p.status === 'golden')
    const deprecated   = patterns.filter(p => p.status === 'deprecated')
    const failures     = [...this._failures.values()]
    const modules      = [...this._modules.values()]
    const correlations = [...this._correlations.values()]
      .filter(c => c.support >= CORRELATION_MIN_SUPPORT)

    return {
      patterns:     { total: patterns.length, golden: golden.length, deprecated: deprecated.length },
      failures:     { total: failures.length, correlations: correlations.length },
      modules:      { total: modules.length, proven: modules.filter(m => m.usageCount >= 2).length },
    }
  }

  // ── Persistence ───────────────────────────────────────────────────────────────

  async _loadFile(name, targetMap) {
    const filePath = path.join(STORE_DIR, `${name}.json`)
    if (!existsSync(filePath)) return
    try {
      const raw  = await fs.readFile(filePath, 'utf-8')
      const data = JSON.parse(raw)
      for (const [k, v] of Object.entries(data)) {
        targetMap.set(k, v)
      }
    } catch { /* ignore corrupt file */ }
  }

  async _save(name) {
    await fs.mkdir(STORE_DIR, { recursive: true })
    const map = name === 'patterns'     ? this._patterns
              : name === 'failures'     ? this._failures
              : name === 'modules'      ? this._modules
              : this._correlations

    const obj = {}
    for (const [k, v] of map.entries()) {
      obj[k] = v
    }
    await fs.writeFile(path.join(STORE_DIR, `${name}.json`), JSON.stringify(obj, null, 2), 'utf-8')
  }

  // ── Internal ──────────────────────────────────────────────────────────────────

  _computeStatus(record) {
    if (record.consecutiveFailures >= DEPRECATION_THRESHOLD) return 'deprecated'
    if (record.successCount >= GOLDEN_THRESHOLD && record.avgScore >= 7.5) return 'golden'
    if (record.successCount >= 1) return 'stable'
    return 'candidate'
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function _patternId(key, role, framework) {
  return crypto.createHash('sha256')
    .update(`${key}:${role}:${framework}`)
    .digest('hex')
    .slice(0, 16)
}

function _failureFingerprint(errorType, errorCode) {
  return crypto.createHash('sha256')
    .update(`${errorType}:${errorCode}`)
    .digest('hex')
    .slice(0, 12)
}

function _getFailureSuggestion(errorType, errorCode) {
  const suggestions = {
    'EADDRINUSE':    'Use findFreePort() before app.listen() — never hardcode port 3000',
    'MODULE_NOT_FOUND': 'Add .js extension to all local imports in ESM projects',
    'ECONNREFUSED':  'Wait for database to be ready before starting the app — add retry logic',
    'TypeError':     'Add null checks before accessing nested properties',
    'SyntaxError':   'Validate JSON.parse inputs with try/catch',
  }
  return suggestions[errorCode] || `Add defensive error handling around ${errorType} operations`
}

// Singleton
export const globalBrain = new GlobalBrain()
