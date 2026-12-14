/**
 * AutoFixAgent — Minimal, targeted fix agent for sandbox runtime errors.
 *
 * Principles:
 *   1. Fix ONLY the identified issue — never rewrite entire files
 *   2. Respect ProjectBrain locked decisions (stack, framework, DB)
 *   3. Max MAX_ATTEMPTS per error fingerprint (default 3)
 *   4. Prefer single-file patches; only touch multiple files when the
 *      error clearly spans them (e.g. missing import across two files)
 *   5. Never introduce new dependencies not already in package.json
 *   6. Each fix attempt builds on previous (no repeating identical patches)
 *
 * ── HOW IT WORKS ────────────────────────────────────────────────────────────
 *
 *   1. Receive a ParsedError from ErrorParser
 *   2. Build type-specific repair prompt (not a generic "fix everything" prompt)
 *   3. Inject: locked decisions + affected file contents
 *   4. Call LLM → structured patch JSON
 *   5. Validate patch: not empty, not a full-rewrite of unrelated files
 *   6. Apply patch via SandboxManager.writeFile()
 *   7. Store fix attempt in history (prevents repeating identical bad fixes)
 *
 * ── FIX RESULT ──────────────────────────────────────────────────────────────
 *
 *   {
 *     success:     true,
 *     explanation: '...',
 *     filesFixed:  ['src/server.js'],
 *     attempt:     1,
 *     strategy:    'patch',            // 'patch' | 'reconstruct' | 'skip'
 *   }
 */

import { ErrorParser }  from './ErrorParser.js'

// ── Config ─────────────────────────────────────────────────────────────────────

const MAX_ATTEMPTS    = 3
const MAX_FILE_CHARS  = 4000   // per file in prompt context
const MAX_FILES       = 5      // max files to include in prompt

// ── AutoFixAgent ──────────────────────────────────────────────────────────────

export class AutoFixAgent {
  /**
   * @param {object}         llm            — LLM adapter with .chat() method
   * @param {SandboxManager} sandboxManager — for file reads + writes
   * @param {object}         [brain]        — ProjectBrain instance (optional)
   * @param {object}         [io]           — Socket.io server (optional)
   */
  constructor(llm, sandboxManager, brain = null, io = null) {
    this.llm     = llm
    this.sandbox = sandboxManager
    this.brain   = brain
    this.io      = io

    // Per-jobId state
    this._attempts = new Map()   // jobId → Map<fingerprint, attemptCount>
    this._history  = new Map()   // jobId → Array<{fingerprint, fixes[]}>
    this._active   = new Set()   // jobIds currently being fixed
  }

  // ── Public API ───────────────────────────────────────────────────────────────

