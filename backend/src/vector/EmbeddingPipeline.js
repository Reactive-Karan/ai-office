/**
 * EmbeddingPipeline — Managed embedding generation for ForgeAI.
 *
 * Provides a two-tier embedding stack with LRU cache, so vector
 * operations are fast and free from external dependency version hell.
 *
 *   Tier 1: Ollama  (local, default)          — nomic-embed-text (768-dim)
 *   Tier 2: OpenAI  (cloud, opt-in via ENV)   — text-embedding-3-small (1536-dim)
 *   Tier 3: None    (graceful degradation)    — let ChromaDB server handle it
 *
 * Direct HTTP — no `ollama` or `openai` npm packages required.
 *
 * ── LRU CACHE ────────────────────────────────────────────────────────────────
 *
 *   Keys   : SHA-256 hash of the input text
 *   Values : float32 embedding vectors (as regular JS number arrays)
 *   Size   : 500 entries (configurable via FORGE_EMBED_CACHE_SIZE)
 *   TTL    : 1 hour (configurable via FORGE_EMBED_CACHE_TTL_MS)
 *   Benefit: same code pattern (auth middleware, JWT validation, etc.) is
 *            never re-embedded across multiple jobs in the same process session
 *
 * ── USAGE ────────────────────────────────────────────────────────────────────
 *
 *   // Single text
 *   const vec = await EmbeddingPipeline.embed('JWT auth middleware for Express')
 *
 *   // Batch (more efficient, one HTTP round-trip)
 *   const vecs = await EmbeddingPipeline.embedBatch(['text1', 'text2'])
 *
 *   // ChromaDB EmbeddingFunction interface
 *   const ef = new ForgeEmbeddingFunction()
 *   const collection = await client.getOrCreateCollection({ name: '...', embeddingFunction: ef })
 *
 * ── ENV ───────────────────────────────────────────────────────────────────────
 *
 *   OLLAMA_URL                 default: http://localhost:11434
 *   FORGE_EMBED_MODEL          default: nomic-embed-text
 *   OPENAI_API_KEY             if set, used as Tier 2 fallback
 *   FORGE_EMBED_CACHE_SIZE     default: 500
 *   FORGE_EMBED_CACHE_TTL_MS   default: 3600000 (1 hour)
 *   FORGE_EMBED_TIMEOUT_MS     default: 5000 (5 seconds)
 */

import crypto from 'crypto'

// ── Config ────────────────────────────────────────────────────────────────────

const OLLAMA_URL    = process.env.OLLAMA_URL             || 'http://localhost:11434'
const EMBED_MODEL   = process.env.FORGE_EMBED_MODEL      || 'nomic-embed-text'
const OPENAI_KEY    = process.env.OPENAI_API_KEY         || ''
const OPENAI_MODEL  = process.env.FORGE_OPENAI_EMBED_MODEL || 'text-embedding-3-small'
const CACHE_SIZE    = parseInt(process.env.FORGE_EMBED_CACHE_SIZE   || '500', 10)
const CACHE_TTL     = parseInt(process.env.FORGE_EMBED_CACHE_TTL_MS || '3600000', 10)
const TIMEOUT_MS    = parseInt(process.env.FORGE_EMBED_TIMEOUT_MS   || '5000', 10)

// ── LRU Cache ─────────────────────────────────────────────────────────────────

class LRUCache {
  /**
   * @param {number} maxSize   — max entries before eviction
   * @param {number} ttlMs     — max age of a cache entry in milliseconds
   */
  constructor(maxSize = 500, ttlMs = 3600000) {
    this.maxSize = maxSize
    this.ttlMs   = ttlMs
    // Map preserves insertion order — oldest entry is first
    this._map = new Map()
    this.hits   = 0
    this.misses = 0
  }

  get(key) {
    const entry = this._map.get(key)
    if (!entry) { this.misses++; return null }

    // Evict if expired
    if (Date.now() - entry.ts > this.ttlMs) {
      this._map.delete(key)
      this.misses++
      return null
    }

    // Move to end = mark as recently used
    this._map.delete(key)
    this._map.set(key, entry)
    this.hits++
    return entry.value
  }

  set(key, value) {
    // If already present, delete first (will be re-inserted at end)
    if (this._map.has(key)) {
      this._map.delete(key)
    } else if (this._map.size >= this.maxSize) {
      // Evict oldest (first) entry
      const oldest = this._map.keys().next().value
      this._map.delete(oldest)
    }
    this._map.set(key, { value, ts: Date.now() })
  }

  has(key) {
    const entry = this._map.get(key)
    if (!entry) return false
    if (Date.now() - entry.ts > this.ttlMs) { this._map.delete(key); return false }
    return true
  }

  get size()  { return this._map.size }
  get ratio() { const t = this.hits + this.misses; return t ? (this.hits / t).toFixed(2) : '0.00' }

  clear() { this._map.clear(); this.hits = 0; this.misses = 0 }
}

const _cache = new LRUCache(CACHE_SIZE, CACHE_TTL)

