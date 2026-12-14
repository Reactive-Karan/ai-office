/**
 * QARunner — Runs tests for ONLY the components affected by a fix.
 *
 * Strategy:
 *   1. Detect test runner (jest, vitest, mocha) from package.json
 *   2. Map error areas + fixed files to test file patterns
 *   3. Run only affected test files (not the full suite)
 *   4. Parse structured results (pass, fail, skip counts + test names)
 *   5. Return results for StabilityDetector and ExecutionLearning
 *
 * ── SUPPORTED TEST RUNNERS ───────────────────────────────────────────────────
 *   jest    — npx jest --testPathPattern=<files> --json
 *   vitest  — npx vitest run <files> --reporter=json
 *   mocha   — npx mocha <files> --reporter=json
 *
 * ── OUTPUT FORMAT ────────────────────────────────────────────────────────────
 *   {
 *     runner:   'jest',
 *     passed:   12,
 *     failed:   1,
 *     skipped:  0,
 *     total:    13,
 *     duration: 3200,   // ms
 *     failures: [{ test: '...', message: '...' }],
 *     success:  false,
 *   }
 */

import { spawn }   from 'child_process'
import path        from 'path'
import fs          from 'fs/promises'
import { existsSync } from 'fs'

// ── Constants ─────────────────────────────────────────────────────────────────

const TEST_TIMEOUT_MS  = parseInt(process.env.FORGE_TEST_TIMEOUT_MS || '60000', 10)
const MAX_TEST_FILES   = 8   // max test files to run per fix cycle

// Mapping: source directory → test directory patterns
const TEST_LOCATION_MAP = [
  { src: 'src/routes',     tests: ['src/routes/__tests__', 'tests/routes', 'src/__tests__/routes', '__tests__/routes'] },
  { src: 'src/middleware', tests: ['src/middleware/__tests__', 'tests/middleware', '__tests__/middleware'] },
  { src: 'src/models',     tests: ['src/models/__tests__', 'tests/models', '__tests__/models'] },
  { src: 'src/services',   tests: ['src/services/__tests__', 'tests/services', '__tests__/services'] },
  { src: 'src/utils',      tests: ['src/utils/__tests__', 'tests/utils', '__tests__/utils'] },
  { src: 'src/components', tests: ['src/components/__tests__', 'tests/components', '__tests__/components'] },
  { src: 'src/pages',      tests: ['src/pages/__tests__', 'tests/pages', '__tests__/pages'] },
  { src: 'src',            tests: ['src/__tests__', 'tests', '__tests__', 'test'] },
]

// ── QARunner ──────────────────────────────────────────────────────────────────

export class QARunner {
  /**
   * @param {object} [io]  — Socket.io server (optional)
   */
  constructor(io = null) {
    this.io          = io
    this._running    = new Set()   // jobIds currently running tests
  }

  // ── Public API ───────────────────────────────────────────────────────────────

  /**
   * Run tests for the files affected by a fix.
   * Only runs tests related to the changed files (not the full suite).
   *
   * @param {string}   jobId
   * @param {string}   projectDir        — absolute project root
   * @param {string[]} fixedFiles        — relative paths of files that were patched
   * @param {object}   [parsedError]     — ParsedError object (optional, for smarter targeting)
   * @returns {TestResult}
   */
  async run(jobId, projectDir, fixedFiles = [], parsedError = null) {
    if (this._running.has(jobId)) {
      return { success: false, reason: 'Tests already running', runner: null }
    }

    this._running.add(jobId)
    this._emit(jobId, 'qa:running', { fixedFiles, message: 'Running targeted tests...' })

    try {
      // Detect runner
      const runner = await _detectRunner(projectDir)
      if (!runner) {
        return { success: true, runner: null, passed: 0, failed: 0, skipped: 0, total: 0, reason: 'No test runner found' }
      }

      // Find relevant test files
      const testFiles = await _findTestFiles(projectDir, fixedFiles, parsedError)
      if (testFiles.length === 0) {
        return { success: true, runner, passed: 0, failed: 0, skipped: 0, total: 0, reason: 'No relevant test files found' }
      }

      this._emit(jobId, 'qa:test_files', {
        runner,
        files: testFiles,
        count: testFiles.length,
      })

      // Run tests
      const result = await _runTests(runner, projectDir, testFiles)

      this._emit(jobId, 'qa:result', {
        runner,
        passed:   result.passed,
        failed:   result.failed,
        skipped:  result.skipped,
        total:    result.total,
        duration: result.duration,
        success:  result.failed === 0,
        failures: result.failures?.slice(0, 5),
      })

      return { ...result, runner, success: result.failed === 0 }

    } catch (err) {
      this._emit(jobId, 'qa:error', { message: err.message })
      return { success: false, runner: null, reason: err.message }
    } finally {
      this._running.delete(jobId)
    }
  }

