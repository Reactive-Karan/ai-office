/**
 * ChromaMemory — ChromaDB client + collection management for ForgeAI.
 *
 * This is the SECONDARY memory layer. Project Brain is always the
 * source of truth. ChromaDB provides semantic search on top of it.
 *
 * Architecture:
 *   ┌─────────────────────────────────────────────────────────────┐
 *   │                    FOUR COLLECTIONS                          │
 *   │                                                              │
 *   │  forge_patterns      — reusable engineering solutions        │
 *   │  forge_code_snippets — high-quality code fragments          │
 *   │  forge_past_projects — past build summaries + outcomes      │
 *   │  forge_errors_fixes  — problem → root cause → fix pairs     │
 *   └─────────────────────────────────────────────────────────────┘
 *         ↕ connects to http://localhost:8000 (chroma run)
 *
 * METADATA TYPES (ChromaDB requirement): string | int | float ONLY.
 * Arrays are serialized as comma-separated strings.
 * Booleans are stored as int (1 / 0).
 *
 * Graceful degradation: if the ChromaDB server is not running,
 * this module is a no-op. The main system continues unaffected.
 *
 * Setup:
 *   pip install chromadb
 *   chroma run --host localhost --port 8000
 */

import { ChromaClient }         from 'chromadb'
import crypto                   from 'crypto'
import { EmbeddingPipeline, ForgeEmbeddingFunction } from './EmbeddingPipeline.js'

const CHROMA_URL = process.env.CHROMA_URL || 'http://localhost:8000'

// ── Collection names ────────────────────────────────────────────────────────
export const COLLECTIONS = {
  PATTERNS:      'forge_patterns',
  CODE_SNIPPETS: 'forge_code_snippets',
  PAST_PROJECTS: 'forge_past_projects',
  ERRORS_FIXES:  'forge_errors_fixes',
}

// ── Metadata schemas (documentation + defaults) ────────────────────────────
// Every document in a collection MUST include all these fields.
// Missing fields cause ChromaDB `where` filters to silently skip documents.

export const PATTERN_META_DEFAULTS = {
  pattern_type:   'general',     // auth|crud|queue|validation|error_handling|deployment|caching|api_design|data_modeling
  role:           'backend',     // backend|frontend|architect|devops|qa
  stack:          '',            // comma-separated: "express,mongoose,jwt"
  complexity:     'moderate',    // trivial|simple|moderate|complex
  confidence:     0.60,          // 0.0–1.0
  usage_count:    1,
  success_rate:   0.70,          // 0.0–1.0
  source:         'learned',     // builtin|learned|extracted
  created_at:     '',
  last_used:      '',
}

export const SNIPPET_META_DEFAULTS = {
  framework:      '',            // express|fastapi|react|nextjs|django|nestjs
  language:       'javascript',  // javascript|typescript|python
  purpose:        'general',     // auth_middleware|validation|error_handler|crud_route|component|docker|test|schema
  role:           'backend',     // backend|frontend|architect|devops|qa
  quality_score:  7.0,           // 0.0–10.0
  confidence:     0.60,
  usage_count:    1,
  success_rate:   0.70,
  tags:           '',            // comma-separated: "auth,middleware,jwt"
  created_at:     '',
  last_used:      '',
}

export const PROJECT_META_DEFAULTS = {
  project_type:     'crud',      // saas|crud|api|landing|dashboard|automation
  complexity:       'moderate',  // trivial|simple|moderate|complex
  framework:        '',
  database:         '',
  frontend_fw:      '',          // react|vue|nextjs|vanilla
  final_score:      0.0,
  total_iterations: 1,
  stable:           0,           // int: 1=stable, 0=unstable
  has_auth:         0,
  has_tests:        0,
  has_devops:       0,
  created_at:       '',
}

export const ERROR_META_DEFAULTS = {
  error_type:       'general',   // crash|validation|timeout|auth_error|db_error|missing_impl|scope_violation
  agent_role:       'backend',   // which agent produced this error
  framework:        '',
  severity:         'medium',    // high|medium|low
  fix_success:      0,           // int: 1=fix worked, 0=fix failed/unknown
  occurrence_count: 1,
  created_at:       '',
}

// ── ChromaMemory ─────────────────────────────────────────────────────────────

export class ChromaMemory {
  constructor() {
    this._client     = null
    this._available  = false
    this._connecting = false
    this._collections  = {}   // name → ChromaDB collection handle
    this._embedFunc    = null  // ForgeEmbeddingFunction or null (server-side embeddings)
    this._embedProvider = null // 'ollama' | 'openai' | 'server' | null
  }

