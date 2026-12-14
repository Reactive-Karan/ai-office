/**
 * EmployeeDirectory.jsx — Side panel showing all agents for the active office
 *
 * Displays each agent's name, role, emoji, live status dot, XP bar.
 * Rendered as an HTML overlay (not canvas) so names are always crisp.
 */
import React, { useState } from 'react'
import { useOfficeStore } from '../store/officeStore'
import { useGameStore, getXpForLevel } from '../store/gameStore'

// ── Per-office roster definition ──────────────────────────────────────────────
const OFFICE_ROSTERS = {
  fullstack: [
    { name: 'Victor',  role: 'CEO',               emoji: '👔' },
    { name: 'Lisa',    role: 'Product Manager',   emoji: '📋' },
    { name: 'Alex',    role: 'Architect',         emoji: '🏗️' },
    { name: 'Priya',   role: 'Frontend Dev',      emoji: '🎨' },
    { name: 'Marcus',  role: 'Backend Dev',       emoji: '⚙️' },
    { name: 'Sam',     role: 'QA Engineer',       emoji: '🧪' },
    { name: 'Jordan',  role: 'DevOps',            emoji: '🚀' },
    { name: 'Felix',   role: 'Bug Fixer',         emoji: '🔧' },
  ],
  'solution-architect': [
    { name: 'Diana',  role: 'Problem Analyst',    emoji: '🔎' },
    { name: 'Morgan', role: 'Solution Architect', emoji: '🏛️' },
  ],
  'ai-tools': [
    { name: 'Nova',  role: 'Solutions Analyst',    emoji: '🔬' },
    { name: 'Echo',  role: 'Integration Designer', emoji: '🔌' },
    { name: 'Zara',  role: 'Solutions Builder',    emoji: '🧠' },
    { name: 'Rex',   role: 'QA & Evaluator',       emoji: '📊' },
    { name: 'Sage',  role: 'Documentation Lead',   emoji: '📝' },
  ],
  content: [
    { name: 'Max',   role: 'Creative Director',   emoji: '🎬' },
    { name: 'Ivy',   role: 'Content Researcher',  emoji: '🔍' },
    { name: 'Blake', role: 'Content Writer',      emoji: '✍️' },
    { name: 'Finn',  role: 'SEO Specialist',       emoji: '📈' },
    { name: 'Aria',  role: 'Social Media Writer',  emoji: '📱' },
    { name: 'Dana',  role: 'Editor',               emoji: '✅' },
  ],
}

const STATUS_CONFIG = {
  idle:     { color: '#6b7280', bg: '#6b728018', label: 'Idle',     pulse: false },
  thinking: { color: '#f59e0b', bg: '#f59e0b18', label: 'Thinking', pulse: true  },
  working:  { color: '#3b82f6', bg: '#3b82f618', label: 'Working',  pulse: true  },
  meeting:  { color: '#8b5cf6', bg: '#8b5cf618', label: 'Meeting',  pulse: true  },
  done:     { color: '#10b981', bg: '#10b98118', label: 'Done',     pulse: false },
  error:    { color: '#ef4444', bg: '#ef444418', label: 'Error',    pulse: false },
}

