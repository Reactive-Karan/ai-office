import 'dotenv/config'
import express from 'express'
import { createServer } from 'http'
import { Server } from 'socket.io'
import cors from 'cors'
import { existsSync } from 'fs'
import { execSync } from 'child_process'
import { Orchestrator } from './orchestrator/index.js'
import { FileWriter } from './output/fileWriter.js'
import { clarificationBridge } from './utils/clarificationBridge.js'
import { TOOLS } from './tools/registry.js'
import { SandboxManager, findFreePort } from './sandbox/sandboxManager.js'
import { ErrorFixEngine } from './sandbox/errorFixEngine.js'

const app = express()
const httpServer = createServer(app)
const io = new Server(httpServer, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
  maxHttpBufferSize: 10e6,   // 10 MB — allow large file payloads
})

app.use(cors())
app.use(express.json({ limit: '10mb' }))

const orchestrator    = new Orchestrator(io)
const sandboxManager  = new SandboxManager(io)
const errorFixEngine  = new ErrorFixEngine(orchestrator.llm, sandboxManager, io)

// ── REST API ──────────────────────────────────────────────────

// Submit a new task to the office
app.post('/api/task', async (req, res) => {
  const { task, office } = req.body

  if (!task || typeof task !== 'string') {
    return res.status(400).json({ error: 'task is required and must be a string' })
  }
  const trimmed = task.trim()
  if (trimmed.length < 10) {
    return res.status(400).json({ error: 'Task must be at least 10 characters — be more descriptive!' })
  }
  if (trimmed.length > 2000) {
    return res.status(400).json({ error: 'Task is too long — keep it under 2000 characters' })
  }

  const validOffices = ['fullstack', 'ai-tools', 'content', 'solution-architect']
  if (office && !validOffices.includes(office)) {
    return res.status(400).json({ error: `Invalid office type. Must be one of: ${validOffices.join(', ')}` })
  }

  try {
    const jobId = await orchestrator.startJob(trimmed, office || null)
    res.json({ jobId, message: 'Job started', office })
  } catch (err) {
    console.error('Task start error:', err)
    res.status(500).json({ error: `Failed to start job: ${err.message}` })
  }
})

// Get all jobs
app.get('/api/jobs', (req, res) => {
  res.json(orchestrator.getAllJobs())
})

// Get specific job
app.get('/api/jobs/:id', (req, res) => {
  const job = orchestrator.getJob(req.params.id)
  if (!job) return res.status(404).json({ error: 'Job not found' })
  res.json(job)
})

// Get current office/agent status
app.get('/api/status', (req, res) => {
  res.json(orchestrator.getOfficeStatus())
})

// Download project zip
app.get('/api/download/:jobId', (req, res) => {
  const job = orchestrator.getJob(req.params.jobId)
  if (!job?.result?.projectInfo?.zipPath) return res.status(404).json({ error: 'Project not found' })
  const { zipPath, projectName } = job.result.projectInfo
  if (!existsSync(zipPath)) return res.status(404).json({ error: 'Zip file not found' })
  res.download(zipPath, `${projectName}.zip`)
})

// Open project folder in Finder (Mac only)
app.post('/api/open-folder/:jobId', (req, res) => {
  const job = orchestrator.getJob(req.params.jobId)
  if (!job?.result?.projectInfo?.projectDir) return res.status(404).json({ error: 'Project not found' })
  try {
    execSync(`open "${job.result.projectInfo.projectDir}"`)
    res.json({ ok: true })
  } catch (e) {
    res.json({ ok: false, error: e.message })
  }
})

// Continue an existing project with a new instruction
app.post('/api/continue', async (req, res) => {
  const { jobId, instruction } = req.body
  if (!jobId || !instruction) return res.status(400).json({ error: 'jobId and instruction are required' })
  try {
    const newJobId = await orchestrator.continueJob(jobId, instruction)
    res.json({ jobId: newJobId, message: 'Continuation started' })
  } catch (err) {
    res.status(404).json({ error: err.message })
  }
})

// ── Sandbox REST API ──────────────────────────────────────────

/**
 * GET /api/sandbox/files/:jobId
 * Returns all code-file contents as { files: { path: content } }.
 * Initialises the VFS on first call.
 */
