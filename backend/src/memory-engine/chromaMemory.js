/**
 * ChromaMemory — ChromaDB-backed memory engine with semantic retrieval.
 *
 * Extends MemoryEngine with vector search so agents can find relevant
 * past context using meaning rather than just keyword matching.
 *
 * OPTIONAL — falls back to base MemoryEngine if:
 *   - chromadb package is not installed
 *   - CHROMA_URL is not set / ChromaDB server is unreachable
 *
 * Setup:
 *   1. npm install chromadb (already added to package.json)
 *   2. docker run -p 8000:8000 chromadb/chroma   (or set CHROMA_URL)
 *   3. Set CHROMA_URL=http://localhost:8000 in .env
 *
 * Usage (same API as MemoryEngine):
 *   const memory = await ChromaMemory.create(jobId)
 *   await memory.store('ceo_brief', brief, { agent: 'Victor', type: 'output' })
 *   const results = await memory.retrieve('authentication strategy')
 *   // → returns semantically similar entries, not just keyword matches
 */

import { MemoryEngine } from './index.js'

// ── ChromaDB availability check ──────────────────────────────────────────────

let _ChromaClientClass = null

// Lazy-load chromadb — module-level try/catch for top-level await compatibility
async function getChromaClientClass() {
  if (_ChromaClientClass) return _ChromaClientClass
  try {
    const mod = await import('chromadb')
    _ChromaClientClass = mod.ChromaClient
    return _ChromaClientClass
  } catch {
    // chromadb not installed — will use in-memory fallback
    return null
  }
}

// ── Lightweight local embedding (no API key required) ───────────────────────

/**
 * Simple TF-IDF-inspired embedding for local use (no OpenAI key needed).
 * Produces a 128-dim sparse vector from word frequencies.
 * Good enough for finding related entries within a job's memory.
 *
 * For production, replace with:
 *   - Ollama embeddings: http://localhost:11434/api/embeddings
 *   - SentenceTransformers via Python microservice
 *   - OpenAI text-embedding-3-small (cheapest option)
 */
function localEmbed(text) {
  const words = (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)

  const DIM = 128
  const vec = new Array(DIM).fill(0)

  for (const word of words) {
    // Hash the word into a bucket (djb2 hash)
    let hash = 5381
    for (let i = 0; i < word.length; i++) {
      hash = ((hash << 5) + hash) + word.charCodeAt(i)
      hash = hash & 0xffffffff
    }
    const idx = Math.abs(hash) % DIM
    vec[idx] += 1
  }

  // L2 normalize
  const magnitude = Math.sqrt(vec.reduce((s, v) => s + v * v, 0)) || 1
  return vec.map(v => v / magnitude)
}

/**
 * Try to get Ollama embeddings (much better quality than local hash).
 * Falls back to localEmbed if Ollama is not running.
 */
