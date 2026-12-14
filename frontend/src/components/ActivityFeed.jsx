import React, { useState, useRef, useEffect } from 'react'
import { useOfficeStore } from '../store/officeStore'

const LEVEL = {
  success:    { color: '#10b981', bg: '#10b98110', icon: '✓' },
  error:      { color: '#ef4444', bg: '#ef444410', icon: '✕' },
  info:       { color: '#6b7280', bg: 'transparent', icon: '·' },
  thinking:   { color: '#f59e0b', bg: '#f59e0b0a', icon: '💭' },
  output:     { color: '#3b82f6', bg: '#3b82f610', icon: '◈' },
  meeting:    { color: '#8b5cf6', bg: '#8b5cf610', icon: '↔' },
  system:     { color: '#4b5563', bg: 'transparent', icon: '⬡' },
  validation: { color: '#f97316', bg: '#f9731610', icon: '🔧' },
}

function FeedItem({ item }) {
  const [open, setOpen] = useState(false)
  const s = LEVEL[item.level] || LEVEL.info

  return (
    <div style={{
      padding: '7px 14px',
      borderBottom: '1px solid #1e2130',
      background: open ? '#1c1e28' : s.bg,
      animation: 'fadeUp 0.2s ease',
    }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        <span style={{ color: s.color, fontSize: 12, flexShrink: 0, marginTop: 1, width: 14, textAlign: 'center' }}>{s.icon}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 12, color: item.level === 'info' ? '#6b7280' : s.color, lineHeight: 1.5, wordBreak: 'break-word' }}>
            {item.message}
          </div>
          {item.agent && (
            <div style={{ fontSize: 10, color: '#4b5563', marginTop: 2 }}>{item.emoji} {item.agent}</div>
          )}
          <div style={{ fontSize: 10, color: '#374151', marginTop: 1 }}>
            {new Date(item.id).toLocaleTimeString('en-US', { hour12: false })}
          </div>
          {item.output && (
            <>
              <button onClick={() => setOpen(o => !o)} style={{
                marginTop: 4, background: '#1c1e28', border: '1px solid #2e3140',
                color: '#6b7280', borderRadius: 4, padding: '2px 8px',
                fontSize: 10, cursor: 'pointer', fontFamily: 'inherit',
              }}>
                {open ? '▲ hide' : '▼ show output'}
              </button>
              {open && (
                <div style={{
                  marginTop: 5, background: '#0d0f17', border: '1px solid #1e2130',
                  borderRadius: 6, padding: '8px 10px', fontSize: 11,
                  color: '#9ca3af', maxHeight: 200, overflowY: 'auto',
                  whiteSpace: 'pre-wrap', fontFamily: "'JetBrains Mono','Fira Code',monospace",
                  lineHeight: 1.5,
                }}>
                  {item.output.slice(0, 1200)}{item.output.length > 1200 && <span style={{ color: '#374151' }}> …</span>}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'thinking', label: 'Thinking' },
  { key: 'output', label: 'Output' },
  { key: 'meeting', label: 'Handoff' },
  { key: 'validation', label: 'Fix' },
  { key: 'error', label: 'Errors' },
]

export function ActivityFeed() {
  const { feed } = useOfficeStore()
  const [filter, setFilter] = useState('all')
  const topRef = useRef(null)
  const scrollRef = useRef(null)

  const filtered = filter === 'all' ? feed : feed.filter(i => i.level === filter || i.type === filter)

  // Feed is newest-first — scroll to TOP when new items arrive
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0
    }
  }, [filtered.length])

  return (
    <div style={{ width: 272, background: '#0f1117', borderLeft: '1px solid #1e2130', display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
      {/* Header */}
      <div style={{ padding: '10px 14px 0', borderBottom: '1px solid #1e2130', background: '#13151c', flexShrink: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: '#4b5563', letterSpacing: 0.5 }}>ACTIVITY</span>
          <span style={{ fontSize: 11, color: '#374151' }}>{feed.length}</span>
        </div>
        <div style={{ display: 'flex', gap: 3, marginBottom: 8, flexWrap: 'wrap' }}>
          {FILTERS.map(f => (
            <button key={f.key} onClick={() => setFilter(f.key)} style={{
              background: filter === f.key ? '#1e2130' : 'transparent',
              border: `1px solid ${filter === f.key ? '#3e4155' : 'transparent'}`,
              color: filter === f.key ? '#d1d5db' : '#4b5563',
              borderRadius: 6, padding: '2px 8px',
              cursor: 'pointer', fontSize: 10,
              fontFamily: 'inherit', transition: 'all 0.1s',
            }}>
              {f.label}
            </button>
          ))}
        </div>
      </div>
      {/* Feed — newest items are at the top of the array, so we scroll to top */}
      <div ref={scrollRef} style={{ flex: 1, overflowY: 'auto' }}>
        <div ref={topRef} />
        {filtered.length === 0 && (
          <div style={{ padding: 20, textAlign: 'center', color: '#374151', fontSize: 12, lineHeight: 1.6 }}>
            No activity yet.<br />
            <span style={{ fontSize: 10, color: '#1f2937' }}>Submit a task to begin.</span>
          </div>
        )}
        {filtered.map(item => <FeedItem key={item.id} item={item} />)}
      </div>
    </div>
  )
}