function AgentRow({ agentDef, onSelect, isSelected }) {
  const agents = useOfficeStore(s => s.agents)
  const agentLevels = useGameStore(s => s.agentLevels)

  const agentState = agents[agentDef.name] || {}
  const status = agentState.status || 'idle'
  const sc = STATUS_CONFIG[status] || STATUS_CONFIG.idle

  const lvl = agentLevels[agentDef.name]
  const level = lvl?.level ?? 1
  const xp = lvl?.xp ?? 0
  const xpMax = getXpForLevel(level)
  const xpPct = Math.min(100, Math.round((xp / xpMax) * 100))

  return (
    <div
      onClick={() => onSelect(agentDef.name)}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '7px 10px',
        borderRadius: 7,
        cursor: 'pointer',
        background: isSelected ? sc.bg : 'transparent',
        border: `1px solid ${isSelected ? sc.color + '44' : 'transparent'}`,
        transition: 'all 0.15s',
        position: 'relative',
      }}
      onMouseEnter={e => {
        if (!isSelected) e.currentTarget.style.background = '#ffffff08'
      }}
      onMouseLeave={e => {
        if (!isSelected) e.currentTarget.style.background = 'transparent'
      }}
    >
      {/* Pulse ring for active agents */}
      {sc.pulse && (
        <style>{`
          @keyframes dir-pulse {
            0%,100% { opacity: 1; transform: scale(1); }
            50% { opacity: 0.5; transform: scale(1.6); }
          }
        `}</style>
      )}

      {/* Avatar */}
      <div style={{
        width: 30, height: 30, borderRadius: '50%',
        background: `linear-gradient(135deg, ${sc.color}33, ${sc.color}11)`,
        border: `1.5px solid ${sc.color}55`,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 14, flexShrink: 0, position: 'relative',
      }}>
        {agentDef.emoji}
        {/* Live status dot */}
        <div style={{
          position: 'absolute', bottom: -1, right: -1,
          width: 8, height: 8, borderRadius: '50%',
          background: sc.color,
          border: '1.5px solid #13151c',
          animation: sc.pulse ? 'dir-pulse 1.6s ease-in-out infinite' : 'none',
        }} />
      </div>

      {/* Name + role + XP */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 5 }}>
          <span style={{
            fontSize: 12, fontWeight: 700, color: '#d1d5db',
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
          }}>
            {agentDef.name}
          </span>
          <span style={{
            fontSize: 9, color: sc.color, fontWeight: 600,
            background: sc.bg, padding: '1px 5px',
            borderRadius: 4, flexShrink: 0,
            textTransform: 'uppercase', letterSpacing: 0.3,
          }}>
            {sc.label}
          </span>
        </div>
        <div style={{ fontSize: 10, color: '#4b5563', marginBottom: 3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {agentDef.role}
        </div>
        {/* XP bar */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <div style={{
            flex: 1, height: 3, background: '#1e2130',
            borderRadius: 2, overflow: 'hidden',
          }}>
            <div style={{
              width: `${xpPct}%`, height: '100%',
              background: `linear-gradient(90deg, ${sc.color}cc, ${sc.color}66)`,
              borderRadius: 2, transition: 'width 0.5s ease',
            }} />
          </div>
          <span style={{ fontSize: 9, color: '#374151', flexShrink: 0 }}>
            Lv{level}
          </span>
        </div>
      </div>
    </div>
  )
}

export function EmployeeDirectory({ officeId, onAgentSelect, selectedAgentName, style = {} }) {
  const [collapsed, setCollapsed] = useState(false)
  const roster = OFFICE_ROSTERS[officeId] || []
  const agents = useOfficeStore(s => s.agents)

  const activeCount = roster.filter(a => {
    const st = agents[a.name]?.status
    return st && st !== 'idle' && st !== 'done'
  }).length

  const OFFICE_LABELS = {
    fullstack: '💻 Fullstack',
    'solution-architect': '🏛️ Architects',
    'ai-tools': '🤖 AI Solutions',
    content: '✍️ Content',
  }

  return (
    <div style={{
      width: collapsed ? 36 : 200,
      background: '#0e1019',
      borderLeft: '1px solid #1e2130',
      display: 'flex',
      flexDirection: 'column',
      flexShrink: 0,
      transition: 'width 0.2s ease',
      overflow: 'hidden',
      ...style,
    }}>
      {/* Header */}
      <div
        onClick={() => setCollapsed(c => !c)}
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: collapsed ? '10px 8px' : '8px 10px',
          borderBottom: '1px solid #1a1d2a',
          cursor: 'pointer', flexShrink: 0,
          userSelect: 'none',
        }}
      >
        {!collapsed && (
          <>
            <span style={{ fontSize: 10, fontWeight: 700, color: '#6b7280', letterSpacing: 0.8, textTransform: 'uppercase' }}>
              {OFFICE_LABELS[officeId] || 'Team'}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              {activeCount > 0 && (
                <span style={{
                  fontSize: 9, color: '#10b981', background: '#10b98118',
                  padding: '1px 5px', borderRadius: 4, fontWeight: 700,
                }}>
                  {activeCount} active
                </span>
              )}
              <span style={{ fontSize: 10, color: '#374151' }}>◀</span>
            </div>
          </>
        )}
        {collapsed && (
          <span style={{ fontSize: 11, color: '#374151', writingMode: 'vertical-rl' }}>▶</span>
        )}
      </div>

      {/* Agent list */}
      {!collapsed && (
        <div style={{
          flex: 1, overflowY: 'auto', padding: '4px 4px',
          scrollbarWidth: 'thin', scrollbarColor: '#1e2130 transparent',
        }}>
          {roster.map(agentDef => (
            <AgentRow
              key={agentDef.name}
              agentDef={agentDef}
              onSelect={onAgentSelect}
              isSelected={selectedAgentName === agentDef.name}
            />
          ))}
        </div>
      )}

      {/* Footer — total headcount */}
      {!collapsed && (
        <div style={{
          padding: '6px 10px',
          borderTop: '1px solid #1a1d2a',
          fontSize: 10, color: '#374151',
          flexShrink: 0,
        }}>
          {roster.length} employees
        </div>
      )}
    </div>
  )
}
