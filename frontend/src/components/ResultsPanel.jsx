import React, { useState } from 'react'
import { useOfficeStore } from '../store/officeStore'

const FULLSTACK_TABS = [
  { key: 'ceoBreif',     label: '👔 BRIEF' },
  { key: 'pmTasks',      label: '📋 TASKS' },
  { key: 'architecture', label: '🏗️ ARCH' },
  { key: 'frontendCode', label: '🎨 FRONT' },
  { key: 'backendCode',  label: '⚙️ BACK' },
  { key: 'qaReport',     label: '🧪 QA' },
  { key: 'deployConfig', label: '🚀 DEPLOY' },
  { key: '__infra__',    label: '📊 INFRA' },
]

const AITOOLS_TABS = [
  { key: 'analysis',       label: '🔬 ANALYSIS' },
  { key: 'design',         label: '🔌 DESIGN' },
  { key: 'implementation', label: '🧠 BUILD' },
  { key: 'evaluation',     label: '📊 EVAL' },
  { key: 'documentation',  label: '📝 DOCS' },
]

const CONTENT_TABS = [
  { key: 'brief',         label: '🎬 BRIEF' },
  { key: 'research',      label: '🔍 RESEARCH' },
  { key: 'draft',         label: '✍️ DRAFT' },
  { key: 'seoOutput',     label: '📈 SEO' },
  { key: 'socialContent', label: '📱 SOCIAL' },
  { key: 'finalContent',  label: '✅ FINAL' },
]

function getTabsForOffice(office) {
  if (office === 'fullstack') return FULLSTACK_TABS
  if (office === 'content') return CONTENT_TABS
  return AITOOLS_TABS
}

const OFFICE_COLOR = { fullstack: '#00ffcc', 'ai-tools': '#ff00ff', content: '#ff8800' }

const TIER_STYLE = {
  basic:      { color: '#10b981', bg: '#10b98115', border: '#10b98140', label: '🟢 Basic' },
  production: { color: '#3b82f6', bg: '#3b82f615', border: '#3b82f640', label: '🔵 Production' },
  scale:      { color: '#ef4444', bg: '#ef444415', border: '#ef444440', label: '🔴 Scale' },
}