app.get('/api/sandbox/files/:jobId', async (req, res) => {
  const job = orchestrator.getJob(req.params.jobId)
  if (!job?.result?.projectInfo?.projectDir) {
    return res.status(404).json({ error: 'Project not found for this job' })
  }
  try {
    const files = await sandboxManager.getFiles(req.params.jobId, job.result.projectInfo.projectDir)
    res.json({ files, projectDir: job.result.projectInfo.projectDir })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

/**
 * POST /api/sandbox/run/:jobId
 * Spawns a Node.js/npm process inside the project directory.
 * Body: { command?: string, args?: string[] }
 */
app.post('/api/sandbox/run/:jobId', async (req, res) => {
  const job = orchestrator.getJob(req.params.jobId)
  if (!job?.result?.projectInfo?.projectDir) {
    return res.status(404).json({ error: 'Project not found for this job' })
  }
  const { command = 'node', args = ['src/server.js'] } = req.body
  try {
    const port = await findFreePort(3456, 3520)
    await sandboxManager.startProcess(
      req.params.jobId,
      job.result.projectInfo.projectDir,
      { command, args, port }
    )
    res.json({ ok: true, port })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

/**
 * POST /api/sandbox/stop/:jobId
 * Kills the running process.
 */
app.post('/api/sandbox/stop/:jobId', (req, res) => {
  sandboxManager.stopProcess(req.params.jobId)
  res.json({ ok: true })
})

/**
 * PUT /api/sandbox/files/:jobId
 * Write/overwrite a file in the sandbox.
 * Body: { path: string, content: string }
 */
app.put('/api/sandbox/files/:jobId', async (req, res) => {
  const { path: filePath, content } = req.body
  if (!filePath || content === undefined) {
    return res.status(400).json({ error: 'path and content are required' })
  }
  try {
    await sandboxManager.writeFile(req.params.jobId, filePath, content)
    // Reset fix attempts after a manual edit
    errorFixEngine.resetAttempts(req.params.jobId)
    res.json({ ok: true })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

/**
 * POST /api/sandbox/fix/:jobId
 * Trigger the auto-fix engine manually.
 * Body: { error: string }
 */
app.post('/api/sandbox/fix/:jobId', async (req, res) => {
  const { error } = req.body
  if (!error) return res.status(400).json({ error: 'error text is required' })
  errorFixEngine.attemptFix(req.params.jobId, error).catch(console.error)
  res.json({ ok: true, message: 'Auto-fix started' })
})

/**
 * GET /api/sandbox/status/:jobId
 * Returns current process status and port.
 */
app.get('/api/sandbox/status/:jobId', (req, res) => {
  res.json(sandboxManager.getStatus(req.params.jobId))
})

// Health check
app.get('/api/health', (req, res) => {
  const llmInfo = orchestrator.llm.getInfo()
  const fw = new FileWriter()
  res.json({ status: 'ok', llm: llmInfo, uptime: process.uptime(), outputDir: fw.getOutputBase() })
})

// ── WebSocket ─────────────────────────────────────────────────

io.on('connection', socket => {
  console.log(`🔌 Client connected: ${socket.id}`)

  // Send current office status on connect
  socket.emit('office:status', orchestrator.getOfficeStatus())

  // ── PM Clarification loop ────────────────────────────────────
  // User answered PM's questions → unblock the waiting PM agent
  socket.on('pm:clarification_response', ({ jobId, answers }) => {
    if (!jobId) return

    const resolved = clarificationBridge.resolve(jobId, answers || {})

    if (resolved) {
      io.emit('pm:clarification_received', {
        jobId,
        message: '✅ Lisa received your answers — creating product plan...',
        timestamp: new Date().toISOString()
      })
    }
  })

  // User explicitly skips clarification → unblock with empty answers
  socket.on('pm:clarification_skip', ({ jobId }) => {
    if (!jobId) return
    clarificationBridge.resolve(jobId, {})
    io.emit('pm:clarification_received', {
      jobId,
      message: '⏭️  Skipping clarification — proceeding with available context...',
      timestamp: new Date().toISOString()
    })
  })

  // ── Sandbox socket events ─────────────────────────────────────

  // Client requests auto-fix (triggered by frontend auto-fix toggle)
  socket.on('sandbox:request_fix', ({ jobId, error }) => {
    if (!jobId || !error) return
    errorFixEngine.attemptFix(jobId, error).catch(console.error)
  })

  // Client explicitly resets fix attempts (e.g. after manual edit)
  socket.on('sandbox:reset_fixes', ({ jobId }) => {
    if (jobId) errorFixEngine.resetAttempts(jobId)
  })

  socket.on('disconnect', () => {
    console.log(`🔌 Client disconnected: ${socket.id}`)
  })
})

// ── Start ─────────────────────────────────────────────────────

// ── Global error handlers ─────────────────────────────────────

process.on('unhandledRejection', (reason, promise) => {
  console.error('⚠️  Unhandled Promise Rejection:', reason?.message || reason)
  // Don't crash — log and continue. Agent failures are expected.
})

process.on('uncaughtException', (error) => {
  console.error('❌ Uncaught Exception:', error.message)
  console.error(error.stack)
  // For truly fatal errors, exit after logging
  if (error.code === 'ERR_MODULE_NOT_FOUND' || error.code === 'MODULE_NOT_FOUND') {
    console.error('💡 Missing module — run: npm install')
    process.exit(1)
  }
  // Otherwise try to continue — the office system is designed to be resilient
})

// ── Graceful shutdown ──────────────────────────────────────────

function gracefulShutdown(signal) {
  console.log(`\n🛑 ${signal} received — shutting down gracefully...`)
  httpServer.close(() => {
    console.log('👋 Server closed. Goodbye!')
    process.exit(0)
  })
  // Force close after 10s
  setTimeout(() => {
    console.error('⚠️  Forcing shutdown after 10s timeout')
    process.exit(1)
  }, 10000)
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'))
process.on('SIGINT', () => gracefulShutdown('SIGINT'))

// ── Start ─────────────────────────────────────────────────────

const PORT = process.env.PORT || 3001
httpServer.listen(PORT, () => {
  console.log(`\n🏢 AI Office Backend running on http://localhost:${PORT}`)
  console.log(`📡 WebSocket ready`)
  console.log(`🧠 LLM: ${process.env.LLM_PROVIDER || 'ollama'} / ${process.env.LLM_MODEL || 'llama3'}`)
  console.log(`🛠️  Tools Registry: ${TOOLS.length} tools loaded\n`)
})
