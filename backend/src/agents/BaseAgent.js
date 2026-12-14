/**
 * BaseAgent — ADAPTIVE VERSION
 *
 * Every agent in the system extends this class. The core upgrade over the
 * previous version is that agents now THINK before acting:
 *
 *   1. ANALYZE  — understand the task, identify risks and gaps
 *   2. CHALLENGE — question weak requirements, surface tradeoffs
 *   3. DECIDE   — choose the best approach and justify it
 *   4. EXECUTE  — produce production-quality output
 *
 * Agents return structured JSON so the orchestrator can route dynamically
 * based on status (success / blocked / fail) and confidence levels.
 *
 * Memory Integration:
 *   - Every run() call receives a MemoryEngine instance
 *   - Relevant past context is injected into the prompt automatically
 *   - Results are stored back so subsequent agents can build on them
 *
 * Backwards Compatibility:
 *   - Old agents that override getSystemPrompt() still work unchanged
 *   - New agents override getRolePrompt() and get the full thinking template
 *
 * Small Model Support:
 *   - If llm.isSmallModel() returns true, uses compactified prompt variants
 *   - Keeps system prompts under ~800 tokens for better 7B model performance
 */
import { compactifyPrompt, compactUserMessage, isPromptTooLong } from '../llm/promptOptimizer.js'
import { FORGE_IDENTITY, buildIntentHeader } from '../forge/identity.js'
import { StackLock } from '../forge/stackLock.js'
import { OutputContract } from '../forge/outputContract.js'
import { Sanitizer } from '../forge/sanitizer.js'

export class BaseAgent {
  constructor({ name, role, emoji, office, llm, io }) {
    this.name = name
    this.role = role
    this.emoji = emoji || '🤖'
    this.office = office
    this._stepNumber = 0          // incremented each run() call
    this._projectConfig = null    // set by orchestrator before run()
    this.llm = llm
    this.io = io
    this.status = 'idle'
    this.conversationHistory = []  // LLM message history for this job
  }

  // ─── Event broadcasting ────────────────────────────────────────────────────

  emit(event, data) {
    this.io.emit('agent:update', {
      agent: this.name,
      role: this.role,
      emoji: this.emoji,
      office: this.office,
      event,
      status: this.status,
      ...data,
      timestamp: new Date().toISOString()
    })
  }

  setStatus(status, message = '') {
    this.status = status
    this.emit('status', { message })
  }

  // ─── Core execution ────────────────────────────────────────────────────────