  // ── Lifecycle ──────────────────────────────────────────────────────────────

  /**
   * Connect to ChromaDB server and initialize all four collections.
   * Safe to call multiple times (idempotent).
   * Returns true if connected, false if server unavailable.
   */
  async initialize() {
    if (this._available) return true
    if (this._connecting) return false

    this._connecting = true
    try {
      this._client = new ChromaClient({ path: CHROMA_URL })

      // Heartbeat to confirm server is reachable
      await this._client.heartbeat()

      // ── Embedding provider detection ────────────────────────────────────
      // Detect Ollama/OpenAI in parallel with collection creation.
      // If a provider is found, use ForgeEmbeddingFunction for all collections.
      // If none available, ChromaDB server handles embeddings (default all-MiniLM-L6-v2).
      const provider = await EmbeddingPipeline.detect()
      if (provider) {
        this._embedFunc     = new ForgeEmbeddingFunction()
        this._embedProvider = provider
      } else {
        this._embedFunc     = null   // let ChromaDB server handle it
        this._embedProvider = 'server'
      }

      // Initialize all four collections (with or without custom EF)
      await Promise.all([
        this._initCollection(COLLECTIONS.PATTERNS,      { 'hnsw:space': 'cosine' }),
        this._initCollection(COLLECTIONS.CODE_SNIPPETS, { 'hnsw:space': 'cosine' }),
        this._initCollection(COLLECTIONS.PAST_PROJECTS, { 'hnsw:space': 'cosine' }),
        this._initCollection(COLLECTIONS.ERRORS_FIXES,  { 'hnsw:space': 'cosine' }),
      ])

      this._available = true
      console.log(
        `[ChromaMemory] Connected to ${CHROMA_URL} — 4 collections ready | ` +
        `embeddings: ${this._embedProvider}${provider ? ` (${EmbeddingPipeline.toString()})` : ' (server-side)'}`
      )
      return true
    } catch (err) {
      this._available = false
      // Not a fatal error — system works without ChromaDB
      console.warn(`[ChromaMemory] ChromaDB not available (${err.message}) — semantic search disabled`)
      return false
    } finally {
      this._connecting = false
    }
  }

  get available() { return this._available }

  // ── UPSERT — forge_patterns ───────────────────────────────────────────────

  /**
   * Store or update a reusable engineering pattern.
   *
   * @param {object} pattern
   * @param {string} pattern.title         — "JWT auth middleware (Express)"
   * @param {string} pattern.description   — what this pattern does
   * @param {string} pattern.pattern_type  — auth|crud|validation|...
   * @param {string} pattern.role          — which agent role uses this
   * @param {string[]} pattern.stack       — ["express", "mongoose"]
   * @param {string} pattern.complexity
   * @param {number} pattern.confidence    — 0.0–1.0
   * @param {number} pattern.usage_count
   * @param {number} pattern.success_rate
   * @param {string} pattern.source        — builtin|learned|extracted
   */
  async storePattern(pattern) {
    if (!this._available) return null

    const id = _hash(`pattern:${pattern.role}:${pattern.pattern_type}:${pattern.title}`)
    const doc = `${pattern.title}. ${pattern.description}. Tags: ${(pattern.stack || []).join(', ')}`

    const meta = _merge(PATTERN_META_DEFAULTS, {
      pattern_type: pattern.pattern_type || 'general',
      role:         pattern.role         || 'backend',
      stack:        _arr(pattern.stack),
      complexity:   pattern.complexity   || 'moderate',
      confidence:   _float(pattern.confidence, 0.60),
      usage_count:  _int(pattern.usage_count, 1),
      success_rate: _float(pattern.success_rate, 0.70),
      source:       pattern.source       || 'learned',
      created_at:   _now(),
      last_used:    _now(),
    })

    return this._upsert(COLLECTIONS.PATTERNS, id, doc, meta)
  }

  /**
   * Reinforce a stored pattern after a successful use.
   * Increments usage_count and raises confidence (capped at 0.97).
   */
  async reinforcePattern(id) {
    if (!this._available) return

    try {
      const coll    = this._collections[COLLECTIONS.PATTERNS]
      const results = await coll.get({ ids: [id], include: ['metadatas'] })
      if (!results.metadatas?.[0]) return

      const current = results.metadatas[0]
      await coll.update({
        ids:       [id],
        metadatas: [{
          ...current,
          usage_count:  (current.usage_count || 1) + 1,
          confidence:   Math.min(0.97, (current.confidence || 0.60) + 0.03),
          success_rate: Math.min(1.0,  (current.success_rate || 0.70) + 0.02),
          last_used:    _now(),
        }],
      })
    } catch (err) {
      console.warn(`[ChromaMemory] reinforcePattern failed: ${err.message}`)
    }
  }

