/**
 * Sanitizer — Post-processing layer that cleans agent output.
 *
 * Runs AFTER the agent produces output, BEFORE it's stored in memory
 * or passed to the next agent.
 *
 * What it strips:
 *   1. AI preambles ("Here is the code...", "I've implemented...")
 *   2. Post-ambles ("Let me know if you need changes!", "Hope this helps!")
 *   3. Excessive narrative comments inside code blocks
 *   4. Deprecated package usage (body-parser, etc.)
 *   5. require() in ES module contexts → remap to import
 *   6. console.log debugging left in production code
 *   7. Repetitive blank lines
 *
 * What it NEVER strips:
 *   - API documentation comments (/** ... )
 *   - Meaningful inline comments (// validates the JWT token)
 *   - Type annotations and JSDoc
 *   - Error messages and logging statements
 */

// ── AI preamble patterns to strip ────────────────────────────────────────────

// Only strip CLEAR AI preambles that appear BEFORE any code content.
// These patterns are anchored to the start of the output (^) so they only
// match the very beginning, not legitimate comments inside code.
const PREAMBLE_PATTERNS = [
  /^(certainly!|of course!|sure!|absolutely!|great!|happy to help!?)\s*\n/gim,
  /^(here['']?s?\s+the\s+(complete|full|entire|updated)\s+)[^\n]*\n/gim,
  /^(i['']?ve\s+(created|built|written|implemented|designed)\s+)[^\n]*\n/gim,
]

// ── AI post-amble patterns to strip ──────────────────────────────────────────

// Only strip CLEAR AI sign-offs at the END of output.
// Much more conservative — only strip chatbot-style closers.
const POSTAMBLE_PATTERNS = [
  /\n(let me know if (you need|you have|there are)[^\n]*)\s*$/gim,
  /\n(feel free to (ask|reach out|contact)[^\n]*)\s*$/gim,
  /\n(hope this helps?[^\n]*)\s*$/gim,
  /\n(don['']t hesitate to[^\n]*)\s*$/gim,
]

// ── Deprecated package substitutions ─────────────────────────────────────────

const DEPRECATION_SUBSTITUTIONS = [
  // body-parser → express.json()
  {
    find: /import\s+bodyParser\s+from\s+['"]body-parser['"]/g,
    replace: '// body-parser removed — using express.json()',
  },
  {
    find: /const\s+bodyParser\s*=\s*require\(['"]body-parser['"]\)/g,
    replace: '// body-parser removed — using express.json()',
  },
  {
    find: /app\.use\(bodyParser\.json\(\)\)/g,
    replace: 'app.use(express.json())',
  },
  {
    find: /app\.use\(bodyParser\.urlencoded\(\{[^}]*\}\)\)/g,
    replace: 'app.use(express.urlencoded({ extended: true }))',
  },
  // moment.js → date-fns
  {
    find: /require\(['"]moment['"]\)/g,
    replace: "// moment.js is legacy — use date-fns or Temporal API instead",
  },
  // lodash full import → named import
  {
    find: /import\s+_\s+from\s+['"]lodash['"]/g,
    replace: "import { /* specific functions */ } from 'lodash-es'",
  },
]

// ── Sanitizer class ──────────────────────────────────────────────────────────

export class Sanitizer {
  /**
   * Full sanitization pipeline.
   *
   * @param {string} output — raw agent output
   * @param {object} options
   * @param {boolean} options.stripNarrative — strip AI narrative text (default: true)
   * @param {boolean} options.fixDeprecations — fix deprecated packages (default: true)
   * @param {boolean} options.removeDebugLogs — strip debug console.logs (default: false)
   *                                             (careful — may remove intentional logging)
   * @returns {string} sanitized output
   */
  static sanitize(output, options = {}) {
    if (!output || typeof output !== 'string') return output || ''

    const {
      stripNarrative  = true,
      fixDeprecations = true,
      removeDebugLogs = false,
    } = options

    let result = output

    if (stripNarrative) {
      result = this._stripNarrative(result)
    }

    if (fixDeprecations) {
      result = this._fixDeprecations(result)
    }

    if (removeDebugLogs) {
      result = this._removeDebugLogs(result)
    }

    result = this._cleanupWhitespace(result)

    return result
  }

  /**
   * Strip AI preambles, post-ambles, and narrative text that doesn't
   * belong in production code output.
   */
  static _stripNarrative(text) {
    let result = text

    // Strip preambles (beginning of response)
    for (const pattern of PREAMBLE_PATTERNS) {
      result = result.replace(pattern, '')
    }

    // Strip post-ambles (end of response)
    for (const pattern of POSTAMBLE_PATTERNS) {
      result = result.replace(pattern, '')
    }

    // NOTE: We intentionally do NOT strip "Step N:" headers or
    // narrative text inside code blocks. The sanitizer was previously
    // too aggressive and stripped legitimate documentation comments.
    // The OutputContract handles quality enforcement instead.

    return result.trim()
  }

  /**
   * Replace deprecated package imports and usage with modern equivalents.
   */
  static _fixDeprecations(text) {
    let result = text
    for (const { find, replace } of DEPRECATION_SUBSTITUTIONS) {
      result = result.replace(find, replace)
    }
    return result
  }

  /**
   * Remove debug console.log calls that were accidentally left in.
   * Conservative — only removes console.logs that are clearly debug artifacts.
   */
  static _removeDebugLogs(text) {
    return text.replace(
      /^\s*console\.log\(\s*['"`]debug:/gim,
      (match) => match.replace('console.log', '// [debug removed] console.log')
    )
  }

  /**
   * Collapse multiple blank lines, trim edges.
   */
  static _cleanupWhitespace(text) {
    return text
      .replace(/\n{4,}/g, '\n\n\n')   // max 3 consecutive newlines
      .replace(/[ \t]+$/gm, '')        // trailing whitespace on each line
      .trim()
  }

  /**
   * Extract only the code blocks from a mixed output (narrative + code).
   * Useful when an agent returns both explanation and code and we only want code.
   *
   * @param {string} text
   * @returns {string[]} array of code block contents
   */
  static extractCodeBlocks(text) {
    const blocks = []
    const regex = /```(?:\w+)?\n?([\s\S]*?)```/g
    let match
    while ((match = regex.exec(text)) !== null) {
      const content = match[1].trim()
      if (content.length > 20) blocks.push(content)
    }
    return blocks
  }

  /**
   * Check if output is "pure code" (no meaningful narrative mixed in).
   * Used to decide whether sanitization was effective.
   *
   * @param {string} output
   * @returns {boolean}
   */
  static isPureCode(output) {
    const lines = output.split('\n')
    let codeLines = 0
    let narrativeLines = 0

    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed) continue

      // Code indicators
      if (/^(import|export|const|let|var|function|class|async|def|from|if|for|while|return|app\.|router\.|@)/.test(trimmed)) {
        codeLines++
      }
      // Narrative indicators
      if (/^[A-Z][a-z].*[.!?]$/.test(trimmed) && !trimmed.startsWith('//')) {
        narrativeLines++
      }
    }

    const total = codeLines + narrativeLines
    if (total === 0) return false
    return (codeLines / total) > 0.7
  }
}