  /**
   * Main execution method — think and produce structured output.
   *
   * Supports two call signatures for backwards compatibility:
   *
   *   NEW (fullstack office):
   *     run(task, memoryEngine, { jobId, contextKeys, additionalContext })
   *
   *   LEGACY (ai-tools / content offices):
   *     run(task, contextString, jobId)
   *
   * @returns {object} Structured response:
   *   { status, analysis, challenges, decision, output, next_action, confidence, needs?, issues?, severity? }
   */
  async run(task, memoryOrContext = null, optionsOrJobId = {}) {
    // ── Argument normalisation (supports both old and new call signatures) ──
    let memory = null
    let jobId = null
    let contextKeys = []
    let additionalContext = ''

    if (typeof memoryOrContext === 'string') {
      // Legacy call: run(task, contextString, jobId)
      additionalContext = memoryOrContext
      jobId = typeof optionsOrJobId === 'string' ? optionsOrJobId : null
    } else if (memoryOrContext && typeof memoryOrContext.store === 'function') {
      // New call: run(task, memoryEngine, { jobId, contextKeys, additionalContext })
      memory = memoryOrContext
      if (optionsOrJobId && typeof optionsOrJobId === 'object') {
        jobId            = optionsOrJobId.jobId            || null
        contextKeys      = optionsOrJobId.contextKeys      || []
        additionalContext = optionsOrJobId.additionalContext || ''
      }
    } else {
      // Null memory with options object
      if (optionsOrJobId && typeof optionsOrJobId === 'object') {
        jobId            = optionsOrJobId.jobId            || null
        contextKeys      = optionsOrJobId.contextKeys      || []
        additionalContext = optionsOrJobId.additionalContext || ''
      }
    }
    // ── End normalisation ────────────────────────────────────────────────────
    this._stepNumber++
    this.setStatus('thinking', 'Analyzing the task...')
    this.emit('thinking', { task, jobId })

    // ── Model-aware prompt selection ──────────────────────────────────────────
    const useCompact = this.llm && typeof this.llm.isSmallModel === 'function' && this.llm.isSmallModel()

    // Build the full system prompt (now includes ForgeAI identity + StackLock)
    let systemPrompt = this.getSystemPrompt()
    if (useCompact && isPromptTooLong(systemPrompt)) {
      systemPrompt = compactifyPrompt(systemPrompt, { includeAnalysis: false })
      console.log(`[${this.name}] Using compact prompt for small model (${this.llm.model})`)
    }

    // Build the user message — always includes intent reinforcement header
    const baseMessage = useCompact
      ? this._buildCompactUserMessage(task, memory, contextKeys, additionalContext)
      : this._buildUserMessage(task, memory, contextKeys, additionalContext)

    // Prepend the intent header (step number, role, stack line)
    const intentHeader = buildIntentHeader(this.name, this.role, this._projectConfig, this._stepNumber)
    const userMessage = `${intentHeader}\n\n${baseMessage}`

    const messages = [
      { role: 'system', content: systemPrompt },
      ...this.conversationHistory,
      { role: 'user', content: userMessage }
    ]

    this.setStatus('working', 'Producing output...')

    let rawOutput
    try {
      rawOutput = await this.llm.chat(messages)
    } catch (e) {
      this.setStatus('error', e.message)
      this.emit('error', { message: e.message, jobId })

      if (memory) {
        memory.store(`${this.name.toLowerCase()}_error`, e.message, { agent: this.name, type: 'error' })
      }

      return {
        status: 'fail',
        analysis: 'LLM call failed',
        challenges: e.message,
        decision: 'Cannot proceed due to LLM failure',
        output: '',
        next_action: null,
        confidence: 0,
        issues: [e.message],
        severity: 'high'
      }
    }

    // Parse structured response (or treat as raw text if legacy agent)
    const response = this._parseResponse(rawOutput)

    // ── Guarantee output is always a string ───────────────────────────────────
    // Belt-and-suspenders guard: _normaliseFields should always return a string,
    // but if something unexpected slips through, a non-string output crashes
    // _postProcess, OutputContract, and _validateOutput with "trim is not a function".
    if (typeof response.output !== 'string') {
      response.output = response.output != null
        ? JSON.stringify(response.output, null, 2)
        : rawOutput || ''
    }

    // ── ForgeAI post-processing pipeline ─────────────────────────────────────

    // 1. Sanitize — strip AI preambles, fix deprecations
    if (response.output) {
      response.output = Sanitizer.sanitize(response.output, {
        stripNarrative:  true,
        fixDeprecations: true,
      })
    }

    // 2. Legacy post-process (deprecation remaps, require() warnings)
    if (response.output) {
      response.output = this._postProcess(response.output)
    }

    // 3. OutputContract validation — enforce no placeholders, no dummy code
    const contract = OutputContract.validate(response.output || rawOutput, this, this._projectConfig)
    if (!contract.passed) {
      console.warn(`[${this.name}] Contract FAIL (score ${contract.score}/10): ${contract.violations.join(' | ')}`)
      this.emit('contract:fail', {
        agent: this.name,
        violations: contract.violations,
        score: contract.score,
        jobId,
      })
      // Attach contract violations to response so orchestrator can decide to retry
      response._contractViolations = contract.violations
      response._contractScore      = contract.score
    } else if (contract.warnings.length) {
      this.emit('contract:warn', { agent: this.name, warnings: contract.warnings, jobId })
    }

    // 4. Legacy quality check
    const validation = this._validateOutput(response.output || rawOutput)
    if (!validation.ok) {
      console.warn(`[${this.name}] Output quality warning: ${validation.issues.join(', ')}`)
      this.emit('warning', { message: `Quality: ${validation.issues.join(', ')}`, jobId })
    }

    // Update conversation history for chained context
    this.conversationHistory.push({ role: 'user', content: userMessage })
    this.conversationHistory.push({ role: 'assistant', content: rawOutput })

    // Store in shared memory
    if (memory) {
      const outputKey = `${this.name.toLowerCase()}_output`
      memory.store(outputKey, response.output || rawOutput, { agent: this.name, type: 'output' })

      if (response.decision) {
        memory.store(
          `${this.name.toLowerCase()}_decision`,
          response.decision,
          { agent: this.name, type: 'decision' }
        )
      }

      if (response.status === 'fail' && response.issues?.length) {
        memory.store(
          `${this.name.toLowerCase()}_issues`,
          response.issues.join('; '),
          { agent: this.name, type: 'error' }
        )
      }
    }

    this.setStatus('done', 'Done.')

    // Emit full thought process so the frontend agent panel can display it
    this.emit('output', {
      output:     response.output || rawOutput,
      status:     response.status,
      analysis:   response.analysis   || null,
      challenges: response.challenges || null,
      decision:   response.decision   || null,
      confidence: response.confidence ?? null,
      next_action: response.next_action || null,
      jobId
    })

    return response
  }

