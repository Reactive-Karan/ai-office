/**
 * LLM Adapter — swap brains without touching agent code.
 * Supports: ollama (local/free), openai, groq, anthropic
 *
 * Features:
 * - Configurable timeout (default 120s via LLM_TIMEOUT_MS env var)
 * - Automatic retry with exponential backoff (3 attempts)
 * - Fallback provider support
 * - Request/response logging for debugging
 */
import { isSmallModel as detectSmallModel } from './promptOptimizer.js'

const DEFAULT_TIMEOUT_MS = parseInt(process.env.LLM_TIMEOUT_MS || '120000', 10)
const MAX_RETRIES = parseInt(process.env.LLM_MAX_RETRIES || '3', 10)

export class LLMAdapter {
  constructor(config = {}) {
    this.provider = config.provider || process.env.LLM_PROVIDER || 'ollama'
    this.model = config.model || process.env.LLM_MODEL || 'llama3'
    this.baseUrl = config.baseUrl || process.env.LLM_BASE_URL || 'http://localhost:11434'
    this.apiKey = config.apiKey || process.env.LLM_API_KEY || ''
    this.timeoutMs = config.timeoutMs || DEFAULT_TIMEOUT_MS
    this.maxRetries = config.maxRetries || MAX_RETRIES

    // Optional fallback provider
    this.fallbackProvider = config.fallbackProvider || process.env.LLM_FALLBACK_PROVIDER || null
    this.fallbackModel = config.fallbackModel || process.env.LLM_FALLBACK_MODEL || null
    this.fallbackBaseUrl = config.fallbackBaseUrl || process.env.LLM_FALLBACK_BASE_URL || null
    this.fallbackApiKey = config.fallbackApiKey || process.env.LLM_FALLBACK_API_KEY || ''
  }

  async chat(messages, options = {}) {
    let lastError = null

    // Try primary provider with retries
    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      try {
        const result = await this._dispatchChat(this.provider, this.model, this.baseUrl, this.apiKey, messages, options)
        return result
      } catch (e) {
        lastError = e
        console.warn(`[LLM] ${this.provider} attempt ${attempt}/${this.maxRetries} failed: ${e.message}`)
        if (attempt < this.maxRetries) {
          const delay = Math.min(1000 * Math.pow(2, attempt - 1), 10000) // 1s, 2s, 4s... max 10s
          await new Promise(r => setTimeout(r, delay))
        }
      }
    }

    // Try fallback provider if configured
    if (this.fallbackProvider) {
      console.warn(`[LLM] Primary failed after ${this.maxRetries} attempts. Trying fallback: ${this.fallbackProvider}`)
      try {
        return await this._dispatchChat(
          this.fallbackProvider,
          this.fallbackModel || this.model,
          this.fallbackBaseUrl || this.baseUrl,
          this.fallbackApiKey || this.apiKey,
          messages, options
        )
      } catch (fallbackErr) {
        console.error(`[LLM] Fallback also failed: ${fallbackErr.message}`)
      }
    }

    throw lastError
  }

  /**
   * Returns true if the configured model is a small/lightweight model (≤13B params).
   * Used by BaseAgent to decide whether to use compact prompt variants.
   */
  isSmallModel() {
    return detectSmallModel(this.model)
  }

  _dispatchChat(provider, model, baseUrl, apiKey, messages, options) {
    switch (provider) {
      case 'ollama':
        return this._ollamaChat(model, baseUrl, messages, options)
      case 'openai':
      case 'groq':
        return this._openAICompatibleChat(provider, model, apiKey, messages, options)
      case 'anthropic':
        return this._anthropicChat(model, apiKey, messages, options)
      default:
        return this._ollamaChat(model, baseUrl, messages, options)
    }
  }

  async _ollamaChat(model, baseUrl, messages, options) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    try {
      const res = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages, stream: false, ...options }),
        signal: controller.signal
      })
      if (!res.ok) throw new Error(`Ollama error ${res.status}: ${res.statusText}`)
      const data = await res.json()
      return data.message?.content || ''
    } catch (e) {
      if (e.name === 'AbortError') throw new Error(`Ollama timed out after ${this.timeoutMs / 1000}s`)
      throw e
    } finally {
      clearTimeout(timer)
    }
  }

  async _openAICompatibleChat(provider, model, apiKey, messages, options) {
    const baseUrls = {
      openai: 'https://api.openai.com/v1',
      groq: 'https://api.groq.com/openai/v1'
    }
    const url = baseUrls[provider] || this.baseUrl
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    try {
      const res = await fetch(`${url}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model, messages, ...options }),
        signal: controller.signal
      })
      if (!res.ok) throw new Error(`${provider} error ${res.status}: ${res.statusText}`)
      const data = await res.json()
      return data.choices?.[0]?.message?.content || ''
    } catch (e) {
      if (e.name === 'AbortError') throw new Error(`${provider} timed out after ${this.timeoutMs / 1000}s`)
      throw e
    } finally {
      clearTimeout(timer)
    }
  }

  async _anthropicChat(model, apiKey, messages, options) {
    const system = messages.find(m => m.role === 'system')?.content
    const userMessages = messages.filter(m => m.role !== 'system')
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)

    // claude-haiku-4-5-20251001 supports up to 8192 output tokens
    const resolvedModel = model || 'claude-haiku-4-5-20251001'
    const maxTokens = resolvedModel.includes('haiku-4-5') ? 8192 : 4096

    try {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01'
        },
        body: JSON.stringify({
          model: resolvedModel,
          max_tokens: maxTokens,
          system,
          messages: userMessages,
          ...options
        }),
        signal: controller.signal
      })
      if (!res.ok) {
        const errBody = await res.text().catch(() => '')
        throw new Error(`Anthropic error ${res.status}: ${res.statusText}${errBody ? ` — ${errBody.slice(0, 200)}` : ''}`)
      }
      const data = await res.json()
      return data.content?.[0]?.text || ''
    } catch (e) {
      if (e.name === 'AbortError') throw new Error(`Anthropic timed out after ${this.timeoutMs / 1000}s`)
      throw e
    } finally {
      clearTimeout(timer)
    }
  }

  /**
   * Health check — verify the LLM is reachable.
   * @returns {Promise<{ok: boolean, latency: number, error?: string}>}
   */
  async healthCheck() {
    const t0 = Date.now()
    try {
      if (this.provider === 'ollama') {
        const res = await fetch(`${this.baseUrl}/api/tags`, {
          signal: AbortSignal.timeout(5000),
        })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const data = await res.json()
        const models = data.models?.map(m => m.name) || []
        return { ok: true, latency: Date.now() - t0, models }
      }

      // For cloud providers, try a minimal chat
      const result = await this._dispatchChat(
        this.provider, this.model,
        this.provider === 'ollama' ? this.baseUrl : this.baseUrl,
        this.apiKey,
        [{ role: 'user', content: 'Reply with just "ok"' }],
        { max_tokens: 5 }
      )
      return { ok: !!result, latency: Date.now() - t0 }
    } catch (e) {
      return { ok: false, latency: Date.now() - t0, error: e.message }
    }
  }

  getInfo() {
    return {
      provider: this.provider,
      model: this.model,
      timeoutMs: this.timeoutMs,
      maxRetries: this.maxRetries,
      fallback: this.fallbackProvider || 'none'
    }
  }
}
