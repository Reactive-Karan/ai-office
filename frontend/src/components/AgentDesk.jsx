import React from 'react'
import { useGameStore, getXpForLevel } from '../store/gameStore'

const STATUS = {
  idle:     { color: '#9ca3af', label: 'Idle',       screenColor: '#1e2030' },
  thinking: { color: '#f59e0b', label: 'Thinking…',  screenColor: '#1c2a10' },
  working:  { color: '#3b82f6', label: 'Working',    screenColor: '#0d1f35' },
  meeting:  { color: '#8b5cf6', label: 'In Meeting', screenColor: '#1e1035' },
  done:     { color: '#10b981', label: 'Done ✓',     screenColor: '#0d2618' },
  error:    { color: '#ef4444', label: 'Error',      screenColor: '#2a0d0d' },
}

const LEVEL_COLORS = ['#6b7280','#3b82f6','#8b5cf6','#f59e0b','#ef4444','#10b981','#ec4899','#06b6d4','#84cc16','#f97316']

export function AgentDesk({ agent, accentColor = '#3b82f6', onClick, deskRef }) {
  const s = STATUS[agent.status] || STATUS.idle
  const isActive = ['thinking','working','meeting'].includes(agent.status)

  const agentLevels = useGameStore(s => s.agentLevels)
  const lvlData = agentLevels[agent.name]
  const level = lvlData?.level ?? 1
  const xp    = lvlData?.xp    ?? 0
  const xpMax = getXpForLevel(level)   // use the XP curve from gameStore, not a missing field
  const xpPct = Math.min(100, Math.round((xp / xpMax) * 100))
  const lvlColor = LEVEL_COLORS[Math.min(level - 1, LEVEL_COLORS.length - 1)]

  return (
    <div
      ref={deskRef}
      onClick={() => onClick?.(agent)}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        position: 'relative',
        paddingTop: isActive ? 32 : 8,
        paddingBottom: 4,
        paddingLeft: 6,
        paddingRight: 6,
        cursor: 'pointer',
        transition: 'padding-top 0.25s ease',
        userSelect: 'none',
      }}
    >
      {/* Level badge (top-left) */}
      <div style={{
        position: 'absolute',
        top: isActive ? 28 : 4,
        left: 2,
        background: lvlColor,
        color: 'white',
        fontSize: 8,
        fontWeight: 800,
        padding: '1px 5px',
        borderRadius: 8,
        letterSpacing: 0.2,
        zIndex: 25,
        boxShadow: `0 1px 6px ${lvlColor}60`,
        transition: 'all 0.25s',
      }}>
        Lv{level}
      </div>

      {/* Speech bubble */}
      {isActive && (
        <div style={{
          position: 'absolute',
          top: 0,
          left: '50%',
          transform: 'translateX(-50%)',
          background: 'white',
          border: `2px solid ${s.color}`,
          borderRadius: 12,
          padding: '4px 10px',
          fontSize: 11,
          fontWeight: 600,
          color: '#1a1a2e',
          whiteSpace: 'nowrap',
          boxShadow: `0 3px 12px ${s.color}40`,
          zIndex: 20,
          animation: 'fadeUp 0.3s ease',
        }}>
          {/* Typing dots */}
          {agent.status === 'thinking' ? (
            <span style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
              <span>thinking</span>
              {[0,1,2].map(i => (
                <span key={i} style={{
                  width: 4, height: 4, borderRadius: '50%',
                  background: s.color, display: 'inline-block',
                  animation: `dotBounce 1.2s ease-in-out infinite`,
                  animationDelay: `${i * 0.2}s`,
                }} />
              ))}
            </span>
          ) : s.label}
          {/* Bubble tail */}
          <div style={{
            position: 'absolute', top: '100%', left: '50%',
            transform: 'translateX(-50%)',
            borderLeft: '5px solid transparent',
            borderRight: '5px solid transparent',
            borderTop: `6px solid ${s.color}`,
          }} />
        </div>
      )}

      {/* ── DESK (top-down view) ── */}
      <div style={{
        width: 72,
        height: 36,
        background: 'linear-gradient(175deg, #d4aa78 0%, #b8864a 100%)',
        borderRadius: '5px 5px 2px 2px',
        border: '1.5px solid #8a5c28',
        boxShadow: `0 4px 0 #7a4c18, 0 5px 10px rgba(0,0,0,0.3)${isActive ? `, 0 0 0 3px ${s.color}40` : ''}`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 5,
        transition: 'box-shadow 0.3s',
        position: 'relative',
        zIndex: 2,
      }}>
        {/* Monitor */}
        <div style={{
          width: 24, height: 17,
          background: isActive ? s.screenColor : '#141622',
          border: `1.5px solid ${isActive ? s.color : '#333'}`,
          borderRadius: 2,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          boxShadow: isActive ? `0 0 8px ${s.color}80` : 'none',
          overflow: 'hidden',
          position: 'relative',
          transition: 'all 0.3s',
        }}>
          {isActive && (
            <>
              {/* Screen content lines */}
              {[0,1,2].map(i => (
                <div key={i} style={{
                  position: 'absolute',
                  left: 2, right: 2,
                  height: 1.5,
                  top: 3 + i * 4,
                  background: s.color,
                  opacity: 0.6 - i * 0.15,
                  borderRadius: 1,
                  animation: `pulse ${1.5 + i * 0.3}s ease-in-out infinite`,
                  animationDelay: `${i * 0.2}s`,
                }} />
              ))}
              {/* Scan line */}
              <div style={{
                position: 'absolute', left: 0, right: 0, height: 3,
                background: `linear-gradient(transparent, ${s.color}60, transparent)`,
                animation: 'scanLine 2s linear infinite',
              }} />
            </>
          )}
        </div>
        {/* Keyboard */}
        <div style={{
          width: 18, height: 10,
          background: 'linear-gradient(180deg, #e8e0d0 0%, #d4c8b0 100%)',
          border: '1px solid #b0a080',
          borderRadius: 2,
          display: 'grid',
          gridTemplateColumns: 'repeat(5,1fr)',
          gridTemplateRows: 'repeat(2,1fr)',
          gap: 1,
          padding: 2,
        }}>
          {[...Array(10)].map((_, i) => (
            <div key={i} style={{
              background: isActive ? '#c8c0a8' : '#d4cc8c',
              borderRadius: 0.5,
              border: '0.5px solid #a89878',
              animation: isActive && i < 5 ? `blink ${0.8 + i * 0.1}s steps(1) infinite` : 'none',
              opacity: isActive && i < 5 ? undefined : 0.8,
            }} />
          ))}
        </div>
      </div>

      {/* ── PERSON (seated, top-down) ── */}
      <div style={{
        width: 46, height: 46,
        borderRadius: '50%',
        background: isActive ? `${s.color}18` : 'rgba(0,0,0,0.05)',
        border: `2.5px solid ${isActive ? s.color : 'transparent'}`,
        boxShadow: isActive ? `0 0 16px ${s.color}50` : 'none',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 26,
        transition: 'all 0.3s',
        animation: agent.status === 'thinking' ? 'bob 1.8s ease-in-out infinite' : 'none',
        marginTop: -2,
        zIndex: 1,
        position: 'relative',
      }}>
        {agent.emoji}
        {/* Status dot */}
        <div style={{
          position: 'absolute', bottom: 3, right: 3,
          width: 8, height: 8, borderRadius: '50%',
          background: s.color,
          border: '2px solid white',
          boxShadow: `0 0 6px ${s.color}`,
        }} />
      </div>

      {/* ── NAME TAG ── */}
      <div style={{
        background: 'white',
        border: `1.5px solid ${isActive ? s.color : '#e0ddd8'}`,
        borderRadius: 6,
        padding: '3px 10px 5px',
        marginTop: 3,
        textAlign: 'center',
        boxShadow: isActive ? `0 2px 8px ${s.color}30` : '0 1px 4px rgba(0,0,0,0.12)',
        minWidth: 68,
        transition: 'all 0.3s',
      }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: '#1a1a2e', letterSpacing: 0.2 }}>{agent.name}</div>
        <div style={{ fontSize: 9, color: '#888', marginTop: 1 }}>{agent.role}</div>
        {/* XP bar */}
        <div style={{
          height: 3,
          background: '#e8e4e0',
          borderRadius: 2,
          marginTop: 4,
          overflow: 'hidden',
        }}>
          <div style={{
            height: '100%',
            width: `${xpPct}%`,
            background: lvlColor,
            borderRadius: 2,
            transition: 'width 0.6s ease',
          }} />
        </div>
        <div style={{ fontSize: 8, color: '#aaa', marginTop: 1 }}>{xp}/{xpMax} XP</div>
      </div>
    </div>
  )
}
