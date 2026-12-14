import React, { useState } from 'react'
import { useSocket } from './hooks/useSocket'
import { useOfficeStore } from './store/officeStore'
import { OfficeMap } from './components/OfficeMap'
import { ActivityFeed } from './components/ActivityFeed'
import { TaskInput } from './components/TaskInput'
import { ResultsPanel } from './components/ResultsPanel'
import { MonacoCodeEditor } from './components/MonacoCodeEditor'
import { PMClarificationDialog } from './components/PMClarificationDialog'
import { IterationPanel } from './components/IterationPanel'
import { SandboxPanel }   from './components/SandboxPanel'
import { useSandboxStore } from './store/sandboxStore'
import { setMuted } from './hooks/useSound'

const STATUS_COLOR = { done: '#10b981', running: '#f59e0b', routing: '#8b5cf6', error: '#ef4444' }
const OFFICE_LABEL  = {
  fullstack: '💻 Fullstack',
  'ai-tools': '🤖 AI Solutions',
  content: '✍️ Content',
  'solution-architect': '🏛️ Architect'
}

// Confidence bar component
const ConfidenceBar = ({ value }) => {
  if (value === null || value === undefined) return null
  const pct = Math.round(value * 100)
  const color = value >= 0.8 ? '#10b981' : value >= 0.6 ? '#f59e0b' : '#ef4444'
  return (
    <div style={{ marginTop: 6 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
        <span style={{ fontSize: 10, color: '#64748b' }}>Confidence</span>
        <span style={{ fontSize: 10, color, fontWeight: 700 }}>{pct}%</span>
      </div>
      <div style={{ height: 4, background: '#1e2130', borderRadius: 2 }}>
        <div style={{ height: '100%', width: `${pct}%`, background: color, borderRadius: 2, transition: 'width 0.5s' }} />
      </div>
    </div>
  )
}

// Agent status legend
const StatusLegend = () => (
  <div style={{
    display: 'flex', gap: 12, alignItems: 'center',
    padding: '5px 12px', background: '#0d0f14',
    border: '1px solid #1e2130', borderRadius: 8, fontSize: 10, color: '#6b7280'
  }}>
    {[
      { color: '#10b981', label: 'Done' },
      { color: '#f59e0b', label: 'Working' },
      { color: '#8b5cf6', label: 'Thinking' },
      { color: '#3b82f6', label: 'Meeting' },
      { color: '#ef4444', label: 'Blocked' },
      { color: '#374151', label: 'Idle' },
    ].map(({ color, label }) => (
      <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <div style={{ width: 7, height: 7, borderRadius: '50%', background: color, boxShadow: `0 0 4px ${color}` }} />
        {label}
      </div>
    ))}
  </div>
)

export default function App() {
  useSocket()
  const { connected, currentJob, setCurrentJob, jobs, activeOffice, clarification } = useOfficeStore()
  const { openSandbox: openSandboxPanel } = useSandboxStore()
  const [showResults, setShowResults]       = useState(false)
  const [selectedAgent, setSelectedAgent]   = useState(null)
  const [activeTab, setActiveTab]           = useState('fullstack')
  const [muted, setMutedState]             = useState(false)
  const [showContinue, setShowContinue]     = useState(false)
  const [continueText, setContinueText]     = useState('')
  const [continueJobId, setContinueJobId]   = useState(null)
  const [errorBanner, setErrorBanner]       = useState(null)
  const [showCodeEditor, setShowCodeEditor] = useState(false)
  const [agentTab, setAgentTab]             = useState('output') // 'output' | 'thinking'

  const toggleMute = () => { const n = !muted; setMuted(n); setMutedState(n) }
  React.useEffect(() => { if (activeOffice) setActiveTab(activeOffice) }, [activeOffice])

  // Show error banner when current job errors, auto-dismiss after 8s
  React.useEffect(() => {
    if (currentJob?.status === 'error') {
      setErrorBanner({ message: currentJob.error || 'An agent encountered an error. Check the activity feed.' })
      const t = setTimeout(() => setErrorBanner(null), 8000)
      return () => clearTimeout(t)
    }
  }, [currentJob?.status])

  // Auto-show results when job completes
  React.useEffect(() => {
    if (currentJob?.status === 'done' && currentJob?.result) setShowResults(true)
  }, [currentJob?.status])

  // Reset agent tab when a new agent is selected
  React.useEffect(() => { setAgentTab('output') }, [selectedAgent?.name])

  const isRunning = currentJob?.status === 'running' || currentJob?.status === 'routing'

  const handleSubmit = async ({ task, office }) => {
    setErrorBanner(null)
    try {
      const r = await fetch('/api/task', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task, office })
      })
      const d = await r.json()
      if (!r.ok) { setErrorBanner({ message: d.error || 'Failed to start job' }); return }
      setCurrentJob({ id: d.jobId, task, status: 'routing', office })
      setShowResults(false)
    } catch (e) {
      setErrorBanner({ message: 'Could not reach the backend. Is the server running?' })
    }
  }

  const handleContinue = async () => {
    if (!continueText.trim() || !continueJobId) return
    try {
      const r = await fetch('/api/continue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: continueJobId, instruction: continueText.trim() })
      })
      const d = await r.json()
      setCurrentJob({ id: d.jobId, task: `[CONTINUE] ${continueText}`, status: 'routing' })
      setShowContinue(false); setShowResults(false); setContinueText('')
    } catch (e) { console.error(e) }
  }

  const btn = (label, onClick, opts = {}) => (
    <button onClick={onClick} style={{
      background: opts.primary ? '#3b82f6' : '#1c1e26',
      border: `1px solid ${opts.primary ? '#3b82f6' : '#2e3140'}`,
      color: opts.primary ? 'white' : '#9ca3af',
      borderRadius: 7, padding: '5px 14px',
      fontSize: 12, fontWeight: opts.primary ? 600 : 400,
      cursor: 'pointer', fontFamily: 'inherit',
      boxShadow: opts.primary ? '0 0 12px #3b82f640' : 'none',
      ...opts.style,
    }}>{label}</button>
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', background: '#13151c', fontFamily: 'Inter,system-ui,sans-serif' }}>

      {/* ── TOP BAR ── */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 16px', height: 48, background: '#0d0f14', borderBottom: '1px solid #1e2130', flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 20 }}>🏢</span>
          <span style={{ fontSize: 15, fontWeight: 800, color: '#e2e4ea', letterSpacing: -0.3 }}>AI Office</span>
          <span style={{ fontSize: 10, color: '#374151', background: '#1c1e26', padding: '2px 8px', borderRadius: 20, border: '1px solid #2e3140' }}>v0.2</span>
          {/* Show "LISA IS ASKING" badge when clarification is pending */}
          {clarification && (
            <div style={{
              padding: '3px 10px', background: '#7c3aed20',
              border: '1px solid #7c3aed', borderRadius: 20,
              fontSize: 10, color: '#a78bfa', fontWeight: 700,
              animation: 'pulse 1.5s infinite'
            }}>
              📋 Lisa is asking {clarification.questions.length} question(s)...
            </div>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <StatusLegend />
          <span style={{ fontSize: 11, color: '#374151' }}>{jobs.filter(j => j.status === 'done').length} jobs done</span>
          {btn(muted ? '🔇 Muted' : '🔊 Sound', toggleMute)}
          {currentJob?.status === 'done' && btn('💻 Code', () => setShowCodeEditor(true), { style: { background: '#0f172a', border: '1px solid #3b82f6', color: '#3b82f6' } })}
          {currentJob?.status === 'done' && btn('📄 Results', () => setShowResults(true), { primary: true })}
          {currentJob?.status === 'done' && currentJob?.office === 'fullstack' && (
            <button
              onClick={() => {
                const jobResult = currentJob?.result
                if (jobResult?.projectInfo?.projectDir) {
                  openSandboxPanel(currentJob.id, jobResult.projectInfo.projectDir, jobResult.projectInfo.projectName)
                }
              }}
              style={{
                background:   '#0c1a0c',
                border:       '1px solid #10b981',
                color:        '#6ee7b7',
                borderRadius:  7,
                padding:       '5px 14px',
                fontSize:      12,
                fontWeight:    600,
                cursor:        'pointer',
                fontFamily:    'inherit',
                boxShadow:     '0 0 10px #10b98130',
                display:       'flex',
                alignItems:    'center',
                gap:            5,
              }}
            >
              🧪 Sandbox
            </button>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <div style={{ width: 7, height: 7, borderRadius: '50%', background: connected ? '#10b981' : '#ef4444', boxShadow: connected ? '0 0 6px #10b981' : '0 0 6px #ef4444' }} />
            <span style={{ fontSize: 11, color: connected ? '#10b981' : '#ef4444' }}>{connected ? 'Connected' : 'Offline'}</span>
          </div>
        </div>
      </div>

      {/* ── ERROR BANNER ── */}
      {errorBanner && (
        <div style={{ background: '#2a0d0d', borderBottom: '1px solid #ef4444', padding: '8px 16px', display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
          <span style={{ fontSize: 14 }}>❌</span>
          <span style={{ flex: 1, fontSize: 12, color: '#fca5a5', fontWeight: 500 }}>{errorBanner.message}</span>
          <button onClick={() => setErrorBanner(null)} style={{ background: 'transparent', border: 'none', color: '#ef4444', cursor: 'pointer', fontSize: 16, lineHeight: 1, padding: 0 }}>✕</button>
        </div>
      )}

      {/* ── MAIN ── */}
      <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>

        {/* JOBS SIDEBAR */}
        <div style={{ width: 210, flexShrink: 0, background: '#0d0f14', borderRight: '1px solid #1e2130', display: 'flex', flexDirection: 'column' }}>
          <div style={{ padding: '10px 14px', borderBottom: '1px solid #1e2130', fontSize: 11, fontWeight: 700, color: '#374151', letterSpacing: 0.5 }}>JOBS</div>
          <div style={{ flex: 1, overflowY: 'auto' }}>
            {jobs.length === 0 && (
              <div style={{ padding: 20, textAlign: 'center', color: '#374151', fontSize: 12, lineHeight: 1.6 }}>
                No jobs yet.<br /><span style={{ fontSize: 10, color: '#1f2937' }}>Submit a task below.</span>
              </div>
            )}
            {jobs.map(job => {
              const sc = STATUS_COLOR[job.status] || '#6b7280'
              const sel = currentJob?.id === job.id
              return (
                <div key={job.id} onClick={() => { setCurrentJob(job); if (job.result) setShowResults(true) }}
                  style={{ padding: '10px 14px', borderBottom: '1px solid #13151c', cursor: 'pointer', background: sel ? '#1c1e26' : 'transparent', borderLeft: sel ? `3px solid ${sc}` : '3px solid transparent', transition: 'all 0.1s' }}>
                  <div style={{ fontSize: 11, color: sel ? '#e2e4ea' : '#6b7280', marginBottom: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{job.task}</div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: 10, color: '#6b7280' }}>{OFFICE_LABEL[job.office] || '🧠 detecting'}</span>
                    <span style={{ fontSize: 10, fontWeight: 600, color: sc, animation: job.status === 'running' ? 'pulse 1.5s infinite' : 'none' }}>{job.status}</span>
                  </div>
                  {job.status === 'done' && (
                    <button onClick={e => { e.stopPropagation(); setContinueJobId(job.id); setCurrentJob(job); setShowContinue(true) }}
                      style={{ marginTop: 6, width: '100%', background: 'transparent', border: '1px solid #3b82f6', color: '#3b82f6', padding: '4px 0', borderRadius: 5, cursor: 'pointer', fontSize: 10, fontWeight: 600, fontFamily: 'inherit' }}>
                      + Continue
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        {/* OFFICE MAP */}
        <OfficeMap onAgentClick={setSelectedAgent} activeTab={activeTab} onTabChange={setActiveTab} />

        {/* ACTIVITY FEED */}
        <ActivityFeed />
      </div>

      {/* TASK INPUT */}
      <TaskInput onSubmit={handleSubmit} disabled={isRunning} />

      {/* ── PM CLARIFICATION DIALOG ── */}
      <PMClarificationDialog />

      {/* ── ITERATION PANEL — floats bottom-right during autonomous runs ── */}
      <IterationPanel />

      {/* ── SANDBOX PANEL — full-screen live IDE, shown when isOpen ── */}
      <SandboxPanel />

      {/* ── CONTINUE MODAL ── */}
      {showContinue && (
        <div onClick={() => setShowContinue(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1001, backdropFilter: 'blur(4px)' }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#13151c', border: '1px solid #2e3140', borderRadius: 12, padding: 24, width: 480, boxShadow: '0 20px 60px rgba(0,0,0,0.5)' }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: '#e2e4ea', marginBottom: 4 }}>Continue Project</div>
            <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 16 }}>{currentJob?.task}</div>
            <div style={{ fontSize: 11, color: '#4b5563', marginBottom: 6 }}>What should the agents do next?</div>
            <textarea value={continueText} onChange={e => setContinueText(e.target.value)}
              placeholder="e.g. Add a login page, fix the API route, add dark mode..."
              rows={3} style={{ width: '100%', background: '#1c1e26', border: '1px solid #2e3140', color: '#e2e4ea', padding: '10px 12px', borderRadius: 8, fontSize: 12, fontFamily: 'inherit', outline: 'none', resize: 'vertical', boxSizing: 'border-box' }}
              onFocus={e => e.target.style.borderColor = '#3b82f6'} onBlur={e => e.target.style.borderColor = '#2e3140'} />
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
              {btn('Cancel', () => setShowContinue(false))}
              <button onClick={handleContinue} disabled={!continueText.trim()}
                style={{ background: continueText.trim() ? '#3b82f6' : '#1c1e26', border: `1px solid ${continueText.trim() ? '#3b82f6' : '#2e3140'}`, color: continueText.trim() ? 'white' : '#4b5563', borderRadius: 7, padding: '6px 18px', fontSize: 12, fontWeight: 600, cursor: continueText.trim() ? 'pointer' : 'not-allowed', fontFamily: 'inherit' }}>
                ▶ Continue
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RESULTS */}
      {showResults && currentJob?.result && (
        <ResultsPanel onClose={() => setShowResults(false)} onContinue={id => { setContinueJobId(id); setShowContinue(true); setShowResults(false) }} onOpenEditor={() => { setShowResults(false); setShowCodeEditor(true) }} />
      )}

      {/* CODE EDITOR */}
      {showCodeEditor && currentJob?.result && (
        <MonacoCodeEditor onClose={() => setShowCodeEditor(false)} />
      )}

      {/* ── AGENT THOUGHT PROCESS MODAL ── */}
      {selectedAgent && (
        <div onClick={() => setSelectedAgent(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 999, backdropFilter: 'blur(4px)' }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#13151c', border: '1px solid #2e3140', borderRadius: 14, padding: 24, width: 520, maxHeight: '80vh', display: 'flex', flexDirection: 'column', boxShadow: '0 24px 80px rgba(0,0,0,0.6)' }}>

            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
              <div style={{ fontSize: 40 }}>{selectedAgent.emoji}</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 16, fontWeight: 700, color: '#e2e4ea' }}>{selectedAgent.name}</div>
                <div style={{ fontSize: 12, color: '#6b7280' }}>{selectedAgent.role}</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                  <AgentStatusBadge status={selectedAgent.status} />
                  {selectedAgent.lastNextAction && (
                    <span style={{ fontSize: 10, color: '#64748b' }}>→ {selectedAgent.lastNextAction}</span>
                  )}
                </div>
              </div>
              <button onClick={() => setSelectedAgent(null)} style={{ background: 'transparent', border: 'none', color: '#6b7280', cursor: 'pointer', fontSize: 20, padding: 4 }}>✕</button>
            </div>

            {/* Confidence bar */}
            <ConfidenceBar value={selectedAgent.lastConfidence} />

            {/* Tabs */}
            <div style={{ display: 'flex', gap: 0, borderBottom: '1px solid #1e2130', marginTop: 14, marginBottom: 0 }}>
              {[
                { key: 'thinking', label: '🧠 Thinking' },
                { key: 'output',   label: '📄 Output' },
              ].map(({ key, label }) => (
                <button key={key} onClick={() => setAgentTab(key)} style={{
                  padding: '7px 16px', fontSize: 11, fontWeight: agentTab === key ? 700 : 400,
                  color: agentTab === key ? '#a78bfa' : '#6b7280',
                  background: 'transparent',
                  border: 'none',
                  borderBottom: agentTab === key ? '2px solid #7c3aed' : '2px solid transparent',
                  cursor: 'pointer', fontFamily: 'inherit',
                  transition: 'all 0.15s'
                }}>{label}</button>
              ))}
            </div>

            {/* Tab content */}
            <div style={{ flex: 1, overflowY: 'auto', marginTop: 14 }}>

              {agentTab === 'thinking' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <ThoughtSection icon="📊" label="Analysis" text={selectedAgent.lastAnalysis} color="#60a5fa" />
                  <ThoughtSection icon="⚡" label="Challenges" text={selectedAgent.lastChallenges} color="#f59e0b" />
                  <ThoughtSection icon="✅" label="Decision" text={selectedAgent.lastDecision} color="#10b981" />
                  {!selectedAgent.lastAnalysis && !selectedAgent.lastChallenges && !selectedAgent.lastDecision && (
                    <div style={{ textAlign: 'center', color: '#374151', fontSize: 12, padding: 20 }}>
                      No thought process recorded yet.<br />
                      <span style={{ fontSize: 10, color: '#1f2937' }}>This agent hasn't run in the current job.</span>
                    </div>
                  )}
                </div>
              )}

              {agentTab === 'output' && (
                <div>
                  {selectedAgent.lastOutput ? (
                    <div style={{
                      background: '#0d0f14', border: '1px solid #1e2130', borderRadius: 8,
                      padding: '10px 12px', fontSize: 11, color: '#9ca3af',
                      whiteSpace: 'pre-wrap', fontFamily: "'JetBrains Mono',monospace",
                      lineHeight: 1.6, maxHeight: 360, overflowY: 'auto'
                    }}>
                      {selectedAgent.lastOutput.slice(0, 2000)}
                      {selectedAgent.lastOutput.length > 2000 && (
                        <div style={{ color: '#374151', marginTop: 8 }}>... ({selectedAgent.lastOutput.length - 2000} more chars)</div>
                      )}
                    </div>
                  ) : (
                    <div style={{ textAlign: 'center', color: '#374151', fontSize: 12, padding: 20 }}>
                      No output yet.
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Sub-components ────────────────────────────────────────────────────────────

function AgentStatusBadge({ status }) {
  const map = {
    done:     { color: '#10b981', label: 'Done' },
    working:  { color: '#f59e0b', label: 'Working' },
    thinking: { color: '#8b5cf6', label: 'Thinking' },
    meeting:  { color: '#3b82f6', label: 'Meeting' },
    blocked:  { color: '#ef4444', label: 'Blocked' },
    error:    { color: '#ef4444', label: 'Error' },
    idle:     { color: '#374151', label: 'Idle' },
  }
  const { color, label } = map[status] || map.idle

  return (
    <div style={{
      display: 'inline-flex', alignItems: 'center', gap: 4,
      padding: '2px 8px', borderRadius: 10,
      background: `${color}15`, border: `1px solid ${color}40`,
      fontSize: 10, fontWeight: 700, color
    }}>
      <div style={{ width: 5, height: 5, borderRadius: '50%', background: color }} />
      {label}
    </div>
  )
}

function ThoughtSection({ icon, label, text, color }) {
  if (!text) return null
  return (
    <div style={{ background: '#0d0f14', border: `1px solid ${color}25`, borderRadius: 8, padding: 12 }}>
      <div style={{ fontSize: 10, fontWeight: 700, color, marginBottom: 6, letterSpacing: 0.5 }}>
        {icon} {label.toUpperCase()}
      </div>
      <div style={{ fontSize: 12, color: '#94a3b8', lineHeight: 1.6, fontFamily: 'inherit' }}>
        {text}
      </div>
    </div>
  )
}
