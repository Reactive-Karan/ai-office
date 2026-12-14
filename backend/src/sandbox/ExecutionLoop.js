/**
 * ExecutionLoop — Autonomous run → detect → fix → retry orchestrator.
 *
 * Closes the final gap in ForgeAI: once code is generated, this loop
 * ensures it actually RUNS without errors.
 *
 * ── FLOW ─────────────────────────────────────────────────────────────────────
 *
 *   install deps ──→ start process ──→ watch for errors
 *                                              │
 *                          error detected ◄────┘
 *                               │
 *                          ErrorParser.parse()
 *                               │
 *                          AutoFixAgent.fix()
 *                               │
 *                     fix applied → restart process → watch again
 *                               │
 *                     tests pass → StabilityDetector.isStable() → DONE ✅
 *                               │
 *                     max retries exceeded → DONE (best-effort) ⚠️
 *
 * ── TERMINATION CONDITIONS ───────────────────────────────────────────────────
 *
 *   STABLE   — StabilityDetector declares clean (score >= 0.85, no errors for 12s)
 *   FAILED   — MAX_ERROR_CYCLES exhausted with no stability
 *   TIMEOUT  — Hard timeout (default 5 min)
 *   MANUAL   — stop() called externally
 *
 * ── SOCKET EVENTS EMITTED ────────────────────────────────────────────────────
 *
 *   execution:started       — loop started, deps installing
 *   execution:running       — process started, watching for errors
 *   execution:error         — parsed error detected
 *   execution:fixing        — AutoFixAgent is working
 *   execution:fix_applied   — fix applied, restarting
 *   execution:fix_exhausted — too many attempts, moving on
 *   execution:stable        — process clean, loop complete
 *   execution:failed        — could not stabilise within limits
 *   execution:complete      — all done (stable or best-effort)
 */

import { spawn }             from 'child_process'
import { existsSync }        from 'fs'
import path                  from 'path'

import { ErrorParser }       from './ErrorParser.js'
import { AutoFixAgent }      from './AutoFixAgent.js'
import { QARunner }          from './QARunner.js'
import { StabilityDetector } from './StabilityDetector.js'
import { ExecutionLearning } from './ExecutionLearning.js'
import { findFreePort }      from './sandboxManager.js'

// ── Config ────────────────────────────────────────────────────────────────────

const MAX_ERROR_CYCLES  = parseInt(process.env.FORGE_MAX_ERROR_CYCLES  || '5',      10)
const LOOP_TIMEOUT_MS   = parseInt(process.env.FORGE_LOOP_TIMEOUT_MS   || '300000', 10)  // 5 min
const INSTALL_TIMEOUT   = parseInt(process.env.FORGE_INSTALL_TIMEOUT   || '90000',  10)  // 90 s
const RESTART_DELAY_MS  = parseInt(process.env.FORGE_RESTART_DELAY_MS  || '1500',   10)
const ERROR_DEBOUNCE_MS = 1200   // collect stderr for 1.2 s before parsing

// ── ExecutionLoop ─────────────────────────────────────────────────────────────

export class ExecutionLoop {
  /**
   * @param {object}         llm            — LLM adapter
   * @param {SandboxManager} sandboxManager
   * @param {object}         [brain]        — ProjectBrain (optional)
   * @param {object}         [io]           — Socket.io server
   */
  constructor(llm, sandboxManager, brain = null, io = null) {
    this.llm       = llm
    this.sandbox   = sandboxManager
    this.brain     = brain
    this.io        = io

    this._autoFix   = new AutoFixAgent(llm, sandboxManager, brain, io)
    this._qa        = new QARunner(io)
    this._stability = new StabilityDetector(io)
    this._learning  = new ExecutionLearning(brain, io)

    this._active  = new Map()   // jobId → LoopState
  }

  // ── Public API ───────────────────────────────────────────────────────────────

  /**
   * Start the execution loop for a job.
   * Installs deps, starts the process, watches and auto-fixes errors.
   *
   * @param {string} jobId
   * @param {string} projectDir      — absolute path to project
   * @param {object} [opts]
   * @param {string} [opts.entrypoint]  — relative entry (default: auto-detect)
   * @param {number} [opts.port]        — PORT to inject (default: auto-find)
   * @param {string} [opts.framework]   — locked framework (for learning)
   * @returns {Promise<LoopResult>}
   */
  async start(jobId, projectDir, opts = {}) {
    if (this._active.has(jobId)) {
      return { status: 'already_running', jobId }
    }

    const state = {
      jobId,
      projectDir,
      errorCycles:  0,
      startedAt:    Date.now(),
      stopped:      false,
      framework:    opts.framework || 'node',
      lastErrors:   [],
    }
    this._active.set(jobId, state)

    this._emit(jobId, 'execution:started', {
      projectDir,
      maxCycles: MAX_ERROR_CYCLES,
      message:   'Starting autonomous execution loop',
    })

    // Hard timeout
    const timeoutId = setTimeout(() => {
      this._forceStop(jobId, 'timeout')
    }, LOOP_TIMEOUT_MS)

    try {
      // Step 1: Install dependencies
      const installed = await this._installDeps(jobId, projectDir)
      if (!installed && state.stopped) {
        return this._buildResult(state, 'timeout')
      }

      // Step 2: Detect entrypoint
      const entrypoint = opts.entrypoint || _detectEntrypoint(projectDir)
      const port       = opts.port || await findFreePort()

      // Step 3: Start process + watch loop
      const result = await this._runLoop(state, entrypoint, port)

      return result

    } finally {
      clearTimeout(timeoutId)
      this._stability.stopMonitoring(jobId)
      this._active.delete(jobId)
    }
  }

