/**
 * WebSearch Tool — Gives agents access to the web for latest documentation.
 *
 * This tool allows agents to search the web and fetch documentation pages
 * so they build with CURRENT best practices, not stale training data.
 *
 * Architecture:
 *   ┌─────────────────────────────────────────────────────┐
 *   │                  WebSearch Tool                      │
 *   │                                                     │
 *   │  search(query)     → web search via DuckDuckGo      │
 *   │  fetchDocs(url)    → fetch + extract page content    │
 *   │  getLatestDocs(pkg)→ auto-fetch docs for a package   │
 *   │  buildContext()    → formatted context for agent      │
 *   └─────────────────────────────────────────────────────┘
 *
 * The tool is OPTIONAL — if web access fails, agents fall back
 * to their training data. Never blocks the pipeline.
 *
 * Rate limiting: max 3 searches per agent per job to avoid abuse.
 */

const SEARCH_TIMEOUT_MS = 8000
const FETCH_TIMEOUT_MS  = 10000
const MAX_CONTENT_LENGTH = 4000  // chars to extract from a page
const MAX_SEARCHES_PER_AGENT = 3

// ── Known documentation URLs for popular packages ───────────────────────────

const DOC_URLS = {
  // Node.js ecosystem
  express:       'https://expressjs.com/en/4x/api.html',
  fastify:       'https://fastify.dev/docs/latest/',
  prisma:        'https://www.prisma.io/docs/orm/prisma-client',
  zod:           'https://zod.dev/',
  bullmq:        'https://docs.bullmq.io/',
  ioredis:       'https://redis.github.io/ioredis/',
  jsonwebtoken:  'https://www.npmjs.com/package/jsonwebtoken',
  bcrypt:        'https://www.npmjs.com/package/bcrypt',
  vitest:        'https://vitest.dev/api/',
  pino:          'https://getpino.io/',
  stripe:        'https://docs.stripe.com/api',
  socket_io:     'https://socket.io/docs/v4/',

  // Frontend
  react:         'https://react.dev/reference/react',
  vite:          'https://vite.dev/config/',
  tailwindcss:   'https://tailwindcss.com/docs/installation',
  zustand:       'https://docs.pmnd.rs/zustand/getting-started/introduction',
  tanstack_query:'https://tanstack.com/query/latest/docs/react/overview',

  // Python
  fastapi:       'https://fastapi.tiangolo.com/',
  sqlalchemy:    'https://docs.sqlalchemy.org/en/20/',
  pydantic:      'https://docs.pydantic.dev/latest/',

  // DevOps
  docker:        'https://docs.docker.com/reference/dockerfile/',
  github_actions:'https://docs.github.com/en/actions/writing-workflows',
}

// ── WebSearch class ─────────────────────────────────────────────────────────

export class WebSearch {
  constructor() {
    this._searchCounts = new Map()  // agentName → count
    this._cache = new Map()         // url → { content, fetchedAt }
    this._cacheMaxAge = 15 * 60 * 1000  // 15 minutes
  }

  /**
   * Search the web using DuckDuckGo Instant Answer API.
   * Returns a list of relevant results.
   *
   * @param {string} query — search query
   * @param {string} agentName — for rate limiting
   * @returns {Promise<Array<{title: string, url: string, snippet: string}>>}
   */
  async search(query, agentName = 'system') {
    // Rate limit check
    const count = this._searchCounts.get(agentName) || 0
    if (count >= MAX_SEARCHES_PER_AGENT) {
      console.warn(`[WebSearch] Rate limit reached for ${agentName} (${count}/${MAX_SEARCHES_PER_AGENT})`)
      return []
    }
    this._searchCounts.set(agentName, count + 1)

    try {
      const encoded = encodeURIComponent(query)
      const url = `https://api.duckduckgo.com/?q=${encoded}&format=json&no_redirect=1&no_html=1`

      const res = await fetch(url, {
        headers: { 'User-Agent': 'ForgeAI/1.0 (AI Office Development Tool)' },
        signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
      })

      if (!res.ok) return []

      const data = await res.json()
      const results = []

      // Abstract (main answer)
      if (data.Abstract) {
        results.push({
          title: data.Heading || query,
          url: data.AbstractURL || '',
          snippet: data.Abstract.slice(0, 500),
        })
      }

      // Related topics
      if (data.RelatedTopics) {
        for (const topic of data.RelatedTopics.slice(0, 5)) {
          if (topic.Text && topic.FirstURL) {
            results.push({
              title: topic.Text.split(' - ')[0]?.slice(0, 100) || '',
              url: topic.FirstURL,
              snippet: topic.Text.slice(0, 300),
            })
          }
        }
      }

      return results
    } catch (err) {
      console.warn(`[WebSearch] Search failed: ${err.message}`)
      return []
    }
  }

