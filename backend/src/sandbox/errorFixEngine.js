/**
 * ErrorFixEngine — Auto-repair loop for sandbox runtime errors.
 *
 * When the process emits a recognisable error to stderr, the SandboxManager
 * fires sandbox:error_detected. The server wires that event to this engine,
 * which:
 *
 *   1. Collects the relevant source files from the VirtualFS
 *   2. Sends a focused prompt to the LLM (not a full-pipeline run)
 *   3. Applies the minimal set of file patches returned by the LLM
 *   4. Writes patched files to disk (via SandboxManager.writeFile)
 *   5. Emits sandbox:fix_applied so the frontend can update the editor
 *      and prompt the user to restart the process
 *
 * Safety limits:
 *   MAX_ATTEMPTS = 3  — after that, emit sandbox:fix_exhausted
 *   Deduplication    — only one concurrent fix per jobId
 */

const MAX_ATTEMPTS = 3

export class ErrorFixEngine {
  constructor(llm, sandboxManager, io) {
    this.llm     = llm
    this.sandbox = sandboxManager
    this.io      = io
    this.fixing  = new Set()     // jobIds currently being fixed
    this.attempts = new Map()    // jobId → number
  }

  // ── Public API ───────────────────────────────────────────────────────────────

  /**
   * Attempt to fix the error for jobId.
   * Safe to call multiple times — deduplication is built in.
   *
   * @param {string} jobId
   * @param {string} errorText  — raw stderr output
   */
  async attemptFix(jobId, errorText) {
    if (this.fixing.has(jobId)) return   // already fixing

    const attempt = (this.attempts.get(jobId) || 0) + 1
    if (attempt > MAX_ATTEMPTS) {
      this._emit(jobId, 'sandbox:fix_exhausted', {
        message: `Auto-fix gave up after ${MAX_ATTEMPTS} attempts. Review the code manually.`,
        attempts: attempt - 1,
      })
      return
    }

    this.attempts.set(jobId, attempt)
    this.fixing.add(jobId)

    this._emit(jobId, 'sandbox:fixing', {
      attempt,
      error: errorText.slice(0, 400),
    })

    try {
      const vfs = this.sandbox.fileSystems.get(jobId)
      if (!vfs) {
        this.fixing.delete(jobId)
        return
      }

      const relevantFiles = this._findRelevantFiles(errorText, vfs.files)
      if (Object.keys(relevantFiles).length === 0) {
        this._emit(jobId, 'sandbox:fix_failed', {
          attempt,
          reason: 'Could not identify affected files from the error output.',
        })
        this.fixing.delete(jobId)
        return
      }

      const patch = await this._askLLM(errorText, relevantFiles)
      if (!patch?.fixes?.length) {
        this._emit(jobId, 'sandbox:fix_failed', {
          attempt,
          reason: 'LLM did not return actionable fixes.',
        })
        this.fixing.delete(jobId)
        return
      }

      // Apply all patched files
      const applied = []
      for (const fix of patch.fixes) {
        if (fix.file && typeof fix.content === 'string' && fix.content.trim().length > 0) {
          await this.sandbox.writeFile(jobId, fix.file, fix.content)
          applied.push(fix.file)
        }
      }

      if (applied.length === 0) {
        this._emit(jobId, 'sandbox:fix_failed', { attempt, reason: 'Patch files were empty.' })
        this.fixing.delete(jobId)
        return
      }

      this._emit(jobId, 'sandbox:fix_applied', {
        attempt,
        explanation: patch.explanation || 'Bug fixed.',
        filesFixed:  applied,
      })

    } catch (err) {
      this._emit(jobId, 'sandbox:fix_failed', { attempt, reason: err.message })
    } finally {
      this.fixing.delete(jobId)
    }
  }

  /** Reset the attempt counter (e.g. when the user manually edits a file). */
  resetAttempts(jobId) {
    this.attempts.delete(jobId)
  }

  // ── LLM prompt ───────────────────────────────────────────────────────────────

  async _askLLM(errorText, relevantFiles) {
    const fileContext = Object.entries(relevantFiles)
      .slice(0, 6)
      .map(([p, c]) => `### ${p}\n\`\`\`\n${c.slice(0, 3500)}\n\`\`\``)
      .join('\n\n')

    const prompt = `You are an expert Node.js / React developer. Fix the runtime error below with a minimal, precise patch.

## ERROR
\`\`\`
${errorText.slice(0, 1500)}
\`\`\`

## RELEVANT SOURCE FILES
${fileContext}

## INSTRUCTIONS
- Identify the exact root cause
- Return ONLY a JSON object — no markdown, no commentary outside JSON
- Each fix must contain the COMPLETE fixed file (not a diff)
- Never add TODO comments or placeholders
- Preserve all existing functionality

## OUTPUT FORMAT (valid JSON only)
{
  "explanation": "one sentence: what was wrong and what was changed",
  "fixes": [
    {
      "file": "relative/path/to/file.js",
      "content": "...complete fixed file content..."
    }
  ]
}`

    const raw = await this.llm.chat([
      { role: 'system', content: 'You are a senior developer debugging runtime errors. Respond with valid JSON only.' },
      { role: 'user',   content: prompt },
    ])

    return this._parseJSON(raw)
  }

  // ── Helpers ──────────────────────────────────────────────────────────────────

  /**
   * Find files mentioned in the error stack trace.
   * Falls back to common entry points if nothing is found.
   */
  _findRelevantFiles(errorText, allFiles) {
    const relevant = {}

    for (const [filePath, content] of Object.entries(allFiles)) {
      const basename = filePath.split('/').pop()
      if (errorText.includes(basename) || errorText.includes(filePath)) {
        relevant[filePath] = content
        if (Object.keys(relevant).length >= 5) break
      }
    }

    // Fallback: known entry points
    if (Object.keys(relevant).length === 0) {
      const ENTRY_POINTS = [
        'src/server.js', 'server.js', 'index.js', 'app.js',
        'src/index.js', 'src/app.js', 'src/index.ts', 'src/app.ts',
      ]
      for (const ep of ENTRY_POINTS) {
        if (allFiles[ep]) { relevant[ep] = allFiles[ep]; break }
      }
    }

    return relevant
  }

  _parseJSON(raw) {
    try {
      let clean = raw
        .replace(/^```(?:json)?\s*/im, '')
        .replace(/\s*```\s*$/im,        '')
        .trim()

      const start = clean.indexOf('{')
      const end   = clean.lastIndexOf('}')
      if (start >= 0 && end > start) {
        return JSON.parse(clean.slice(start, end + 1))
      }
    } catch { /* fall through */ }
    return null
  }

  _emit(jobId, event, data) {
    this.io.emit(event, { jobId, ...data, timestamp: new Date().toISOString() })
  }
}