  // ── UPSERT — forge_code_snippets ─────────────────────────────────────────

  /**
   * Store a high-quality code snippet.
   *
   * @param {object} snippet
   * @param {string} snippet.code          — the actual code (will be truncated to 3000 chars)
   * @param {string} snippet.framework     — express|fastapi|react|...
   * @param {string} snippet.language      — javascript|typescript|python
   * @param {string} snippet.purpose       — auth_middleware|validation|crud_route|component|...
   * @param {string} snippet.role          — backend|frontend|...
   * @param {number} snippet.quality_score — 0–10 (only store if >= 6.0)
   * @param {string[]} snippet.tags
   * @param {number} snippet.confidence
   */
  async storeCodeSnippet(snippet) {
    if (!this._available) return null

    // Only store high-quality code
    const quality = _float(snippet.quality_score, 0)
    if (quality < 6.0) return null

    // ID based on framework + purpose + first 200 chars of code hash
    const id = _hash(`snippet:${snippet.framework}:${snippet.purpose}:${(snippet.code || '').slice(0, 200)}`)
    const doc = `${snippet.purpose} (${snippet.framework}/${snippet.language}): ${(snippet.code || '').slice(0, 2000)}`

    const meta = _merge(SNIPPET_META_DEFAULTS, {
      framework:     snippet.framework     || '',
      language:      snippet.language      || 'javascript',
      purpose:       snippet.purpose       || 'general',
      role:          snippet.role          || 'backend',
      quality_score: quality,
      confidence:    _float(snippet.confidence, 0.60),
      usage_count:   1,
      success_rate:  _float(snippet.success_rate, 0.70),
      tags:          _arr(snippet.tags),
      created_at:    _now(),
      last_used:     _now(),
    })

    return this._upsert(COLLECTIONS.CODE_SNIPPETS, id, doc, meta)
  }

  // ── UPSERT — forge_past_projects ─────────────────────────────────────────

  /**
   * Store the summary of a completed project build.
   *
   * @param {string} jobId
   * @param {string} goal
   * @param {object} projectConfig
   * @param {object} engineResult    — { finalScore, iterations, stable }
   * @param {object} brainSummary    — serialized ProjectBrain state
   */
  async storeProjectSummary(jobId, goal, projectConfig = {}, engineResult = {}, brainSummary = {}) {
    if (!this._available) return null

    const id = _hash(`project:${jobId}`)

    // Build a rich text document the embedding model can index
    const archSummary = brainSummary.arch
      ? `${brainSummary.arch.modelsCount} models, ${brainSummary.arch.routesCount} routes`
      : ''
    const doc = [
      `Goal: ${goal.slice(0, 300)}`,
      `Stack: ${projectConfig.framework || '?'} + ${projectConfig.database || '?'} + ${projectConfig.frontend || 'react'}`,
      `Auth: ${projectConfig.auth || 'none'} | ORM: ${projectConfig.orm || 'none'}`,
      `Result: ${engineResult.finalScore || 0}/10 | Iterations: ${engineResult.totalIterations || 1} | Stable: ${engineResult.stable ? 'yes' : 'no'}`,
      archSummary ? `Architecture: ${archSummary}` : '',
    ].filter(Boolean).join('. ')

    const meta = _merge(PROJECT_META_DEFAULTS, {
      project_type:     projectConfig.projectType   || 'crud',
      complexity:       projectConfig.classification?.complexity || 'moderate',
      framework:        projectConfig.framework      || '',
      database:         projectConfig.database       || '',
      frontend_fw:      projectConfig.frontend       || 'react',
      final_score:      _float(engineResult.finalScore, 0),
      total_iterations: _int(engineResult.totalIterations, 1),
      stable:           engineResult.stable ? 1 : 0,
      has_auth:         projectConfig.auth ? 1 : 0,
      has_tests:        brainSummary.arch?.routesCount > 0 ? 1 : 0,
      has_devops:       projectConfig.deployment ? 1 : 0,
      created_at:       _now(),
    })

    return this._upsert(COLLECTIONS.PAST_PROJECTS, id, doc, meta)
  }

