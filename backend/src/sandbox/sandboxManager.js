/**
 * SandboxManager — Live execution environment per job.
 *
 * Responsibilities:
 *   - Virtual File System: mirrors project files on disk, tracks in-memory changes
 *   - Process Runner: spawns node/npm child processes, streams stdout/stderr
 *   - Error Detection: patterns against stderr, emits sandbox:error_detected
 *
 * Lifecycle:
 *   init(jobId, projectDir)       → scan disk → build VirtualFS
 *   getFiles(jobId, projectDir)   → return { path: content } for all code files
 *   startProcess(...)             → spawn child, pipe I/O to socket events
 *   stopProcess(jobId)            → SIGTERM → SIGKILL fallback
 *   writeFile(jobId, path, body)  → update VFS + write to disk
 */

import { spawn }    from 'child_process'
import { EventEmitter } from 'events'
import path            from 'path'
import fs              from 'fs/promises'
import { existsSync }  from 'fs'
import net             from 'net'

// ── Constants ─────────────────────────────────────────────────────────────────

/** File extensions we read into the VFS (skip node_modules, binaries, etc.) */
const CODE_EXTENSIONS = new Set([
  '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs',
  '.json', '.html', '.css', '.scss', '.sass', '.less',
  '.md', '.mdx', '.yaml', '.yml', '.toml',
  '.sh', '.bash', '.env', '.example',
  'Dockerfile', '.dockerignore', '.gitignore',
  '.prisma', '.graphql', '.gql', '.sql',
])

/** Directories to skip entirely when scanning */
const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', '.next', '.nuxt',
  '.vite', 'coverage', '__pycache__', '.cache', '.turbo', '.svelte-kit',
])

const MAX_FILE_SIZE  = 512_000  // 512 KB per file
const MAX_FILE_COUNT = 300      // max files to load into VFS

// ── SandboxManager ────────────────────────────────────────────────────────────

export class SandboxManager extends EventEmitter {
  constructor(io) {
    super()
    this.io          = io
    this.processes   = new Map()   // jobId → ProcessState
    this.fileSystems = new Map()   // jobId → VirtualFS
  }

  // ── File system ─────────────────────────────────────────────────────────────

  /**
   * Initialise the VirtualFS for a completed job by scanning its project dir.
   * Emits sandbox:ready once the scan is complete.
   */
  async init(jobId, projectDir) {
    if (!existsSync(projectDir)) {
      throw new Error(`Project directory not found: ${projectDir}`)
    }

    const vfs = new VirtualFS(projectDir)
    await vfs.loadFromDisk(MAX_FILE_COUNT, MAX_FILE_SIZE)
    this.fileSystems.set(jobId, vfs)

    this._emit(jobId, 'sandbox:ready', {
      fileTree:   vfs.getTreeMeta(),
      projectDir,
      fileCount:  Object.keys(vfs.files).length,
    })

    return vfs
  }

  /**
   * Return all code-file contents as { relativePath: content }.
   * Initialises the VFS on demand if not yet loaded.
   */
  async getFiles(jobId, projectDir) {
    let vfs = this.fileSystems.get(jobId)
    if (!vfs) vfs = await this.init(jobId, projectDir)
    return vfs.getAllFiles()
  }

  /**
   * Write a file both in memory and to disk.
   * Emits sandbox:file_updated so every connected client can sync the editor.
   */
  async writeFile(jobId, filePath, content) {
    const vfs = this.fileSystems.get(jobId)
    if (!vfs) throw new Error(`Sandbox not initialised for job ${jobId}`)

    await vfs.write(filePath, content)

    this._emit(jobId, 'sandbox:file_updated', {
      path:    filePath,
      content,
      size:    content.length,
    })
  }

  // ── Process runner ───────────────────────────────────────────────────────────