  /**
   * Run the full test suite (used for final stability validation).
   *
   * @param {string} jobId
   * @param {string} projectDir
   * @returns {TestResult}
   */
  async runAll(jobId, projectDir) {
    const runner = await _detectRunner(projectDir)
    if (!runner) {
      return { success: true, runner: null, passed: 0, failed: 0, total: 0, reason: 'No test runner found' }
    }

    this._emit(jobId, 'qa:running', { all: true, message: 'Running full test suite...' })

    try {
      const result = await _runTests(runner, projectDir, null)   // null = run all
      this._emit(jobId, 'qa:result', { ...result, runner, success: result.failed === 0 })
      return { ...result, runner, success: result.failed === 0 }
    } catch (err) {
      this._emit(jobId, 'qa:error', { message: err.message })
      return { success: false, runner, reason: err.message }
    }
  }

  isRunning(jobId) { return this._running.has(jobId) }

  // ── Helpers ───────────────────────────────────────────────────────────────────

  _emit(jobId, event, data) {
    if (!this.io) return
    this.io.emit(event, { jobId, ...data, timestamp: new Date().toISOString() })
  }
}

// ── Runner detection ──────────────────────────────────────────────────────────

async function _detectRunner(projectDir) {
  const pkgPath = path.join(projectDir, 'package.json')
  if (!existsSync(pkgPath)) return null

  try {
    const pkg = JSON.parse(await fs.readFile(pkgPath, 'utf-8'))
    const deps = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.scripts }

    if (deps.vitest || (pkg.scripts?.test || '').includes('vitest')) return 'vitest'
    if (deps.jest    || (pkg.scripts?.test || '').includes('jest'))   return 'jest'
    if (deps.mocha   || (pkg.scripts?.test || '').includes('mocha'))  return 'mocha'
    if ((pkg.scripts?.test || '').includes('node --test'))            return 'node-test'

    return null
  } catch { return null }
}

// ── Test file finder ──────────────────────────────────────────────────────────

async function _findTestFiles(projectDir, fixedFiles, parsedError) {
  const candidates = new Set()

  // 1. Look for test files co-located with fixed files
  for (const fixedFile of fixedFiles) {
    const dir  = path.dirname(fixedFile)
    const base = path.basename(fixedFile, path.extname(fixedFile))

    // Common patterns: foo.test.js, foo.spec.js, __tests__/foo.js
    const patterns = [
      `${dir}/${base}.test.js`,
      `${dir}/${base}.test.ts`,
      `${dir}/${base}.spec.js`,
      `${dir}/${base}.spec.ts`,
      `${dir}/__tests__/${base}.js`,
      `${dir}/__tests__/${base}.ts`,
      `${dir}/__tests__/${base}.test.js`,
    ]
    for (const p of patterns) {
      if (existsSync(path.join(projectDir, p))) candidates.add(p)
    }

    // 2. Use directory mapping
    for (const map of TEST_LOCATION_MAP) {
      if (fixedFile.startsWith(map.src)) {
        for (const testDir of map.tests) {
          const testDirAbs = path.join(projectDir, testDir)
          if (!existsSync(testDirAbs)) continue
          const found = await _listTestFiles(testDirAbs, testDir)
          found.forEach(f => candidates.add(f))
          break   // first matching test dir wins
        }
      }
    }
  }

  // 3. For errors referencing a specific area (via parsedError.file)
  if (parsedError?.file && candidates.size === 0) {
    const additional = await _findTestFiles(projectDir, [parsedError.file], null)
    additional.forEach(f => candidates.add(f))
  }

  return [...candidates].slice(0, MAX_TEST_FILES)
}

async function _listTestFiles(absDir, relDir) {
  const results = []
  try {
    const entries = await fs.readdir(absDir, { withFileTypes: true })
    for (const e of entries) {
      if (!e.isFile()) continue
      const name = e.name
      if (/\.(test|spec)\.[jt]sx?$/.test(name) || (/\.[jt]sx?$/.test(name) && absDir.includes('__tests__'))) {
        results.push(`${relDir}/${name}`)
      }
    }
  } catch { /* ignore unreadable dirs */ }
  return results
}

// ── Test execution ────────────────────────────────────────────────────────────

async function _runTests(runner, projectDir, testFiles) {
  const { cmd, args } = _buildCommand(runner, testFiles)
  const startAt       = Date.now()

  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''

    const proc = spawn(cmd, args, {
      cwd:   projectDir,
      env:   { ...process.env, NODE_ENV: 'test', FORCE_COLOR: '0', CI: 'true' },
      shell: true,
    })

    proc.stdout.on('data', c => { stdout += c.toString() })
    proc.stderr.on('data', c => { stderr += c.toString() })

    const timeout = setTimeout(() => {
      try { proc.kill('SIGTERM') } catch { /* ignore */ }
      resolve({ passed: 0, failed: 0, skipped: 0, total: 0, duration: TEST_TIMEOUT_MS, failures: [], reason: 'Test timeout' })
    }, TEST_TIMEOUT_MS)

    proc.on('close', (code) => {
      clearTimeout(timeout)
      const duration = Date.now() - startAt
      const result   = _parseTestOutput(runner, stdout + stderr, code)
      resolve({ ...result, duration })
    })

    proc.on('error', (err) => {
      clearTimeout(timeout)
      resolve({ passed: 0, failed: 1, skipped: 0, total: 1, duration: Date.now() - startAt, failures: [{ test: 'runner', message: err.message }] })
    })
  })
}

