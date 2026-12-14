import fs from 'fs/promises'
import { createWriteStream, existsSync } from 'fs'
import path from 'path'
import { homedir } from 'os'
import archiver from 'archiver'
import { extractCodeFiles } from './codeExtractor.js'

export class FileWriter {
  constructor() {
    // Default output dir: ~/Desktop/AI Office/projects/
    this.outputBase = process.env.OUTPUT_DIR
      ? path.resolve(process.env.OUTPUT_DIR)
      : path.join(homedir(), 'Desktop', 'AI Office', 'projects')
  }

  async writeProject(jobId, officeName, taskName, agentOutputs) {
    // Create project dir with readable name
    const slug = taskName
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 40)
    const timestamp = new Date().toISOString().slice(0, 10)
    const projectName = `${slug}-${timestamp}`
    const projectDir = path.join(this.outputBase, projectName)

    await fs.mkdir(projectDir, { recursive: true })

    const fileTree = {}
    const allExtractedFiles = {}

    // Write each agent's output as a markdown report + extract code files
    for (const [agentName, output] of Object.entries(agentOutputs)) {
      if (!output) continue

      // Save raw agent report
      const reportPath = path.join(projectDir, '_reports', `${agentName.toLowerCase()}.md`)
      await fs.mkdir(path.dirname(reportPath), { recursive: true })
      await fs.writeFile(reportPath, `# ${agentName} Output\n\n${output}`, 'utf8')
      fileTree[`_reports/${agentName.toLowerCase()}.md`] = 'report'

      // Extract code files
      const extracted = extractCodeFiles(agentName, output)
      for (const [filePath, content] of Object.entries(extracted)) {
        allExtractedFiles[filePath] = content
      }
    }

    // Write extracted code files
    for (const [filePath, content] of Object.entries(allExtractedFiles)) {
      const fullPath = path.join(projectDir, filePath)
      await fs.mkdir(path.dirname(fullPath), { recursive: true })
      await fs.writeFile(fullPath, content, 'utf8')
      fileTree[filePath] = 'code'
    }

    // Write a project summary README
    const readme = this._buildReadme(taskName, officeName, Object.keys(allExtractedFiles))
    await fs.writeFile(path.join(projectDir, 'README.md'), readme, 'utf8')
    fileTree['README.md'] = 'readme'

    // Create zip archive
    const zipPath = `${projectDir}.zip`
    await this._createZip(projectDir, zipPath)

    return {
      projectDir,
      projectName,
      zipPath,
      fileTree,
      codeFiles: Object.keys(allExtractedFiles),
      reportFiles: Object.keys(agentOutputs).map(n => `_reports/${n.toLowerCase()}.md`)
    }
  }

  async _createZip(sourceDir, outputPath) {
    return new Promise((resolve, reject) => {
      const output = createWriteStream(outputPath)
      const archive = archiver('zip', { zlib: { level: 6 } })
      output.on('close', resolve)
      archive.on('error', reject)
      archive.pipe(output)
      archive.directory(sourceDir, false)
      archive.finalize()
    })
  }

  _buildReadme(task, office, codeFiles) {
    const fileList = codeFiles.length > 0
      ? codeFiles.map(f => `- \`${f}\``).join('\n')
      : '_No code files extracted — see _reports/ for full agent output._'

    return `# AI Office Project

**Task:** ${task}
**Office:** ${office}
**Generated:** ${new Date().toISOString()}

## Generated Files
${fileList}

## Agent Reports
Full detailed output from each agent is in the \`_reports/\` folder.

---
*Built by AI Office — powered by Ollama*
`
  }

  getOutputBase() {
    return this.outputBase
  }
}
