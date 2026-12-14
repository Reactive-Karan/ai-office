/**
 * SandboxPanel — Browser-based IDE for AI-generated projects.
 *
 * Layout (full-screen overlay):
 *
 *   ┌──────────────────────────────────────────────────────────────────────────┐
 *   │  🧪 Sandbox · project-name  │  [▶ Run]  [■ Stop]  [🔄 Auto-fix]  [↓]  ✕ │
 *   ├────────────┬─────────────────────────────────┬────────────────────────── ┤
 *   │ File Tree  │      Monaco Editor              │  [Preview] [Terminal]     │
 *   │  (180px)   │      (flex: 1)                  │  (380px, resizable)       │
 *   │            │                                 │                           │
 *   │ src/       │  src/App.jsx                    │  iframe or terminal       │
 *   │ ├─App.jsx  │  ...                            │                           │
 *   │ server.js  │                                 │                           │
 *   │ package.   │                                 │                           │
 *   ├────────────┴─────────────────────────────────┴───────────────────────────┤
 *   │  LOG STRIP  [stderr] SyntaxError...   [🤖 Auto-fixing #1…]               │
 *   └──────────────────────────────────────────────────────────────────────────┘
 *
 * Features:
 *   - Monaco editor with full syntax highlighting
 *   - Auto-saving files to backend on Ctrl+S / ⌘+S
 *   - Browser-side React/HTML preview (no build step)
 *   - Streaming terminal for Node.js process output
 *   - Auto-fix badge: shows when ErrorFixEngine is patching code
 *   - ▶ Run: starts Node.js server, streams logs
 *   - Download: proxies to /api/download/:jobId
 */

import { useState, useEffect, useCallback, useRef } from 'react'
import Editor from '@monaco-editor/react'
import { useSandboxStore } from '../store/sandboxStore'
import { SandboxFileTree }  from './sandbox/SandboxFileTree'
import { SandboxPreview }   from './sandbox/SandboxPreview'
import { SandboxTerminal }  from './sandbox/SandboxTerminal'

const BACKEND = import.meta.env.VITE_BACKEND_URL || 'http://localhost:3001'

// ── Language detection ────────────────────────────────────────────────────────

function getLanguage(filePath) {
  if (!filePath) return 'plaintext'
  const ext = filePath.split('.').pop()?.toLowerCase()
  const MAP = {
    js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
    ts: 'typescript', tsx: 'typescript',
    json: 'json', jsonc: 'json',
    css: 'css', scss: 'scss', sass: 'scss', less: 'less',
    html: 'html', htm: 'html',
    md: 'markdown', mdx: 'markdown',
    yaml: 'yaml', yml: 'yaml',
    sh: 'shell', bash: 'shell',
    sql: 'sql', prisma: 'prisma',
    graphql: 'graphql', gql: 'graphql',
    dockerfile: 'dockerfile',
    env: 'plaintext',
  }
  if (filePath.toLowerCase().includes('dockerfile')) return 'dockerfile'
  return MAP[ext] || 'plaintext'
}

// ── Toolbar button ────────────────────────────────────────────────────────────

function TBtn({ label, onClick, active, danger, disabled, title, style: extra = {} }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      style={{
        background:   active  ? '#3b82f6'
                    : danger  ? '#7f1d1d'
                    : '#1c1e26',
        border:       `1px solid ${active ? '#3b82f6' : danger ? '#ef4444' : '#2e3140'}`,
        color:        active  ? '#fff'
                    : danger  ? '#fca5a5'
                    : disabled ? '#374151'
                    : '#9ca3af',
        borderRadius:  6,
        padding:       '4px 12px',
        cursor:        disabled ? 'not-allowed' : 'pointer',
        fontSize:      12,
        fontWeight:    active ? 600 : 400,
        fontFamily:    'inherit',
        opacity:       disabled ? 0.5 : 1,
        whiteSpace:    'nowrap',
        ...extra,
      }}
    >
      {label}
    </button>
  )
}

// ── Fix status badge ──────────────────────────────────────────────────────────