  /**
   * Start a child process (node, npm, npx) inside the project directory.
   * Streams stdout/stderr back to the frontend via socket events.
   *
   * @param {string}   jobId
   * @param {string}   projectDir   — absolute path to the project
   * @param {object}   opts
   * @param {string}   opts.command — 'node' | 'npm' | 'npx'
   * @param {string[]} opts.args    — e.g. ['src/server.js'] or ['run', 'dev']
   * @param {number}   opts.port    — PORT env var injected into process
   * @returns {ProcessState}
   */
  async startProcess(jobId, projectDir, { command = 'node', args = ['src/server.js'], port = 3456 } = {}) {
    // Kill any running process for this job first
    this.stopProcess(jobId)

    if (!existsSync(projectDir)) {
      throw new Error(`Project directory not found: ${projectDir}`)
    }

    this._emit(jobId, 'sandbox:process_starting', {
      command: `${command} ${args.join(' ')}`,
      port,
    })

    const proc = spawn(command, args, {
      cwd:   projectDir,
      env:   {
        ...process.env,
        PORT:        String(port),
        NODE_ENV:    'development',
        FORCE_COLOR: '0',   // no ANSI so frontend parses clean text
      },
      shell: true,
    })

    const state = {
      process:     proc,
      status:      'starting',
      port,
      logs:        [],
      startedAt:   new Date().toISOString(),
      exitCode:    null,
      errorBuf:    '',   // accumulates stderr for error detection
    }
    this.processes.set(jobId, state)

    proc.stdout.on('data', (chunk) => {
      const text  = chunk.toString()
      const entry = { type: 'stdout', text, ts: Date.now() }
      state.logs.push(entry)
      state.status = 'running'
      this._emit(jobId, 'sandbox:log', entry)
    })

    proc.stderr.on('data', (chunk) => {
      const text  = chunk.toString()
      const entry = { type: 'stderr', text, ts: Date.now() }
      state.logs.push(entry)
      state.errorBuf += text
      this._emit(jobId, 'sandbox:log', entry)

      // Fire error event if we see a recognisable runtime error
      if (this._isRealError(text)) {
        this._emit(jobId, 'sandbox:error_detected', {
          error: state.errorBuf.slice(-3000),
        })
        state.errorBuf = ''   // reset buffer after firing
      }
    })

    proc.on('error', (err) => {
      state.status = 'error'
      const entry = { type: 'system', text: `Process error: ${err.message}`, ts: Date.now() }
      state.logs.push(entry)
      this._emit(jobId, 'sandbox:log', entry)
      this._emit(jobId, 'sandbox:process_error', { error: err.message })
    })

    proc.on('exit', (code, signal) => {
      state.status   = (code === 0) ? 'stopped' : 'error'
      state.exitCode = code
      const entry = {
        type: 'system',
        text: `Process exited with code ${code ?? 'null'}${signal ? ` (signal: ${signal})` : ''}`,
        ts:   Date.now(),
      }
      state.logs.push(entry)
      this._emit(jobId, 'sandbox:log', entry)
      this._emit(jobId, 'sandbox:process_exit', { exitCode: code, signal })
    })

    // Give node a moment, then emit "running" if still alive
    setTimeout(() => {
      if (state.status === 'starting' && proc.exitCode === null) {
        state.status = 'running'
        this._emit(jobId, 'sandbox:process_start', { command: `${command} ${args.join(' ')}`, port })
      }
    }, 800)

    return state
  }

  /**
   * Kill the running process for a job.
   * Sends SIGTERM; if still alive after 2 s, sends SIGKILL.
   */
  stopProcess(jobId) {
    const state = this.processes.get(jobId)
    if (!state?.process) return false

    try {
      state.process.kill('SIGTERM')
      const killTimer = setTimeout(() => {
        try { state.process.kill('SIGKILL') } catch { /* already dead */ }
      }, 2000)
      // Clear the kill timer if process exits naturally
      state.process.once('exit', () => clearTimeout(killTimer))
    } catch { /* process may already be dead */ }

    state.status = 'stopped'
    this.processes.delete(jobId)
    this._emit(jobId, 'sandbox:process_stop', {})
    return true
  }

  getLogs(jobId)   { return this.processes.get(jobId)?.logs || [] }
  getStatus(jobId) {
    const s = this.processes.get(jobId)
    return { status: s?.status || 'stopped', port: s?.port || null, running: s?.status === 'running' }
  }

  /** Clean up everything for a job (process + VFS). */
  cleanup(jobId) {
    this.stopProcess(jobId)
    this.fileSystems.delete(jobId)
  }