function InfraView({ infraManifest }) {
  if (!infraManifest) return (
    <div style={{ fontFamily: "'VT323',monospace", fontSize: 16, color: '#2a0055', padding: 20, letterSpacing: 1 }}>
      NO INFRA MANIFEST — job may still be running or not a fullstack project.
    </div>
  )

  const { services, envVars, resources, deploymentNotes, tier } = infraManifest

  return (
    <div style={{ fontFamily: "'Share Tech Mono',monospace", fontSize: 11, color: '#c0c0e0', lineHeight: 1.7, letterSpacing: 0.3 }}>

      {/* Services */}
      <div style={{ marginBottom: 20 }}>
        <div style={{ fontSize: 10, fontWeight: 700, color: '#3b82f6', letterSpacing: 2, marginBottom: 10 }}>SERVICES REQUIRED</div>
        {services?.length > 0 ? (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ color: '#4b5563', fontSize: 10 }}>
                <th style={{ textAlign: 'left', padding: '4px 8px', borderBottom: '1px solid #1a0033' }}>Service</th>
                <th style={{ textAlign: 'left', padding: '4px 8px', borderBottom: '1px solid #1a0033' }}>Category</th>
                <th style={{ textAlign: 'left', padding: '4px 8px', borderBottom: '1px solid #1a0033' }}>Port</th>
                <th style={{ textAlign: 'left', padding: '4px 8px', borderBottom: '1px solid #1a0033' }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {services.map((s, i) => (
                <tr key={i} style={{ borderBottom: '1px solid #0d0020' }}>
                  <td style={{ padding: '5px 8px' }}>{s.emoji} {s.name}</td>
                  <td style={{ padding: '5px 8px', color: '#6b7280' }}>{s.category}</td>
                  <td style={{ padding: '5px 8px', color: '#f59e0b' }}>{s.port || '—'}</td>
                  <td style={{ padding: '5px 8px', color: s.required ? '#10b981' : '#6b7280' }}>{s.required ? '✅ Required' : '⚡ Optional'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <div style={{ color: '#2a0055' }}>No services detected</div>}
      </div>

      {/* Resource estimate */}
      {resources && (
        <div style={{ marginBottom: 20, background: '#0d0020', border: '1px solid #1a0033', padding: '12px 16px', borderRadius: 4 }}>
          <div style={{ fontSize: 10, fontWeight: 700, color: '#f59e0b', letterSpacing: 2, marginBottom: 8 }}>RESOURCE ESTIMATE</div>
          <div>API: <span style={{ color: '#e2e8f0' }}>{resources.api}</span></div>
          <div>Total: <span style={{ color: '#e2e8f0' }}>{resources.total}</span></div>
          <div>Hosting: <span style={{ color: '#10b981' }}>{resources.recommendation}</span></div>
        </div>
      )}

      {/* Environment variables */}
      {envVars?.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <div style={{ fontSize: 10, fontWeight: 700, color: '#3b82f6', letterSpacing: 2, marginBottom: 10 }}>
            ENVIRONMENT VARIABLES ({envVars.length})
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ color: '#4b5563', fontSize: 10 }}>
                <th style={{ textAlign: 'left', padding: '4px 8px', borderBottom: '1px solid #1a0033' }}>Variable</th>
                <th style={{ textAlign: 'left', padding: '4px 8px', borderBottom: '1px solid #1a0033' }}>Req</th>
                <th style={{ textAlign: 'left', padding: '4px 8px', borderBottom: '1px solid #1a0033' }}>Description</th>
                <th style={{ textAlign: 'left', padding: '4px 8px', borderBottom: '1px solid #1a0033' }}>Example</th>
              </tr>
            </thead>
            <tbody>
              {envVars.map((e, i) => (
                <tr key={i} style={{ borderBottom: '1px solid #0d0020' }}>
                  <td style={{ padding: '4px 8px', color: '#f59e0b', fontSize: 10 }}>{e.key}</td>
                  <td style={{ padding: '4px 8px' }}>{e.required ? '✅' : '⚪'}</td>
                  <td style={{ padding: '4px 8px', color: '#94a3b8', fontSize: 10 }}>{e.description}</td>
                  <td style={{ padding: '4px 8px', color: '#6b7280', fontSize: 9 }}>{e.example}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Deployment notes */}
      {deploymentNotes?.length > 0 && (
        <div>
          <div style={{ fontSize: 10, fontWeight: 700, color: '#f59e0b', letterSpacing: 2, marginBottom: 10 }}>DEPLOYMENT CHECKLIST</div>
          {deploymentNotes.map((note, i) => (
            <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 6, padding: '6px 10px', background: '#0d0020', borderLeft: '2px solid #3b82f640', borderRadius: 2 }}>
              <span style={{ color: '#3b82f6', flexShrink: 0 }}>›</span>
              <span style={{ color: '#94a3b8', fontSize: 11 }}>{note}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function ResultsPanel({ onClose, onContinue, onOpenEditor }) {
  const { currentJob } = useOfficeStore()
  const [activeTab, setActiveTab] = useState(0)

  if (!currentJob?.result) return null
  const { result } = currentJob
  const tabs = getTabsForOffice(result.office)
  const currentTabKey = tabs[activeTab]?.key
  const content = result.outputs?.[currentTabKey] || ''
  const projectInfo = result.projectInfo
  const accentColor = OFFICE_COLOR[result.office] || '#cc88ff'
  const tier = result.tier
  const tierStyle = TIER_STYLE[tier] || null

  const openFolder = async () => { try { await fetch(`/api/open-folder/${result.jobId}`, { method: 'POST' }) } catch (e) { console.error(e) } }
  const downloadZip = () => { window.open(`/api/download/${result.jobId}`, '_blank') }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(4,0,10,0.88)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, backdropFilter: 'blur(6px)' }}>
      <div style={{ background: '#07000f', border: `2px solid ${accentColor}`, outline: `1px solid ${accentColor}30`, outlineOffset: 4, width: '90vw', height: '88vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: `0 0 80px ${accentColor}40`, animation: 'pixelFadeIn 0.2s ease' }}>

        {/* Header */}
        <div style={{ padding: '12px 16px', borderBottom: `2px solid ${accentColor}50`, display: 'flex', alignItems: 'center', gap: 12, background: '#04000a', flexShrink: 0 }}>
          <span style={{ fontSize: 18 }}>✅</span>
          <div style={{ flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <div style={{ fontFamily: "'Press Start 2P',monospace", fontSize: 8, color: accentColor, textShadow: `0 0 8px ${accentColor}`, letterSpacing: 2 }}>PROJECT COMPLETE</div>
              {tierStyle && (
                <span style={{
                  fontSize: 9, fontFamily: "'Share Tech Mono',monospace",
                  padding: '2px 8px', borderRadius: 3,
                  background: tierStyle.bg, border: `1px solid ${tierStyle.border}`,
                  color: tierStyle.color, letterSpacing: 1
                }}>{tierStyle.label}</span>
              )}
            </div>
            <div style={{ fontFamily: "'Share Tech Mono',monospace", fontSize: 10, color: '#5522aa', letterSpacing: 1 }}>{currentJob.task}</div>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            {projectInfo && (
              <>
                <button onClick={openFolder} style={{ background: '#0a0018', border: '1px solid #00ff88', color: '#00ff88', padding: '5px 12px', cursor: 'pointer', fontFamily: "'Share Tech Mono',monospace", fontSize: 10, letterSpacing: 1, textShadow: '0 0 6px #00ff88' }}>📂 FOLDER</button>
                <button onClick={downloadZip} style={{ background: '#0a0018', border: `1px solid ${accentColor}`, color: accentColor, padding: '5px 12px', cursor: 'pointer', fontFamily: "'Share Tech Mono',monospace", fontSize: 10, letterSpacing: 1 }}>⬇ ZIP</button>
                <button onClick={() => onOpenEditor?.()} style={{ background: '#0a0018', border: '1px solid #3b82f6', color: '#3b82f6', padding: '5px 12px', cursor: 'pointer', fontFamily: "'Share Tech Mono',monospace", fontSize: 10, letterSpacing: 1, textShadow: '0 0 6px #3b82f6' }}>💻 CODE</button>
                <button onClick={() => onContinue?.(result.jobId)} style={{ background: '#2a0066', border: '2px solid #ff00ff', color: '#ff00ff', padding: '5px 12px', cursor: 'pointer', fontFamily: "'Press Start 2P',monospace", fontSize: 7, letterSpacing: 1, textShadow: '0 0 8px #ff00ff', boxShadow: '0 0 12px #ff00ff50' }}>+ CONTINUE</button>
              </>
            )}
            <button onClick={onClose} style={{ background: 'transparent', border: '1px solid #2a0055', color: '#4a2277', padding: '5px 12px', cursor: 'pointer', fontFamily: "'Share Tech Mono',monospace", fontSize: 10, letterSpacing: 1 }}>✕</button>
          </div>
        </div>

        {/* Path bar */}
        {projectInfo && (
          <div style={{ padding: '6px 16px', borderBottom: '1px solid #1a0033', background: '#00ff8808', display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
            <span style={{ color: '#00ff88', fontSize: 11 }}>📁</span>
            <span style={{ fontFamily: "'Share Tech Mono',monospace", fontSize: 10, color: '#00ff88', letterSpacing: 1 }}>~/Desktop/AI Office/projects/{projectInfo.projectName}</span>
            <span style={{ fontFamily: "'VT323',monospace", fontSize: 12, color: '#2a0055' }}>[{projectInfo.codeFiles?.length || 0} files]</span>
            {result.validationResult && (
              <span style={{ marginLeft: 'auto', fontFamily: "'Press Start 2P',monospace", fontSize: 6, color: result.validationResult.success ? '#00ff88' : '#ff2244', background: result.validationResult.success ? '#00ff8820' : '#ff224420', border: `1px solid ${result.validationResult.success ? '#00ff88' : '#ff2244'}`, padding: '2px 8px', letterSpacing: 1 }}>
                {result.validationResult.success ? '✓ VALIDATED' : '⚠ ERRORS'}
              </span>
            )}
          </div>
        )}

        {/* Content */}
        <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
          {/* Sidebar */}
          <div style={{ width: 160, flexShrink: 0, background: '#04000a', borderRight: '2px solid #1a0033', display: 'flex', flexDirection: 'column', overflow: 'auto' }}>
            <div style={{ padding: '8px 12px', fontFamily: "'Press Start 2P',monospace", fontSize: 6, color: '#2a0055', letterSpacing: 2, borderBottom: '1px solid #1a0033' }}>OUTPUTS</div>
            {tabs.map((tab, i) => (
              <button key={tab.key} onClick={() => setActiveTab(i)} style={{ background: activeTab === i ? '#0f0024' : 'transparent', border: 'none', borderLeft: activeTab === i ? `3px solid ${accentColor}` : '3px solid transparent', color: activeTab === i ? accentColor : '#3a1155', padding: '8px 12px', textAlign: 'left', cursor: 'pointer', fontFamily: "'Share Tech Mono',monospace", fontSize: 10, letterSpacing: 1, width: '100%', textShadow: activeTab === i ? `0 0 6px ${accentColor}` : 'none' }}>
                {tab.label}
              </button>
            ))}
            {projectInfo?.codeFiles?.length > 0 && (
              <>
                <div style={{ padding: '8px 12px 4px', fontFamily: "'Press Start 2P',monospace", fontSize: 6, color: '#2a0055', letterSpacing: 2, marginTop: 8, borderTop: '1px solid #1a0033' }}>FILES</div>
                {projectInfo.codeFiles.map(f => (
                  <div key={f} style={{ padding: '3px 12px', fontFamily: "'Share Tech Mono',monospace", fontSize: 9, color: '#2a0055', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>› {f}</div>
                ))}
              </>
            )}
          </div>

          {/* Viewer */}
          <div style={{ flex: 1, overflow: 'auto', padding: '16px 20px', background: '#05000e' }}>
            {currentTabKey === '__infra__' ? (
              <InfraView infraManifest={result.infraManifest} />
            ) : content ? (
              <pre style={{ fontFamily: "'Share Tech Mono',monospace", fontSize: 12, lineHeight: 1.7, color: '#c0c0e0', whiteSpace: 'pre-wrap', margin: 0, letterSpacing: 0.3 }}>{content}</pre>
            ) : (
              <div style={{ fontFamily: "'VT323',monospace", fontSize: 16, color: '#2a0055', padding: 20, letterSpacing: 1 }}>NO OUTPUT FOR THIS SECTION YET.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