// ── Provider state ────────────────────────────────────────────────────────────

let _ollamaAvailable  = null   // null = unknown, true/false = checked
let _openaiAvailable  = null
let _activeProvider   = null   // 'ollama' | 'openai' | null

// ── EmbeddingPipeline ─────────────────────────────────────────────────────────

export class EmbeddingPipeline {

  // ── Detection ─────────────────────────────────────────────────────────────

  /**
   * Probe both providers and return the active one.
   * Idempotent — only probes once per process lifetime.
   *
   * @returns {Promise<'ollama'|'openai'|null>}
   */
  static async detect() {
    if (_activeProvider !== null) return _activeProvider

    // Try Ollama first
    if (_ollamaAvailable === null) {
      _ollamaAvailable = await _probeOllama()
    }
    if (_ollamaAvailable) { _activeProvider = 'ollama'; return 'ollama' }

    // Try OpenAI next
    if (OPENAI_KEY) {
      if (_openaiAvailable === null) {
        _openaiAvailable = await _probeOpenAI()
      }
      if (_openaiAvailable) { _activeProvider = 'openai'; return 'openai' }
    }

    _activeProvider = null
    return null
  }

  /**
   * Force re-detection on next call (e.g. if Ollama was restarted).
   */
  static reset() {
    _ollamaAvailable = null
    _openaiAvailable = null
    _activeProvider  = null
  }

  static get provider()    { return _activeProvider }
  static get cacheStats()  { return { size: _cache.size, maxSize: CACHE_SIZE, hitRatio: _cache.ratio, hits: _cache.hits, misses: _cache.misses } }
  static get isAvailable() { return _activeProvider !== null }

  // ── Public embedding API ─────────────────────────────────────────────────

  /**
   * Embed a single text string.
   * Returns null if no provider is available.
   *
   * @param {string} text
   * @returns {Promise<number[]|null>}
   */
  static async embed(text) {
    if (!text?.trim()) return null

    const cacheKey = _cacheKey(text)
    const cached   = _cache.get(cacheKey)
    if (cached) return cached

    const provider = await EmbeddingPipeline.detect()
    if (!provider) return null

    let vec = null
    try {
      if (provider === 'ollama') {
        const result = await _ollamaEmbed([text])
        vec = result?.[0] || null
      } else if (provider === 'openai') {
        const result = await _openaiEmbed([text])
        vec = result?.[0] || null
      }
    } catch (err) {
      console.warn(`[EmbeddingPipeline] embed failed (${provider}): ${err.message}`)
      return null
    }

    if (vec) _cache.set(cacheKey, vec)
    return vec
  }

  /**
   * Embed a batch of texts. One HTTP round-trip for all.
   * Texts already in cache are served from cache without a network call.
   *
   * @param {string[]} texts
   * @returns {Promise<(number[]|null)[]>}
   */
  static async embedBatch(texts) {
    if (!texts?.length) return []

    const provider = await EmbeddingPipeline.detect()
    if (!provider) return texts.map(() => null)

    // Split into cached and uncached
    const results    = new Array(texts.length).fill(null)
    const uncachedIdx = []
    const uncachedTxt = []

    for (let i = 0; i < texts.length; i++) {
      const t = texts[i]?.trim()
      if (!t) continue
      const cached = _cache.get(_cacheKey(t))
      if (cached) {
        results[i] = cached
      } else {
        uncachedIdx.push(i)
        uncachedTxt.push(texts[i])
      }
    }

    if (uncachedTxt.length === 0) return results

    // Fetch uncached in a single batch request
    try {
      let vecs = null
      if (provider === 'ollama') {
        vecs = await _ollamaEmbed(uncachedTxt)
      } else if (provider === 'openai') {
        vecs = await _openaiEmbed(uncachedTxt)
      }

      if (vecs) {
        for (let j = 0; j < uncachedIdx.length; j++) {
          const vec = vecs[j]
          if (vec) {
            results[uncachedIdx[j]] = vec
            _cache.set(_cacheKey(uncachedTxt[j]), vec)
          }
        }
      }
    } catch (err) {
      console.warn(`[EmbeddingPipeline] embedBatch failed (${provider}): ${err.message}`)
    }

    return results
  }

  /**
   * Clear the embedding cache.
   * Useful in tests or after a model change.
   */
  static clearCache() { _cache.clear() }

  /**
   * Return a summary string for logging.
   */
  static toString() {
    return (
      `EmbeddingPipeline[provider:${_activeProvider || 'none'} ` +
      `model:${_activeProvider === 'ollama' ? EMBED_MODEL : _activeProvider === 'openai' ? OPENAI_MODEL : '-'} ` +
      `cache:${_cache.size}/${CACHE_SIZE} hitRatio:${_cache.ratio}]`
    )
  }
}

// ── ForgeEmbeddingFunction ────────────────────────────────────────────────────
// Implements the ChromaDB EmbeddingFunction interface.
// Pass an instance of this class to getOrCreateCollection().

