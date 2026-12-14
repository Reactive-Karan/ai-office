/**
 * Code Extractor — Robust multi-pattern extraction engine.
 *
 * LLMs output code files in MANY different formats. This extractor
 * handles all known patterns:
 *
 *   Pattern 1:  ```lang\n// path/file.ext\ncode```
 *   Pattern 2:  ### path/file.ext\n```lang\ncode```
 *   Pattern 3:  **path/file.ext**\n```lang\ncode```
 *   Pattern 4:  `path/file.ext`:\n```lang\ncode```
 *   Pattern 5:  // File: path/file.ext\n```lang\ncode```
 *   Pattern 6:  <!-- path/file.ext -->\n```lang\ncode```
 *   Pattern 7:  path/file.ext:\n```lang\ncode```  (bare path before fence)
 *   Pattern 8:  ```lang title="path/file.ext"\ncode```
 *   Pattern 9:  📄 path/file.ext\n```lang\ncode```
 *   Pattern 10: File: path/file.ext (header before fence)
 *   Pattern 11: Python # path/file.py comment inside fence
 *   Pattern 12: Prisma-style fences: ```prisma\n// prisma/schema.prisma\ncode```
 *
 * File path validation:
 *   - Must contain at least one / or be a root file (package.json, Dockerfile, etc.)
 *   - Must have a valid extension OR be a known filename (Dockerfile, .env, etc.)
 *   - Rejects paths with spaces (likely prose, not filenames)
 *   - Rejects paths that are clearly sentences
 *
 * Deduplication:
 *   - Later extractions overwrite earlier ones (last wins)
 *   - Normalizes paths: strips leading ./ and ./
 */

// Known root files that don't have extensions
const KNOWN_ROOT_FILES = new Set([
  'Dockerfile', '.dockerignore', '.gitignore', '.env', '.env.example',
  '.env.local', '.env.production', '.env.development', '.env.test',
  'Makefile', 'Procfile', 'docker-compose.yml', 'docker-compose.yaml',
  'docker-compose.override.yml', '.eslintrc', '.prettierrc',
  'tsconfig.json', 'jest.config.js', 'vite.config.js', 'vite.config.ts',
  'tailwind.config.js', 'postcss.config.js', 'next.config.js',
  'next.config.mjs', '.babelrc', 'vercel.json', 'fly.toml',
  'render.yaml', 'railway.json', 'netlify.toml',
])

// Valid file extensions (lowercase)
const VALID_EXTENSIONS = new Set([
  'js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs',
  'py', 'pyw', 'pyi',
  'go', 'rs', 'rb', 'php', 'java', 'kt', 'swift', 'c', 'cpp', 'h',
  'html', 'htm', 'css', 'scss', 'sass', 'less',
  'json', 'yaml', 'yml', 'toml', 'ini', 'cfg',
  'md', 'mdx', 'txt', 'csv',
  'sql', 'prisma', 'graphql', 'gql',
  'sh', 'bash', 'zsh', 'bat', 'ps1',
  'xml', 'svg', 'env', 'lock',
  'dockerfile', 'conf', 'nginx',
])

/**
 * Validate that a string looks like a real file path.
 */
function isValidFilePath(p) {
  if (!p || typeof p !== 'string') return false

  const trimmed = p.trim()

  // Reject empty or too long
  if (trimmed.length < 2 || trimmed.length > 200) return false

  // Reject if it contains spaces (likely prose)
  if (/\s/.test(trimmed)) return false

  // Reject if it starts with common prose patterns
  if (/^(the|this|a|an|and|or|if|for|with|from|to|in|on|at|by|is|are|was|were|be|have|has|do|does|did|will|would|could|should|may|might|can|shall)/i.test(trimmed)) {
    return false
  }

  // Known root files
  const basename = trimmed.split('/').pop()
  if (KNOWN_ROOT_FILES.has(basename)) return true

  // Check extension
  const ext = basename.split('.').pop()?.toLowerCase()
  if (ext && VALID_EXTENSIONS.has(ext)) return true

  // Files without extension but with path separators (e.g., src/config)
  if (trimmed.includes('/') && !trimmed.includes(' ')) return true

  return false
}