async function ollamaEmbed(text) {
  const baseUrl = process.env.LLM_BASE_URL || 'http://localhost:11434'
  const model = process.env.EMBED_MODEL || 'nomic-embed-text'

  try {
    const res = await fetch(`${baseUrl}/api/embeddings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt: text }),
      signal: AbortSignal.timeout(5000),
    })
    if (!res.ok) throw new Error(`Ollama embed: ${res.status}`)
    const data = await res.json()
    return data.embedding
  } catch {
    return localEmbed(text)
  }
}

// ── ChromaMemory class ───────────────────────────────────────────────────────

export class ChromaMemory extends MemoryEngine {
  constructor(jobId) {
    super(jobId)
    this._chroma = null
    this._collection = null
    this._useVector = false
    this._embedCount = 0
  }

  /**
   * Factory method — initialises ChromaDB connection.
   * Always returns a working instance (falls back to base if Chroma unavailable).
   *
   * @param {string} jobId
   * @returns {Promise<ChromaMemory>}
   */
  static async create(jobId) {
    const instance = new ChromaMemory(jobId)
    await instance._init()
    return instance
  }

  async _init() {
    const ChromaClientClass = await getChromaClientClass()

    if (!ChromaClientClass) {
      console.log('[ChromaMemory] chromadb package not installed — using in-memory fallback')
      return
    }

    const chromaUrl = process.env.CHROMA_URL || 'http://localhost:8000'

    try {
      this._chroma = new ChromaClientClass({ path: chromaUrl })

      // Heartbeat check — will throw if server is down
      await this._chroma.heartbeat()

      // Collection name: one per job for full isolation
      const collectionName = `job_${this.jobId.replace(/[^a-z0-9]/gi, '_').toLowerCase()}`

      this._collection = await this._chroma.getOrCreateCollection({
        name: collectionName,
        metadata: { jobId: this.jobId, createdAt: new Date().toISOString() },
      })

      this._useVector = true
      console.log(`[ChromaMemory] Connected to ChromaDB at ${chromaUrl} — collection: ${collectionName}`)
    } catch (err) {
      console.warn(`[ChromaMemory] ChromaDB unavailable (${err.message}) — using in-memory fallback`)
      this._chroma = null
      this._collection = null
      this._useVector = false
    }
  }

  // ── Override store() to also index in ChromaDB ──────────────────────────

  /**
   * Store entry in both in-memory store AND ChromaDB.
   * ChromaDB indexing is fire-and-forget (doesn't block agent execution).
   */
  store(key, data, meta = {}) {
    // Always store in-memory first (synchronous, reliable)
    const entry = super.store(key, data, meta)

    // Async index into ChromaDB if available
    if (this._useVector && this._collection) {
      this._indexEntry(entry).catch(err => {
        console.warn(`[ChromaMemory] Failed to index entry "${key}": ${err.message}`)
      })
    }

    return entry
  }

  async _indexEntry(entry) {
    const text = typeof entry.data === 'string'
      ? entry.data
      : JSON.stringify(entry.data)

    // Skip tiny entries (not meaningful to embed)
    if (text.length < 20) return

    const embedding = await ollamaEmbed(text)
    this._embedCount++

    await this._collection.add({
      ids: [`${this.jobId}_${entry.id}`],
      embeddings: [embedding],
      documents: [text.slice(0, 2000)],   // ChromaDB doc limit
      metadatas: [{
        key: entry.key,
        agent: entry.agent,
        type: entry.type,
        timestamp: entry.timestamp,
        entryId: String(entry.id),
      }],
    })
  }

  // ── Override retrieve() for semantic search ──────────────────────────────

  /**
   * Retrieve entries semantically similar to the query.
   *
   * When ChromaDB is available: uses vector similarity (cosine distance).
   * When not available: falls back to keyword search (base class).
   *
   * @param {string} query — natural language search query
   * @param {number} topK  — max results to return (default 5)
   * @returns {Array} matching entries from in-memory store
   */
  async retrieve(query, topK = 5) {
    // Keyword fallback
    if (!this._useVector || !this._collection || this._embedCount === 0) {
      return super.retrieve(query)
    }

    try {
      const queryEmbedding = await ollamaEmbed(query)

      const results = await this._collection.query({
        queryEmbeddings: [queryEmbedding],
        nResults: Math.min(topK, this._embedCount),
        include: ['metadatas', 'distances'],
      })

      if (!results.metadatas?.[0]?.length) return []

      // Map ChromaDB metadata back to in-memory entries
      const matched = []
      for (const meta of results.metadatas[0]) {
        const entryId = parseInt(meta.entryId, 10)
        const entry = this.entries.find(e => e.id === entryId)
        if (entry) matched.push(entry)
      }

      return matched
    } catch (err) {
      console.warn(`[ChromaMemory] Vector search failed (${err.message}) — falling back to keyword`)
      return super.retrieve(query)
    }
  }

  // ── Async context summary with semantic retrieval ────────────────────────

  /**
   * Like getContextSummary() but uses semantic retrieve() for the
   * "relevant previous outputs" section when ChromaDB is active.
   *
   * @param {string[]} relevantKeys  — specific keys to include in full
   * @param {string}   semanticQuery — optional free-text query for vector search
   * @param {object}   options
   */
  async getSemanticContext(relevantKeys = [], semanticQuery = '', { maxKeyLength = 800 } = {}) {
    let summary = ''

    // Key decisions
    if (this.decisions.length > 0) {
      summary += '### KEY DECISIONS\n'
      this.decisions.slice(-5).forEach(d => {
        const text = typeof d.data === 'string' ? d.data.slice(0, 200) : JSON.stringify(d.data).slice(0, 200)
        summary += `- [${d.agent}] ${d.key}: ${text}\n`
      })
      summary += '\n'
    }

    // Recent errors
    if (this.errors.length > 0) {
      summary += '### RECENT ERRORS\n'
      this.errors.slice(-3).forEach(e => {
        const text = typeof e.data === 'string' ? e.data.slice(0, 150) : JSON.stringify(e.data).slice(0, 150)
        summary += `- [${e.agent}] ${e.key}: ${text}\n`
      })
      summary += '\n'
    }

    // Exact key lookups
    if (relevantKeys.length > 0) {
      summary += '### RELEVANT OUTPUTS\n'
      for (const key of relevantKeys) {
        const val = this.get(key)
        if (val) {
          const text = typeof val === 'string' ? val.slice(0, maxKeyLength) : JSON.stringify(val).slice(0, maxKeyLength)
          summary += `#### ${key}\n${text}\n\n`
        }
      }
    }

    // Semantic search
    if (semanticQuery && this._useVector) {
      try {
        const semanticResults = await this.retrieve(semanticQuery, 3)
        const newResults = semanticResults.filter(e =>
          !relevantKeys.includes(e.key) && e.type === 'output'
        )
        if (newResults.length > 0) {
          summary += '### SEMANTICALLY RELATED\n'
          newResults.forEach(e => {
            const text = typeof e.data === 'string' ? e.data.slice(0, 400) : JSON.stringify(e.data).slice(0, 400)
            summary += `#### ${e.key} (by ${e.agent})\n${text}\n\n`
          })
        }
      } catch {
        // ignore semantic search failures silently
      }
    }

    return summary.trim()
  }

  // ── Cleanup ──────────────────────────────────────────────────────────────

  /**
   * Delete the ChromaDB collection for this job.
   * Call after job completion to free vector store space.
   */
  async cleanup() {
    if (!this._chroma || !this._collection) return
    try {
      const collectionName = `job_${this.jobId.replace(/[^a-z0-9]/gi, '_').toLowerCase()}`
      await this._chroma.deleteCollection({ name: collectionName })
      console.log(`[ChromaMemory] Cleaned up collection: ${collectionName}`)
    } catch (err) {
      console.warn(`[ChromaMemory] Cleanup failed: ${err.message}`)
    }
  }

  getStats() {
    return {
      ...super.getStats(),
      vectorEnabled: this._useVector,
      embeddedEntries: this._embedCount,
    }
  }
}

/**
 * Factory: creates ChromaMemory if CHROMA_URL is set, otherwise base MemoryEngine.
 * Use this instead of `new MemoryEngine(jobId)` everywhere.
 *
 * @param {string} jobId
 * @returns {Promise<ChromaMemory|MemoryEngine>}
 */
export async function createMemory(jobId) {
  if (process.env.CHROMA_URL || process.env.USE_CHROMA === 'true') {
    return ChromaMemory.create(jobId)
  }
  return new MemoryEngine(jobId)
}