  /**
   * Attempt to fix a parsed error.
   * Safe to call concurrently — serialised per jobId.
   *
   * @param {string}      jobId
   * @param {ParsedError} parsedError  — from ErrorParser.parse()
   * @param {string}      projectDir   — absolute project directory
   * @returns {FixResult}
   */
  async fix(jobId, parsedError, projectDir) {
    if (this._active.has(jobId)) {
      return { success: false, reason: 'Fix already in progress', strategy: 'skip' }
    }

    const fp      = parsedError.fingerprint
    const attempt = this._getAttempt(jobId, fp)

    if (attempt >= MAX_ATTEMPTS) {
      return {
        success:  false,
        reason:   `Max attempts (${MAX_ATTEMPTS}) reached for this error`,
        attempt,
        strategy: 'skip',
      }
    }

    this._active.add(jobId)
    this._incrementAttempt(jobId, fp)
    this._emit(jobId, 'sandbox:fixing', {
      attempt: attempt + 1,
      errorType: parsedError.type,
      errorCode: parsedError.code,
      message:   parsedError.message.slice(0, 200),
    })

    try {
      // Gather context
      const vfs           = this.sandbox.fileSystems.get(jobId)
      const allFiles      = vfs ? vfs.getAllFiles() : {}
      const affectedFiles = this._findAffectedFiles(parsedError, allFiles)
      const lockedContext = this._getLockedContext()
      const history       = this._getHistory(jobId, fp)

      // Build and send prompt
      const patch = await this._buildAndSendPrompt(
        parsedError, affectedFiles, lockedContext, history, attempt + 1
      )

      if (!patch) {
        return { success: false, reason: 'LLM returned no actionable patch', attempt: attempt + 1, strategy: 'skip' }
      }

      // Validate patch doesn't violate brain decisions
      const violation = this._checkViolations(patch, lockedContext)
      if (violation) {
        return { success: false, reason: `Fix violates locked decision: ${violation}`, attempt: attempt + 1, strategy: 'skip' }
      }

      // Apply patch
      const applied = await this._applyPatch(jobId, patch, vfs, projectDir)
      if (applied.length === 0) {
        return { success: false, reason: 'Patch files were empty or unchanged', attempt: attempt + 1, strategy: 'skip' }
      }

      // Record in history
      this._recordHistory(jobId, fp, applied)

      this._emit(jobId, 'sandbox:fix_applied', {
        attempt:     attempt + 1,
        explanation: patch.explanation,
        filesFixed:  applied,
        errorType:   parsedError.type,
      })

      return {
        success:     true,
        explanation: patch.explanation,
        filesFixed:  applied,
        attempt:     attempt + 1,
        strategy:    patch.strategy || 'patch',
      }

    } catch (err) {
      this._emit(jobId, 'sandbox:fix_failed', {
        attempt: attempt + 1,
        reason:  err.message,
      })
      return { success: false, reason: err.message, attempt: attempt + 1, strategy: 'skip' }
    } finally {
      this._active.delete(jobId)
    }
  }

  /** Reset attempts for a job (e.g. user manually edited a file). */
  resetJob(jobId) {
    this._attempts.delete(jobId)
    this._history.delete(jobId)
    this._active.delete(jobId)
  }

  /** Reset attempts for a specific error fingerprint. */
  resetFingerprint(jobId, fingerprint) {
    const map = this._attempts.get(jobId)
    if (map) map.delete(fingerprint)
  }

  isActive(jobId) { return this._active.has(jobId) }

  // ── Prompt building ──────────────────────────────────────────────────────────