  // ── UPSERT — forge_errors_fixes ───────────────────────────────────────────

  /**
   * Store an error + fix pair to prevent repeated mistakes.
   *
   * @param {object} errorFix
   * @param {string} errorFix.problem       — what went wrong
   * @param {string} errorFix.root_cause    — why it happened
   * @param {string} errorFix.fix_applied   — what fixed it
   * @param {string} errorFix.error_type    — crash|validation|auth_error|...
   * @param {string} errorFix.agent_role
   * @param {string} errorFix.framework
   * @param {string} errorFix.severity
   * @param {boolean} errorFix.fix_success
   */
  async storeErrorFix(errorFix) {
    if (!this._available) return null

    const id = _hash(`error:${errorFix.agent_role}:${errorFix.error_type}:${(errorFix.problem || '').slice(0, 100)}`)
    const doc = [
      `Problem: ${errorFix.problem || ''}`,
      `Root cause: ${errorFix.root_cause || ''}`,
      `Fix: ${errorFix.fix_applied || ''}`,
    ].join(' | ')

    const meta = _merge(ERROR_META_DEFAULTS, {
      error_type:       errorFix.error_type    || 'general',
      agent_role:       errorFix.agent_role    || 'backend',
      framework:        errorFix.framework     || '',
      severity:         errorFix.severity      || 'medium',
      fix_success:      errorFix.fix_success   ? 1 : 0,
      occurrence_count: 1,
      created_at:       _now(),
    })

    // If record exists, increment occurrence_count
    try {
      const coll    = this._collections[COLLECTIONS.ERRORS_FIXES]
      const results = await coll.get({ ids: [id], include: ['metadatas'] })
      if (results.metadatas?.[0]) {
        await coll.update({
          ids:       [id],
          metadatas: [{ ...results.metadatas[0], occurrence_count: (results.metadatas[0].occurrence_count || 1) + 1 }],
        })
        return id
      }
    } catch { /* first time — fall through to upsert */ }

    return this._upsert(COLLECTIONS.ERRORS_FIXES, id, doc, meta)
  }

  // ── QUERY ─────────────────────────────────────────────────────────────────

  /**
   * Query the forge_patterns collection.
   *
   * @param {string}   queryText        — natural language description of what's needed
   * @param {object}   filters          — ChromaDB `where` clause
   * @param {number}   nResults         — max results to return (default 5)
   * @param {number}   minConfidence    — minimum confidence threshold (default 0.55)
   * @returns {QueryResult[]}
   */
  async queryPatterns(queryText, filters = {}, nResults = 5, minConfidence = 0.55) {
    return this._query(COLLECTIONS.PATTERNS, queryText, filters, nResults, minConfidence, 'confidence')
  }

  /**
   * Query the forge_code_snippets collection.
   *
   * @param {string}   queryText
   * @param {object}   filters
   * @param {number}   nResults
   * @param {number}   minQuality       — minimum quality_score (default 6.0)
   */
  async queryCodeSnippets(queryText, filters = {}, nResults = 4, minQuality = 6.0) {
    const qualityFilters = _mergeWhere(filters, { quality_score: { $gte: minQuality } })
    return this._query(COLLECTIONS.CODE_SNIPPETS, queryText, qualityFilters, nResults, 0, 'quality_score')
  }

  /**
   * Query the forge_past_projects collection.
   *
   * @param {string}   queryText
   * @param {object}   filters
   * @param {number}   nResults
   * @param {number}   minScore         — minimum final_score (default 7.0)
   */
  async queryPastProjects(queryText, filters = {}, nResults = 3, minScore = 7.0) {
    const scoreFilters = _mergeWhere(filters, { final_score: { $gte: minScore } })
    return this._query(COLLECTIONS.PAST_PROJECTS, queryText, scoreFilters, nResults, 0, 'final_score')
  }

  /**
   * Query the forge_errors_fixes collection.
   *
   * @param {string}   queryText
   * @param {object}   filters
   * @param {number}   nResults
   */
  async queryErrorFixes(queryText, filters = {}, nResults = 4) {
    const fixFilters = _mergeWhere(filters, { fix_success: { $eq: 1 } })
    return this._query(COLLECTIONS.ERRORS_FIXES, queryText, fixFilters, nResults, 0, 'occurrence_count')
  }

  // ── Diagnostics ───────────────────────────────────────────────────────────

