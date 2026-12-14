/**
 * Web Audio API sound system — no dependencies, no files needed.
 * Generates tones procedurally.
 */

let ctx = null
let muted = false

function getCtx() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)()
  return ctx
}

function playTone({ freq = 440, endFreq, duration = 0.15, volume = 0.06, type = 'sine', delay = 0 }) {
  if (muted) return
  try {
    const ac = getCtx()
    const osc = ac.createOscillator()
    const gain = ac.createGain()
    osc.connect(gain)
    gain.connect(ac.destination)

    osc.type = type
    const t = ac.currentTime + delay
    osc.frequency.setValueAtTime(freq, t)
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t + duration)

    gain.gain.setValueAtTime(0, t)
    gain.gain.linearRampToValueAtTime(volume, t + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration)

    osc.start(t)
    osc.stop(t + duration + 0.05)
  } catch (e) { /* audio context blocked, ignore */ }
}

const SOUNDS = {
  // Agent wakes up — soft rising tone
  agentStart: () => {
    playTone({ freq: 330, endFreq: 440, duration: 0.12, volume: 0.05 })
  },

  // Task passed to next agent — two-note "pass" (like a baton handoff)
  handoff: () => {
    playTone({ freq: 523, duration: 0.08, volume: 0.05 })           // C5
    playTone({ freq: 659, duration: 0.08, volume: 0.05, delay: 0.09 }) // E5
  },

  // Agent finishes — clean tick
  taskDone: () => {
    playTone({ freq: 660, endFreq: 880, duration: 0.08, volume: 0.04, type: 'triangle' })
  },

  // Entire job complete — ascending chime C → E → G → C
  jobComplete: () => {
    playTone({ freq: 523, duration: 0.12, volume: 0.07, delay: 0 })
    playTone({ freq: 659, duration: 0.12, volume: 0.07, delay: 0.13 })
    playTone({ freq: 784, duration: 0.12, volume: 0.07, delay: 0.26 })
    playTone({ freq: 1046, duration: 0.2, volume: 0.06, delay: 0.39 })
  },

  // Something went wrong — low descending tone
  error: () => {
    playTone({ freq: 220, endFreq: 140, duration: 0.25, volume: 0.06, type: 'sawtooth' })
  },

  // Office routing — subtle whoosh
  routing: () => {
    playTone({ freq: 180, endFreq: 440, duration: 0.2, volume: 0.04, type: 'sine' })
  }
}

export function setMuted(val) { muted = val }
export function isMuted() { return muted }
export const sounds = SOUNDS
