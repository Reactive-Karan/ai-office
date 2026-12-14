/**
 * SandboxTerminal — Streaming log viewer for the sandbox process.
 *
 * Renders stdout/stderr lines with colour coding.
 * Auto-scrolls to the bottom as new lines arrive.
 * Shows a dimmed "process stopped" message when idle.
 */

import { useEffect, useRef } from 'react'
import { useSandboxStore } from '../../store/sandboxStore'

// ── Colour coding ─────────────────────────────────────────────────────────────

const TYPE_STYLE = {
  stdout: { color: '#d1fae5' },   // green-ish
  stderr: { color: '#fca5a5' },   // red-ish
  system: { color: '#93c5fd' },   // blue
}

/**
 * Simple ANSI-stripping (remove escape codes the terminal might emit).
 * We set FORCE_COLOR=0 but some libs still emit codes.
 */
function stripAnsi(text) {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001B\[[0-9;]*m/g, '')
}

/** Highlight error keywords for quick scanning. */
function highlightText(text, type) {
  if (type !== 'stderr') return text
  return text
    .replace(/\b(Error|TypeError|ReferenceError|SyntaxError)\b/g, '<span style="color:#f87171;font-weight:700">$1</span>')
    .replace(/\b(Warning|Deprecated)\b/gi, '<span style="color:#fbbf24">$1</span>')
    .replace(/\b(at\s+[\w.<>]+)\s+\(/g, '<span style="color:#94a3b8">$1</span>(')
}

// ── LogLine ───────────────────────────────────────────────────────────────────

function LogLine({ entry }) {
  const style = TYPE_STYLE[entry.type] || TYPE_STYLE.system
  const clean = stripAnsi(entry.text)
  const html  = highlightText(clean, entry.type)

  return (
    <div
      style={{
        padding:     '1px 0',
        ...style,
        fontFamily:  "'JetBrains Mono', 'Fira Code', 'Consolas', monospace",
        fontSize:    12,
        lineHeight:  1.6,
        whiteSpace:  'pre-wrap',
        wordBreak:   'break-word',
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}

// ── Main ─────────────────────────────────────────────────────────────────────

export function SandboxTerminal() {
  const { logs, processStatus, clearLogs } = useSandboxStore()
  const bottomRef = useRef(null)

  // Auto-scroll when new lines arrive
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [logs.length])

  return (
    <div style={{
      display:        'flex',
      flexDirection:  'column',
      height:         '100%',
      background:     '#0a0c12',
      overflow:       'hidden',
    }}>
      {/* ── Toolbar ── */}
      <div style={{
        display:        'flex',
        alignItems:     'center',
        padding:        '4px 10px',
        background:     '#0d0f14',
        borderBottom:   '1px solid #1e2130',
        gap:            8,
        flexShrink:     0,
      }}>
        <div style={{
          width:        7,
          height:       7,
          borderRadius: '50%',
          background:   processStatus === 'running' ? '#10b981'
                      : processStatus === 'error'   ? '#ef4444'
                      :                               '#374151',
          boxShadow:    processStatus === 'running' ? '0 0 6px #10b981' : 'none',
        }} />
        <span style={{ fontSize: 11, color: '#6b7280', fontFamily: 'monospace', flex: 1 }}>
          {processStatus === 'running'  ? 'Process running'
          : processStatus === 'error'   ? 'Process exited with error'
          : processStatus === 'starting' ? 'Starting...'
          :                               'Process stopped'}
        </span>
        {logs.length > 0 && (
          <button
            onClick={clearLogs}
            style={{
              background: 'transparent',
              border:     '1px solid #2e3140',
              color:      '#4b5563',
              padding:    '2px 8px',
              borderRadius: 4,
              cursor:     'pointer',
              fontSize:   10,
              fontFamily: 'inherit',
            }}
            title="Clear logs"
          >
            Clear
          </button>
        )}
      </div>

      {/* ── Log output ── */}
      <div style={{
        flex:       1,
        overflowY:  'auto',
        padding:    '8px 12px',
      }}>
        {logs.length === 0 ? (
          <div style={{
            color:      '#2e3140',
            fontSize:   12,
            fontFamily: 'monospace',
            marginTop:  20,
            textAlign:  'center',
          }}>
            {processStatus === 'stopped'
              ? '— No process running. Click ▶ Run to start the server. —'
              : '— Waiting for output… —'}
          </div>
        ) : (
          logs.map((entry, i) => (
            <LogLine key={i} entry={entry} />
          ))
        )}
        <div ref={bottomRef} />
      </div>
    </div>
  )
}
