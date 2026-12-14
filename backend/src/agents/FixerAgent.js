import { BaseAgent } from './BaseAgent.js'
import { getBackendStackPrompt } from '../llm/modernStack.js'

/**
 * FixerAgent — called when validation fails.
 * Receives the actual error output and patches the project files.
 * Max 3 fix attempts to prevent infinite loops.
 */
export class FixerAgent extends BaseAgent {
  constructor(llm, io) {
    super({ name: 'Felix', role: 'Bug Fixer', emoji: '🔧', office: 'Fullstack Dev Office', llm, io })
    this.maxFixAttempts = 3
    this.currentAttempt = 0
  }

  getSystemPrompt() {
    return `You are Felix, an expert Bug Fixer. You receive real errors from running a project and fix them.

${getBackendStackPrompt()}

RULES:
- Only output the FIXED files. Do not explain, just fix.
- Use ONLY real, currently published npm packages with correct versions from the list above.
- For package.json: always use exact semver ranges from the MANDATORY list.
- NEVER invent package names or versions. If unsure, remove the dependency.
- Format every fixed file EXACTLY like this:
  \`\`\`json
  // package.json
  { ... fixed content ... }
  \`\`\`
- Fix ALL errors in one response.
- Use ES modules (import/export) — NEVER use require() or module.exports.
- Use express.json() — NEVER import body-parser.
- If a package doesn't exist, REMOVE IT from package.json rather than guessing a version.

COMMON FIXES:
- "ERR_MODULE_NOT_FOUND" → check import paths, add .js extension to local imports
- "ETARGET" → package version doesn't exist, use a version from the MANDATORY list
- "Cannot find module" → either wrong package name or missing from package.json
- "SyntaxError: Cannot use import" → add "type": "module" to package.json
- "body-parser" → replace with express.json() and express.urlencoded({ extended: true })`
  }

  async fix(errors, projectContext, jobId) {
    this.currentAttempt++

    if (this.currentAttempt > this.maxFixAttempts) {
      this.setStatus('error', `Max fix attempts (${this.maxFixAttempts}) reached. Manual review needed.`)
      this.emit('output', {
        output: `⚠️ Could not auto-fix after ${this.maxFixAttempts} attempts. Remaining errors:\n${errors.join('\n')}`,
        jobId
      })
      return ''
    }

    this.setStatus('working', `Fix attempt ${this.currentAttempt}/${this.maxFixAttempts}...`)
    this.emit('thinking', { task: `Fixing errors (attempt ${this.currentAttempt})`, jobId })

    const messages = [
      { role: 'system', content: this.getSystemPrompt() },
      {
        role: 'user',
        content: `ERRORS FROM RUNNING THE PROJECT (attempt ${this.currentAttempt}/${this.maxFixAttempts}):
${errors.join('\n')}

CURRENT PROJECT FILES:
${projectContext}

Fix all errors and output the corrected files. Be precise — this is attempt ${this.currentAttempt}.`
      }
    ]

    const output = await this.llm.chat(messages)
    this.setStatus('done', 'Fixed.')
    this.emit('output', { output, jobId })
    return output
  }

  resetAttempts() {
    this.currentAttempt = 0
  }
}