  /**
   * Return collection counts for logging.
   */
  async getStats() {
    if (!this._available) return { available: false }

    try {
      const counts = await Promise.all(
        Object.values(COLLECTIONS).map(async name => {
          const coll  = this._collections[name]
          const count = await coll.count()
          return [name, count]
        })
      )
      return {
        available:      true,
        url:            CHROMA_URL,
        embedProvider:  this._embedProvider,
        embedModel:     this._embedProvider !== 'server' ? EmbeddingPipeline.provider : 'server-side',
        cacheStats:     EmbeddingPipeline.cacheStats,
        collections:    Object.fromEntries(counts),
        total:          counts.reduce((sum, [, c]) => sum + c, 0),
      }
    } catch (err) {
      return { available: false, error: err.message }
    }
  }

  // ── Internal ──────────────────────────────────────────────────────────────

  async _initCollection(name, metadata = {}) {
    const opts = { name, metadata }
    // Only pass embeddingFunction when we have a custom provider.
    // IMPORTANT: once a collection is created with a specific EF dimension
    // (e.g. Ollama 768-dim), all future operations must use the same EF.
    // Mixing EF and server-side embeddings on the same collection breaks queries.
    if (this._embedFunc) {
      opts.embeddingFunction = this._embedFunc
    }
    this._collections[name] = await this._client.getOrCreateCollection(opts)
  }

  async _upsert(collectionName, id, document, meta) {
    try {
      const coll = this._collections[collectionName]
      await coll.upsert({ ids: [id], documents: [document], metadatas: [meta] })
      return id
    } catch (err) {
      console.warn(`[ChromaMemory] upsert(${collectionName}) failed: ${err.message}`)
      return null
    }
  }

  async _query(collectionName, queryText, where, nResults, _unused, _rankBy) {
    if (!this._available || !queryText) return []

    try {
      const coll    = this._collections[collectionName]
      const count   = await coll.count()
      if (count === 0) return []

      const params = {
        queryTexts: [queryText],
        nResults:   Math.min(nResults, count),
        include:    ['documents', 'metadatas', 'distances'],
      }

      // Only add where clause when we have filters (empty {} causes Chroma errors)
      if (Object.keys(where).length > 0) {
        params.where = where
      }

      const results = await coll.query(params)

      // Flatten results into an array of hit objects
      const hits = []
      const ids       = results.ids?.[0]       || []
      const docs      = results.documents?.[0]  || []
      const metas     = results.metadatas?.[0]  || []
      const distances = results.distances?.[0]  || []

      for (let i = 0; i < ids.length; i++) {
        hits.push({
          id:           ids[i],
          document:     docs[i],
          metadata:     metas[i],
          // distance is cosine distance (0 = identical, 2 = opposite)
          // convert to similarity score 0–1
          similarity:   _distToSimilarity(distances[i]),
        })
      }

      return hits
    } catch (err) {
      // Silently degrade — ChromaDB errors should never surface to users
      console.warn(`[ChromaMemory] query(${collectionName}) failed: ${err.message}`)
      return []
    }
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function _hash(text) {
  return crypto.createHash('md5').update(text).digest('hex')
}

function _arr(val) {
  if (!val) return ''
  if (Array.isArray(val)) return val.filter(Boolean).join(',')
  return String(val)
}

function _float(val, def) {
  const n = parseFloat(val)
  return isNaN(n) ? def : n
}

function _int(val, def) {
  const n = parseInt(val, 10)
  return isNaN(n) ? def : n
}

function _now() {
  return new Date().toISOString()
}

function _merge(defaults, overrides) {
  return { ...defaults, ...overrides }
}

/**
 * Merge an existing `where` clause with additional filters.
 * Handles empty objects and combines using $and.
 */
function _mergeWhere(existing, additional) {
  const eKeys = Object.keys(existing)
  const aKeys = Object.keys(additional)

  if (eKeys.length === 0) return additional
  if (aKeys.length === 0) return existing

  // Both have filters — combine with $and
  const conditions = []
  for (const [k, v] of Object.entries(existing))   conditions.push({ [k]: v })
  for (const [k, v] of Object.entries(additional)) conditions.push({ [k]: v })

  return { $and: conditions }
}

function _distToSimilarity(distance) {
  // cosine distance [0, 2] → similarity [1, -1] → clamp [0, 1]
  return Math.max(0, Math.min(1, 1 - distance / 2))
}

// ── Singleton ─────────────────────────────────────────────────────────────────

export const chromaMemory = new ChromaMemory()