function FixBadge({ fixStatus, attempts, explanation }) {
  if (!fixStatus) return null

  const CFG = {
    fixing:    { bg: '#78350f', border: '#f59e0b', color: '#fde68a', icon: '🤖', text: `Auto-fixing… (attempt ${attempts}/3)` },
    fixed:     { bg: '#064e3b', border: '#10b981', color: '#6ee7b7', icon: '✅', text: explanation || 'Fix applied!' },
    failed:    { bg: '#7f1d1d', border: '#ef4444', color: '#fca5a5', icon: '❌', text: 'Auto-fix failed — check code manually' },
    exhausted: { bg: '#1c1917', border: '#78716c', color: '#a8a29e', icon: '⛔', text: 'Max fix attempts reached' },
  }
  const c = CFG[fixStatus]
  if (!c) return null

  return (
    <div style={{
      display:      'flex',
      alignItems:   'center',
      gap:           6,
      padding:       '3px 12px',
      background:    c.bg,
      border:        `1px solid ${c.border}`,
      borderRadius:  6,
      fontSize:      11,
      color:         c.color,
      fontWeight:    600,
      animation:     fixStatus === 'fixing' ? 'pulse 1.4s infinite' : 'none',
    }}>
      <span>{c.icon}</span>
      <span>{c.text}</span>
    </div>
  )
}

// ── Main SandboxPanel ─────────────────────────────────────────────────────────

