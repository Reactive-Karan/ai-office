/**
 * OfficeMap.jsx — Canvas-based pixel-art virtual office
 *
 * Renders a Gather.town-style top-down office using HTML5 Canvas.
 * Agents walk between rooms using BFS pathfinding, animate with
 * procedural pixel-art sprites, and respond to backend status events.
 */
import React, { useRef, useEffect, useState } from 'react'
import { useOfficeStore } from '../store/officeStore'
import { useGameStore, getXpForLevel } from '../store/gameStore'
import { TILE, COLS, ROWS, ZONE, AGENT_NAMES } from '../engine/constants.js'
import { DESK_POSITIONS, randomTileInZone } from '../engine/tilemap.js'
import { renderBackground } from '../engine/renderer.js'
import { Character } from '../engine/character.js'
import { GameLoop } from '../engine/gameloop.js'
import { EmployeeDirectory } from './EmployeeDirectory.jsx'

// ── Per-office agent names ───────────────────────────────────────
const OFFICE_AGENTS = {
  fullstack:            ['Victor','Lisa','Alex','Priya','Marcus','Sam','Jordan','Felix'],
  'solution-architect': ['Diana','Morgan'],
  'ai-tools':           ['Nova','Echo','Zara','Rex','Sage'],
  content:              ['Max','Ivy','Blake','Finn','Aria','Dana'],
}

const OFFICE_CONFIGS = {
  fullstack:            { label: '💻 Fullstack Dev',   accent: '#3b82f6' },
  'solution-architect': { label: '🏛️  Solution Arch',  accent: '#7c3aed' },
  'ai-tools':           { label: '🤖 AI Solutions',    accent: '#8b5cf6' },
  content:              { label: '✍️  Content Factory', accent: '#f59e0b' },
}

const TABS = [
  { id: 'fullstack',            label: '💻 Fullstack Dev' },
  { id: 'solution-architect',   label: '🏛️  Architects'   },
  { id: 'ai-tools',             label: '🤖 AI Solutions'  },
  { id: 'content',              label: '✍️  Content'       },
]

// ── Helper: build Character instances for a given office ─────────
function buildCharacters(officeId, agents) {
  const names = OFFICE_AGENTS[officeId] || []
  return names.map((name, idx) => {
    const agent = agents[name]
    if (!agent) return null
    const ch = new Character(
      // Find palette index by name in the global AGENT_NAMES list
      getGlobalIndex(name),
      name,
      agent.emoji
    )
    ch.deskIndex = idx
    // Place at desk initially
    if (idx < DESK_POSITIONS.length) {
      const desk = DESK_POSITIONS[idx]
      ch.placeAt(desk.x, desk.y + 1)
    } else {
      const tile = randomTileInZone(ZONE.HALLWAY)
      if (tile) ch.placeAt(tile.x, tile.y)
    }
    // Set initial status
    ch.setAgentStatus(agent.status || 'idle', agent.emoji)
    // Make idle agents start at recreational spots
    if (agent.status === 'idle') {
      ch.state = 'idle'
      ch.wanderTimer = Math.random() * 60 // stagger initial wander
    }
    return ch
  }).filter(Boolean)
}

function getGlobalIndex(name) {
  const idx = AGENT_NAMES.indexOf(name)
  return idx >= 0 ? idx : 0
}