  /**
   * Stop the execution loop for a job.
   *
   * @param {string} jobId
   */
  stop(jobId) {
    this._forceStop(jobId, 'manual')
  }

  isRunning(jobId) { return this._active.has(jobId) }

  // ── Core loop ────────────────────────────────────────────────────────────────

  async _runLoop(state, entrypoint, port) {
    const { jobId, projectDir } = state

    this._stability.startMonitoring(jobId)

    // Start the process
    await this._startProcess(jobId, projectDir, entrypoint, port)

    // Watch the process output for errors
    return new Promise((resolve) => {
      let errorBuf     = ''
      let debounceTimer = null

      // Listen to sandbox events
      const onLog = (data) => {
        if (data.jobId !== jobId) return

        // Track clean lines for stability
        if (data.type === 'stdout') {
          this._stability.recordCleanLine(jobId)
        }

        // Buffer stderr for error detection
        if (data.type === 'stderr') {
          errorBuf += data.text
          clearTimeout(debounceTimer)
          debounceTimer = setTimeout(async () => {
            const buf = errorBuf
            errorBuf  = ''

            if (ErrorParser.isError(buf)) {
              await this._handleErrors(state, buf, entrypoint, port, resolve)
            }
          }, ERROR_DEBOUNCE_MS)
        }
      }

      const onExit = async (data) => {
        if (data.jobId !== jobId) return
        this._stability.recordExit(jobId, data.exitCode)

        if (data.exitCode !== 0 && !state.stopped) {
          // Treat non-zero exit as an error cycle
          state.errorCycles++
          if (state.errorCycles > MAX_ERROR_CYCLES) {
            cleanup()
            resolve(this._buildResult(state, 'failed'))
          } else {
            // Wait a moment, try restarting
            await _sleep(RESTART_DELAY_MS)
            if (!state.stopped) {
              await this._startProcess(jobId, projectDir, entrypoint, port)
            }
          }
        }
      }

      const onStable = (data) => {
        if (data.jobId !== jobId) return
        cleanup()
        resolve(this._buildResult(state, 'stable'))
      }

      const cleanup = () => {
        clearTimeout(debounceTimer)
        this.sandbox.off?.('sandbox:log',          onLog)
        this.sandbox.off?.('sandbox:process_exit', onExit)
        this.io?.removeListener?.('execution:stable', onStable)
      }

      // Wire event listeners
      this.sandbox.on?.('sandbox:log',          onLog)
      this.sandbox.on?.('sandbox:process_exit', onExit)
      this.io?.on?.('execution:stable', onStable)

      // Also check: if already stable from a previous signal
      setTimeout(() => {
        if (this._stability.isStable(jobId)) {
          cleanup()
          resolve(this._buildResult(state, 'stable'))
        }
      }, 500)
    })
  }

  // ── Error handling ────────────────────────────────────────────────────────────

  async _handleErrors(state, rawError, entrypoint, port, resolveLoop) {
    const { jobId, projectDir } = state

    if (state.stopped) return

    // Parse all errors in the buffer
    const errors = ErrorParser.parseAll(rawError)
    if (!errors.length) return

    // Deduplicate — only act on new error fingerprints
    const newErrors = errors.filter(e => !state.lastErrors.includes(e.fingerprint))
    if (!newErrors.length) return

    // Reset stability since we have new errors
    this._stability.recordError(jobId)
    state.errorCycles++
    state.lastErrors = [...state.lastErrors, ...newErrors.map(e => e.fingerprint)].slice(-20)

    this._emit(jobId, 'execution:error', {
      errorCount: newErrors.length,
      errors:     newErrors.map(e => ({ type: e.type, code: e.code, message: e.message.slice(0, 150) })),
      cycle:      state.errorCycles,
    })

    if (state.errorCycles > MAX_ERROR_CYCLES) {
      this._emit(jobId, 'execution:failed', {
        reason:  `Exceeded maximum error cycles (${MAX_ERROR_CYCLES})`,
        errors:  newErrors.length,
        message: 'Delivering best-effort result',
      })
      resolveLoop(this._buildResult(state, 'failed'))
      return
    }

    // Attempt fix for each error (primary error first)
    for (const parsedError of newErrors) {
      if (state.stopped) break
      if (!parsedError.fixable) continue

      this._emit(jobId, 'execution:fixing', {
        errorType: parsedError.type,
        message:   parsedError.message.slice(0, 200),
        cycle:     state.errorCycles,
      })

      const fixResult = await this._autoFix.fix(jobId, parsedError, projectDir)

      if (fixResult.success) {
        this._learning.recordFix(jobId, parsedError, fixResult, state.framework)

        // Run targeted tests for fixed files
        const testResult = await this._qa.run(jobId, projectDir, fixResult.filesFixed, parsedError)
        if (testResult.failed === 0 && testResult.total > 0) {
          this._learning.recordTestSuccess(jobId, parsedError, fixResult, testResult, state.framework)
        }

        this._emit(jobId, 'execution:fix_applied', {
          cycle:      state.errorCycles,
          filesFixed: fixResult.filesFixed,
          restarting: true,
        })

        // Restart process after fix
        await _sleep(RESTART_DELAY_MS)
        if (!state.stopped) {
          this._stability.startMonitoring(jobId)   // fresh stability window
          await this._startProcess(jobId, projectDir, entrypoint, port)
        }

      } else if (fixResult.strategy === 'skip') {
        // Attempts exhausted for this fingerprint
        this._learning.recordExhausted(jobId, parsedError, state.framework)
        this._emit(jobId, 'execution:fix_exhausted', {
          errorType: parsedError.type,
          attempts:  fixResult.attempt,
        })
      } else {
        this._learning.recordFailedFix(jobId, parsedError, fixResult.reason, state.framework)
      }
    }
  }