export function SandboxPanel() {
  const {
    isOpen, closeSandbox,
    jobId, projectName,
    files, selectedFile, openFiles, modifiedFiles,
    selectFile, closeTab, updateFileContent, markFileSaved,
    processStatus, processPort,
    setProcessStatus,
    previewTab, setPreviewTab,
    autoFix, setAutoFix,
    fixStatus, fixAttempts, lastFixExplanation,
    loadingFiles, setLoadingFiles, setFiles,
    refreshPreview, lastError,
  } = useSandboxStore()

  const editorRef = useRef(null)
  const [saveStatus, setSaveStatus] = useState(null)  // 'saving' | 'saved' | null

  // ── Load files from backend on open ────────────────────────────────────────
  useEffect(() => {
    if (!isOpen || !jobId) return

    setLoadingFiles(true)
    fetch(`${BACKEND}/api/sandbox/files/${jobId}`)
      .then(r => r.json())
      .then(({ files: f }) => {
        if (f) setFiles(f)
      })
      .catch(err => {
        console.error('[SandboxPanel] Failed to load files:', err)
        setLoadingFiles(false)
      })
  }, [isOpen, jobId])

  // ── Open the first file in a tab when files load ────────────────────────────
  useEffect(() => {
    if (selectedFile && !openFiles.includes(selectedFile)) {
      selectFile(selectedFile)
    }
  }, [selectedFile])

  // ── Save current file to backend ───────────────────────────────────────────
  const saveCurrentFile = useCallback(async () => {
    if (!selectedFile || !modifiedFiles.has(selectedFile)) return

    const content = files[selectedFile]
    setSaveStatus('saving')
    try {
      await fetch(`${BACKEND}/api/sandbox/files/${jobId}`, {
        method:  'PUT',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ path: selectedFile, content }),
      })
      markFileSaved(selectedFile)
      // Also refresh the preview if it's a front-end file
      if (['.jsx', '.tsx', '.html', '.css'].some(e => selectedFile.endsWith(e))) {
        refreshPreview()
      }
      setSaveStatus('saved')
      setTimeout(() => setSaveStatus(null), 1500)
    } catch (err) {
      console.error('[SandboxPanel] Save failed:', err)
      setSaveStatus(null)
    }
  }, [selectedFile, modifiedFiles, files, jobId])

  // Ctrl+S / ⌘+S to save
  useEffect(() => {
    const handler = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault()
        saveCurrentFile()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [saveCurrentFile])

  // ── Process control ────────────────────────────────────────────────────────
  const handleRun = async () => {
    setProcessStatus('starting')
    setPreviewTab('terminal')
    try {
      const r = await fetch(`${BACKEND}/api/sandbox/run/${jobId}`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ command: 'node', args: ['src/server.js'] }),
      })
      const d = await r.json()
      if (d.ok) setProcessStatus('running', d.port)
    } catch {
      setProcessStatus('error')
    }
  }

  const handleStop = async () => {
    await fetch(`${BACKEND}/api/sandbox/stop/${jobId}`, { method: 'POST' })
    setProcessStatus('stopped')
  }

  // ── Manual trigger for auto-fix ────────────────────────────────────────────
  const handleManualFix = async () => {
    if (!lastError) return
    await fetch(`${BACKEND}/api/sandbox/fix/${jobId}`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ error: lastError }),
    })
  }

  if (!isOpen) return null

  const selectedContent = selectedFile ? (files[selectedFile] ?? '') : ''
  const isRunning       = processStatus === 'running'
  const isStarting      = processStatus === 'starting'

  return (
    <div style={{
      position:   'fixed',
      inset:      0,
      background: '#0d0f14',
      zIndex:     500,
      display:    'flex',
      flexDirection: 'column',
      fontFamily: 'Inter, system-ui, sans-serif',
    }}>
      {/* ── Keyframe for pulse animation ── */}
      <style>{`
        @keyframes pulse {
          0%   { opacity: 1; }
          50%  { opacity: 0.5; }
          100% { opacity: 1; }
        }
      `}</style>

      {/* ══════════════════════════════════════════════════════════════════
          TOOLBAR
      ══════════════════════════════════════════════════════════════════ */}
      <div style={{
        display:      'flex',
        alignItems:   'center',
        gap:           8,
        padding:       '0 14px',
        height:        46,
        background:    '#13151c',
        borderBottom:  '1px solid #1e2130',
        flexShrink:    0,
      }}>
        {/* Title */}
        <span style={{ fontSize: 15 }}>🧪</span>
        <span style={{ fontSize: 13, fontWeight: 700, color: '#e2e4ea' }}>Sandbox</span>
        <span style={{ fontSize: 11, color: '#374151' }}>·</span>
        <span style={{ fontSize: 12, color: '#6b7280', maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {projectName}
        </span>

        <div style={{ flex: 1 }} />

        {/* Fix badge */}
        <FixBadge
          fixStatus={fixStatus}
          attempts={fixAttempts}
          explanation={lastFixExplanation}
        />

        {/* Process controls */}
        <TBtn
          label={isStarting ? '⏳ Starting…' : '▶ Run Server'}
          onClick={handleRun}
          disabled={isRunning || isStarting}
          active={isRunning}
          title="Start Node.js server in project directory"
        />
        <TBtn
          label="■ Stop"
          onClick={handleStop}
          disabled={!isRunning && !isStarting}
          danger={isRunning}
          title="Stop the running process"
        />

        {/* Auto-fix toggle */}
        <button
          onClick={() => setAutoFix(!autoFix)}
          title={autoFix ? 'Auto-fix is ON — click to disable' : 'Auto-fix is OFF — click to enable'}
          style={{
            display:      'flex',
            alignItems:   'center',
            gap:           5,
            background:    autoFix ? '#064e3b' : '#1c1e26',
            border:        `1px solid ${autoFix ? '#10b981' : '#2e3140'}`,
            color:         autoFix ? '#6ee7b7' : '#6b7280',
            borderRadius:   6,
            padding:        '4px 10px',
            cursor:         'pointer',
            fontSize:       11,
            fontWeight:     autoFix ? 700 : 400,
            fontFamily:     'inherit',
            whiteSpace:     'nowrap',
          }}
        >
          🤖 Auto-fix {autoFix ? 'ON' : 'OFF'}
        </button>

        {/* Download */}
        <a
          href={`${BACKEND}/api/download/${jobId}`}
          download
          title="Download project as ZIP"
          style={{
            display:      'flex',
            alignItems:   'center',
            padding:       '4px 12px',
            background:    '#1c1e26',
            border:        '1px solid #2e3140',
            color:         '#9ca3af',
            borderRadius:   6,
            fontSize:       12,
            textDecoration: 'none',
          }}
        >
          ↓ ZIP
        </a>

        {/* Save indicator */}
        {saveStatus && (
          <span style={{ fontSize: 11, color: saveStatus === 'saved' ? '#10b981' : '#f59e0b' }}>
            {saveStatus === 'saving' ? '💾 Saving…' : '✅ Saved'}
          </span>
        )}

        {/* Close */}
        <button
          onClick={closeSandbox}
          style={{
            background: 'transparent',
            border:     'none',
            color:      '#6b7280',
            cursor:     'pointer',
            fontSize:   20,
            padding:    4,
            lineHeight: 1,
          }}
          title="Close sandbox"
        >
          ✕
        </button>
      </div>

      {/* ══════════════════════════════════════════════════════════════════
          MAIN 3-COLUMN BODY
      ══════════════════════════════════════════════════════════════════ */}
      <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>

        {/* ── LEFT: File Tree ── */}
        <div style={{
          width:        180,
          flexShrink:   0,
          background:   '#0d0f14',
          borderRight:  '1px solid #1e2130',
          display:      'flex',
          flexDirection: 'column',
          overflow:     'hidden',
        }}>
          <div style={{
            padding:      '8px 10px',
            fontSize:     10,
            fontWeight:   700,
            color:        '#374151',
            letterSpacing: 0.5,
            borderBottom: '1px solid #1e2130',
            flexShrink:    0,
          }}>
            FILES
            <span style={{ float: 'right', color: '#2e3140' }}>
              {Object.keys(files).length}
            </span>
          </div>
          <SandboxFileTree />
        </div>

        {/* ── CENTER: Monaco Editor ── */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minWidth: 0 }}>

          {/* Tab bar */}
          <div style={{
            display:      'flex',
            background:   '#13151c',
            borderBottom: '1px solid #1e2130',
            overflowX:    'auto',
            flexShrink:    0,
            minHeight:     34,
          }}>
            {openFiles.map(path => {
              const name     = path.split('/').pop()
              const isActive = path === selectedFile
              const isMod    = modifiedFiles.has(path)

              return (
                <div
                  key={path}
                  onClick={() => selectFile(path)}
                  style={{
                    display:        'flex',
                    alignItems:     'center',
                    gap:             4,
                    padding:         '0 12px',
                    minWidth:        0,
                    maxWidth:        160,
                    cursor:          'pointer',
                    background:      isActive ? '#0d0f14' : 'transparent',
                    borderRight:     '1px solid #1e2130',
                    borderBottom:    isActive ? '2px solid #3b82f6' : '2px solid transparent',
                    color:           isActive ? '#e2e4ea' : '#6b7280',
                    fontSize:        12,
                    flexShrink:      0,
                    whiteSpace:      'nowrap',
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', flex: 1 }}>
                    {isMod && <span style={{ color: '#f59e0b', marginRight: 3 }}>●</span>}
                    {name}
                  </span>
                  <button
                    onClick={e => { e.stopPropagation(); closeTab(path) }}
                    style={{
                      background:  'transparent',
                      border:      'none',
                      color:       '#4b5563',
                      cursor:      'pointer',
                      fontSize:    13,
                      lineHeight:  1,
                      padding:     '0 0 0 4px',
                      flexShrink:  0,
                    }}
                  >×</button>
                </div>
              )
            })}

            {openFiles.length === 0 && !loadingFiles && (
              <div style={{ padding: '8px 14px', fontSize: 11, color: '#374151' }}>
                Click a file on the left to open it
              </div>
            )}

            {/* Save shortcut hint */}
            {selectedFile && modifiedFiles.has(selectedFile) && (
              <div style={{
                marginLeft: 'auto',
                display: 'flex',
                alignItems: 'center',
                paddingRight: 10,
                fontSize: 10,
                color: '#374151',
                flexShrink: 0,
              }}>
                ⌘S to save
              </div>
            )}
          </div>

          {/* Editor */}
          <div style={{ flex: 1, overflow: 'hidden' }}>
            {loadingFiles ? (
              <div style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                height: '100%', color: '#4b5563', fontSize: 13, flexDirection: 'column', gap: 12,
              }}>
                <div style={{ fontSize: 32, animation: 'pulse 1.4s infinite' }}>⏳</div>
                Loading project files…
              </div>
            ) : selectedFile ? (
              <Editor
                key={selectedFile}
                height="100%"
                language={getLanguage(selectedFile)}
                value={selectedContent}
                theme="vs-dark"
                onMount={(editor) => { editorRef.current = editor }}
                onChange={(val) => {
                  if (val !== undefined) updateFileContent(selectedFile, val)
                }}
                options={{
                  fontSize:              13,
                  fontFamily:            "'JetBrains Mono', 'Fira Code', 'Consolas', monospace",
                  minimap:               { enabled: false },
                  scrollBeyondLastLine:  false,
                  wordWrap:              'on',
                  lineNumbers:           'on',
                  renderWhitespace:      'selection',
                  automaticLayout:       true,
                  tabSize:               2,
                  padding:               { top: 12 },
                  smoothScrolling:       true,
                  cursorSmoothCaretAnimation: 'on',
                }}
              />
            ) : (
              <div style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                height: '100%', color: '#2e3140', fontSize: 13, flexDirection: 'column', gap: 8,
              }}>
                <span style={{ fontSize: 32 }}>📝</span>
                Select a file from the tree
              </div>
            )}
          </div>
        </div>

        {/* ── RIGHT: Preview + Terminal ── */}
        <div style={{
          width:        400,
          flexShrink:   0,
          display:      'flex',
          flexDirection: 'column',
          borderLeft:   '1px solid #1e2130',
          overflow:     'hidden',
        }}>
          {/* Tab switcher */}
          <div style={{
            display:      'flex',
            background:   '#13151c',
            borderBottom: '1px solid #1e2130',
            flexShrink:    0,
          }}>
            {[
              { id: 'preview',  label: '🌐 Preview'  },
              { id: 'terminal', label: '⚡ Terminal'  },
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setPreviewTab(tab.id)}
                style={{
                  padding:     '8px 16px',
                  background:  'transparent',
                  border:      'none',
                  borderBottom: previewTab === tab.id
                    ? '2px solid #3b82f6'
                    : '2px solid transparent',
                  color:   previewTab === tab.id ? '#93c5fd' : '#6b7280',
                  cursor:  'pointer',
                  fontSize: 12,
                  fontWeight: previewTab === tab.id ? 700 : 400,
                  fontFamily: 'inherit',
                  whiteSpace: 'nowrap',
                }}
              >
                {tab.label}
                {tab.id === 'terminal' && processStatus === 'running' && (
                  <span style={{
                    marginLeft: 6, width: 6, height: 6, borderRadius: '50%',
                    background: '#10b981', display: 'inline-block',
                    boxShadow: '0 0 4px #10b981',
                    verticalAlign: 'middle',
                  }} />
                )}
              </button>
            ))}

            {/* Port badge */}
            {isRunning && processPort && (
              <div style={{
                marginLeft:  'auto',
                display:     'flex',
                alignItems:  'center',
                paddingRight: 10,
                fontSize:    10,
                color:       '#10b981',
                fontFamily:  'monospace',
              }}>
                :{processPort}
              </div>
            )}
          </div>

          {/* Tab content */}
          <div style={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            {previewTab === 'preview' ? <SandboxPreview /> : <SandboxTerminal />}
          </div>
        </div>
      </div>

      {/* ══════════════════════════════════════════════════════════════════
          BOTTOM LOG STRIP (last 3 lines, always visible)
      ══════════════════════════════════════════════════════════════════ */}
      <BottomLogStrip />
    </div>
  )
}