// ── Main Component ───────────────────────────────────────────────
export function OfficeMap({ onAgentClick, activeTab, onTabChange }) {
  const canvasRef = useRef(null)
  const gameLoopRef = useRef(null)
  const charsRef = useRef([])
  const prevStatusRef = useRef({})

  const { agents, activeOffice, activeHandoff } = useOfficeStore()
  const [selectedAgent, setSelectedAgent] = useState(null)
  const [selectedDirAgent, setSelectedDirAgent] = useState(null)

  const officeConfig = OFFICE_CONFIGS[activeTab] || OFFICE_CONFIGS.fullstack
  const isLive = activeOffice === activeTab

  // ── Initialize game loop ───────────────────────────────────────
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    // Pre-render background tiles
    renderBackground()

    // Build character instances
    const chars = buildCharacters(activeTab, agents)
    charsRef.current = chars

    // Create and start game loop
    const loop = new GameLoop(canvas)
    loop.setCharacters(chars)
    loop.onCharacterClick = (ch) => {
      setSelectedAgent(ch)
      if (onAgentClick) {
        const agentData = agents[ch.name]
        if (agentData) onAgentClick(agentData)
      }
    }
    loop.start()
    gameLoopRef.current = loop

    // Capture initial statuses
    const statusMap = {}
    chars.forEach(ch => { statusMap[ch.name] = agents[ch.name]?.status || 'idle' })
    prevStatusRef.current = statusMap

    return () => {
      loop.stop()
      gameLoopRef.current = null
    }
  }, [activeTab]) // Re-init when office tab changes

  // ── Sync agent statuses from store → characters ────────────────
  useEffect(() => {
    const chars = charsRef.current
    if (!chars.length) return

    chars.forEach(ch => {
      const agent = agents[ch.name]
      if (!agent) return
      const prevStatus = prevStatusRef.current[ch.name]
      if (agent.status !== prevStatus) {
        ch.setAgentStatus(agent.status, agent.emoji)
        prevStatusRef.current[ch.name] = agent.status
      }
    })
  }, [agents])

  // ── Sync handoff → move agents to meeting room ────────────────
  useEffect(() => {
    if (!activeHandoff) return
    const chars = charsRef.current
    const fromChar = chars.find(c => c.name === activeHandoff.from)
    const toChar = chars.find(c => c.name === activeHandoff.to)
    if (fromChar) {
      fromChar.setAgentStatus('meeting', fromChar.emoji)
    }
    if (toChar) {
      toChar.setAgentStatus('meeting', toChar.emoji)
    }
  }, [activeHandoff])

  // ── Canvas scaling for crisp pixels ────────────────────────────
  const canvasW = COLS * TILE
  const canvasH = ROWS * TILE

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', background: '#2a3a1a', position: 'relative' }}>
      {/* ── Office Tabs ── */}
      <div style={{
        display: 'flex', background: '#1c1e26', borderBottom: '1px solid #2a2d3a',
        paddingLeft: 4, gap: 2, flexShrink: 0, overflowX: 'auto',
      }}>
        {TABS.map(tab => {
          const sel = activeTab === tab.id
          const accent = OFFICE_CONFIGS[tab.id]?.accent || '#3b82f6'
          return (
            <button key={tab.id} onClick={() => onTabChange(tab.id)} style={{
              background: sel ? '#13151c' : 'transparent',
              border: 'none',
              borderBottom: sel ? `2px solid ${accent}` : '2px solid transparent',
              color: sel ? '#e2e4ea' : '#5e6475',
              padding: '10px 16px', cursor: 'pointer', fontSize: 12,
              fontWeight: sel ? 600 : 400, fontFamily: 'Inter,system-ui,sans-serif',
              transition: 'all 0.15s', position: 'relative', marginBottom: -1, flexShrink: 0,
              whiteSpace: 'nowrap',
            }}>
              {tab.label}
              {activeOffice === tab.id && (
                <span style={{
                  marginLeft: 6, fontSize: 7, fontWeight: 700, color: '#10b981',
                  background: '#10b98120', border: '1px solid #10b981',
                  padding: '1px 6px', borderRadius: 10, letterSpacing: 0.5,
                  verticalAlign: 'middle',
                }}>● LIVE</span>
              )}
            </button>
          )
        })}

        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', paddingRight: 16, gap: 8, flexShrink: 0 }}>
          {isLive && (
            <span style={{ fontSize: 11, color: officeConfig.accent, fontWeight: 600 }}>
              🟢 {officeConfig.label} — agents active
            </span>
          )}
          {!isLive && (
            <span style={{ fontSize: 11, color: '#374151' }}>{officeConfig.label}</span>
          )}
        </div>
      </div>

      {/* ── Main area: canvas + directory side panel ── */}
      <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>

        {/* ── Canvas viewport ── */}
        <div style={{
          flex: 1, overflow: 'auto',
          background: '#2a3a1a',
          cursor: 'default',
          position: 'relative',
        }}>
          <canvas
            ref={canvasRef}
            width={canvasW}
            height={canvasH}
            style={{
              imageRendering: 'pixelated',
              display: 'block',
              maxWidth: '100%',
            }}
          />

        </div>

        {/* ── Employee Directory side panel ── */}
        <EmployeeDirectory
          officeId={activeTab}
          selectedAgentName={selectedDirAgent}
          onAgentSelect={(name) => {
            setSelectedDirAgent(name)
            const ch = charsRef.current.find(c => c.name === name)
            if (ch) setSelectedAgent(ch)
            const agentData = agents[name]
            if (agentData && onAgentClick) onAgentClick(agentData)
          }}
        />
      </div>

      {/* ── Agent info panel (shows on click) ── */}
      {selectedAgent && (
        <AgentInfoPanel
          character={selectedAgent}
          agent={agents[selectedAgent.name]}
          onClose={() => { setSelectedAgent(null); setSelectedDirAgent(null) }}
        />
      )}
    </div>
  )
}

