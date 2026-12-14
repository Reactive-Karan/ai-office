/**
 * ErrorParser — Transforms raw stderr/stdout into structured, classified error objects.
 *
 * Error taxonomy (7 classes):
 *   syntax      — SyntaxError, unexpected token, JSON parse error
 *   import      — Cannot find module, ERR_MODULE_NOT_FOUND, ETARGET, missing package
 *   runtime     — TypeError, ReferenceError, null/undefined access
 *   type        — wrong argument types, missing required props
 *   network     — ECONNREFUSED, EADDRINUSE, fetch failed, ETIMEDOUT
 *   build       — Webpack/Vite/tsc/eslint compile errors
 *   test        — Jest/Vitest/Mocha assertion failures, test timeouts
 *
 * ── OUTPUT FORMAT ─────────────────────────────────────────────────────────────
 *
 *   {
 *     type:        'runtime',             // error class (7 types above)
 *     code:        'TypeError',           // JS error constructor name
 *     message:     'Cannot read prop…',   // cleaned error message
 *     file:        'src/server.js',       // relative file path (if found)
 *     line:        42,                    // line number (if found)
 *     column:      8,                     // column number (if found)
 *     stack:       [ ... ],               // parsed stack frames
 *     raw:         '...',                 // original stderr (trimmed)
 *     fingerprint: 'abc123',             // stable hash for deduplication
 *     severity:    'critical',           // 'critical' | 'high' | 'medium' | 'low'
 *     fixable:     true,                 // whether auto-fix should be attempted
 *     hint:        '...',                // suggested fix category
 *   }
 */

import crypto from 'crypto'

// ── Error type patterns ────────────────────────────────────────────────────────

const TYPE_RULES = [
  // syntax errors
  {
    type: 'syntax',
    patterns: [
      /SyntaxError/i,
      /Unexpected (token|identifier|end of input)/i,
      /Invalid or unexpected token/i,
      /JSON\.parse|JSON Parse Error/i,
      /Unterminated string constant/i,
      /missing \) after argument list/i,
      /Cannot use import statement/i,
    ],
    severity: 'critical',
    fixable: true,
    hint: 'Check file syntax: missing bracket, invalid JSON, or wrong module format',
  },

  // import / module errors
  {
    type: 'import',
    patterns: [
      /Cannot find module/i,
      /ERR_MODULE_NOT_FOUND/,
      /MODULE_NOT_FOUND/,
      /ETARGET/,
      /Failed to resolve import/i,
      /Could not resolve/i,
      /Module not found/i,
      /Cannot resolve module/i,
      /Package subpath .+ is not defined/i,
      /does not provide an export named/i,
    ],
    severity: 'critical',
    fixable: true,
    hint: 'Check import paths, npm package names, and package.json dependencies',
  },

  // network / port / connection errors
  {
    type: 'network',
    patterns: [
      /ECONNREFUSED/,
      /EADDRINUSE/,
      /ENOTFOUND/,
      /ETIMEDOUT/,
      /ENETUNREACH/,
      /fetch failed/i,
      /getaddrinfo/i,
      /connect ECONNRESET/i,
      /socket hang up/i,
    ],
    severity: 'high',
    fixable: true,
    hint: 'Port conflict or missing service. Check PORT env var or connection target',
  },

  // build / compile errors
  {
    type: 'build',
    patterns: [
      /error TS\d+:/i,
      /error\[E\d+\]/i,               // rustc style (future)
      /Build failed/i,
      /Compilation failed/i,
      /webpack.*error/i,
      /vite.*error/i,
      /Rollup.*error/i,
      /ESLint:/i,
      /tsc.*error/i,
      /babel.*error/i,
    ],
    severity: 'critical',
    fixable: true,
    hint: 'Compile-time error in TypeScript, Vite, or build toolchain',
  },

  // test failures
  {
    type: 'test',
    patterns: [
      /FAIL\s+src\//i,
      /● .*failed/i,
      /AssertionError/i,
      /expect\(.*\)\.to/i,
      /Test suite failed to run/i,
      /\d+ (tests?|specs?) failed/i,
      /FAILED Tests/i,
    ],
    severity: 'medium',
    fixable: true,
    hint: 'Test assertion failure — inspect expected vs actual values',
  },

  // type errors
  {
    type: 'type',
    patterns: [
      /TypeError/i,
      /is not a function/i,
      /is not iterable/i,
      /Cannot read propert/i,
      /Cannot set propert/i,
      /of undefined/i,
      /of null/i,
      /is undefined/i,
    ],
    severity: 'high',
    fixable: true,
    hint: 'Null/undefined access or wrong type passed to function',
  },

  // runtime errors (catch-all for JS errors)
  {
    type: 'runtime',
    patterns: [
      /ReferenceError/i,
      /RangeError/i,
      /URIError/i,
      /EvalError/i,
      /UnhandledPromiseRejection/i,
      /unhandledRejection/i,
      /at Object\.\<anonymous\>/i,
    ],
    severity: 'high',
    fixable: true,
    hint: 'Unhandled runtime exception — check async error handling',
  },
]

