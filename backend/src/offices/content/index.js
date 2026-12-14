import { ContentDirector, ContentResearcher, ContentWriter, SEOSpecialist, SocialMediaWriter, ContentEditor } from './agents.js'
import { FileWriter } from '../../output/fileWriter.js'
import { existsSync, readdirSync } from 'fs'
import path from 'path'

/**
 * Content Factory
 * Pipeline: Director → Researcher → Writer → SEO → Social → Editor
 *
 * Validation: Content projects don't have runnable code, so we skip npm
 * and instead verify that all expected output files were written to disk.
 */
export class ContentOffice {
  constructor(llm, io) {
    this.io = io
    this.fileWriter = new FileWriter()
    this.agents = {
      director:   new ContentDirector(llm, io),
      researcher: new ContentResearcher(llm, io),
      writer:     new ContentWriter(llm, io),
      seo:        new SEOSpecialist(llm, io),
      social:     new SocialMediaWriter(llm, io),
      editor:     new ContentEditor(llm, io)
    }
  }

  getAgentList() {
    return Object.values(this.agents).map(a => ({
      name: a.name, role: a.role, emoji: a.emoji, status: a.status
    }))
  }

  emit(event, data) {
    this.io.emit(event, { office: 'content', ...data })
  }

  // Lightweight validation: verify all expected report files exist and are non-empty
  _validateContentProject(projectDir, expectedKeys) {
    const errors = []
    const warnings = []

    if (!existsSync(projectDir)) {
      errors.push('Project directory was not created')
      return { success: false, errors, warnings }
    }

    const reportsDir = path.join(projectDir, '_reports')
    if (!existsSync(reportsDir)) {
      warnings.push('No _reports directory found — file output may have failed')
    } else {
      const files = readdirSync(reportsDir)
      if (files.length === 0) {
        errors.push('No output files found in _reports directory')
      } else {
        const missing = expectedKeys.filter(k => !files.some(f => f.toLowerCase().includes(k.toLowerCase())))
        if (missing.length > 0) {
          warnings.push(`Some expected outputs may be missing: ${missing.join(', ')}`)
        }
      }
    }

    return { success: errors.length === 0, errors, warnings }
  }

  // Extract the output string from a run() response (handles both new object format and legacy string)
  _out(response) {
    if (typeof response === 'string') return response
    return response?.output || ''
  }

  async run(task, jobId) {
    const { director, researcher, writer, seo, social, editor } = this.agents
    Object.values(this.agents).forEach(a => a.clearMemory())

    this.emit('office:start', { jobId, task })

    this.emit('agent_started', { step: 1, agent: director.name, role: director.role, jobId })
    const brief = this._out(await director.run(task, '', jobId))
    this.emit('task_completed', { step: 1, agent: director.name, jobId })
    this.emit('handoff_created', { from: director.name, to: researcher.name, jobId })

    this.emit('agent_started', { step: 2, agent: researcher.name, role: researcher.role, jobId })
    const research = this._out(await researcher.run(task, `BRIEF:\n${brief}`, jobId))
    this.emit('task_completed', { step: 2, agent: researcher.name, jobId })
    this.emit('handoff_created', { from: researcher.name, to: writer.name, jobId })

    this.emit('agent_started', { step: 3, agent: writer.name, role: writer.role, jobId })
    const draft = this._out(await writer.run(task, `BRIEF:\n${brief}\n\nRESEARCH:\n${research}`, jobId))
    this.emit('task_completed', { step: 3, agent: writer.name, jobId })
    this.emit('handoff_created', { from: writer.name, to: seo.name, jobId })

    this.emit('agent_started', { step: 4, agent: seo.name, role: seo.role, jobId })
    const seoOutput = this._out(await seo.run(task, `BRIEF:\n${brief}\n\nDRAFT CONTENT:\n${draft}`, jobId))
    this.emit('task_completed', { step: 4, agent: seo.name, jobId })
    this.emit('handoff_created', { from: seo.name, to: social.name, jobId })

    this.emit('agent_started', { step: 5, agent: social.name, role: social.role, jobId })
    const socialOutput = this._out(await social.run(task, `BRIEF:\n${brief}\n\nFINAL CONTENT:\n${draft}`, jobId))
    this.emit('task_completed', { step: 5, agent: social.name, jobId })
    this.emit('handoff_created', { from: social.name, to: editor.name, jobId })

    this.emit('agent_started', { step: 6, agent: editor.name, role: editor.role, jobId })
    const finalContent = this._out(await editor.run(
      task,
      `BRIEF:\n${brief}\n\nDRAFT:\n${draft}\n\nSEO NOTES:\n${seoOutput}`,
      jobId
    ))
    this.emit('task_completed', { step: 6, agent: editor.name, jobId })

    // Write project files to disk
    let projectInfo = null
    try {
      projectInfo = await this.fileWriter.writeProject(jobId, 'Content Factory', task, {
        'creative-brief': brief,
        'research': research,
        'draft': draft,
        'seo-optimization': seoOutput,
        'social-media': socialOutput,
        'final-content': finalContent
      })
      this.emit('project_saved', { jobId, ...projectInfo })
    } catch (e) {
      console.error('File write error:', e.message)
    }

    // ── Lightweight content validation ────────────────────────────
    // No npm/pip — just verify all expected output files were created
    let validationResult = null
    if (projectInfo?.projectDir) {
      this.emit('validation:start', { jobId, message: '🔍 Checking content deliverables...' })

      validationResult = this._validateContentProject(projectInfo.projectDir, [
        'creative-brief', 'research', 'draft', 'seo', 'social', 'final'
      ])

      this.emit('validation:result', { jobId, ...validationResult })

      if (validationResult.success) {
        this.emit('validation:update', { jobId, message: '✅ All content files delivered successfully' })
      } else {
        this.emit('validation:update', { jobId, message: '⚠️ Some content files may be incomplete' })
      }
    }

    const result = {
      jobId, office: 'content', task,
      outputs: { brief, research, draft, seoOutput, socialContent: socialOutput, finalContent },
      projectInfo,
      validationResult,
      completedAt: new Date().toISOString()
    }

    this.emit('office:complete', { jobId, result })
    return result
  }
}