// ── Floating info panel for clicked agent ────────────────────────
function AgentInfoPanel({ character, agent, onClose }) {
  const agentLevels = useGameStore(s => s.agentLevels)
  const lvl = agentLevels[character.name]
  const level = lvl?.level ?? 1
  const xp = lvl?.xp ?? 0
  const xpMax = getXpForLevel(level)
  const xpPct = Math.min(100, Math.round((xp / xpMax) * 100))

  if (!agent) return null

  const statusColors = {
    idle: '#9ca3af', thinking: '#f59e0b', working: '#3b82f6',
    meeting: '#8b5cf6', done: '#10b981', error: '#ef4444',
  }
  const color = statusColors[agent.status] || '#9ca3af'

  return (
    <div style={{
      position: 'absolute', bottom: 16, left: 16,
      background: '#13151cee', border: '1px solid #2e3140',
      borderRadius: 10, padding: '14px 18px', minWidth: 220,
      backdropFilter: 'blur(8px)', zIndex: 50,
      animation: 'fadeUp 0.2s ease',
    }}>
      <style>{`@keyframes fadeUp { from { opacity:0; transform:translateY(6px); } to { opacity:1; transform:translateY(0); } }`}</style>

      <button onClick={onClose} style={{
        position: 'absolute', top: 8, right: 10,
        background: 'none', border: 'none', color: '#6b7280',
        cursor: 'pointer', fontSize: 14, fontFamily: 'inherit',
      }}>×</button>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
        <span style={{ fontSize: 24 }}>{agent.emoji}</span>
        <div>
          <div style={{ fontSize: 14, fontWeight: 700, color: '#e8e8f0' }}>{agent.name}</div>
          <div style={{ fontSize: 11, color: '#6b7280' }}>{agent.role}</div>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <div style={{
          width: 8, height: 8, borderRadius: '50%',
          background: color, boxShadow: `0 0 6px ${color}`,
        }} />
        <span style={{ fontSize: 12, color, fontWeight: 600, textTransform: 'capitalize' }}>
          {agent.status}
        </span>
      </div>

      <div style={{ marginBottom: 6 }}>
        <div style={{ fontSize: 10, color: '#4b5563', marginBottom: 3 }}>
          Level {level} · {xp}/{xpMax} XP
        </div>
        <div style={{
          width: '100%', height: 4, background: '#1e2130',
          borderRadius: 2, overflow: 'hidden',
        }}>
          <div style={{
            width: `${xpPct}%`, height: '100%',
            background: `linear-gradient(90deg, ${color}, ${color}aa)`,
            borderRadius: 2, transition: 'width 0.6s ease',
          }} />
        </div>
      </div>

      <div style={{ fontSize: 10, color: '#374151' }}>
        Position: ({character.tileX}, {character.tileY}) · {character.state}
      </div>
    </div>
  )
}
