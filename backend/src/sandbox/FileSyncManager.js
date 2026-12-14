/**
 * FileSyncManager — Pushes ForgeOrchestrator task outputs to the live sandbox.
 *
 * Called after every agent task completes in ForgeOrchestrator._executeTask().
 * Extracts code files from agent output JSON, writes them to:
 *   A) SandboxManager VirtualFS (in-memory)
 *   B) Disk (via SandboxManager.writeFile)
 *
 * Then decides whether to restart the running process:
 *   - Server-side file changed (backend/server.js, routes, models) → restart
 *   - Frontend-only change (React components, CSS) → no restart (hot reload)
 *   - Config change (package.json, .env) → restart
 *
 * ── OUTPUT FORMAT ────────────────────────────────────────────────────────────
 *
 *   {
 *     synced:    ['src/server.js', 'src/routes/users.js'],
 *     restarted: true,
 *     skipped:   0,
 *   }
 *
 * ── AGENT OUTPUT EXTRACTION ──────────────────────────────────────────────────
 *
 *   Agent outputs are structured JSON with an `output` field.
 *   The output field may contain:
 *     - Fenced code blocks: ```js\n...code...\n```
 *     - JSON with `files` array: [{ path, content }]
 *     - Raw code (for single-file agents)
 *
 *   FileSyncManager tries all three extraction strategies.
 */

import path          from 'path'
import { existsSync } from 'fs'
import fs            from 'fs/promises'

// ── Constants ─────────────────────────────────────────────────────────────────

// Files in these directories trigger a process restart
const SERVER_SIDE_PATTERNS = [
  /^src\/server\.[jt]sx?$/,
  /^src\/app\.[jt]sx?$/,
  /^server\.[jt]sx?$/,
  /^index\.[jt]sx?$/,
  /^src\/routes\//,
  /^src\/middleware\//,
  /^src\/models\//,
  /^src\/services\//,
  /^src\/config\//,
  /^package\.json$/,
  /^\.env$/,
  /^src\/db\//,
  /^prisma\//,
]

// Max chars to extract from a single code block
const MAX_BLOCK_CHARS = 200_000

// ── FileSyncManager ──────────────────────────────────────────────────────────

export class FileSyncManager {
  /**
   * @param {SandboxManager} sandboxManager
   * @param {object}         [io]   — Socket.io server
   */
  constructor(sandboxManager, io = null) {
    this.sandbox = sandboxManager
    this.io      = io
  }

  // ── Public API ───────────────────────────────────────────────────────────────

  /**
   * Sync the output from a completed agent task to the sandbox.
   *
   * @param {string} jobId
   * @param {string} projectDir     — absolute path
   * @param {string} agentRole      — 'backend' | 'frontend' | etc.
   * @param {object} agentOutput    — raw agent output object (parsed JSON)
   * @returns {SyncResult}
   */
  async syncTask(jobId, projectDir, agentRole, agentOutput) {
    if (!agentOutput) return { synced: [], restarted: false, skipped: 0 }

    const vfs = this.sandbox.fileSystems.get(jobId)
    if (!vfs && !existsSync(projectDir)) {
      return { synced: [], restarted: false, skipped: 0, reason: 'Sandbox not initialised' }
    }

    // Extract files from agent output
    const files = _extractFiles(agentOutput, agentRole)
    if (files.length === 0) {
      return { synced: [], restarted: false, skipped: 0, reason: 'No code files found in output' }
    }

    const synced    = []
    let   skipped   = 0
    let   needsRestartFlag = false

    for (const { path: filePath, content } of files) {
      if (!filePath || !content?.trim()) { skipped++; continue }

      try {
        // Write to VFS + disk
        await this.sandbox.writeFile(jobId, filePath, content)
        synced.push(filePath)

        // Track if restart needed
        if (_isServerSide(filePath)) needsRestartFlag = true
      } catch {
        skipped++
      }
    }

    let restarted = false

    // Restart process if server-side files changed and process is running
    if (needsRestartFlag && synced.length > 0) {
      restarted = await this._triggerRestart(jobId, projectDir)
    }

    const result = { synced, restarted, skipped }

    if (synced.length > 0) {
      this._emit(jobId, 'sandbox:synced', {
        agent:     agentRole,
        files:     synced,
        count:     synced.length,
        restarted,
      })
    }

    return result
  }

  /**
   * Sync a direct file map (path → content) to the sandbox.
   * Used by the fix loop when patches are applied.
   *
   * @param {string}            jobId
   * @param {string}            projectDir
   * @param {Record<string,string>} fileMap
   * @returns {SyncResult}
   */
  async syncFiles(jobId, projectDir, fileMap) {
    const synced = []
    let skipped  = 0
    let needsRestartFlag = false

    for (const [filePath, content] of Object.entries(fileMap)) {
      if (!content?.trim()) { skipped++; continue }
      try {
        await this.sandbox.writeFile(jobId, filePath, content)
        synced.push(filePath)
        if (_isServerSide(filePath)) needsRestartFlag = true
      } catch {
        skipped++
      }
    }

    const restarted = needsRestartFlag && synced.length > 0
      ? await this._triggerRestart(jobId, projectDir)
      : false

    return { synced, restarted, skipped }
  }

