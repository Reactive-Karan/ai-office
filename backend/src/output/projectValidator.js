import { exec } from 'child_process'
import { existsSync, readdirSync, readFileSync } from 'fs'
import path from 'path'

/**
 * ProjectValidator — actually runs the project to catch real errors.
 * No more "looks fine to me" from an LLM that never ran the code.
 */
export class ProjectValidator {

  async validate(projectDir, io, jobId) {
    const results = { checks: [], errors: [], warnings: [], success: false }

    io?.emit('validation:update', { jobId, message: '🔍 Scanning project structure...' })

    // 1. Detect project type
    const type = this._detectType(projectDir)
    results.type = type
    results.checks.push(`Project type: ${type}`)

    if (type === 'none') {
      results.errors.push('No recognisable project structure found in generated files')
      return results
    }

    // 2. Run install
    if (type === 'node' || type === 'node-monorepo') {
      const installResult = await this._runNpmInstall(projectDir, io, jobId)
      results.installOutput = installResult
      if (!installResult.success) {
        results.errors.push(...this._parseNpmErrors(installResult.stderr))
      } else {
        results.checks.push('npm install: ✅ success')
      }
    }

    if (type === 'python') {
      const pipResult = await this._runPipCheck(projectDir, io, jobId)
      if (!pipResult.success) results.errors.push(pipResult.error)
      else results.checks.push('requirements.txt: ✅ valid')
    }

    // 3. Check for obvious code issues
    const codeIssues = this._lintCheck(projectDir)
    results.warnings.push(...codeIssues)

    results.success = results.errors.length === 0
    return results
  }

  _detectType(dir) {
    if (!existsSync(dir)) return 'none'
    const files = readdirSync(dir)
    if (files.includes('package.json')) return 'node'
    if (files.includes('requirements.txt') || files.includes('setup.py')) return 'python'
    if (files.some(f => f === 'backend' || f === 'frontend')) return 'node-monorepo'
    return 'none'
  }

  _runNpmInstall(projectDir, io, jobId) {
    return new Promise(resolve => {
      io?.emit('validation:update', { jobId, message: '📦 Running npm install...' })
      exec('npm install --prefer-offline 2>&1', {
        cwd: projectDir,
        timeout: 90000,
        env: { ...process.env, NODE_ENV: 'development' }
      }, (error, stdout, stderr) => {
        resolve({
          success: !error,
          stdout: stdout || '',
          stderr: stderr || error?.message || '',
          exitCode: error?.code
        })
      })
    })
  }

  _runPipCheck(projectDir, io, jobId) {
    return new Promise(resolve => {
      io?.emit('validation:update', { jobId, message: '🐍 Checking Python requirements...' })
      exec('pip install -r requirements.txt --dry-run 2>&1', {
        cwd: projectDir, timeout: 30000
      }, (error, stdout, stderr) => {
        resolve({ success: !error, error: stderr || error?.message })
      })
    })
  }

  _parseNpmErrors(stderr) {
    if (!stderr) return []
    const errors = []
    const lines = stderr.split('\n')
    for (const line of lines) {
      if (line.includes('npm error') || line.includes('ETARGET') || line.includes('notarget')) {
        errors.push(line.trim())
      }
    }
    // Deduplicate
    return [...new Set(errors)].slice(0, 10)
  }

  _lintCheck(dir) {
    const issues = []
    try {
      // Check package.json for obvious issues
      const pkgPath = path.join(dir, 'package.json')
      if (existsSync(pkgPath)) {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
        const allDeps = { ...pkg.dependencies, ...pkg.devDependencies }
        for (const [name, version] of Object.entries(allDeps || {})) {
          // Warn about overly specific versions that may not exist
          if (/^\d+\.\d+\.\d+$/.test(version)) {
            issues.push(`Exact version pin may not exist: ${name}@${version} — consider "^${version}"`)
          }
        }
      }
    } catch (e) { /* ignore parse errors */ }
    return issues
  }

  // Read all generated project files as a flat context string
  async readProjectContext(projectDir, maxChars = 12000) {
    const context = []
    let total = 0

    const walk = (dir, depth = 0) => {
      if (depth > 4) return
      if (!existsSync(dir)) return
      const entries = readdirSync(dir, { withFileTypes: true })
      for (const entry of entries) {
        if (['node_modules', '.git', '__pycache__', '_reports'].includes(entry.name)) continue
        const full = path.join(dir, entry.name)
        const rel = path.relative(projectDir, full)
        if (entry.isDirectory()) {
          walk(full, depth + 1)
        } else if (entry.isFile() && total < maxChars) {
          try {
            const content = readFileSync(full, 'utf8')
            const snippet = content.slice(0, 3000)
            context.push(`\n### ${rel}\n\`\`\`\n${snippet}\n\`\`\``)
            total += snippet.length
          } catch (e) { /* binary file, skip */ }
        }
      }
    }

    walk(projectDir)
    return context.join('\n')
  }
}