// ── Bottom log strip ──────────────────────────────────────────────────────────

function BottomLogStrip() {
  const { logs, processStatus, fixStatus, fixAttempts, lastFixExplanation, lastError, autoFix, jobId } = useSandboxStore()
  const lastLines = logs.slice(-2)

  const hasContent = lastLines.length > 0 || fixStatus

  if (!hasContent && processStatus === 'stopped') return null

  const statusColor = processStatus === 'running'  ? '#10b981'
                    : processStatus === 'error'     ? '#ef4444'
                    : processStatus === 'starting'  ? '#f59e0b'
                    :                                 '#374151'

  return (
    <div style={{
      display:      'flex',
      alignItems:   'center',
      gap:           10,
      padding:       '3px 12px',
      background:    '#0a0c12',
      borderTop:     '1px solid #1e2130',
      minHeight:     28,
      flexShrink:    0,
    }}>
      {/* Status dot */}
      <div style={{
        width:        6,
        height:       6,
        borderRadius: '50%',
        background:    statusColor,
        flexShrink:    0,
        boxShadow:     processStatus === 'running' ? `0 0 4px ${statusColor}` : 'none',
      }} />

      {/* Last log line */}
      <div style={{ flex: 1, overflow: 'hidden' }}>
        {lastLines.map((l, i) => (
          <div key={i} style={{
            fontSize:   11,
            color:      l.type === 'stderr' ? '#fca5a5' : '#6b7280',
            fontFamily: 'monospace',
            overflow:   'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}>
            {l.text.trim().slice(0, 120)}
          </div>
        ))}
        {lastLines.length === 0 && processStatus === 'running' && (
          <span style={{ fontSize: 11, color: '#374151', fontFamily: 'monospace' }}>Process running…</span>
        )}
      </div>

      {/* Auto-fix retry button when last error and no current fix */}
      {lastError && !fixStatus && autoFix && (
        <button
          onClick={async () => {
            await fetch(`${import.meta.env.VITE_BACKEND_URL || 'http://localhost:3001'}/api/sandbox/fix/${jobId}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ error: lastError }),
            })
          }}
          style={{
            background: '#78350f',
            border: '1px solid #f59e0b',
            color: '#fde68a',
            padding: '2px 8px',
            borderRadius: 4,
            cursor: 'pointer',
            fontSize: 10,
            fontFamily: 'inherit',
            flexShrink: 0,
          }}
        >
          🤖 Re-fix
        </button>
      )}
    </div>
  )
}