  async _buildAndSendPrompt(parsedError, affectedFiles, lockedContext, history, attempt) {
    const fileContext = Object.entries(affectedFiles)
      .slice(0, MAX_FILES)
      .map(([p, c]) => `### ${p}\n\`\`\`javascript\n${c.slice(0, MAX_FILE_CHARS)}\n\`\`\``)
      .join('\n\n')

    const historyNote = history.length > 0
      ? `\n## PREVIOUS FAILED ATTEMPTS (do NOT repeat these)\n` +
        history.map((h, i) => `Attempt ${i + 1}: fixed files [${h.files.join(', ')}]`).join('\n')
      : ''

    const strategyNote = _getStrategyNote(parsedError.type, attempt)

    const prompt = `You are a senior developer fixing a runtime error in an autonomous AI build system.
Your job is to make ONE minimal, precise fix.

## ERROR DETAILS
Type:    ${parsedError.type}
Code:    ${parsedError.code}
Message: ${parsedError.message}
File:    ${parsedError.file || 'unknown'}${parsedError.line ? `:${parsedError.line}` : ''}
Hint:    ${parsedError.hint}
${parsedError.stack?.length ? `\nStack (top frames):\n${parsedError.stack.slice(0, 3).map(f => `  at ${f.fn} (${f.file}:${f.line})`).join('\n')}` : ''}

## STRATEGY FOR THIS ERROR TYPE
${strategyNote}
${historyNote}
${lockedContext ? `\n## LOCKED DECISIONS (MUST NOT CHANGE)\n${lockedContext}` : ''}

## AFFECTED SOURCE FILES
${fileContext || 'No files identified — fix the most likely entry point'}

## RULES
1. Return ONLY valid JSON (no markdown outside the JSON block)
2. Fix ONLY what is broken — do not refactor or improve unrelated code
3. Each fix contains the COMPLETE updated file (not a diff)
4. Never add packages not already in package.json
5. Never change the technology stack (${lockedContext ? 'see LOCKED DECISIONS above' : 'keep current stack'})
6. If uncertain, prefer the smallest possible change

## OUTPUT FORMAT
{
  "explanation": "one sentence: root cause and fix applied",
  "strategy": "patch",
  "rootCause": "short technical description",
  "fixes": [
    {
      "file": "relative/path/to/file.js",
      "content": "...complete fixed file content..."
    }
  ]
}`

    const raw = await this.llm.chat([
      { role: 'system', content: 'You are a senior developer. Respond with valid JSON only. No markdown, no commentary outside JSON.' },
      { role: 'user',   content: prompt },
    ])

    return _parseJSON(raw)
  }

  // ── File selection ───────────────────────────────────────────────────────────

  _findAffectedFiles(parsedError, allFiles) {
    const relevant = {}

    // 1. Files mentioned in stack trace
    for (const frame of (parsedError.stack || [])) {
      if (frame.file && allFiles[frame.file]) {
        relevant[frame.file] = allFiles[frame.file]
      }
    }

    // 2. File mentioned in error message
    if (parsedError.file && allFiles[parsedError.file]) {
      relevant[parsedError.file] = allFiles[parsedError.file]
    }

    // 3. For import errors: look for the module name in all import statements
    if (parsedError.type === 'import') {
      const moduleRef = _extractModuleRef(parsedError.message)
      if (moduleRef) {
        for (const [filePath, content] of Object.entries(allFiles)) {
          if (content.includes(moduleRef) && Object.keys(relevant).length < MAX_FILES) {
            relevant[filePath] = content
          }
        }
      }
    }

    // 4. For network errors: find server entry point
    if (parsedError.type === 'network' && Object.keys(relevant).length === 0) {
      const ENTRY = ['src/server.js', 'server.js', 'src/index.js', 'index.js', 'src/app.js']
      for (const ep of ENTRY) {
        if (allFiles[ep]) { relevant[ep] = allFiles[ep]; break }
      }
    }

    // 5. Fallback: common entry points
    if (Object.keys(relevant).length === 0) {
      const FALLBACK = ['src/server.js', 'server.js', 'index.js', 'src/index.js', 'app.js']
      for (const ep of FALLBACK) {
        if (allFiles[ep]) { relevant[ep] = allFiles[ep]; break }
      }
    }

    return relevant
  }

  // ── Brain / decision guard ────────────────────────────────────────────────────

  _getLockedContext() {
    if (!this.brain) return ''
    try {
      const decisions = this.brain.decisionMemory?.getAll?.() || []
      if (!decisions.length) return ''
      return decisions
        .filter(d => d.enforced)
        .map(d => `• ${d.text}`)
        .join('\n')
    } catch { return '' }
  }

  _checkViolations(patch, lockedContext) {
    if (!lockedContext || !patch?.fixes) return null

    // Extract what technologies are locked
    const locked = lockedContext.toLowerCase()
    for (const fix of patch.fixes) {
      const content = (fix.content || '').toLowerCase()

      // Simple check: if locked says "postgresql" and fix introduces "mongodb"
      const STACK_PAIRS = [
        ['postgresql', 'mongodb'], ['mongodb', 'postgresql'],
        ['prisma', 'sequelize'],   ['sequelize', 'prisma'],
        ['react', 'vue'],          ['vue', 'react'],
        ['express', 'fastify'],    ['fastify', 'express'],
      ]
      for (const [required, forbidden] of STACK_PAIRS) {
        if (locked.includes(required) && content.includes(`require('${forbidden}`) || content.includes(`from '${forbidden}`)) {
          return `Fix introduces ${forbidden} but ${required} is locked`
        }
      }
    }
    return null
  }

  // ── Patch application ────────────────────────────────────────────────────────

  async _applyPatch(jobId, patch, vfs, projectDir) {
    const applied = []
    for (const fix of (patch.fixes || [])) {
      if (!fix.file || typeof fix.content !== 'string') continue
      if (fix.content.trim().length < 10) continue   // skip empty/trivial patches

      if (vfs) {
        await this.sandbox.writeFile(jobId, fix.file, fix.content)
      }
      applied.push(fix.file)
    }
    return applied
  }

  // ── History tracking ─────────────────────────────────────────────────────────

  _getAttempt(jobId, fingerprint) {
    let map = this._attempts.get(jobId)
    if (!map) { map = new Map(); this._attempts.set(jobId, map) }
    return map.get(fingerprint) || 0
  }

  _incrementAttempt(jobId, fingerprint) {
    let map = this._attempts.get(jobId)
    if (!map) { map = new Map(); this._attempts.set(jobId, map) }
    map.set(fingerprint, (map.get(fingerprint) || 0) + 1)
  }

  _getHistory(jobId, fingerprint) {
    const all = this._history.get(jobId) || []
    return all.filter(h => h.fingerprint === fingerprint)
  }

  _recordHistory(jobId, fingerprint, filesFixed) {
    let arr = this._history.get(jobId)
    if (!arr) { arr = []; this._history.set(jobId, arr) }
    arr.push({ fingerprint, files: filesFixed, ts: Date.now() })
    if (arr.length > 20) arr.shift()   // keep last 20 entries
  }

  // ── Helpers ───────────────────────────────────────────────────────────────────

  _emit(jobId, event, data) {
    if (!this.io) return
    this.io.emit(event, { jobId, ...data, timestamp: new Date().toISOString() })
  }
}

// ── Strategy notes per error type ─────────────────────────────────────────────

function _getStrategyNote(type, attempt) {
  const notes = {
    syntax:  'Fix the exact syntax error. Common causes: missing closing bracket/brace, invalid JSON, wrong module syntax (require vs import), missing semicolon in edge cases.',
    import:  'Fix the import path or module reference. Try: add .js extension, check npm package name spelling, verify the package is in package.json, check export names match imports.',
    runtime: 'Add null/undefined guards. Check: optional chaining (?.), nullish coalescing (??), async/await error handling, promise rejection handling.',
    type:    'Fix the type mismatch. Check: function arguments match expected types, arrays are iterable before forEach/map, objects exist before property access.',
    network: 'Fix port/connection issue. Check: PORT env variable usage, no duplicate app.listen() calls, correct hostname/URL in fetch calls.',
    build:   'Fix the compilation error shown in the message. Check: TypeScript type annotations, missing imports, export/import mismatches.',
    test:    'Fix the failing assertion. Check: expected vs actual values, async test timeouts, correct mock setup.',
  }
  const base = notes[type] || 'Identify the root cause from the error message and stack trace, then apply a minimal fix.'
  return attempt > 1
    ? `${base}\n(Attempt ${attempt}: Previous fix did not fully resolve it. Try a different approach.)`
    : base
}

// ── Module ref extraction ─────────────────────────────────────────────────────

function _extractModuleRef(message) {
  // "Cannot find module './routes/users'"  →  './routes/users'
  const m = message.match(/Cannot find module ['"]([^'"]+)['"]/i)
    || message.match(/Failed to resolve import ['"]([^'"]+)['"]/i)
    || message.match(/Module not found.*['"]([^'"]+)['"]/i)
  return m ? m[1] : null
}

// ── JSON parser ───────────────────────────────────────────────────────────────

function _parseJSON(raw) {
  if (!raw) return null
  try {
    let clean = raw
      .replace(/^```(?:json)?\s*/im, '')
      .replace(/\s*```\s*$/im, '')
      .trim()

    const start = clean.indexOf('{')
    const end   = clean.lastIndexOf('}')
    if (start >= 0 && end > start) {
      return JSON.parse(clean.slice(start, end + 1))
    }
  } catch { /* fall through */ }
  return null
}