  /**
   * Fetch and extract readable content from a URL.
   * Strips HTML tags, extracts text content, and truncates.
   *
   * @param {string} url
   * @returns {Promise<string>} extracted text content
   */
  async fetchDocs(url) {
    // Check cache
    const cached = this._cache.get(url)
    if (cached && Date.now() - cached.fetchedAt < this._cacheMaxAge) {
      return cached.content
    }

    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'ForgeAI/1.0 (AI Office Development Tool)',
          'Accept': 'text/html,application/xhtml+xml',
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        redirect: 'follow',
      })

      if (!res.ok) return ''

      const html = await res.text()
      const content = this._extractContent(html)

      // Cache the result
      this._cache.set(url, { content, fetchedAt: Date.now() })

      return content
    } catch (err) {
      console.warn(`[WebSearch] Fetch failed for ${url}: ${err.message}`)
      return ''
    }
  }

  /**
   * Get documentation for a specific package/technology.
   * Uses known doc URLs first, falls back to search.
   *
   * @param {string} pkg — package name (e.g., 'prisma', 'express', 'fastapi')
   * @param {string} topic — optional specific topic (e.g., 'middleware', 'migrations')
   * @returns {Promise<string>} documentation excerpt
   */
  async getLatestDocs(pkg, topic = '') {
    const normalized = pkg.toLowerCase().replace(/[.-]/g, '_')

    // Known URL?
    const knownUrl = DOC_URLS[normalized]
    if (knownUrl) {
      const content = await this.fetchDocs(knownUrl)
      if (content) return content
    }

    // Fallback: search
    const query = topic
      ? `${pkg} ${topic} documentation 2025`
      : `${pkg} official documentation getting started`

    const results = await this.search(query, 'docs')
    if (results.length > 0 && results[0].url) {
      return await this.fetchDocs(results[0].url)
    }

    return ''
  }

  /**
   * Build a documentation context string for an agent's prompt.
   * Fetches docs for all technologies in the project config.
   *
   * @param {object} projectConfig — from DecisionEngine
   * @param {string} role — agent role (determines which docs to fetch)
   * @returns {Promise<string>} formatted context
   */
  async buildContext(projectConfig, role) {
    const techs = this._getTechsForRole(projectConfig, role)
    if (techs.length === 0) return ''

    const sections = []

    for (const tech of techs.slice(0, 3)) {  // Max 3 doc fetches
      try {
        const docs = await this.getLatestDocs(tech)
        if (docs && docs.length > 100) {
          sections.push(`### ${tech} (Latest Documentation)\n${docs.slice(0, 1500)}`)
        }
      } catch {
        // Skip failed fetches
      }
    }

    if (sections.length === 0) return ''

    return `## LATEST DOCUMENTATION REFERENCE\n${sections.join('\n\n')}\n`
  }

  /**
   * Reset rate limits for a new job.
   */
  resetLimits() {
    this._searchCounts.clear()
  }

  // ── Private helpers ─────────────────────────────────────────────────────────

  _getTechsForRole(config, role) {
    if (!config) return []

    switch (role) {
      case 'backend':
        return [config.framework, config.orm, config.database].filter(Boolean)
      case 'frontend':
        return [config.frontend].filter(v => v && v !== 'none')
      case 'architect':
        return [config.framework, config.database, config.orm].filter(Boolean)
      case 'devops':
        return [config.deployment].filter(v => v && v !== 'none')
      case 'qa':
        return [config.testFramework].filter(Boolean)
      default:
        return []
    }
  }

  /**
   * Extract readable text content from HTML.
   * Strips tags, scripts, styles, and collapses whitespace.
   */
  _extractContent(html) {
    if (!html) return ''

    let text = html
      // Remove scripts and styles
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<nav[\s\S]*?<\/nav>/gi, '')
      .replace(/<header[\s\S]*?<\/header>/gi, '')
      .replace(/<footer[\s\S]*?<\/footer>/gi, '')
      // Convert some HTML to markdown-like format
      .replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, '\n## $1\n')
      .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
      .replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, '\n```\n$1\n```\n')
      .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '\n- $1')
      .replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, '\n$1\n')
      .replace(/<br\s*\/?>/gi, '\n')
      // Strip remaining tags
      .replace(/<[^>]+>/g, '')
      // Decode common HTML entities
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&nbsp;/g, ' ')
      // Clean up whitespace
      .replace(/\n{3,}/g, '\n\n')
      .replace(/[ \t]+/g, ' ')
      .trim()

    return text.slice(0, MAX_CONTENT_LENGTH)
  }
}

// Export singleton
export const webSearch = new WebSearch()