// ── Stack frame pattern ────────────────────────────────────────────────────────

//   at FunctionName (/abs/path/file.js:42:8)
//   at file.js:42:8
//   at async run (file.js:10:5)
const FRAME_RE = /^\s+at\s+(?:(.+?)\s+\((.+):(\d+):(\d+)\)|(.+):(\d+):(\d+))\s*$/

// ── Public API ─────────────────────────────────────────────────────────────────

export class ErrorParser {

  /**
   * Parse raw stderr text into a structured error object.
   * Returns null if the text doesn't look like a real error.
   *
   * @param {string} raw   — raw stderr / stdout output
   * @returns {ParsedError|null}
   */
  static parse(raw) {
    if (!raw?.trim()) return null

    const text = raw.trim()

    // Classify
    const rule = _classify(text)
    if (!rule) return null  // looks like a warning / deprecation notice, skip

    // Extract primary error line
    const errorLine   = _extractErrorLine(text)
    const codeMatch   = text.match(/^(TypeError|SyntaxError|ReferenceError|RangeError|URIError|EvalError|Error):/m)
    const code        = codeMatch?.[1] || rule.type.charAt(0).toUpperCase() + rule.type.slice(1) + 'Error'
    const message     = _cleanMessage(errorLine || text.split('\n')[0])

    // Parse stack frames
    const frames      = _parseStack(text)
    const topFrame    = frames[0] || {}

    return {
      type:        rule.type,
      code,
      message,
      file:        topFrame.file   || _extractFileFromMessage(text),
      line:        topFrame.line   || null,
      column:      topFrame.column || null,
      stack:       frames,
      raw:         text.slice(0, 4000),
      fingerprint: _fingerprint(code, message),
      severity:    rule.severity,
      fixable:     rule.fixable,
      hint:        rule.hint,
    }
  }

  /**
   * Parse multiple raw output lines (e.g. from a log buffer).
   * Returns array of unique parsed errors (deduplicated by fingerprint).
   *
   * @param {string} rawOutput
   * @returns {ParsedError[]}
   */
  static parseAll(rawOutput) {
    if (!rawOutput?.trim()) return []

    // Split on common error boundary markers
    const chunks = rawOutput.split(/(?=\n(?:Error|TypeError|SyntaxError|ReferenceError|FAIL\s|✕\s))/m)

    const seen   = new Set()
    const errors = []

    for (const chunk of chunks) {
      const parsed = ErrorParser.parse(chunk)
      if (parsed && !seen.has(parsed.fingerprint)) {
        seen.add(parsed.fingerprint)
        errors.push(parsed)
      }
    }

    // If nothing was parsed but text looks like an error, parse the whole thing
    if (errors.length === 0) {
      const fallback = ErrorParser.parse(rawOutput)
      if (fallback) errors.push(fallback)
    }

    return errors
  }

