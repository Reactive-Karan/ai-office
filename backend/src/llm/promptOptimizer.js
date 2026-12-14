/**
 * promptOptimizer.js — Compact prompt variants for small/local models
 *
 * Small models (Mistral 7B, Phi-3, Gemma 7B, etc.) struggle with:
 *   - Very long system prompts (>2000 tokens)
 *   - Complex nested instructions
 *   - Multi-step reasoning templates
 *   - Large JSON schemas
 *
 * This module detects whether the active model is "small" (< ~13B params)
 * and produces tighter, simpler prompts that get better results on them.
 *
 * Key rules for small model prompts:
 *   1. One instruction per line — no nested subsections
 *   2. JSON schema shown with MINIMAL fields
 *   3. No redundant examples or preambles
 *   4. Keep total system prompt under ~800 tokens
 *   5. Put the most important constraint LAST (recency bias)
 */

// ── Model size detection ─────────────────────────────────────────────────────

/**
 * Models that should NEVER be treated as small — they handle full prompts well.
 * Checked BEFORE small model patterns so they are always excluded.
 */
const FULL_PROMPT_MODELS = [
  // Claude family — all variants get full prompts
  /claude/i,
  // GPT-4 family
  /gpt-4/i,
  // Llama 3 large (70B+)
  /llama[-_]?3.*70b/i,
  /llama3.*:70b/i,
  // Mixtral large (45B+ MoE)
  /mixtral.*8x22/i,
  // Qwen large
  /qwen.*72b/i,
  /qwen.*110b/i,
  // DeepSeek large
  /deepseek.*67b/i,
  /deepseek.*v[23]/i,
]

/**
 * Known small models (≤13B parameters).
 * These need compact prompts.
 */
const SMALL_MODEL_PATTERNS = [
  // Mistral family
  /mistral/i,
  /mixtral.*8x7/i,       // Mixtral 8x7B — technically large MoE but behaves like 7B
  // Phi family (Microsoft)
  /phi[-_]?[123]/i,
  /phi[-_]?mini/i,
  // Gemma family (Google)
  /gemma[-_]?[27]b/i,
  /gemma[-_]?2b/i,
  // Llama 7B/8B variants
  /llama[-_]?[23][-_]?[78]b/i,
  /llama[-_]?[23]:[78]b/i,     // Ollama tag style: llama3:7b
  /llama3\.1?:[78]b/i,
  // Qwen small variants
  /qwen[-_]?[12][-_]?[57]b/i,
  /qwen2\.5?:[57]b/i,
  // DeepSeek small
  /deepseek[-_]?coder[-_]?[67]b/i,
  /deepseek[-_]?[67]b/i,
  // CodeLlama small
  /codellama[-_]?[67]b/i,
  // Generic small suffixes
  /:7b$/i,
  /:8b$/i,
  /:3b$/i,
  /:2b$/i,
  /[-_]7b/i,
  /[-_]8b/i,
  // Orca mini
  /orca[-_]?mini/i,
  // Neural-chat 7B
  /neural[-_]?chat/i,
  // StarCoder small
  /starcoder[-_]?(small|1b|3b|7b)/i,
  // Tinyllama
  /tinyllama/i,
]

/**
 * Returns true if this model name matches a known small model pattern.
 * Claude models and other large models are always excluded — they always get full prompts.
 * @param {string} modelName
 * @returns {boolean}
 */
export function isSmallModel(modelName) {
  if (!modelName) return false
  // Full-prompt models are never small — check this first
  if (FULL_PROMPT_MODELS.some(p => p.test(modelName))) return false
  return SMALL_MODEL_PATTERNS.some(pattern => pattern.test(modelName))
}

// ── Prompt compaction ────────────────────────────────────────────────────────

/**
 * Compact JSON output schema — minimal fields so the model doesn't get confused.
 * Small models often hallucinate or truncate when given a 10-field schema.
 */
