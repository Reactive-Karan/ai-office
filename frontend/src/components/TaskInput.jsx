import React, { useState } from 'react'

export function TaskInput({ onSubmit, disabled }) {
  const [task, setTask] = useState('')
  const [office, setOffice] = useState('auto')

  const handleSubmit = (e) => {
    e.preventDefault()
    if (!task.trim() || disabled) return
    onSubmit({ task: task.trim(), office: office === 'auto' ? null : office })
    setTask('')
  }

  const canSubmit = task.trim() && !disabled

  return (
    <form onSubmit={handleSubmit} style={{
      padding: '12px 16px',
      borderTop: '1px solid #1e2130',
      background: '#0f1117',
      display: 'flex', gap: 8, alignItems: 'center',
      flexShrink: 0,
    }}>
      <select
        value={office}
        onChange={e => setOffice(e.target.value)}
        disabled={disabled}
        style={{
          background: '#1c1e26', border: '1px solid #2e3140',
          color: '#9ca3af', padding: '9px 10px', borderRadius: 8,
          fontSize: 12, cursor: 'pointer', flexShrink: 0,
          fontFamily: 'inherit', outline: 'none',
        }}
      >
        <option value="auto">🧠 Auto-detect</option>
        <option value="fullstack">💻 Fullstack Dev</option>
        <option value="ai-tools">🤖 AI Solutions</option>
        <option value="content">✍️ Content</option>
      </select>

      <input
        value={task}
        onChange={e => setTask(e.target.value)}
        disabled={disabled}
        placeholder={disabled ? 'Agents working…' : 'Describe what you want to build or create…'}
        style={{
          flex: 1,
          background: '#1c1e26',
          border: `1px solid ${task ? '#3b82f6' : '#2e3140'}`,
          color: '#e2e4ea',
          padding: '9px 14px', borderRadius: 8, fontSize: 13,
          fontFamily: 'inherit', outline: 'none',
          transition: 'border-color 0.2s',
        }}
        onFocus={e => e.target.style.borderColor = '#3b82f6'}
        onBlur={e => e.target.style.borderColor = task ? '#3b82f6' : '#2e3140'}
      />

      <button
        type="submit"
        disabled={!canSubmit}
        style={{
          background: canSubmit ? '#3b82f6' : '#1c1e26',
          color: canSubmit ? 'white' : '#4b5563',
          border: `1px solid ${canSubmit ? '#3b82f6' : '#2e3140'}`,
          padding: '9px 20px', borderRadius: 8,
          fontSize: 13, fontWeight: 600,
          cursor: canSubmit ? 'pointer' : 'not-allowed',
          fontFamily: 'inherit', flexShrink: 0,
          transition: 'all 0.2s',
          boxShadow: canSubmit ? '0 0 16px #3b82f640' : 'none',
        }}
        onMouseEnter={e => { if (canSubmit) e.currentTarget.style.background = '#2563eb' }}
        onMouseLeave={e => { if (canSubmit) e.currentTarget.style.background = '#3b82f6' }}
      >
        {disabled ? '⏳ Running…' : '▶ Run'}
      </button>
    </form>
  )
}