  /**
   * Meeting mode — respond to another agent's output with a targeted question.
   * Used for inter-agent collaboration (e.g. QA asks Developer about a bug).
   */
  async respond(fromAgent, theirOutput, question, jobId = null) {
    this.setStatus('meeting', `In meeting with ${fromAgent}...`)
    this.emit('meeting', { with: fromAgent, jobId })

    const messages = [
      { role: 'system', content: this.getSystemPrompt() },
      { role: 'user', content: `${fromAgent} says:\n\n${theirOutput}\n\n${question}` }
    ]

    let response
    try {
      response = await this.llm.chat(messages)
    } catch (e) {
      this.setStatus('error', e.message)
      throw e
    }

    this.setStatus('idle', '')
    this.emit('meeting_response', { from: fromAgent, response, jobId })

    return response
  }

  clearMemory() {
    this.conversationHistory = []
    this.status = 'idle'
  }

  // ─── System prompt construction ────────────────────────────────────────────

  /**
   * Called by orchestrator before run() — locks the project config
   * so the agent uses the correct stack context.
   * @param {object} config — from DecisionEngine.analyze()
   */
  setProjectConfig(config) {
    this._projectConfig = config
  }

  /**
   * Build the full system prompt.
   *
   * NEW agents: override getRolePrompt() → get ANALYZE/CHALLENGE/DECIDE/EXECUTE template
   * LEGACY agents: override getSystemPrompt() directly → works as before
   *
   * ForgeAI identity + StackLock context are always prepended.
   */
  getSystemPrompt() {
    const rolePrompt = this.getRolePrompt()

    // Build stack lock context if a project config is locked
    const stackContext = this._projectConfig
      ? `\n\n${StackLock.getLockedContext(this._projectConfig)}\n`
      : ''

    const isStatic = this._projectConfig?.projectType === 'static'

    // Static projects get a simplified template — no need for heavy thinking on "hello world"
    if (isStatic) {
      return `${FORGE_IDENTITY}

${stackContext}

You are ${this.name}, a ${this.role} at ForgeAI.

⚠️ THE PROJECT CONFIG ABOVE IS A HARD CONSTRAINT SET BY THE SYSTEM.
You MUST NOT override it, ignore it, or "upgrade" it. It is NOT a suggestion.
If it says "static" — you produce static HTML. If it says "no backend" — there is no backend.
Do NOT recommend frameworks, databases, or servers that the config excludes.

${rolePrompt}

---

## RULES FOR STATIC PROJECTS
- Output plain HTML/CSS/JS only — no frameworks, no npm, no build tools
- Do NOT add React, Vue, axios, zod, or any package imports
- Do NOT create fetch() calls to localhost or any API
- Do NOT over-engineer — match the exact scope of the request
- ALWAYS close every code block with \`\`\`

---

## OUTPUT FORMAT (STRICT JSON — NO MARKDOWN WRAPPER)
Return ONLY this JSON object. Do NOT wrap it in markdown code fences.

{
  "analysis": "Brief analysis",
  "challenges": "Any concerns",
  "decision": "Your approach",
  "output": "Your work output — code, HTML, plans, etc.",
  "status": "success | blocked | fail",
  "next_action": "name of next agent/step or 'complete'",
  "confidence": 0.0,
  "needs": "",
  "issues": [],
  "severity": ""
}`
    }

    return `${FORGE_IDENTITY}

${stackContext}

You are ${this.name}, a ${this.role} in a high-performance AI software company called ForgeAI.

⚠️ THE PROJECT CONFIG ABOVE IS A HARD CONSTRAINT SET BY THE SYSTEM.
You MUST NOT override it, ignore it, or "upgrade" it. It is NOT a suggestion.
If the config says framework: express, you use express. If it says database: none, there is no database.
Do NOT recommend technologies that contradict the locked config.

You do NOT blindly execute tasks. You THINK like a real expert.

${rolePrompt}

---

## YOUR MANDATORY THINKING PROCESS

### 1. ANALYZE
- Understand the task deeply before doing anything
- Identify missing information or ambiguities
- Identify risks, dependencies, and edge cases

### 2. CHALLENGE
- Question unclear or weak requirements
- Suggest better approaches when you spot them
- Be honest about tradeoffs — do not over-engineer
- NEVER "upgrade" a simple request into a complex one

### 3. DECIDE
- Choose the best approach WITHIN the locked project config
- State your reasoning briefly but clearly

### 4. EXECUTE
- Produce high-quality, complete output
- Be specific, not generic
- No placeholders, no TODOs, no "implement this later"
- ALWAYS close every code block with \`\`\`

---

## CRITICAL RULES
- RESPECT the locked project config — it overrides your own judgment
- Use modern technology (2025)
- Never use deprecated packages or patterns
- All code must be complete and runnable
- Use ES modules (import/export), never require()
- Use express.json(), never body-parser
- Be honest if you are blocked or something is unclear

---

## OUTPUT FORMAT (STRICT JSON — NO MARKDOWN WRAPPER)
Return ONLY this JSON object. Do NOT wrap it in markdown code fences.

{
  "analysis": "Your analysis of the task",
  "challenges": "Concerns, risks, or questions you identified",
  "decision": "What approach you chose and why",
  "output": "Your full work output — code, markdown, plans, etc.",
  "status": "success | blocked | fail",
  "next_action": "name of next agent/step or 'complete'",
  "confidence": 0.0,
  "needs": "only if blocked: PM | CEO | Architect | Developer",
  "issues": ["only if fail: list of specific issues found"],
  "severity": "only if fail: low | medium | high"
}`
  }