export class ForgeEmbeddingFunction {
  /**
   * Called by ChromaDB client for both upsert and query operations.
   * @param {string[]} texts
   * @returns {Promise<number[][]>}
   */
  async generate(texts) {
    const results = await EmbeddingPipeline.embedBatch(texts)
    // ChromaDB requires all embeddings to be non-null number arrays
    // If we can't embed, return zero vectors (same dimension as model)
    const dim = results.find(r => r !== null)?.length || 768
    return results.map(r => r ?? new Array(dim).fill(0))
  }

  /**
   * True if the pipeline has an active provider.
   */
  get isActive() { return EmbeddingPipeline.isAvailable }
}

// ── Provider implementations ──────────────────────────────────────────────────

/**
 * Call Ollama /api/embed endpoint.
 * Supports batch input (introduced in Ollama 0.1.26).
 *
 * @param {string[]} texts
 * @returns {Promise<number[][]>}
 */
async function _ollamaEmbed(texts) {
  const controller = new AbortController()
  const timer      = setTimeout(() => controller.abort(), TIMEOUT_MS)

  try {
    const res = await fetch(`${OLLAMA_URL}/api/embed`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ model: EMBED_MODEL, input: texts }),
      signal:  controller.signal,
    })

    if (!res.ok) {
      // Older Ollama (< 0.1.26) uses /api/embeddings with single input
      if (texts.length === 1) {
        return _ollamaEmbedLegacy(texts[0])
      }
      throw new Error(`Ollama /api/embed returned ${res.status}`)
    }

    const json = await res.json()
    // Modern Ollama: { "embeddings": [[...], [...]] }
    if (json.embeddings) return json.embeddings

    // Some versions: { "data": [{ "embedding": [...] }] }
    if (json.data) return json.data.map(d => d.embedding)

    throw new Error('Unexpected Ollama response shape')
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Fallback for older Ollama versions using /api/embeddings (single input).
 */
async function _ollamaEmbedLegacy(text) {
  const controller = new AbortController()
  const timer      = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(`${OLLAMA_URL}/api/embeddings`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ model: EMBED_MODEL, prompt: text }),
      signal:  controller.signal,
    })
    if (!res.ok) throw new Error(`Ollama legacy returned ${res.status}`)
    const json = await res.json()
    return [json.embedding]
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Call OpenAI embeddings API.
 * Uses text-embedding-3-small (1536-dim, cheapest, sufficient for code patterns).
 *
 * @param {string[]} texts
 * @returns {Promise<number[][]>}
 */
async function _openaiEmbed(texts) {
  const controller = new AbortController()
  const timer      = setTimeout(() => controller.abort(), TIMEOUT_MS * 2)  // OpenAI gets more time

  try {
    const res = await fetch('https://api.openai.com/v1/embeddings', {
      method:  'POST',
      headers: {
        'Content-Type':  'application/json',
        'Authorization': `Bearer ${OPENAI_KEY}`,
      },
      body: JSON.stringify({ model: OPENAI_MODEL, input: texts }),
      signal: controller.signal,
    })

    if (!res.ok) {
      const body = await res.text().catch(() => '')
      throw new Error(`OpenAI embeddings returned ${res.status}: ${body.slice(0, 100)}`)
    }

    const json = await res.json()
    // Sort by index to preserve order (OpenAI guarantees order but being safe)
    return json.data
      .sort((a, b) => a.index - b.index)
      .map(d => d.embedding)
  } finally {
    clearTimeout(timer)
  }
}

// ── Probe functions ───────────────────────────────────────────────────────────

async function _probeOllama() {
  try {
    const controller = new AbortController()
    setTimeout(() => controller.abort(), 2000)

    const res = await fetch(`${OLLAMA_URL}/api/tags`, { signal: controller.signal })
    if (!res.ok) return false

    // Check if the embedding model is available
    const json   = await res.json()
    const models = json.models?.map(m => m.name) || []
    const hasModel = models.some(m => m.startsWith(EMBED_MODEL.split(':')[0]))

    if (!hasModel) {
      console.warn(
        `[EmbeddingPipeline] Ollama running but "${EMBED_MODEL}" not found. ` +
        `Pull it with: ollama pull ${EMBED_MODEL}`
      )
      return false
    }

    console.log(`[EmbeddingPipeline] Ollama provider active | model: ${EMBED_MODEL}`)
    return true
  } catch {
    return false
  }
}

async function _probeOpenAI() {
  if (!OPENAI_KEY) return false
  try {
    const controller = new AbortController()
    setTimeout(() => controller.abort(), 3000)

    // Cheap probe: embed a single short string
    const res = await fetch('https://api.openai.com/v1/embeddings', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${OPENAI_KEY}` },
      body:    JSON.stringify({ model: OPENAI_MODEL, input: ['probe'] }),
      signal:  controller.signal,
    })

    if (res.ok) {
      console.log(`[EmbeddingPipeline] OpenAI provider active | model: ${OPENAI_MODEL}`)
      return true
    }
    return false
  } catch {
    return false
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function _cacheKey(text) {
  return crypto.createHash('sha256').update(text).digest('hex').slice(0, 16)
}
