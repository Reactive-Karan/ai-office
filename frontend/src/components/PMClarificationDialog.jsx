/**
 * PMClarificationDialog — appears when Lisa (PM) needs user input before building the plan.
 *
 * Workflow:
 *   1. Backend emits pm:clarification_needed with questions
 *   2. useSocket stores it in officeStore.clarification
 *   3. App renders this dialog
 *   4. User fills in answers and submits
 *   5. This component emits pm:clarification_response via socket
 *   6. Backend resolves the awaiting Promise and continues
 */
import { useState, useEffect, useRef } from 'react'
import { socket } from '../hooks/useSocket'
import { useOfficeStore } from '../store/officeStore'

const TIMEOUT_WARNING_THRESHOLD = 60 // show warning when <60s remain

export function PMClarificationDialog() {
  const { clarification, clearClarification } = useOfficeStore()
  const [answers, setAnswers] = useState({})
  const [timeLeft, setTimeLeft] = useState(null)
  const [submitted, setSubmitted] = useState(false)
  const timerRef = useRef(null)

  // When clarification data arrives, initialise answers and countdown
  useEffect(() => {
    if (!clarification) {
      setAnswers({})
      setSubmitted(false)
      if (timerRef.current) clearInterval(timerRef.current)
      return
    }

    // Initialise empty answers for each question
    const initial = {}
    clarification.questions.forEach(q => { initial[q] = '' })
    setAnswers(initial)
    setTimeLeft(clarification.timeoutSeconds || 300)

    // Countdown timer
    timerRef.current = setInterval(() => {
      setTimeLeft(prev => {
        if (prev <= 1) {
          clearInterval(timerRef.current)
          return 0
        }
        return prev - 1
      })
    }, 1000)

    return () => clearInterval(timerRef.current)
  }, [clarification?.jobId])

  if (!clarification || submitted) return null

  const formatTime = (s) => {
    const m = Math.floor(s / 60)
    const sec = s % 60
    return `${m}:${sec.toString().padStart(2, '0')}`
  }

  const handleSubmit = () => {
    setSubmitted(true)
    socket.emit('pm:clarification_response', {
      jobId: clarification.jobId,
      answers
    })
    clearClarification()
  }

  const handleSkip = () => {
    setSubmitted(true)
    socket.emit('pm:clarification_skip', { jobId: clarification.jobId })
    clearClarification()
  }

  const allAnswered = clarification.questions.every(q => answers[q]?.trim().length > 0)
  const isLowTime = timeLeft !== null && timeLeft <= TIMEOUT_WARNING_THRESHOLD

  return (
    <div style={{
      position: 'fixed', inset: 0,
      background: 'rgba(0,0,0,0.75)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      zIndex: 2000, backdropFilter: 'blur(4px)'
    }}>
      <div style={{
        background: '#1a1a2e',
        border: '1px solid #7c3aed',
        borderRadius: 16,
        padding: 28,
        width: '100%', maxWidth: 560,
        boxShadow: '0 20px 60px rgba(124,58,237,0.3)',
        color: '#e2e8f0',
        fontFamily: 'monospace'
      }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20 }}>
          <div style={{
            width: 44, height: 44, borderRadius: '50%',
            background: 'linear-gradient(135deg, #7c3aed, #4f46e5)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 22
          }}>📋</div>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16, color: '#a78bfa' }}>Lisa — Product Manager</div>
            <div style={{ fontSize: 12, color: '#94a3b8' }}>
              A few questions before I build the plan
            </div>
          </div>

          {/* Countdown timer */}
          {timeLeft !== null && (
            <div style={{
              marginLeft: 'auto',
              fontSize: 13,
              fontWeight: 700,
              color: isLowTime ? '#f87171' : '#94a3b8',
              background: isLowTime ? 'rgba(248,113,113,0.1)' : 'rgba(148,163,184,0.08)',
              padding: '4px 10px',
              borderRadius: 8,
              border: `1px solid ${isLowTime ? '#f87171' : 'transparent'}`,
              transition: 'all 0.3s'
            }}>
              ⏱ {formatTime(timeLeft)}
            </div>
          )}
        </div>

        {/* Divider */}
        <div style={{ height: 1, background: '#2d2d5e', marginBottom: 20 }} />

        {/* Questions */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {clarification.questions.map((question, i) => (
            <div key={i}>
              <label style={{
                display: 'block',
                fontSize: 13,
                color: '#c4b5fd',
                marginBottom: 6,
                fontWeight: 600
              }}>
                {i + 1}. {question}
              </label>
              <textarea
                value={answers[question] || ''}
                onChange={e => setAnswers(prev => ({ ...prev, [question]: e.target.value }))}
                placeholder="Your answer..."
                rows={2}
                style={{
                  width: '100%',
                  background: '#0d0d1a',
                  border: '1px solid #3d3d7a',
                  borderRadius: 8,
                  padding: '10px 12px',
                  color: '#e2e8f0',
                  fontSize: 13,
                  fontFamily: 'monospace',
                  resize: 'vertical',
                  outline: 'none',
                  boxSizing: 'border-box',
                  transition: 'border-color 0.2s'
                }}
                onFocus={e => { e.target.style.borderColor = '#7c3aed' }}
                onBlur={e => { e.target.style.borderColor = '#3d3d7a' }}
              />
            </div>
          ))}
        </div>

        {/* Helper text */}
        <div style={{ marginTop: 14, fontSize: 11, color: '#64748b' }}>
          The more specific you are, the better the plan. You can also skip to proceed with what's available.
        </div>

        {/* Action buttons */}
        <div style={{ display: 'flex', gap: 10, marginTop: 20, justifyContent: 'flex-end' }}>
          <button
            onClick={handleSkip}
            style={{
              padding: '9px 18px',
              background: 'transparent',
              border: '1px solid #3d3d7a',
              borderRadius: 8,
              color: '#94a3b8',
              cursor: 'pointer',
              fontSize: 13,
              fontFamily: 'monospace'
            }}
          >
            Skip → Proceed anyway
          </button>
          <button
            onClick={handleSubmit}
            disabled={!allAnswered}
            style={{
              padding: '9px 22px',
              background: allAnswered
                ? 'linear-gradient(135deg, #7c3aed, #4f46e5)'
                : '#2d2d5e',
              border: 'none',
              borderRadius: 8,
              color: allAnswered ? '#fff' : '#64748b',
              cursor: allAnswered ? 'pointer' : 'not-allowed',
              fontSize: 13,
              fontWeight: 700,
              fontFamily: 'monospace',
              transition: 'all 0.2s'
            }}
          >
            Submit Answers →
          </button>
        </div>
      </div>
    </div>
  )
}