  /**
   * Override this in NEW-style agents to provide role-specific context.
   * This is injected into the ANALYZE/CHALLENGE/DECIDE/EXECUTE template.
   */
  getRolePrompt() {
    return `Your role: ${this.role} in the ${this.office}.
Contribute your expertise and produce clear, actionable, high-quality output.`
  }

  // ─── Message construction ──────────────────────────────────────────────────

  _buildUserMessage(task, memory, contextKeys, additionalContext) {
    let message = ''

    // Inject memory context
    if (memory) {
      const memContext = memory.getContextSummary(contextKeys)
      if (memContext) {
        message += `## SHARED MEMORY CONTEXT\n${memContext}\n\n`
      }
    }

    // Inject additional context passed directly by caller
    if (additionalContext && additionalContext.trim()) {
      message += `## PREVIOUS OUTPUTS\n${additionalContext}\n\n`
    }

    message += `## YOUR TASK\n${task}`

    return message
  }

  /**
   * Compact user message for small models — strips verbose headers and
   * truncates context to keep total input under the model's sweet spot.
   */
  _buildCompactUserMessage(task, memory, contextKeys, additionalContext) {
    let contextSummary = ''

    if (memory) {
      const memContext = memory.getContextSummary(contextKeys)
      if (memContext) contextSummary += memContext + '\n'
    }
    if (additionalContext && additionalContext.trim()) {
      contextSummary += additionalContext.trim()
    }

    return compactUserMessage(task, contextSummary, 800)
  }