  // ── Process management ────────────────────────────────────────────────────────

  async _startProcess(jobId, projectDir, entrypoint, port) {
    try {
      await this.sandbox.startProcess(jobId, projectDir, {
        command: 'node',
        args:    [entrypoint],
        port,
      })

      this._emit(jobId, 'execution:running', {
        entrypoint,
        port,
        message: `Process started: node ${entrypoint}`,
      })
    } catch (err) {
      this._emit(jobId, 'execution:error', {
        errorCount: 1,
        errors:     [{ type: 'runtime', code: 'ProcessError', message: err.message }],
      })
    }
  }

  async _installDeps(jobId, projectDir) {
    const pkgJson = `${projectDir}/package.json`
    if (!existsSync(pkgJson)) return true   // no package.json → skip

    this._emit(jobId, 'execution:installing', {
      message: 'Installing dependencies (npm install)...',
    })

    return new Promise((resolve) => {
      const proc = spawn('npm', ['install', '--prefer-offline', '--no-audit', '--no-fund'], {
        cwd:   projectDir,
        env:   { ...process.env, NODE_ENV: 'development' },
        shell: true,
      })

      let stderr = ''
      proc.stderr.on('data', c => { stderr += c.toString() })

      const timer = setTimeout(() => {
        try { proc.kill('SIGTERM') } catch { /* ignore */ }
        this._emit(jobId, 'execution:install_timeout', { message: 'npm install timed out' })
        resolve(false)
      }, INSTALL_TIMEOUT)

      proc.on('close', (code) => {
        clearTimeout(timer)
        if (code === 0) {
          this._emit(jobId, 'execution:installed', { message: 'Dependencies installed ✓' })
          resolve(true)
        } else {
          this._emit(jobId, 'execution:install_failed', {
            message: 'npm install failed — continuing anyway',
            error:   stderr.slice(-500),
          })
          resolve(false)   // continue even if install failed
        }
      })

      proc.on('error', () => { clearTimeout(timer); resolve(false) })
    })
  }

  // ── Utilities ─────────────────────────────────────────────────────────────────

  _forceStop(jobId, reason) {
    const state = this._active.get(jobId)
    if (!state) return

    state.stopped = true
    this.sandbox.stopProcess(jobId)
    this._stability.stopMonitoring(jobId)

    this._emit(jobId, 'execution:complete', {
      status:  reason,
      cycles:  state.errorCycles,
      elapsed: Date.now() - state.startedAt,
    })
  }

  _buildResult(state, status) {
    const result = {
      status,
      jobId:      state.jobId,
      errorCycles: state.errorCycles,
      elapsed:    Date.now() - state.startedAt,
      stable:     status === 'stable',
    }

    if (status === 'stable') {
      this._learning.recordStability(
        state.jobId,
        this._stability.getState(state.jobId),
        { framework: state.framework },
      )
    }

    this._emit(state.jobId, 'execution:complete', {
      ...result,
      message: status === 'stable'
        ? '✅ System is stable — process running without errors'
        : `⚠️ Delivered best-effort after ${state.errorCycles} error cycles`,
    })

    return result
  }

  _emit(jobId, event, data) {
    if (!this.io) return
    this.io.emit(event, { jobId, ...data, timestamp: new Date().toISOString() })
  }
}

// ── Entrypoint detection ──────────────────────────────────────────────────────

function _detectEntrypoint(projectDir) {
  const CANDIDATES = [
    'src/server.js', 'src/server.ts',
    'server.js',     'server.ts',
    'src/index.js',  'src/index.ts',
    'index.js',      'index.ts',
    'src/app.js',    'app.js',
  ]
  for (const c of CANDIDATES) {
    if (existsSync(path.join(projectDir, c))) return c
  }
  return 'src/server.js'   // optimistic default
}

// ── Utilities ─────────────────────────────────────────────────────────────────

function _sleep(ms) {
  return new Promise(r => setTimeout(r, ms))
}
