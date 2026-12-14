/**
 * IterationPanel — Visualizes the Autonomous Engine's loop progress.
 *
 * Shows:
 *   - Current mode indicator (Think / Build / Critic)
 *   - Per-iteration score bars with verdict labels
 *   - Parallel execution indicator (which agents ran together)
 *   - Gap list from the last critic review
 *   - Final score + stability indicator
 *
 * Mounts as a side panel that slides in when the engine is active.
 */

import { useOfficeStore } from '../store/officeStore'

// ── Helpers ───────────────────────────────────────────────────────────────────

const MODE_CONFIG = {
  think: { label: 'Think',  icon: '🧠', color: '#a78bfa', pulse: false },
  build: { label: 'Build',  icon: '⚡', color: '#60a5fa', pulse: true  },
  critic: { label: 'Critic', icon: '🎭', color: '#f59e0b', pulse: true  },
}

const SCORE_COLOR = (score) => {
  if (score >= 8)  return '#22c55e'
  if (score >= 6)  return '#f59e0b'
  if (score >= 4)  return '#f97316'
  return '#ef4444'
}

const SCORE_LABEL = (score) => {
  if (score >= 8)  return 'STABLE'
  if (score >= 6)  return 'NEEDS WORK'
  if (score >= 4)  return 'GAPS'
  return 'CRITICAL'
}

// ── Sub-components ────────────────────────────────────────────────────────────

function ModeIndicator({ mode }) {
  if (!mode) return null
  const cfg = MODE_CONFIG[mode] || { label: mode, icon: '●', color: '#6b7280', pulse: false }

  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 8,
      padding: '8px 12px',
      borderRadius: 8,
      background: `${cfg.color}18`,
      border: `1px solid ${cfg.color}40`,
      marginBottom: 12,
    }}>
      <span style={{ fontSize: 18 }}>{cfg.icon}</span>
      <span style={{ color: cfg.color, fontWeight: 700, fontSize: 13, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
        {cfg.label} Mode
      </span>
      {cfg.pulse && (
        <span style={{
          marginLeft: 'auto',
          width: 8, height: 8,
          borderRadius: '50%',
          background: cfg.color,
          boxShadow: `0 0 0 0 ${cfg.color}`,
          animation: 'pulse 1.4s infinite',
        }} />
      )}
    </div>
  )
}