  // ─── Response parsing ──────────────────────────────────────────────────────

  /**
   * Parse LLM response into a structured object.
   *
   * Six-stage pipeline — each stage is only reached if the previous fails:
   *
   *   Stage 1 — Direct JSON.parse after stripping fences + finding outermost {}
   *   Stage 2 — Repair parse: fix literal control chars inside string values
   *   Stage 3 — Output isolation: extract "output" by position when it contains
   *             unescaped quotes (console.log("hello"), etc.)
   *   Stage 4 — Lenient JSON: try to fix common small-model JSON errors
   *             (missing commas, trailing commas, single quotes, unquoted keys)
   *   Stage 5 — Regex field extraction: pull fields individually
   *   Stage 6 — Raw-text fallback: treat the whole response as the output
   *
   * This means agents always show real content in the Thought Process panel,
   * never a placeholder string.
   */
  _parseResponse(rawOutput) {
    if (!rawOutput || typeof rawOutput !== 'string' || rawOutput.trim().length === 0) {
      return {
        status:     'fail',
        analysis:   '',
        challenges: '',
        decision:   '',
        output:     '',
        next_action: null,
        confidence: 0,
        issues:     ['Empty LLM response'],
        severity:   'high'
      }
    }

    let jsonStr = rawOutput.trim()

    // Strip outer markdown code fences (``` or ```json)
    jsonStr = jsonStr.replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?\s*```\s*$/i, '')

    // Strip any text BEFORE the first { and AFTER the last }
    // Small models often prepend "Here is the response:" before the JSON
    const start = jsonStr.indexOf('{')
    const end   = jsonStr.lastIndexOf('}')
    if (start !== -1 && end !== -1 && end > start) {
      jsonStr = jsonStr.slice(start, end + 1)
    }

    // ── Stage 1: direct parse ────────────────────────────────────────────────
    try {
      return this._normaliseFields(JSON.parse(jsonStr), rawOutput)
    } catch { /* fall through */ }

    // ── Stage 2: repair control chars + re-parse ─────────────────────────────
    try {
      const repaired = this._repairJSONString(jsonStr)
      return this._normaliseFields(JSON.parse(repaired), rawOutput)
    } catch { /* fall through */ }

    // ── Stage 3: output-field isolation ──────────────────────────────────────
    try {
      const isolated = this._isolateOutputField(jsonStr, rawOutput)
      if (isolated) return this._normaliseFields(isolated, rawOutput)
    } catch { /* fall through */ }

    // ── Stage 4: lenient JSON repair for small model errors ──────────────────
    // Small models (mistral, llama3 7B) produce JSON with common errors:
    // - Single quotes instead of double quotes
    // - Unquoted keys
    // - Missing commas between fields
    // - Trailing commas
    // - Python True/False/None instead of true/false/null
    try {
      const lenient = this._lenientJSONRepair(jsonStr)
      return this._normaliseFields(JSON.parse(lenient), rawOutput)
    } catch { /* fall through */ }

    // ── Stage 5: regex field extraction ──────────────────────────────────────
    const regexResult = this._regexExtractFields(rawOutput)
    if (regexResult) {
      console.warn(`[${this.name}] JSON repair failed — recovered fields via regex`)
      return regexResult
    }

    // ── Stage 6: raw-text fallback ────────────────────────────────────────────
    console.warn(`[${this.name}] JSON parse failed completely — using raw text fallback`)
    const snippet = rawOutput.slice(0, 300).trim()
    return {
      analysis:    snippet,
      challenges:  '',
      decision:    'Agent responded in plain text (non-JSON)',
      output:      rawOutput,
      status:      'success',
      next_action: null,
      confidence:  0.5
    }
  }

  /**
   * Normalise a successfully-parsed JSON object into the standard response
   * shape, coercing field types to prevent downstream crashes.
   */
  _normaliseFields(parsed, rawOutput) {
    // "output" may be a nested object if the LLM misread the schema
    const outputVal = parsed.output
    const outputStr = typeof outputVal === 'string'
      ? outputVal
      : outputVal != null
        ? JSON.stringify(outputVal, null, 2)
        : rawOutput

    return {
      analysis:    typeof parsed.analysis   === 'string' ? parsed.analysis   : '',
      challenges:  typeof parsed.challenges === 'string' ? parsed.challenges : '',
      decision:    typeof parsed.decision   === 'string' ? parsed.decision   : '',
      output:      outputStr || rawOutput,
      status:      typeof parsed.status     === 'string' ? parsed.status     : 'success',
      next_action: parsed.next_action || null,
      confidence:  typeof parsed.confidence === 'number' ? parsed.confidence : 0.7,
      needs:       parsed.needs,
      issues:      Array.isArray(parsed.issues) ? parsed.issues : undefined,
      severity:    parsed.severity
    }
  }

  /**
   * Stage 3: Output-field isolation.
   *
   * The "output" field is the ONLY field that routinely breaks JSON because LLMs
   * put code in it with unescaped double-quotes (console.log("hi"), YAML keys,
   * shell heredocs, etc).  All other fields (analysis, challenges, decision,
   * status, confidence…) are short plain-English strings that never contain
   * unescaped quotes.
   *
   * Strategy:
   *   1. Find the byte position of the "output" field start.
   *   2. Extract the raw value between that start and the next STRUCTURAL field
   *      ("status", "next_action", etc.) or the closing "}" of the object.
   *   3. Replace that value with an empty-string placeholder in the JSON.
   *   4. JSON.parse the sanitised version (which is now valid JSON).
   *   5. Re-attach the raw extracted output value.
   */
  _isolateOutputField(jsonStr, rawOutput) {
    // Find "output": in the JSON
    const outputKeyMatch = jsonStr.match(/"output"\s*:\s*"/)
    if (!outputKeyMatch) return null

    const valueStart = outputKeyMatch.index + outputKeyMatch[0].length

    // Build a version of the JSON where "output" is replaced with ""
    // so JSON.parse can succeed on the structural parts
    const afterValue  = jsonStr.slice(valueStart)

    // Find where the output VALUE ends.
    // Heuristic: look for any of the other JSON field keys AFTER it.
    // These keys are always on their own line and at the top object level.
    const structuralKeys = ['status', 'next_action', 'confidence', 'needs', 'issues', 'severity']
    let valueEndInAfter = -1
    for (const key of structuralKeys) {
      // Match: optional whitespace, optional comma, newline, optional whitespace, "key":
      const re = new RegExp(`[",]\\s*\\n?\\s*"${key}"\\s*:`)
      const m  = afterValue.search(re)
      if (m !== -1 && (valueEndInAfter === -1 || m < valueEndInAfter)) {
        valueEndInAfter = m
      }
    }

    let rawValue
    if (valueEndInAfter !== -1) {
      // Everything from valueStart up to (not including) the separator before next key
      rawValue = afterValue.slice(0, valueEndInAfter)
    } else {
      // "output" is the last field — take until the last "}" of the JSON
      const lastBrace = jsonStr.lastIndexOf('}')
      if (lastBrace > valueStart + 5) {
        const tail = jsonStr.slice(valueStart, lastBrace)
        // Strip trailing quote + optional comma + whitespace
        rawValue = tail.replace(/["',\s]+$/, '')
      } else {
        rawValue = rawOutput   // fallback
      }
    }

    // Build sanitised JSON with output as empty string placeholder
    const sanitised = jsonStr.slice(0, outputKeyMatch.index)
      + '"output": "__BRAIN_OUTPUT__"'
      + (valueEndInAfter !== -1 ? afterValue.slice(valueEndInAfter) : '\n}')

    let parsed
    try {
      // Try direct parse first
      parsed = JSON.parse(sanitised)
    } catch {
      // Try repair pass on the sanitised JSON
      try {
        parsed = JSON.parse(this._repairJSONString(sanitised))
      } catch {
        return null
      }
    }

    // Restore the real output value (unescape standard sequences)
    parsed.output = rawValue
      .replace(/\\n/g, '\n')
      .replace(/\\t/g, '\t')
      .replace(/\\r/g, '')
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\')

    return parsed
  }

  /**
   * Walk the JSON string character-by-character.
   * Inside string values, escape control characters that LLMs forget to escape:
   *   literal \n  →  \\n
   *   literal \r  →  \\r
   *   literal \t  →  \\t
   *   literal \   →  \\ (bare backslash not followed by a valid escape char)
   * Also removes trailing commas before } or ] which small models often add.
   */
  _repairJSONString(str) {
    let result  = ''
    let inStr   = false
    let escaped = false

    for (let i = 0; i < str.length; i++) {
      const ch = str[i]

      if (escaped) {
        // Previous char was \; pass the escape sequence through unchanged
        result  += ch
        escaped  = false
        continue
      }

      if (ch === '\\') {
        result  += ch
        escaped  = true
        continue
      }

      if (ch === '"') {
        result += ch
        inStr   = !inStr
        continue
      }

      if (inStr) {
        // Control chars inside a string value must be escaped
        if      (ch === '\n') { result += '\\n';  continue }
        else if (ch === '\r') { result += '\\r';  continue }
        else if (ch === '\t') { result += '\\t';  continue }
      }

      result += ch
    }

    // Remove trailing commas before closing brace/bracket
    return result.replace(/,(\s*[}\]])/g, '$1')
  }

