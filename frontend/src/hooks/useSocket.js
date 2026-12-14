import { useEffect, useRef } from 'react'
import { io } from 'socket.io-client'
import { useOfficeStore } from '../store/officeStore'
import { useGameStore } from '../store/gameStore'
import { useSandboxStore } from '../store/sandboxStore'
import { sounds } from './useSound'

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:3001'

// Socket with auto-reconnection
const socket = io(BACKEND_URL, {
  autoConnect: false,
  reconnection: true,
  reconnectionAttempts: 10,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 10000,
  timeout: 20000,
})

export function useSocket() {
  const {
    setConnected, addFeedItem, updateAgent,
    addJob, updateJob, setActiveOffice, setActiveHandoff,
    setClarification, clearClarification,
    setEngineMode, setEngineStart, setEngineThink,
    addEngineIteration, setEngineComplete,
  } = useOfficeStore()

  const { awardAgentXP, rewardJobCompletion } = useGameStore()
  const reconnectCountRef = useRef(0)

  // Sandbox store — accessed via getState() so we don't re-subscribe every render
  const sandboxActions = {
    get: () => useSandboxStore.getState(),
  }

  useEffect(() => {
    socket.connect()

    // ── Connection lifecycle ──────────────────────────────────
    socket.on('connect', () => {
      setConnected(true)
      const msg = reconnectCountRef.current > 0 ? '🟢 Reconnected to AI Office' : '🟢 Connected to AI Office'
      addFeedItem({ type: 'system', message: msg, level: 'success' })
      reconnectCountRef.current = 0
    })

    socket.on('disconnect', (reason) => {
      setConnected(false)
      const msg = reason === 'io server disconnect'
        ? '🔴 Server disconnected — will retry'
        : '🔴 Connection lost — attempting to reconnect...'
      addFeedItem({ type: 'system', message: msg, level: 'error' })
    })

    socket.on('reconnect_attempt', (attemptNumber) => {
      reconnectCountRef.current = attemptNumber
      if (attemptNumber <= 3 || attemptNumber % 5 === 0) {
        addFeedItem({
          type: 'system',
          message: `🔄 Reconnecting... (attempt ${attemptNumber})`,
          level: 'info'
        })
      }
    })

    socket.on('reconnect_failed', () => {
      addFeedItem({
        type: 'system',
        message: '❌ Could not reconnect. Please check the server and refresh.',
        level: 'error'
      })
    })

    socket.on('connect_error', (err) => {
      if (reconnectCountRef.current === 0) {
        addFeedItem({ type: 'system', message: `⚠️ Connection error: ${err.message}`, level: 'error' })
      }
    })

    // ── Orchestrator ─────────────────────────────────────────
    socket.on('orchestrator:thinking', ({ jobId, task, message }) => {
      sounds.routing()
      addFeedItem({ type: 'orchestrator', message: `🧠 ${message}`, jobId, level: 'info' })
      addJob({ id: jobId, task, status: 'routing', startedAt: new Date().toISOString() })
    })

    socket.on('orchestrator:route', ({ jobId, office, message }) => {
      addFeedItem({ type: 'orchestrator', message: `🔀 ${message}`, jobId, level: 'info' })
      updateJob(jobId, { office, status: 'running' })
      setActiveOffice(office)
    })

    socket.on('orchestrator:done', ({ jobId, office, result }) => {
      sounds.jobComplete()
      addFeedItem({ type: 'orchestrator', message: `✅ Job complete! Project saved.`, jobId, level: 'success' })
      updateJob(jobId, { status: 'done', result })
      setActiveOffice(null)
      rewardJobCompletion(jobId, result?.office)

      // Auto-initialise sandbox for fullstack jobs that produced a project
      if (office === 'fullstack' && result?.projectInfo?.projectDir) {
        sandboxActions.get().openSandbox(
          jobId,
          result.projectInfo.projectDir,
          result.projectInfo.projectName,
        )
        addFeedItem({
          type:    'system',
          message: `🧪 Sandbox ready — click the Sandbox button to open the live IDE`,
          jobId,
          level:   'success',
        })
      }
    })

    socket.on('orchestrator:error', ({ jobId, error }) => {
      sounds.error()
      addFeedItem({ type: 'orchestrator', message: `❌ Error: ${error}`, jobId, level: 'error' })
      updateJob(jobId, { status: 'error', error })
      setActiveOffice(null)
    })

    // ── Office ────────────────────────────────────────────────
    socket.on('office:start', ({ office, jobId }) => {
      const officeLabels = {
        fullstack: '💻 Fullstack Dev',
        'solution-architect': '🏛️ Solution Architect',
        'ai-tools': '🤖 AI Solutions',
        content: '✍️ Content Factory',
      }
      addFeedItem({ type: 'office', message: `🏢 ${officeLabels[office] || office} office is active`, jobId, level: 'info' })
      setActiveOffice(office)
    })

    // office:complete fires from solution-architect, ai-tools, content offices
    socket.on('office:complete', ({ office, jobId, result }) => {
      const labels = {
        'solution-architect': '🏛️ Architecture design',
        'ai-tools': '🤖 AI solution',
        content: '✍️ Content',
      }
      const label = labels[office] || office
      addFeedItem({
        type: 'office',
        message: `✅ ${label} complete`,
        jobId, level: 'success',
      })
      if (result) updateJob(jobId, { result })
    })

    // ── Problem Classifier + Architecture Governor ────────────────────────────
    socket.on('problem:classified', ({ jobId, complexity, type, scale, archTier, selectedRoles, skippedRoles, reasoning }) => {
      const tierIcon    = { minimal: '🟢', basic: '🔵', standard: '🟣', production: '🔴' }[archTier] || '⚪'
      const complexIcon = { trivial: '⚡', simple: '✦', moderate: '◆', complex: '⬟' }[complexity] || '●'
      addFeedItem({
        type:    'system',
        message: `${complexIcon} ${complexity.toUpperCase()} → ${tierIcon} ${archTier.toUpperCase()} tier | ${selectedRoles.length} agent(s): [${selectedRoles.join(', ')}]${skippedRoles.length ? ` | skipped: [${skippedRoles.join(', ')}]` : ''}`,
        output:  reasoning,
        jobId,
        level:   'info',
      })
      updateJob(jobId, { complexity, archTier, selectedRoles })
    })

    // ── ForgeAI Decision Engine ───────────────────────────────────────────────
    socket.on('forge:config', ({ jobId, config, summary }) => {
      addFeedItem({
        type: 'system',
        message: `🔒 Stack locked: ${config.framework} + ${config.database} | ${config.language} | auth:${config.auth}`,
        jobId, level: 'success',
      })
      updateJob(jobId, { projectConfig: config })
    })

    socket.on('forge:audit_start', ({ jobId }) => {
      addFeedItem({ type: 'validation', message: `🔬 Self-check audit running...`, jobId, level: 'thinking' })
    })

    socket.on('forge:audit_complete', ({ jobId, score, verdict, missing, repairs_needed, summary }) => {
      const level = score >= 8 ? 'success' : score >= 5 ? 'info' : 'error'
      const icon  = score >= 8 ? '✅' : score >= 5 ? '⚠️' : '❌'
      const details = [
        summary,
        missing?.length        ? `Missing: ${missing.slice(0, 3).join(', ')}` : '',
        repairs_needed?.length ? `Repairs: ${repairs_needed.slice(0, 2).join(', ')}` : '',
      ].filter(Boolean).join('\n')
      addFeedItem({
        type: 'validation',
        message: `${icon} Quality audit: ${score}/10 — ${verdict.toUpperCase()}`,
        output: details,
        jobId, level,
      })
      updateJob(jobId, { auditScore: score, auditVerdict: verdict })
    })

    socket.on('contract:fail', ({ agent, violations, score, jobId }) => {
      addFeedItem({
        type: 'validation',
        message: `⚡ ${agent} output rejected (${score}/10): ${violations[0]?.slice(0, 80) || ''}`,
        agent, jobId, level: 'error',
      })
    })

    socket.on('contract:warn', ({ agent, warnings, jobId }) => {
      addFeedItem({
        type: 'validation',
        message: `💡 ${agent} output warning: ${warnings[0]?.slice(0, 80) || ''}`,
        agent, jobId, level: 'info',
      })
    })

    // ── Tier detection ────────────────────────────────────────
    socket.on('tier:detected', ({ tier, reason, modules, jobId }) => {
      const icons = { basic: '🟢', production: '🔵', scale: '🔴' }
      addFeedItem({
        type: 'system',
        message: `${icons[tier] || '⚪'} Architecture tier: ${tier.toUpperCase()} — ${reason}`,
        jobId,
        level: 'info'
      })
      updateJob(jobId, { tier })
    })

    // ── Infra manifest ────────────────────────────────────────
    socket.on('infra:manifest', ({ jobId, tier, services, envVarCount, resources, deploymentNotes }) => {
      const serviceNames = services?.map(s => `${s.emoji} ${s.name}`).join(', ') || 'none'
      addFeedItem({
        type: 'system',
        message: `📊 Infra: ${serviceNames} | ${envVarCount} env vars | ${resources?.recommendation || ''}`,
        jobId,
        level: 'success'
      })
    })

    // ── Agent pipeline ────────────────────────────────────────
    socket.on('agent_started', ({ agent, role, step, emoji, jobId }) => {
      sounds.agentStart()
      updateAgent(agent, { status: 'thinking' })
      addFeedItem({
        type: 'pipeline',
        message: `Step ${step}: ${emoji || ''} ${agent} is starting`,
        agent, emoji, jobId, level: 'thinking'
      })
    })

    socket.on('task_completed', ({ agent, step, jobId }) => {
      sounds.taskDone()
      updateAgent(agent, { status: 'done' })
      awardAgentXP(agent)
      addFeedItem({
        type: 'agent',
        message: `${agent} completed step ${step}`,
        agent, jobId, level: 'success'
      })
    })

    socket.on('handoff_created', ({ from, to, jobId }) => {
      sounds.handoff()
      setActiveHandoff({ from, to })
      updateAgent(to, { status: 'thinking' })
      addFeedItem({ type: 'handoff', message: `↪ ${from} → ${to}`, jobId, level: 'meeting' })
    })

    socket.on('error_occurred', ({ agent, error, jobId }) => {
      sounds.error()
      updateAgent(agent, { status: 'error' })
      addFeedItem({ type: 'error', message: `❌ ${agent}: ${error}`, agent, jobId, level: 'error' })
    })

    socket.on('project_saved', ({ jobId, projectName, codeFiles }) => {
      addFeedItem({
        type: 'system',
        message: `📁 Project saved: ${projectName} (${codeFiles?.length || 0} code files)`,
        jobId, level: 'success'
      })
    })

    // ── New adaptive loop events ──────────────────────────────

    socket.on('task_failed', ({ agent, reason, severity, jobId }) => {
      sounds.error()
      updateAgent(agent, { status: 'error' })
      const icon = severity === 'high' ? '🔴' : severity === 'medium' ? '🟡' : '🟠'
      addFeedItem({
        type: 'error',
        message: `${icon} ${agent} failed [${severity}]: ${reason?.slice(0, 120) || 'unknown reason'}`,
        agent, jobId, level: 'error'
      })
    })

    socket.on('task_blocked', ({ agent, reason, needs, jobId }) => {
      updateAgent(agent, { status: 'blocked' })
      addFeedItem({
        type: 'meeting',
        message: `🚫 ${agent} is blocked — needs ${needs || 'clarification'}: ${reason?.slice(0, 100) || ''}`,
        agent, jobId, level: 'info'
      })
    })

    socket.on('loop_detected', ({ agent, visitCount, jobId }) => {
      addFeedItem({
        type: 'system',
        message: `🔄 Loop detected: ${agent} visited ${visitCount} times — forcing progress`,
        agent, jobId, level: 'info'
      })
    })

    socket.on('ceo_reflection', ({ decision, agent, jobId }) => {
      const icon = decision === 'approved' ? '✅' : '🔁'
      const msg = decision === 'approved'
        ? `${icon} Victor approved the plan → proceeding to architecture`
        : `${icon} Victor sent plan back to PM for revision`
      addFeedItem({ type: 'meeting', message: msg, agent, jobId, level: decision === 'approved' ? 'success' : 'info' })
    })

    socket.on('qa_rejection', ({ reason, routedTo, jobId }) => {
      addFeedItem({
        type: 'meeting',
        message: `🧪 Sam rejected code → routing back to ${routedTo}: ${reason?.slice(0, 100) || ''}`,
        jobId, level: 'info'
      })
    })

    // ── PM Clarification ──────────────────────────────────────

    socket.on('pm:clarification_needed', ({ jobId, questions, timeoutSeconds }) => {
      addFeedItem({
        type: 'meeting',
        message: `📋 Lisa has ${questions?.length || 0} question(s) before building the plan`,
        jobId, level: 'meeting'
      })
      // Store in Zustand so the dialog can render
      setClarification({ jobId, questions: questions || [], timeoutSeconds })
    })

    socket.on('pm:clarification_received', ({ jobId, message }) => {
      clearClarification()
      addFeedItem({ type: 'meeting', message: `📋 ${message}`, jobId, level: 'success' })
    })

    // ── Felix / Validation ────────────────────────────────────
    socket.on('validation:start', ({ jobId, message }) => {
      updateAgent('Felix', { status: 'thinking' })
      addFeedItem({ type: 'validation', message: `🔍 ${message}`, jobId, level: 'thinking' })
    })

    socket.on('validation:update', ({ jobId, message }) => {
      addFeedItem({ type: 'validation', message, jobId, level: 'thinking' })
    })

    socket.on('validation:errors', ({ jobId, errors }) => {
      sounds.error()
      updateAgent('Felix', { status: 'working' })
      errors.forEach(e => addFeedItem({ type: 'validation', message: `⚠️ ${e}`, jobId, level: 'error' }))
    })

    socket.on('validation:fixed', ({ jobId, filesFixed, message }) => {
      updateAgent('Felix', { status: 'done' })
      addFeedItem({ type: 'validation', message: `🔧 ${message} — ${filesFixed?.join(', ')}`, jobId, level: 'success' })
    })

    socket.on('validation:result', ({ jobId, success, errors, warnings }) => {
      updateAgent('Felix', { status: success ? 'done' : 'error' })
      if (success) {
        addFeedItem({ type: 'validation', message: `✅ Validation passed!`, jobId, level: 'success' })
      } else {
        addFeedItem({ type: 'validation', message: `❌ Validation failed (${errors?.length} issue(s) remain)`, jobId, level: 'error' })
      }
      if (warnings?.length) {
        warnings.forEach(w => addFeedItem({ type: 'validation', message: `💡 ${w}`, jobId, level: 'info' }))
      }
    })

    // ── Autonomous Engine events ──────────────────────────────

    socket.on('engine:start', ({ jobId, goal, maxIterations, stabilityThreshold }) => {
      setEngineStart({ maxIterations })
      addFeedItem({
        type: 'system',
        message: `🤖 Autonomous Engine starting — up to ${maxIterations} iterations | stability target: ${stabilityThreshold}/10`,
        jobId, level: 'info',
      })
    })

    socket.on('engine:mode', ({ jobId, mode }) => {
      setEngineMode(mode)
      const icons = { think: '🧠', build: '⚡', critic: '🎭' }
      const labels = { think: 'Think Mode — planning...', build: 'Build Mode — coding...', critic: 'Critic Mode — reviewing...' }
      addFeedItem({
        type: 'system',
        message: `${icons[mode] || '●'} ${labels[mode] || mode}`,
        jobId, level: 'thinking',
      })
    })

    socket.on('engine:think', ({ jobId, expandedFeatures, impliedRequirements, preemptedProblems }) => {
      setEngineThink({ expandedFeatures, impliedRequirements, preemptedProblems })
      addFeedItem({
        type: 'system',
        message: `🧠 Spec expanded: ${expandedFeatures?.length || 0} features | ${impliedRequirements?.length || 0} implied requirements | ${preemptedProblems?.length || 0} preempted problems`,
        jobId, level: 'info',
      })
    })

    socket.on('engine:iteration_start', ({ jobId, iteration, rebuilding }) => {
      const rebuildMsg = rebuilding?.length ? ` (rebuilding: ${rebuilding.join(', ')})` : ''
      addFeedItem({
        type: 'pipeline',
        message: `⚡ Iteration ${iteration} starting${rebuildMsg}`,
        jobId, level: 'thinking',
      })
    })

    socket.on('engine:iteration_complete', ({ jobId, iteration, score, verdict, gaps, agentsRan, parallelGroups }) => {
      addEngineIteration({ iteration, score, verdict, gaps, agentsRan, parallelGroups, timestamp: new Date().toISOString() })
      const icon  = score >= 8 ? '✅' : score >= 6 ? '🟡' : '🔴'
      const gapCount = gaps?.length || 0
      addFeedItem({
        type: 'pipeline',
        message: `${icon} Iteration ${iteration} complete — ${score}/10 — ${verdict}${gapCount > 0 ? ` | ${gapCount} gap(s) to fix` : ''}`,
        jobId, level: score >= 8 ? 'success' : 'info',
      })
    })

    socket.on('engine:critic', ({ jobId, iteration, score, verdict, confidence, gaps }) => {
      const icon = score >= 8 ? '✅' : score >= 6 ? '⚠️' : '❌'
      addFeedItem({
        type: 'validation',
        message: `${icon} Critic: ${score}/10 — ${verdict} (confidence: ${Math.round((confidence || 0) * 100)}%)`,
        output: gaps?.length ? `Gaps: ${gaps.slice(0, 3).map(g => g.description).join(', ')}` : undefined,
        jobId, level: score >= 8 ? 'success' : 'info',
      })
    })

    socket.on('engine:complete', ({ jobId, stable, finalScore, totalIterations }) => {
      setEngineComplete({ stable, finalScore, totalIterations })
      const icon  = stable ? '✅' : '⚠️'
      const label = stable ? 'STABLE' : 'budget exhausted'
      addFeedItem({
        type: 'system',
        message: `${icon} Engine complete — ${finalScore}/10 (${label}) after ${totalIterations} iteration(s)`,
        jobId, level: stable ? 'success' : 'info',
      })
    })

    socket.on('engine:log', ({ jobId, message }) => {
      // Engine logs are verbose — surface important orchestration milestones
      if (/iteration|stable|score|gap|parallel|targeted|think|build|critic|stage|checkpoint|graph|resume|subgraph/i.test(message)) {
        addFeedItem({ type: 'system', message: `⚙️ ${message}`, jobId, level: 'info' })
      }
    })

    // ── ForgeOrchestrator — stage-level events ────────────────
    // LifecycleHooks fires pre:stage / post:stage as engine:log messages above.
    // These dedicated events give the UI richer stage-level data.

    socket.on('orchestrator:stage_start', ({ jobId, stage, tasks, parallel }) => {
      const names  = tasks?.map(t => t.agent || t).join(' + ') || ''
      const icon   = parallel ? '⚡' : '▶'
      addFeedItem({
        type:    'pipeline',
        message: `${icon} Stage ${stage}: [${names}]${parallel ? ' running in parallel' : ''}`,
        jobId,
        level:   'thinking',
      })
    })

    socket.on('orchestrator:stage_complete', ({ jobId, stage, tasks, duration }) => {
      const names = tasks?.map(t => t.agent || t).join(', ') || ''
      const dur   = duration ? ` (${(duration / 1000).toFixed(1)}s)` : ''
      addFeedItem({
        type:    'pipeline',
        message: `✓  Stage ${stage} complete: [${names}]${dur}`,
        jobId,
        level:   'success',
      })
    })

    socket.on('orchestrator:checkpoint', ({ jobId, completedTasks, message }) => {
      if (message) {
        addFeedItem({
          type:    'system',
          message: `💾 ${message}`,
          jobId,
          level:   'info',
        })
      }
    })

    socket.on('orchestrator:resumed', ({ jobId, completedTasks }) => {
      addFeedItem({
        type:    'system',
        message: `⚡ Resuming from checkpoint — ${completedTasks} task(s) already completed`,
        jobId,
        level:   'info',
      })
    })

    // ── Agent detail updates ──────────────────────────────────
    // Now includes thought process: analysis, challenges, decision, confidence
    socket.on('agent:update', ({ agent, emoji, event, status, output, analysis, challenges, decision, confidence, next_action, jobId }) => {
      if (event === 'thinking') {
        updateAgent(agent, { status: 'thinking' })
        addFeedItem({ type: 'agent', agent, emoji, message: `${emoji || ''} ${agent} is analyzing...`, jobId, level: 'thinking' })
      } else if (event === 'output') {
        // Store full thought process on the agent
        updateAgent(agent, {
          status: 'done',
          lastOutput:     output,
          lastAnalysis:   analysis,
          lastChallenges: challenges,
          lastDecision:   decision,
          lastConfidence: confidence,
          lastNextAction: next_action
        })
        addFeedItem({ type: 'agent', agent, emoji, message: `${emoji || ''} ${agent} produced output`, output, jobId, level: 'output' })
      } else if (event === 'meeting') {
        updateAgent(agent, { status: 'meeting' })
        addFeedItem({ type: 'agent', agent, emoji, message: `${emoji || ''} ${agent} in meeting`, jobId, level: 'meeting' })
      } else if (event === 'warning') {
        addFeedItem({ type: 'agent', agent, emoji, message: `⚠️ ${agent}: ${output || 'quality warning'}`, jobId, level: 'info' })
      } else if (event === 'status') {
        updateAgent(agent, { status })
      }
    })

    // ── Project Brain events ──────────────────────────────────

    socket.on('brain:initialized', ({ jobId, decisionsCount, stack }) => {
      addFeedItem({
        type:    'system',
        message: `🧠 Project Brain online — ${decisionsCount} decisions locked | Stack: ${stack}`,
        jobId,
        level:   'info',
      })
    })

    socket.on('brain:arch_updated', ({ jobId, models, routes }) => {
      if (models > 0 || routes > 0) {
        addFeedItem({
          type:    'system',
          message: `🏗️ Architecture extracted: ${models} model(s), ${routes} route(s)`,
          jobId,
          level:   'info',
        })
      }
    })

    socket.on('brain:violation', ({ jobId, agent, violations, severity }) => {
      const icon = severity === 'high' ? '🔴' : '🟡'
      addFeedItem({
        type:    'validation',
        message: `${icon} Brain violation [${agent}]: ${violations?.[0]?.slice(0, 100) || 'decision conflict'}`,
        jobId,
        level:   'error',
      })
    })

    socket.on('brain:complete', ({ jobId, decisions, mistakes, models, routes, iterations }) => {
      addFeedItem({
        type:    'system',
        message: `🧠 Brain summary: ${decisions} decisions | ${mistakes} mistakes tracked | ${models} models | ${routes} routes | ${iterations} iterations`,
        jobId,
        level:   'success',
      })
    })

    // ── ForgeIntelligence — self-learning layer ───────────────

    socket.on('forge:intelligence', ({ jobId, totalProjects, avgScore, patternsTotal, instinctsLearned, trend }) => {
      if (totalProjects > 0) {
        addFeedItem({
          type:    'system',
          message: `🌐 ForgeAI: ${totalProjects} project(s) learned | avg quality: ${avgScore}/10 | ${trend} | ${patternsTotal} patterns | ${instinctsLearned} instincts`,
          jobId,
          level:   'info',
        })
      }
    })

    socket.on('forge:learning', ({ jobId, message }) => {
      addFeedItem({ type: 'system', message, jobId, level: 'thinking' })
    })

    socket.on('forge:evolved', ({ jobId, patternsAdded, instinctsAdded, skillsUpdated, learnings, trend, totalProjects, avgScore }) => {
      const details = [
        patternsAdded  > 0 ? `+${patternsAdded} patterns`   : '',
        instinctsAdded > 0 ? `+${instinctsAdded} instincts` : '',
        skillsUpdated  > 0 ? `${skillsUpdated} skills↑`     : '',
      ].filter(Boolean).join(', ')
      addFeedItem({
        type:    'system',
        message: `🧬 ForgeAI evolved: ${details || 'knowledge updated'} | projects: ${totalProjects} | avg: ${avgScore}/10 | trend: ${trend}`,
        output:  learnings?.slice(0, 3).join('\n') || undefined,
        jobId,
        level:   'success',
      })
    })

    // ── Sandbox events ────────────────────────────────────────
    // All sandbox events are routed through the sandboxStore.
    // We guard each handler: only update state if it's the active job.

    socket.on('sandbox:ready', ({ jobId, fileCount }) => {
      addFeedItem({
        type:    'system',
        message: `🧪 Sandbox initialised — ${fileCount} files ready`,
        jobId,
        level:   'success',
      })
    })

    socket.on('sandbox:file_updated', ({ jobId, path, content }) => {
      const sb = sandboxActions.get()
      if (sb.jobId === jobId) {
        sb.applyRemoteFileUpdate(path, content)
      }
    })

    socket.on('sandbox:log', ({ jobId, type, text }) => {
      const sb = sandboxActions.get()
      if (sb.jobId === jobId) {
        sb.appendLog({ type, text, ts: Date.now() })
      }
    })

    socket.on('sandbox:process_start', ({ jobId, command, port }) => {
      const sb = sandboxActions.get()
      if (sb.jobId === jobId) {
        sb.setProcessStatus('running', port)
        addFeedItem({
          type:    'system',
          message: `▶ Sandbox process started: ${command} (port ${port})`,
          jobId,
          level:   'success',
        })
      }
    })

    socket.on('sandbox:process_starting', ({ jobId, command }) => {
      const sb = sandboxActions.get()
      if (sb.jobId === jobId) {
        sb.setProcessStatus('starting')
        addFeedItem({ type: 'system', message: `⏳ Starting: ${command}`, jobId, level: 'thinking' })
      }
    })

    socket.on('sandbox:process_exit', ({ jobId, exitCode }) => {
      const sb = sandboxActions.get()
      if (sb.jobId === jobId) {
        sb.setProcessStatus(exitCode === 0 ? 'stopped' : 'error')
        if (exitCode !== 0) {
          addFeedItem({
            type:    'system',
            message: `⚠️ Sandbox process exited with code ${exitCode}`,
            jobId,
            level:   'error',
          })
        }
      }
    })

    socket.on('sandbox:process_stop', ({ jobId }) => {
      const sb = sandboxActions.get()
      if (sb.jobId === jobId) sb.setProcessStatus('stopped')
    })

    socket.on('sandbox:process_error', ({ jobId, error }) => {
      const sb = sandboxActions.get()
      if (sb.jobId === jobId) {
        sb.setProcessStatus('error')
        addFeedItem({ type: 'system', message: `❌ Process error: ${error}`, jobId, level: 'error' })
      }
    })

    socket.on('sandbox:error_detected', ({ jobId, error }) => {
      const sb = sandboxActions.get()
      if (sb.jobId === jobId) {
        sb.setLastError(error)
        if (sb.autoFix) {
          sb.setFixStatus('fixing', { attempts: (sb.fixAttempts || 0) + 1 })
          // Tell backend to attempt a fix
          socket.emit('sandbox:request_fix', { jobId, error })
        } else {
          addFeedItem({
            type:    'system',
            message: `⚠️ Runtime error detected. Enable Auto-fix or fix manually.`,
            jobId,
            level:   'error',
          })
        }
      }
    })

    socket.on('sandbox:fixing', ({ jobId, attempt }) => {
      const sb = sandboxActions.get()
      if (sb.jobId === jobId) {
        sb.setFixStatus('fixing', { attempts: attempt })
        addFeedItem({
          type:    'system',
          message: `🤖 Auto-fix attempt ${attempt}/3 in progress…`,
          jobId,
          level:   'thinking',
        })
      }
    })

    socket.on('sandbox:fix_applied', ({ jobId, filesFixed, explanation, attempt }) => {
      const sb = sandboxActions.get()
      if (sb.jobId === jobId) {
        sb.setFixStatus('fixed', { explanation, attempts: attempt })
        addFeedItem({
          type:    'system',
          message: `✅ Auto-fix #${attempt} applied to: ${filesFixed.join(', ')} — ${explanation}`,
          jobId,
          level:   'success',
        })
      }
    })

    socket.on('sandbox:fix_failed', ({ jobId, attempt, reason }) => {
      const sb = sandboxActions.get()
      if (sb.jobId === jobId) {
        sb.setFixStatus('failed', { attempts: attempt })
        addFeedItem({
          type:    'system',
          message: `⚠️ Auto-fix #${attempt} failed: ${reason}`,
          jobId,
          level:   'error',
        })
      }
    })

    socket.on('sandbox:fix_exhausted', ({ jobId, message }) => {
      const sb = sandboxActions.get()
      if (sb.jobId === jobId) {
        sb.setFixStatus('exhausted')
        addFeedItem({ type: 'system', message: `❌ ${message}`, jobId, level: 'error' })
      }
    })

    socket.on('sandbox:synced', ({ jobId, agent, files, count, restarted }) => {
      const sb = sandboxActions.get()
      if (sb.jobId === jobId) {
        addFeedItem({
          type:    'system',
          message: `🔄 ${agent} → synced ${count} file(s) to sandbox${restarted ? ' (restarted)' : ''}`,
          jobId,
          level:   'info',
        })
      }
    })

    socket.on('sandbox:restarted', ({ jobId, reason }) => {
      const sb = sandboxActions.get()
      if (sb.jobId === jobId) {
        sb.setProcessStatus('starting')
        addFeedItem({
          type:    'system',
          message: `🔁 Sandbox restarted — ${reason}`,
          jobId,
          level:   'info',
        })
      }
    })

    // ── Execution Loop events ─────────────────────────────────
    // Fired by ExecutionLoop as it runs → fixes → retries the generated code.

    socket.on('execution:started', ({ jobId, maxCycles, message }) => {
      addFeedItem({
        type:    'system',
        message: `⚡ ${message} (max ${maxCycles} error cycles)`,
        jobId,
        level:   'info',
      })
    })

    socket.on('execution:installing', ({ jobId, message }) => {
      addFeedItem({ type: 'system', message: `📦 ${message}`, jobId, level: 'thinking' })
    })

    socket.on('execution:installed', ({ jobId, message }) => {
      addFeedItem({ type: 'system', message: `✅ ${message}`, jobId, level: 'success' })
    })

    socket.on('execution:install_failed', ({ jobId, message }) => {
      addFeedItem({ type: 'system', message: `⚠️ ${message}`, jobId, level: 'info' })
    })

    socket.on('execution:running', ({ jobId, entrypoint, port, message }) => {
      const sb = sandboxActions.get()
      if (sb.jobId === jobId) sb.setProcessStatus('running', port)
      addFeedItem({
        type:    'system',
        message: `▶ ${message}`,
        jobId,
        level:   'success',
      })
    })

    socket.on('execution:error', ({ jobId, errorCount, errors, cycle }) => {
      const sb = sandboxActions.get()
      if (sb.jobId === jobId) sb.setLastError(errors?.[0]?.message || 'Error detected')
      const summary = errors?.map(e => `[${e.type}] ${e.message}`).slice(0, 2).join(' | ') || ''
      addFeedItem({
        type:    'system',
        message: `🔴 ${errorCount} error(s) detected (cycle ${cycle}): ${summary.slice(0, 120)}`,
        jobId,
        level:   'error',
      })
    })

    socket.on('execution:fixing', ({ jobId, errorType, message, cycle }) => {
      const sb = sandboxActions.get()
      if (sb.jobId === jobId) sb.setFixStatus('fixing')
      addFeedItem({
        type:    'system',
        message: `🤖 Auto-fixing [${errorType}] — cycle ${cycle}: ${message.slice(0, 100)}`,
        jobId,
        level:   'thinking',
      })
    })

    socket.on('execution:fix_applied', ({ jobId, filesFixed, cycle }) => {
      const sb = sandboxActions.get()
      if (sb.jobId === jobId) sb.setFixStatus('fixed', { attempts: cycle })
      addFeedItem({
        type:    'system',
        message: `✅ Fix applied (cycle ${cycle}): ${filesFixed?.join(', ')} — restarting…`,
        jobId,
        level:   'success',
      })
    })

    socket.on('execution:fix_exhausted', ({ jobId, errorType, attempts }) => {
      addFeedItem({
        type:    'system',
        message: `⚠️ Auto-fix exhausted for [${errorType}] after ${attempts} attempt(s) — moving on`,
        jobId,
        level:   'error',
      })
    })

    socket.on('execution:stable', ({ jobId, score, totalErrors, message }) => {
      const sb = sandboxActions.get()
      if (sb.jobId === jobId) {
        sb.setProcessStatus('running')
        sb.setFixStatus('idle')
      }
      addFeedItem({
        type:    'system',
        message: `✅ ${message} (score: ${parseFloat(score).toFixed(2)} | total errors fixed: ${totalErrors})`,
        jobId,
        level:   'success',
      })
    })

    socket.on('execution:unstable', ({ jobId, errorCount, message }) => {
      addFeedItem({
        type:    'system',
        message: `🔴 ${message} (${errorCount} total errors so far)`,
        jobId,
        level:   'error',
      })
    })

    socket.on('execution:failed', ({ jobId, reason, message }) => {
      const sb = sandboxActions.get()
      if (sb.jobId === jobId) sb.setProcessStatus('error')
      addFeedItem({
        type:    'system',
        message: `⚠️ ${message}`,
        jobId,
        level:   'error',
      })
    })

    socket.on('execution:complete', ({ jobId, status, errorCycles, elapsed, message }) => {
      const icon = status === 'stable' ? '✅' : '⚠️'
      addFeedItem({
        type:    'system',
        message: `${icon} ${message} | cycles: ${errorCycles} | time: ${Math.round((elapsed || 0) / 1000)}s`,
        jobId,
        level:   status === 'stable' ? 'success' : 'info',
      })
    })

    // ── QA Runner events ──────────────────────────────────────
    socket.on('qa:running', ({ jobId, message, all }) => {
      addFeedItem({
        type:    'validation',
        message: `🧪 ${message}${all ? ' (full suite)' : ''}`,
        jobId,
        level:   'thinking',
      })
    })

    socket.on('qa:test_files', ({ jobId, runner, count }) => {
      addFeedItem({
        type:    'validation',
        message: `🧪 Running ${count} test file(s) with ${runner}`,
        jobId,
        level:   'thinking',
      })
    })

    socket.on('qa:result', ({ jobId, runner, passed, failed, total, duration, success }) => {
      const icon  = success ? '✅' : failed > 0 ? '❌' : '⚪'
      const dur   = duration ? ` (${(duration / 1000).toFixed(1)}s)` : ''
      addFeedItem({
        type:    'validation',
        message: `${icon} Tests [${runner}]: ${passed}/${total} passed, ${failed} failed${dur}`,
        jobId,
        level:   success ? 'success' : 'error',
      })
    })

    socket.on('qa:error', ({ jobId, message }) => {
      addFeedItem({ type: 'validation', message: `⚠️ Test runner error: ${message}`, jobId, level: 'error' })
    })

    // ── ExecutionLearning events ──────────────────────────────
    socket.on('learning:fix_recorded', ({ jobId, errorType }) => {
      addFeedItem({
        type:    'system',
        message: `📚 Fix recorded in memory: [${errorType}]`,
        jobId,
        level:   'info',
      })
    })

    socket.on('learning:test_validated', ({ jobId, errorType, testsPassed }) => {
      addFeedItem({
        type:    'system',
        message: `🎯 Fix validated by tests: [${errorType}] | ${testsPassed} test(s) passing`,
        jobId,
        level:   'success',
      })
    })

    socket.on('learning:stability_recorded', ({ jobId, score }) => {
      addFeedItem({
        type:    'system',
        message: `🧬 Stability recorded — ForgeAI learned from this run`,
        jobId,
        level:   'success',
      })
    })

    // ── AI Solutions Office events ────────────────────────────
    // Fired by AIToolsOffice during its 5-step pipeline

    socket.on('solutions:strategy', ({ jobId, strategy, complexity, tools, assumptions }) => {
      const strategyIcons = {
        'automation-first': '⚡',
        'code-based':       '💻',
        'hybrid':           '🔀',
      }
      const icon = strategyIcons[strategy] || '🧠'
      addFeedItem({
        type:    'pipeline',
        message: `${icon} Strategy: ${strategy} | Complexity: ${complexity} | Tools: ${(tools || []).slice(0, 3).join(', ')}`,
        output:  assumptions?.length ? `Assumptions: ${assumptions.slice(0, 2).join(', ')}` : undefined,
        jobId,
        level:   'info',
      })
    })

    socket.on('solutions:design', ({ jobId, architecture, tierRecommendation, components }) => {
      const tierLabels = { '1': 'Simple', '2': 'Production', '3': 'AI-Powered' }
      addFeedItem({
        type:    'pipeline',
        message: `🔌 Architecture designed | Tier: ${tierLabels[tierRecommendation] || tierRecommendation} | Components: ${(components || []).length}`,
        output:  architecture ? architecture.slice(0, 200) : undefined,
        jobId,
        level:   'info',
      })
    })

    socket.on('solutions:built', ({ jobId, filesGenerated, runCommand, hasN8nWorkflow, hasCode }) => {
      const artifacts = [
        hasN8nWorkflow ? '📦 n8n workflow' : null,
        hasCode        ? '💻 Node.js code' : null,
      ].filter(Boolean).join(' + ')
      addFeedItem({
        type:    'output',
        message: `🧠 Built: ${(filesGenerated || []).length} file(s) — ${artifacts || 'artifacts'}`,
        output:  runCommand ? `Run: ${runCommand}` : undefined,
        jobId,
        level:   'output',
      })
    })

    socket.on('solutions:validated', ({ jobId, qualityScore, readiness, criticalIssues, warnings }) => {
      const icon   = qualityScore >= 8 ? '✅' : qualityScore >= 6 ? '⚠️' : '❌'
      const issues = criticalIssues?.length || 0
      const warns  = warnings?.length || 0
      addFeedItem({
        type:    'validation',
        message: `${icon} Quality: ${qualityScore}/10 — ${readiness}${issues > 0 ? ` | ${issues} critical issue(s)` : ''}${warns > 0 ? ` | ${warns} warning(s)` : ''}`,
        jobId,
        level:   qualityScore >= 7 ? 'success' : 'error',
      })
    })

    // ── SaaS Intelligence events ──────────────────────────────
    socket.on('saas:plan', ({ jobId, category, categoryLabel, modules, mvpModules, billingModel, authStrategy, templates }) => {
      addFeedItem({
        type:    'system',
        message: `🏗️ SaaS Plan: ${categoryLabel} | MVP: [${(mvpModules || []).join(', ')}] | Billing: ${billingModel} | Auth: ${authStrategy}`,
        output:  templates?.length ? `Templates: ${templates.join(', ')}` : undefined,
        jobId,
        level:   'info',
      })
    })

    // ── GlobalBrain events ────────────────────────────────────
    socket.on('brain:global_loaded', ({ jobId, goldenPatterns }) => {
      if (goldenPatterns > 0) {
        addFeedItem({
          type:    'system',
          message: `🌍 GlobalBrain: ${goldenPatterns} golden pattern(s) from past projects loaded`,
          jobId,
          level:   'info',
        })
      }
    })

    // ── AgentCollaboration events ─────────────────────────────
    socket.on('collaboration:review_start', ({ jobId, author, reviewer }) => {
      addFeedItem({
        type:    'validation',
        message: `🔍 ${reviewer} is reviewing ${author}'s output…`,
        jobId,
        level:   'thinking',
      })
    })

    socket.on('collaboration:review_complete', ({ jobId, author, reviewer, approved, issues, score }) => {
      const icon = approved ? '✅' : '⚠️'
      addFeedItem({
        type:    'validation',
        message: `${icon} ${reviewer} reviewed ${author}: ${approved ? 'approved' : `${issues} critical issue(s)`} (score: ${score}/10)`,
        jobId,
        level:   approved ? 'success' : 'info',
      })
    })

    socket.on('collaboration:refining', ({ jobId, role, issues }) => {
      addFeedItem({
        type:    'agent',
        message: `🔧 ${role} is refining output (${issues} issue(s) to fix)…`,
        jobId,
        level:   'thinking',
      })
    })

    socket.on('collaboration:refined', ({ jobId, role }) => {
      addFeedItem({
        type:    'agent',
        message: `✅ ${role} output refined after peer review`,
        jobId,
        level:   'success',
      })
    })

    return () => socket.removeAllListeners()
  }, [])

  return socket
}

// Export the socket so components can emit events (e.g., PM clarification responses)
export { socket }