  // ── Internal ─────────────────────────────────────────────────────────────────

  async _triggerRestart(jobId, projectDir) {
    const state = this.sandbox.getStatus(jobId)
    if (!state?.running) return false

    // Get current process config from state
    const proc = this.sandbox.processes.get(jobId)
    if (!proc) return false

    const port    = proc.port    || 3456
    const cmd     = 'node'
    const args    = ['src/server.js']

    try {
      await this.sandbox.startProcess(jobId, projectDir, { command: cmd, args, port })
      this._emit(jobId, 'sandbox:restarted', { reason: 'Server-side files updated', port })
      return true
    } catch {
      return false
    }
  }

  _emit(jobId, event, data) {
    if (!this.io) return
    this.io.emit(event, { jobId, ...data, timestamp: new Date().toISOString() })
  }
}

// ── File extraction from agent output ────────────────────────────────────────

function _extractFiles(agentOutput, agentRole) {
  const files = []

  // Strategy 1: output contains explicit `files` array
  //   { "files": [{ "path": "...", "content": "..." }] }
  const parsed = _tryParseOutput(agentOutput.output)
  if (parsed?.files && Array.isArray(parsed.files)) {
    for (const f of parsed.files) {
      if (f.path && f.content) {
        files.push({ path: _normalisePath(f.path), content: f.content })
      }
    }
    if (files.length) return files
  }

  // Strategy 2: fenced code blocks with file path hints
  //   ```javascript
  //   // src/server.js
  //   ... code ...
  //   ```
  const codeBlocks = _extractCodeBlocks(agentOutput.output || '')
  if (codeBlocks.length) {
    for (const block of codeBlocks) {
      if (block.path) {
        files.push({ path: _normalisePath(block.path), content: block.code })
      }
    }
    if (files.length) return files

    // Strategy 2b: code blocks without path hints — use role-based defaults
    const defaults = _roleDefaults(agentRole)
    codeBlocks.forEach((block, i) => {
      const defaultPath = defaults[i] || `src/generated_${i}.js`
      files.push({ path: defaultPath, content: block.code })
    })
    if (files.length) return files
  }

  // Strategy 3: raw string output (single-file agent)
  if (typeof agentOutput.output === 'string' && agentOutput.output.length > 50) {
    const roleDefault = _roleDefaults(agentRole)[0]
    if (roleDefault) {
      files.push({ path: roleDefault, content: agentOutput.output })
    }
  }

  return files
}

// ── Fenced code block extractor ────────────────────────────────────────────────

const FENCE_RE = /```(?:[a-z]+)?\s*\n([\s\S]*?)```/gm
const PATH_HINT_RE = /^(?:\/\/|#)\s*([a-zA-Z0-9_./\\-]+\.[a-zA-Z]{1,5})\s*$/m

function _extractCodeBlocks(text) {
  const blocks = []
  let m
  FENCE_RE.lastIndex = 0

  while ((m = FENCE_RE.exec(text)) !== null) {
    const code = m[1].slice(0, MAX_BLOCK_CHARS)
    if (code.trim().length < 20) continue

    // Look for a file path comment at the start of the block
    const pathMatch = code.match(PATH_HINT_RE)
    blocks.push({
      code: pathMatch ? code.replace(PATH_HINT_RE, '').trim() : code,
      path: pathMatch ? pathMatch[1] : null,
    })
  }

  return blocks
}

// ── Role-based default file paths ─────────────────────────────────────────────

function _roleDefaults(role) {
  const map = {
    backend:    ['src/server.js', 'src/app.js', 'src/routes/index.js'],
    frontend:   ['src/App.jsx',   'src/main.jsx', 'src/components/App.jsx'],
    architect:  [],  // architect output is design/planning, not code
    qa:         ['tests/server.test.js', 'src/__tests__/app.test.js'],
    devops:     ['Dockerfile', 'docker-compose.yml', '.env.example'],
    ceo:        [],
    pm:         [],
    ceo_review: [],
  }
  return map[role] || []
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function _isServerSide(filePath) {
  return SERVER_SIDE_PATTERNS.some(re => re.test(filePath))
}

function _normalisePath(raw) {
  return raw
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')     // strip leading slash
    .replace(/^\.\//, '')    // strip ./
}

function _tryParseOutput(output) {
  if (!output) return null
  if (typeof output === 'object') return output

  try {
    const s     = output.trim()
    const start = s.indexOf('{')
    const end   = s.lastIndexOf('}')
    if (start >= 0 && end > start) {
      return JSON.parse(s.slice(start, end + 1))
    }
  } catch { /* fall through */ }
  return null
}