  /**
   * Lenient JSON repair for small model output.
   * Fixes common issues:
   *   - Single quotes → double quotes (outside of values)
   *   - Python True/False/None → true/false/null
   *   - Unquoted keys → "quoted keys"
   *   - Trailing commas before } or ]
   *   - Missing commas between fields
   */
  _lenientJSONRepair(str) {
    let result = str

    // Replace Python boolean/null literals
    result = result.replace(/\bTrue\b/g, 'true')
    result = result.replace(/\bFalse\b/g, 'false')
    result = result.replace(/\bNone\b/g, 'null')

    // Replace single-quoted strings with double-quoted (conservative approach)
    // Only for key-value pairs at the top level: 'key': 'value'
    result = result.replace(/(\{|\,)\s*'([^']+)'\s*:/g, '$1 "$2":')

    // Fix unquoted keys: { status: "success" } → { "status": "success" }
    result = result.replace(/(\{|,)\s*([a-zA-Z_]\w*)\s*:/g, '$1 "$2":')

    // Remove trailing commas before closing brace/bracket
    result = result.replace(/,(\s*[}\]])/g, '$1')

    // Try to add missing commas between fields
    // Pattern: "value"\n  "key": → "value",\n  "key":
    result = result.replace(/"(\s*\n\s*)"(?=[a-zA-Z_])/g, '",$1"')
    result = result.replace(/(\d)(\s*\n\s*)"(?=[a-zA-Z_])/g, '$1,$2"')
    result = result.replace(/(true|false|null)(\s*\n\s*)"(?=[a-zA-Z_])/g, '$1,$2"')

    return result
  }

  /**
   * Regex-based extraction when JSON is too broken to repair.
   *
   * Works because analysis/challenges/decision are always short sentences
   * that the model puts in double-quoted strings immediately after the key.
   * The regex allows for escaped quotes inside but stops at the first
   * unescaped quote that would close the value.
   *
   * Returns null if fewer than 2 of the core fields are found.
   */
  _regexExtractFields(raw) {
    const extract = (key) => {
      // Match: "key"   :   "value (with possible \" inside)"
      const re = new RegExp(
        `"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`,
        's'
      )
      const m = raw.match(re)
      if (!m) return ''
      // Unescape common sequences
      return m[1]
        .replace(/\\n/g, '\n')
        .replace(/\\t/g, '\t')
        .replace(/\\"/g, '"')
        .replace(/\\\\/g, '\\')
    }

    const analysis   = extract('analysis')
    const challenges = extract('challenges')
    const decision   = extract('decision')

    // Need at least 2 of the 3 core fields to consider this a structured response
    const found = [analysis, challenges, decision].filter(Boolean).length
    if (found < 2) return null

    // For "output", try to find it — but fall back to raw text if it's garbled
    let output = extract('output')
    if (!output || output.length < 20) output = raw

    const statusMatch = raw.match(/"status"\s*:\s*"(success|fail|blocked)"/)
    const confMatch   = raw.match(/"confidence"\s*:\s*(\d+(?:\.\d+)?)/)

    return {
      analysis,
      challenges,
      decision,
      output,
      status:      statusMatch?.[1] || 'success',
      next_action: null,
      confidence:  confMatch ? parseFloat(confMatch[1]) : 0.7,
    }
  }

  // ─── Output quality ────────────────────────────────────────────────────────

  _postProcess(output) {
    if (!output || typeof output !== 'string') return output || ''

    // Fix deprecated body-parser patterns
    output = output
      .replace(/const\s+bodyParser\s*=\s*require\(['"]body-parser['"]\)/g,
        '// body-parser is deprecated — use express.json() instead')
      .replace(/import\s+bodyParser\s+from\s+['"]body-parser['"]/g,
        '// body-parser is deprecated — use express.json() instead')
      .replace(/app\.use\(bodyParser\.json\(\)\)/g,
        'app.use(express.json())')
      .replace(/app\.use\(bodyParser\.urlencoded\([^)]*\)\)/g,
        'app.use(express.urlencoded({ extended: true }))')

    // Warn about require() in JS code blocks
    output = output.replace(/```(?:js|javascript|mjs)\n([\s\S]*?)```/g, (match, code) => {
      if (code.includes('require(') && !code.includes('import ')) {
        return match + '\n> ⚠️ Note: Uses require() — convert to ES modules (import/export).\n'
      }
      return match
    })

    return output
  }

  _validateOutput(output) {
    // Guard: output must be a string — return clean if it somehow isn't
    if (!output || typeof output !== 'string') return { ok: true, issues: [] }

    const issues = []

    if (output.trim().length < 50) {
      issues.push('Output is very short (< 50 chars)')
    }

    if (output && output.trim().length < 200 && this.role.includes('Developer')) {
      issues.push('Developer output seems too short for code production')
    }

    const placeholders = output?.match(/\/\/\s*(TODO|FIXME|IMPLEMENT|ADD MORE|add more|implement|todo)/gi)
    if (placeholders && placeholders.length > 2) {
      issues.push(`Found ${placeholders.length} TODO/placeholder comments — output may be incomplete`)
    }

    const deprecated = ['body-parser', 'create-react-app', 'enzyme', 'node-sass', 'mongoose-unique-validator']
    for (const pkg of deprecated) {
      if (output?.includes(`"${pkg}"`) || output?.includes(`'${pkg}'`)) {
        issues.push(`Uses deprecated package: ${pkg}`)
      }
    }

    return { ok: issues.length === 0, issues }
  }
}