  // ── Helpers ──────────────────────────────────────────────────────────────────

  /** True for real runtime errors, not warnings / deprecation notices. */
  _isRealError(text) {
    return /\b(Error|TypeError|ReferenceError|SyntaxError|Cannot find module|MODULE_NOT_FOUND|ENOENT|EADDRINUSE|UnhandledPromiseRejection|unhandledRejection)\b/.test(text)
      && !/DeprecationWarning|ExperimentalWarning|--experimental/i.test(text)
  }

  _emit(jobId, event, data) {
    this.io.emit(event, { jobId, ...data, timestamp: new Date().toISOString() })
  }
}

// ── Virtual File System ────────────────────────────────────────────────────────

class VirtualFS {
  constructor(projectDir) {
    this.projectDir = projectDir
    this.files      = {}   // relativePath → string content
  }

  /** Recursively scan the project directory and load code files. */
  async loadFromDisk(maxFiles = MAX_FILE_COUNT, maxFileSize = MAX_FILE_SIZE) {
    await this._walkDir(this.projectDir, '', maxFiles, maxFileSize)
  }

  async _walkDir(absDir, relDir, maxFiles, maxFileSize) {
    if (Object.keys(this.files).length >= maxFiles) return

    let entries
    try {
      entries = await fs.readdir(absDir, { withFileTypes: true })
    } catch { return }

    // Sort: files before folders (deterministic ordering)
    entries.sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? 1 : -1
      return a.name.localeCompare(b.name)
    })

    for (const entry of entries) {
      if (Object.keys(this.files).length >= maxFiles) break

      const name    = entry.name
      const relPath = relDir ? `${relDir}/${name}` : name
      const absPath = path.join(absDir, name)

      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(name)) {
          await this._walkDir(absPath, relPath, maxFiles, maxFileSize)
        }
      } else if (entry.isFile()) {
        const ext    = path.extname(name)
        const isCode = CODE_EXTENSIONS.has(ext) || CODE_EXTENSIONS.has(name)
        if (isCode && !relPath.startsWith('_reports/')) {
          try {
            const stat = await fs.stat(absPath)
            if (stat.size <= maxFileSize) {
              this.files[relPath] = await fs.readFile(absPath, 'utf-8')
            }
          } catch { /* skip unreadable */ }
        }
      }
    }
  }

  getAllFiles()  { return { ...this.files } }

  /** Returns a lightweight metadata tree (no content) for the frontend file tree. */
  getTreeMeta() {
    const meta = {}
    for (const [p, content] of Object.entries(this.files)) {
      meta[p] = {
        size: content.length,
        ext:  path.extname(p).slice(1),
        type: this._classify(p),
      }
    }
    return meta
  }

  read(filePath) { return this.files[filePath] ?? null }

  async write(filePath, content) {
    this.files[filePath] = content
    const fullPath = path.join(this.projectDir, filePath)
    await fs.mkdir(path.dirname(fullPath), { recursive: true })
    await fs.writeFile(fullPath, content, 'utf-8')
  }

  _classify(filePath) {
    const ext = path.extname(filePath)
    if (['.jsx', '.tsx'].includes(ext))         return 'react'
    if (['.js', '.ts', '.mjs'].includes(ext))   return 'javascript'
    if (['.css', '.scss', '.sass'].includes(ext)) return 'styles'
    if (ext === '.json')                          return 'config'
    if (ext === '.html')                          return 'html'
    if (ext === '.md')                            return 'docs'
    if (['.yml', '.yaml', '.sh'].includes(ext) || filePath.includes('Dockerfile')) return 'devops'
    return 'other'
  }
}

// ── Port finder ───────────────────────────────────────────────────────────────

export async function findFreePort(start = 3456, end = 3520) {
  for (let port = start; port <= end; port++) {
    const available = await new Promise(resolve => {
      const server = net.createServer()
      server.once('error',     () => resolve(false))
      server.once('listening', () => { server.close(); resolve(true) })
      server.listen(port, '127.0.0.1')
    })
    if (available) return port
  }
  throw new Error(`No free port found in range ${start}–${end}`)
}