function _buildCommand(runner, testFiles) {
  const fileArgs = testFiles ? testFiles.join(' ') : ''

  switch (runner) {
    case 'jest':
      return {
        cmd:  'npx',
        args: testFiles
          ? ['jest', '--testPathPattern', testFiles.map(f => f.replace(/\//g, '\\/')).join('|'), '--json', '--no-coverage', '--passWithNoTests']
          : ['jest', '--json', '--no-coverage'],
      }
    case 'vitest':
      return {
        cmd:  'npx',
        args: testFiles
          ? ['vitest', 'run', '--reporter=json', ...testFiles]
          : ['vitest', 'run', '--reporter=json'],
      }
    case 'mocha':
      return {
        cmd:  'npx',
        args: testFiles
          ? ['mocha', '--reporter', 'json', ...testFiles]
          : ['mocha', '--reporter', 'json', 'test/**/*.{js,ts}'],
      }
    case 'node-test':
      return {
        cmd:  'node',
        args: ['--test', ...(testFiles || [])],
      }
    default:
      return { cmd: 'npx', args: ['jest', '--json', '--passWithNoTests'] }
  }
}

// ── Output parsers ────────────────────────────────────────────────────────────

function _parseTestOutput(runner, output, exitCode) {
  try {
    if (runner === 'jest')   return _parseJest(output)
    if (runner === 'vitest') return _parseVitest(output)
    if (runner === 'mocha')  return _parseMocha(output)
  } catch { /* fall through to text parser */ }

  return _parseTextOutput(output, exitCode)
}

function _parseJest(output) {
  const jsonStart = output.indexOf('{')
  if (jsonStart < 0) return _parseTextOutput(output, 1)

  const json = JSON.parse(output.slice(jsonStart))
  const failures = []

  for (const suite of (json.testResults || [])) {
    for (const test of (suite.testResults || [])) {
      if (test.status === 'failed') {
        failures.push({
          test:    test.fullName || test.title,
          message: (test.failureMessages || []).join('\n').slice(0, 500),
        })
      }
    }
  }

  return {
    passed:   json.numPassedTests   || 0,
    failed:   json.numFailedTests   || 0,
    skipped:  json.numPendingTests  || 0,
    total:    json.numTotalTests    || 0,
    failures,
  }
}

function _parseVitest(output) {
  const jsonMatch = output.match(/\{[\s\S]*\}/)
  if (!jsonMatch) return _parseTextOutput(output, 1)

  const json     = JSON.parse(jsonMatch[0])
  const failures = []

  for (const file of (json.testResults || [])) {
    for (const test of (file.assertionResults || [])) {
      if (test.status === 'failed') {
        failures.push({
          test:    test.fullName || test.title,
          message: (test.failureMessages || []).join('\n').slice(0, 500),
        })
      }
    }
  }

  const passed  = json.numPassedTests  || 0
  const failed  = json.numFailedTests  || 0
  return { passed, failed, skipped: 0, total: passed + failed, failures }
}

function _parseMocha(output) {
  const jsonMatch = output.match(/\{[\s\S]*\}/)
  if (!jsonMatch) return _parseTextOutput(output, 1)

  const json     = JSON.parse(jsonMatch[0])
  const failures = (json.failures || []).map(f => ({
    test:    f.fullTitle || f.title,
    message: (f.err?.message || '').slice(0, 500),
  }))

  return {
    passed:   json.stats?.passes  || 0,
    failed:   json.stats?.failures || failures.length,
    skipped:  json.stats?.pending || 0,
    total:    json.stats?.tests   || 0,
    failures,
  }
}

function _parseTextOutput(output, exitCode) {
  // Regex-based fallback for any runner
  const passMatch = output.match(/(\d+)\s+(?:tests?\s+)?pass(?:ed|ing)/i)
  const failMatch = output.match(/(\d+)\s+(?:tests?\s+)?fail(?:ed|ing)/i)
  const skipMatch = output.match(/(\d+)\s+(?:tests?\s+)?(?:skip|pending)/i)

  const passed  = passMatch ? parseInt(passMatch[1]) : (exitCode === 0 ? 1 : 0)
  const failed  = failMatch ? parseInt(failMatch[1]) : (exitCode !== 0 ? 1 : 0)
  const skipped = skipMatch ? parseInt(skipMatch[1]) : 0

  return { passed, failed, skipped, total: passed + failed + skipped, failures: [] }
}