function ScoreBar({ score, iteration, verdict, agentsRan = [], parallelGroups = [], isCurrent }) {
  const color  = SCORE_COLOR(score)
  const label  = SCORE_LABEL(score)
  const pct    = Math.round((score / 10) * 100)
  const hasParallel = parallelGroups?.length > 0

  return (
    <div style={{
      marginBottom: 10,
      padding: '10px 12px',
      borderRadius: 8,
      background: isCurrent ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.02)',
      border: isCurrent ? `1px solid ${color}50` : '1px solid rgba(255,255,255,0.06)',
      transition: 'all 0.3s',
    }}>
      {/* Header row */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{
            fontSize: 11, fontWeight: 700, color: '#9ca3af',
            background: 'rgba(255,255,255,0.08)', borderRadius: 4,
            padding: '1px 6px'
          }}>
            ITER {iteration}
          </span>
          {hasParallel && (
            <span style={{
              fontSize: 11, color: '#60a5fa',
              background: 'rgba(96,165,250,0.12)', borderRadius: 4,
              padding: '1px 6px'
            }}>⚡ parallel</span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 12, fontWeight: 700, color }}>{score}/10</span>
          <span style={{
            fontSize: 10, fontWeight: 600, color,
            background: `${color}18`, borderRadius: 4,
            padding: '1px 5px', letterSpacing: '0.05em'
          }}>{label}</span>
        </div>
      </div>

      {/* Score bar */}
      <div style={{
        height: 5, borderRadius: 4,
        background: 'rgba(255,255,255,0.08)',
        marginBottom: 6, overflow: 'hidden'
      }}>
        <div style={{
          height: '100%', width: `${pct}%`,
          background: `linear-gradient(90deg, ${color}, ${color}cc)`,
          borderRadius: 4,
          transition: 'width 0.6s ease-out',
          boxShadow: `0 0 6px ${color}60`,
        }} />
      </div>

      {/* Verdict */}
      {verdict && (
        <p style={{ margin: 0, fontSize: 11, color: '#6b7280', fontStyle: 'italic' }}>
          {verdict.slice(0, 90)}{verdict.length > 90 ? '...' : ''}
        </p>
      )}

      {/* Agents ran */}
      {agentsRan?.length > 0 && (
        <div style={{ marginTop: 6, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {agentsRan.map(a => (
            <span key={a} style={{
              fontSize: 10, color: '#9ca3af',
              background: 'rgba(255,255,255,0.06)',
              borderRadius: 4, padding: '1px 5px',
            }}>{a}</span>
          ))}
        </div>
      )}
    </div>
  )
}

function GapList({ gaps }) {
  if (!gaps || gaps.length === 0) return null

  const topGaps = gaps.slice(0, 5)

  const SEVERITY_COLOR = { high: '#ef4444', medium: '#f59e0b', low: '#6b7280' }

  return (
    <div>
      <p style={{ margin: '0 0 8px', fontSize: 11, fontWeight: 700, color: '#6b7280', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
        Gaps to fix
      </p>
      {topGaps.map((gap, i) => (
        <div key={i} style={{
          display: 'flex', gap: 8, alignItems: 'flex-start',
          padding: '6px 8px', marginBottom: 4,
          borderRadius: 6,
          background: 'rgba(239,68,68,0.06)',
          border: '1px solid rgba(239,68,68,0.15)',
        }}>
          <span style={{
            marginTop: 1,
            width: 6, height: 6, flexShrink: 0,
            borderRadius: '50%',
            background: SEVERITY_COLOR[gap.severity] || '#6b7280',
          }} />
          <span style={{ fontSize: 11, color: '#d1d5db', lineHeight: 1.5 }}>
            {gap.description || gap.area || 'Unknown gap'}
          </span>
        </div>
      ))}
      {gaps.length > 5 && (
        <p style={{ margin: '4px 0 0', fontSize: 11, color: '#4b5563' }}>+{gaps.length - 5} more…</p>
      )}
    </div>
  )
}

function ThinkPanel({ thinkData }) {
  if (!thinkData) return null
  const { expandedFeatures, impliedRequirements, preemptedProblems } = thinkData

  return (
    <div style={{
      padding: '10px 12px', borderRadius: 8,
      background: 'rgba(167,139,250,0.06)',
      border: '1px solid rgba(167,139,250,0.2)',
      marginBottom: 12,
    }}>
      <p style={{ margin: '0 0 8px', fontSize: 11, fontWeight: 700, color: '#a78bfa', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
        🧠 Expanded Spec
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <Stat label="Features" value={expandedFeatures?.length || 0} color="#a78bfa" />
        <Stat label="Implied" value={impliedRequirements?.length || 0} color="#60a5fa" />
        <Stat label="Preempted" value={preemptedProblems?.length || 0} color="#34d399" />
      </div>
      {preemptedProblems?.length > 0 && (
        <div style={{ marginTop: 8 }}>
          {preemptedProblems.slice(0, 3).map((p, i) => (
            <p key={i} style={{ margin: '2px 0', fontSize: 10, color: '#6b7280' }}>
              • {p.slice(0, 70)}{p.length > 70 ? '...' : ''}
            </p>
          ))}
        </div>
      )}
    </div>
  )
}

function Stat({ label, value, color }) {
  return (
    <div style={{ textAlign: 'center' }}>
      <p style={{ margin: 0, fontSize: 18, fontWeight: 700, color }}>{value}</p>
      <p style={{ margin: 0, fontSize: 10, color: '#6b7280' }}>{label}</p>
    </div>
  )
}

// ── Main IterationPanel ───────────────────────────────────────────────────────

export function IterationPanel() {
  const {
    engineMode,
    engineIteration,
    engineMaxIterations,
    engineIterations,
    engineCurrentScore,
    engineStable,
    engineThinkData,
  } = useOfficeStore()

  // Only show when the engine has been started
  const isActive = engineMode !== null || engineIterations.length > 0

  if (!isActive) return null

  const lastIteration = engineIterations[engineIterations.length - 1]
  const lastGaps      = lastIteration?.gaps || []

  return (
    <div style={{
      position: 'fixed',
      bottom: 20, right: 20,
      width: 280,
      maxHeight: 'calc(100vh - 120px)',
      overflowY: 'auto',
      borderRadius: 12,
      background: '#111827',
      border: '1px solid rgba(255,255,255,0.1)',
      boxShadow: '0 8px 32px rgba(0,0,0,0.6)',
      padding: '14px 14px 16px',
      zIndex: 200,
      fontFamily: 'system-ui, sans-serif',
    }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <span style={{ fontSize: 16 }}>🤖</span>
          <span style={{ fontSize: 13, fontWeight: 700, color: '#e5e7eb' }}>Autonomous Engine</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {engineMode && (
            <span style={{
              fontSize: 10, fontWeight: 700, color: '#60a5fa',
              background: 'rgba(96,165,250,0.12)', borderRadius: 4,
              padding: '2px 6px', textTransform: 'uppercase', letterSpacing: '0.05em'
            }}>RUNNING</span>
          )}
          {!engineMode && engineIterations.length > 0 && (
            <span style={{
              fontSize: 10, fontWeight: 700,
              color: engineStable ? '#22c55e' : '#f59e0b',
              background: engineStable ? 'rgba(34,197,94,0.12)' : 'rgba(245,158,11,0.12)',
              borderRadius: 4, padding: '2px 6px', textTransform: 'uppercase', letterSpacing: '0.05em'
            }}>{engineStable ? '✅ STABLE' : '⚠️ DONE'}</span>
          )}
        </div>
      </div>

      {/* Progress */}
      <div style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 5 }}>
          <span style={{ fontSize: 11, color: '#6b7280' }}>
            Iteration {engineIteration}/{engineMaxIterations}
          </span>
          {engineCurrentScore > 0 && (
            <span style={{ fontSize: 11, fontWeight: 700, color: SCORE_COLOR(engineCurrentScore) }}>
              {engineCurrentScore}/10
            </span>
          )}
        </div>
        <div style={{ height: 3, borderRadius: 2, background: 'rgba(255,255,255,0.08)' }}>
          <div style={{
            height: '100%',
            width: `${(engineIteration / engineMaxIterations) * 100}%`,
            background: 'linear-gradient(90deg, #60a5fa, #a78bfa)',
            borderRadius: 2,
            transition: 'width 0.5s ease-out',
          }} />
        </div>
      </div>

      {/* Current mode badge */}
      <ModeIndicator mode={engineMode} />

      {/* Think mode expanded spec */}
      {engineThinkData && <ThinkPanel thinkData={engineThinkData} />}

      {/* Divider */}
      {engineIterations.length > 0 && (
        <p style={{ margin: '0 0 10px', fontSize: 11, fontWeight: 700, color: '#4b5563', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
          Iteration history
        </p>
      )}

      {/* Score bars — newest first */}
      {[...engineIterations].reverse().map((iter, idx) => (
        <ScoreBar
          key={iter.iteration}
          iteration={iter.iteration}
          score={iter.score}
          verdict={iter.verdict}
          agentsRan={iter.agentsRan}
          parallelGroups={iter.parallelGroups}
          isCurrent={idx === 0}
        />
      ))}

      {/* Gaps from last iteration */}
      {lastGaps.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <GapList gaps={lastGaps} />
        </div>
      )}

      {/* Pulse animation keyframes injected once */}
      <style>{`
        @keyframes pulse {
          0%   { box-shadow: 0 0 0 0 currentColor; opacity: 1; }
          70%  { box-shadow: 0 0 0 6px transparent; opacity: 0.7; }
          100% { box-shadow: 0 0 0 0 transparent; opacity: 1; }
        }
      `}</style>
    </div>
  )
}