  /**
   * Check if raw text qualifies as a real error (vs. warning/info).
   *
   * @param {string} text
   * @returns {boolean}
   */
  static isError(text) {
    if (!text?.trim()) return false
    if (/DeprecationWarning|ExperimentalWarning|--experimental/i.test(text)) return false
    return _classify(text) !== null
  }

  /**
   * Summarise an array of parsed errors for prompt injection.
   *
   * @param {ParsedError[]} errors
   * @returns {string}
   */
  static toPromptSummary(errors) {
    if (!errors?.length) return ''
    return errors.map((e, i) =>
      `Error ${i + 1} [${e.type}/${e.severity}]:\n` +
      `  Code:    ${e.code}\n` +
      `  Message: ${e.message}\n` +
      (e.file ? `  File:    ${e.file}${e.line ? `:${e.line}` : ''}\n` : '') +
      `  Hint:    ${e.hint}`
    ).join('\n\n')
  }
}

// ── Private helpers ────────────────────────────────────────────────────────────

function _classify(text) {
  // Skip non-errors
  if (/^(info|warn|debug|log|hint)\b/i.test(text.split('\n')[0])) return null
  if (/DeprecationWarning|ExperimentalWarning/i.test(text)) return null

  for (const rule of TYPE_RULES) {
    if (rule.patterns.some(p => p.test(text))) {
      return rule
    }
  }
  return null
}

function _extractErrorLine(text) {
  // Look for the line that starts with an error constructor
  const lines = text.split('\n')
  for (const line of lines) {
    if (/^(TypeError|SyntaxError|ReferenceError|RangeError|Error|FAIL)[\s:]/i.test(line.trim())) {
      return line.trim()
    }
  }
  return null
}

function _cleanMessage(raw) {
  if (!raw) return ''
  return raw
    .replace(/^(TypeError|SyntaxError|ReferenceError|RangeError|EvalError|URIError|Error):\s*/i, '')
    .replace(/\s+at\s+.+$/, '')   // strip "at" suffix on same line
    .trim()
    .slice(0, 300)
}

function _parseStack(text) {
  const frames = []
  for (const line of text.split('\n')) {
    const m = line.match(FRAME_RE)
    if (!m) continue

    // Two capture groups: with name + parens, or bare path
    const fn   = m[1] || '<anonymous>'
    const file = _normaliseFilePath(m[2] || m[5] || '')
    const lineN = parseInt(m[3] || m[6]) || null
    const col   = parseInt(m[4] || m[7]) || null

    // Skip node internals
    if (!file || file.startsWith('node:') || file.includes('node_modules/')) continue

    frames.push({ fn, file, line: lineN, column: col })
    if (frames.length >= 8) break
  }
  return frames
}

function _extractFileFromMessage(text) {
  // Match  /abs/path/file.js:42  or  relative/path.js:42
  const m = text.match(/([a-zA-Z0-9_./\\-]+\.[jt]sx?):(\d+)/)
  return m ? _normaliseFilePath(m[1]) : null
}

function _normaliseFilePath(raw) {
  if (!raw) return null
  // Convert absolute paths to relative when inside project
  return raw
    .replace(/\\/g, '/')
    .replace(/^.*?\/(?:src|backend|frontend|app|server|client)\//, (m) => m.split('/').slice(-2).join('/'))
    .replace(/^.*?\/projects\/[^/]+\//, '')   // strip project root prefix
}

function _fingerprint(code, message) {
  // Normalise: take only the first clause (up to " — ", " at ", " in ", or 60 chars)
  // so that minor differences in surrounding context don't change the fingerprint
  const normalised = message
    .replace(/\s+(at|in|from)\s+.+/i, '')   // strip "at ..." suffix
    .replace(/\s+[-–—]\s+.+/, '')            // strip "— ..." suffix
    .replace(/\s*\(.*?\)\s*$/, '')           // strip trailing parenthesized notes
    .trim()
    .slice(0, 60)

  const stable = `${code}:${normalised}`
  return crypto.createHash('sha256').update(stable).digest('hex').slice(0, 12)
}