/**
 * Normalize a file path — strip leading ./ and ensure consistency.
 */
function normalizePath(p) {
  let result = p.trim()
  // Strip leading ./
  result = result.replace(/^\.\//, '')
  // Strip leading /
  result = result.replace(/^\//, '')
  // Collapse double slashes
  result = result.replace(/\/+/g, '/')
  return result
}

/**
 * Extract all code files from an agent's markdown output.
 *
 * @param {string} agentRole — agent name (for logging)
 * @param {string} output    — raw markdown output from the agent
 * @returns {Object.<string, string>} — { normalizedPath: codeContent }
 */
export function extractCodeFiles(agentRole, output) {
  if (!output || typeof output !== 'string') return {}

  const files = {}

  // ── Pattern 1: ```lang\n// path/file.ext\ncode```
  // Also handles: # path/file.py (Python comment)
  {
    const re = /```([\w.-]*)\n\s*(?:\/\/\s*(?:File:\s*)?|#\s*(?:File:\s*)?)([^\n]+)\n([\s\S]*?)```/g
    let m
    while ((m = re.exec(output)) !== null) {
      const [, , rawPath, code] = m
      const cleanPath = rawPath.replace(/\s*[-–—].*$/, '').trim()
      if (isValidFilePath(cleanPath) && code.trim()) {
        files[normalizePath(cleanPath)] = code.trimEnd()
      }
    }
  }

  // ── Pattern 2: ### path/file.ext\n```lang\ncode```
  {
    const re = /###\s+([^\n]+?)\s*\n\s*```[\w.-]*\n([\s\S]*?)```/g
    let m
    while ((m = re.exec(output)) !== null) {
      const [, rawPath, code] = m
      const cleanPath = rawPath.replace(/\s*[-–—].*$/, '').trim()
      if (isValidFilePath(cleanPath) && code.trim()) {
        files[normalizePath(cleanPath)] = code.trimEnd()
      }
    }
  }

  // ── Pattern 3: **path/file.ext**\n```lang\ncode```
  {
    const re = /\*\*([^\s*]+(?:\.\w+)?)\*\*[:\s]*\n\s*```[\w.-]*\n([\s\S]*?)```/g
    let m
    while ((m = re.exec(output)) !== null) {
      const [, rawPath, code] = m
      if (isValidFilePath(rawPath) && code.trim()) {
        files[normalizePath(rawPath)] = code.trimEnd()
      }
    }
  }

  // ── Pattern 4: `path/file.ext`:\n```lang\ncode```
  {
    const re = /`([^\s`]+(?:\.\w+)?)`[:\s]*\n\s*```[\w.-]*\n([\s\S]*?)```/g
    let m
    while ((m = re.exec(output)) !== null) {
      const [, rawPath, code] = m
      if (isValidFilePath(rawPath) && code.trim()) {
        files[normalizePath(rawPath)] = code.trimEnd()
      }
    }
  }

  // ── Pattern 5: <!-- path/file.ext -->\n```lang\ncode```
  {
    const re = /<!--\s*([^\s]+(?:\.\w+)?)\s*-->\s*\n\s*```[\w.-]*\n([\s\S]*?)```/g
    let m
    while ((m = re.exec(output)) !== null) {
      const [, rawPath, code] = m
      if (isValidFilePath(rawPath) && code.trim()) {
        files[normalizePath(rawPath)] = code.trimEnd()
      }
    }
  }

  // ── Pattern 6: ```lang title="path/file.ext"\ncode```
  {
    const re = /```[\w.-]*\s+title=["']([^"']+)["']\s*\n([\s\S]*?)```/g
    let m
    while ((m = re.exec(output)) !== null) {
      const [, rawPath, code] = m
      if (isValidFilePath(rawPath) && code.trim()) {
        files[normalizePath(rawPath)] = code.trimEnd()
      }
    }
  }

  // ── Pattern 7: Bare path before fence — path/file.ext:\n```lang\ncode```
  {
    const re = /\n([a-zA-Z0-9_./-]+\.\w+)\s*:?\s*\n\s*```[\w.-]*\n([\s\S]*?)```/g
    let m
    while ((m = re.exec(output)) !== null) {
      const [, rawPath, code] = m
      if (isValidFilePath(rawPath) && code.trim()) {
        files[normalizePath(rawPath)] = code.trimEnd()
      }
    }
  }

  // ── Pattern 8: 📄 path/file.ext\n```lang\ncode```  (emoji prefixed)
  {
    const re = /[📄📁🗂️📝]\s*([^\s\n]+(?:\.\w+)?)\s*\n\s*```[\w.-]*\n([\s\S]*?)```/g
    let m
    while ((m = re.exec(output)) !== null) {
      const [, rawPath, code] = m
      if (isValidFilePath(rawPath) && code.trim()) {
        files[normalizePath(rawPath)] = code.trimEnd()
      }
    }
  }

  // ── Pattern 9: File: path/file.ext\n```lang\ncode```
  {
    const re = /\bFile:\s*([^\s\n]+(?:\.\w+)?)\s*\n\s*```[\w.-]*\n([\s\S]*?)```/gi
    let m
    while ((m = re.exec(output)) !== null) {
      const [, rawPath, code] = m
      if (isValidFilePath(rawPath) && code.trim()) {
        files[normalizePath(rawPath)] = code.trimEnd()
      }
    }
  }

  // ── Pattern 10: #### path/file.ext\n```lang\ncode``` (any heading level)
  {
    const re = /#{1,6}\s+([^\s\n]+\.\w+)\s*\n\s*```[\w.-]*\n([\s\S]*?)```/g
    let m
    while ((m = re.exec(output)) !== null) {
      const [, rawPath, code] = m
      if (isValidFilePath(rawPath) && code.trim() && !files[normalizePath(rawPath)]) {
        files[normalizePath(rawPath)] = code.trimEnd()
      }
    }
  }

  // ── Pattern 11: UNCLOSED code fences — LLM truncated output without closing ```
  // Small models frequently forget to close fences. If we found nothing so far,
  // try matching open fences that run to end-of-string.
  if (Object.keys(files).length === 0) {
    // Try: ```lang\n// path/file.ext\ncode<EOF>  (no closing ```)
    const re = /```([\w.-]*)\n\s*(?:\/\/\s*(?:File:\s*)?|#\s*(?:File:\s*)?)([^\n]+)\n([\s\S]+?)(?:```|$)/g
    let m
    while ((m = re.exec(output)) !== null) {
      const [, , rawPath, code] = m
      const cleanPath = rawPath.replace(/\s*[-–—].*$/, '').trim()
      if (isValidFilePath(cleanPath) && code.trim()) {
        files[normalizePath(cleanPath)] = code.trimEnd()
      }
    }
  }

  // ── Pattern 12: Multiple unclosed fences separated by blank lines or new fences
  // If still nothing, try splitting on ``` openers and extracting path from first line
  if (Object.keys(files).length === 0) {
    const blocks = output.split(/```[\w.-]*\n/).slice(1) // skip text before first fence
    for (const block of blocks) {
      const content = block.replace(/```[\s\S]*$/, '').trim() // strip trailing fence if present
      if (!content) continue
      const firstLine = content.split('\n')[0].trim()
      // Check if first line is a comment with a path
      const pathMatch = firstLine.match(/^(?:\/\/|#)\s*(?:File:\s*)?(.+)/)
      if (pathMatch) {
        const rawPath = pathMatch[1].replace(/\s*[-–—].*$/, '').trim()
        if (isValidFilePath(rawPath)) {
          const code = content.split('\n').slice(1).join('\n').trim()
          if (code) files[normalizePath(rawPath)] = code
        }
      }
    }
  }

  return files
}

/**
 * Extract markdown sections (non-code content) from agent output.
 * Used for reports, documentation, and plans.
 */
export function extractMarkdownSections(output) {
  return output
}

/**
 * Count the number of extractable code files in an output.
 * Useful for validation checks.
 */
export function countCodeFiles(output) {
  return Object.keys(extractCodeFiles('count', output)).length
}