const COMPACT_JSON_SCHEMA = `Return ONLY valid JSON (no markdown, no extra text):
{"status":"success","output":"<your full work here>","next_action":"<agent or complete>"}`

/**
 * Compact JSON schema for agents that need analysis fields too.
 */
const COMPACT_JSON_SCHEMA_FULL = `Return ONLY valid JSON (no markdown, no extra text):
{"status":"success","analysis":"<brief>","decision":"<approach>","output":"<full work>","next_action":"<agent or complete>","confidence":0.8}`

/**
 * Strip the verbose ANALYZE/CHALLENGE/DECIDE/EXECUTE thinking template
 * from a full system prompt and replace it with a compact equivalent.
 *
 * @param {string} fullPrompt — output of BaseAgent.getSystemPrompt()
 * @param {object} opts
 * @param {boolean} opts.includeAnalysis — include analysis/decision fields in schema
 * @returns {string} compact prompt
 */
export function compactifyPrompt(fullPrompt, opts = {}) {
  if (!fullPrompt) return fullPrompt

  // 1. Remove the big ANALYZE/CHALLENGE/DECIDE/EXECUTE block
  let compact = fullPrompt
    .replace(/---\n\n## YOUR MANDATORY THINKING PROCESS[\s\S]*?---\n\n## CRITICAL RULES/,
      '## RULES\n')
    // 2. Shorten the CRITICAL RULES section — keep only the essentials
    .replace(/## CRITICAL RULES\n([\s\S]*?)---\n\n## OUTPUT FORMAT/,
      (match, rulesBlock) => {
        const essentials = rulesBlock
          .split('\n')
          .filter(l => l.trim())
          .slice(0, 5)    // keep max 5 rules
          .join('\n')
        return `## RULES\n${essentials}\n\n## OUTPUT FORMAT\n`
      })
    // 3. Replace the verbose JSON schema with the compact version
    .replace(/## OUTPUT FORMAT.*?[\s\S]*?^\}/m,
      opts.includeAnalysis ? COMPACT_JSON_SCHEMA_FULL : COMPACT_JSON_SCHEMA)

  // 4. Collapse multiple blank lines into one
  compact = compact.replace(/\n{3,}/g, '\n\n')

  // 5. Trim leading/trailing whitespace
  return compact.trim()
}

/**
 * Build a compact user message for small models.
 * Removes verbose "SHARED MEMORY CONTEXT" / "PREVIOUS OUTPUTS" headers
 * and keeps only the essential task + most recent context.
 *
 * @param {string} task — the agent's task description
 * @param {string} contextSummary — memory context (may be long)
 * @param {number} maxContextChars — truncate context to this length (default 800)
 * @returns {string}
 */
export function compactUserMessage(task, contextSummary = '', maxContextChars = 800) {
  let msg = ''

  if (contextSummary && contextSummary.trim()) {
    // Truncate long context — keep the END (most recent) which is most relevant
    const ctx = contextSummary.trim()
    const truncated = ctx.length > maxContextChars
      ? '...' + ctx.slice(ctx.length - maxContextChars)
      : ctx
    msg += `CONTEXT:\n${truncated}\n\n`
  }

  msg += `TASK: ${task}`

  return msg
}

/**
 * Estimate token count from character count (rough approximation: 4 chars ≈ 1 token).
 * @param {string} text
 * @returns {number}
 */
export function estimateTokens(text) {
  if (!text) return 0
  return Math.ceil(text.length / 4)
}

/**
 * Returns true if the prompt exceeds a safe context window for small models.
 * Most 7B models have 4K-8K context, but long prompts degrade output quality.
 * We use a conservative 2000 token threshold for the system prompt alone.
 *
 * @param {string} systemPrompt
 * @returns {boolean}
 */
export function isPromptTooLong(systemPrompt) {
  return estimateTokens(systemPrompt) > 2000
}
