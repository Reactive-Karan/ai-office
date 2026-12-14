/**
 * gameloop.js — requestAnimationFrame render loop
 *
 * Each frame:
 *   1. Draw background buffer (tiles + static furniture)
 *   2. Draw agent desks
 *   3. Update character positions & animations
 *   4. Z-sort characters by Y
 *   5. Draw characters (sprite, name tag, speech/thought bubble)
 *   6. Draw room labels
 *   7. Draw hover tooltip
 */

import { TILE, COLS, ROWS } from './constants.js'
import { rooms, DESK_POSITIONS } from './tilemap.js'
import {
  getBackground,
  drawDesk,
  drawSprite,
  drawNameLabel,
  drawSpeechBubble,
  drawRoomLabels,
  SPRITE_W,
} from './renderer.js'

// ── Status → bubble config ────────────────────────────────────────
const BUBBLE_CFG = {
  thinking: { text: '💭 thinking…', type: 'thought', color: '#f59e0b' },
  working:  { text: '⌨️ coding…',  type: 'thought', color: '#3b82f6' },
  meeting:  { text: '💬 …',        type: 'speech',  color: '#8b5cf6' },
  done:     { text: '✅ done!',     type: 'speech',  color: '#10b981' },
  error:    { text: '❌ oops',      type: 'speech',  color: '#ef4444' },
}

// Typing messages that rotate while agent is "working"
const TYPING_MSGS = ['⌨️ coding…','🔧 building…','📝 writing…','🔍 reviewing…','💡 thinking…','🚀 deploying…']

export class GameLoop {
  constructor(canvas) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')
    this.ctx.imageSmoothingEnabled = false

    this.characters = []
    this.running = false
    this.rafId = null
    this.frameCount = 0
    this.startTime = performance.now()

    this.width = COLS * TILE
    this.height = ROWS * TILE
    canvas.width = this.width
    canvas.height = this.height

    this.hoveredChar = null
    this.onCharacterClick = null

    this._mousemove = this._onMouseMove.bind(this)
    this._click = this._onClick.bind(this)
    this._loop = this._loop.bind(this)
  }

  // ── Lifecycle ──────────────────────────────────────────────────
  start() {
    if (this.running) return
    this.running = true
    this.canvas.addEventListener('mousemove', this._mousemove)
    this.canvas.addEventListener('click', this._click)
    this.rafId = requestAnimationFrame(this._loop)
  }

  stop() {
    this.running = false
    if (this.rafId) cancelAnimationFrame(this.rafId)
    this.canvas.removeEventListener('mousemove', this._mousemove)
    this.canvas.removeEventListener('click', this._click)
  }

  setCharacters(chars) { this.characters = chars }

  // ── Mouse ──────────────────────────────────────────────────────
  _coords(e) {
    const r = this.canvas.getBoundingClientRect()
    return {
      x: (e.clientX - r.left) * (this.width / r.width),
      y: (e.clientY - r.top)  * (this.height / r.height),
    }
  }
  _onMouseMove(e) {
    const { x, y } = this._coords(e)
    this.mouseX = x; this.mouseY = y
    this.hoveredChar = null
    for (const ch of this.characters) {
      const cx = ch.pixelX + TILE / 2
      const cy = ch.pixelY + TILE / 2
      if (Math.hypot(x - cx, y - cy) < TILE) {
        this.hoveredChar = ch
        this.canvas.style.cursor = 'pointer'
        return
      }
    }
    this.canvas.style.cursor = 'default'
  }
  _onClick() {
    if (this.hoveredChar && this.onCharacterClick)
      this.onCharacterClick(this.hoveredChar)
  }

  // ── Main loop ──────────────────────────────────────────────────
  _loop() {
    if (!this.running) return
    this.frameCount++
    const elapsed = performance.now() - this.startTime
    const ctx = this.ctx

    // 1. Background
    ctx.drawImage(getBackground(), 0, 0)

    // 2. Desks for all active characters
    this.characters.forEach(ch => {
      if (ch.deskIndex >= 0 && ch.deskIndex < DESK_POSITIONS.length) {
        const d = DESK_POSITIONS[ch.deskIndex]
        drawDesk(ctx, d.x * TILE, d.y * TILE)
      }
    })

    // 3. Update
    this.characters.forEach(ch => ch.update())

    // 4. Z-sort
    const sorted = [...this.characters].sort((a, b) => a.pixelY - b.pixelY)

    // 5. Draw characters
    sorted.forEach(ch => {
      const frame = ch.getCurrentFrame()
      if (frame) drawSprite(ctx, frame, ch.pixelX, ch.pixelY)

      // Name label
      drawNameLabel(ctx, ch.name, ch.pixelX, ch.pixelY, ch.palette.shirt)

      // Speech / thought bubble
      this._drawBubble(ctx, ch, elapsed)
    })

    // 6. Room labels
    drawRoomLabels(ctx, rooms)

    // 7. Tooltip on hover
    if (this.hoveredChar) this._drawTooltip(ctx, this.hoveredChar)

    this.rafId = requestAnimationFrame(this._loop)
  }

  // ── Bubble logic ───────────────────────────────────────────────
  _drawBubble(ctx, ch, elapsed) {
    const st = ch.agentStatus
    if (!st || st === 'idle' || st === 'done' && ch.state === 'idle') return

    let cfg = BUBBLE_CFG[st]
    if (!cfg) return

    // Rotate typing messages for working agents
    if (st === 'working') {
      const idx = Math.floor(elapsed / 3000) % TYPING_MSGS.length
      cfg = { ...cfg, text: TYPING_MSGS[idx] }
    }

    // Only show bubbles while in relevant states (not while purely walking idle)
    if (st === 'meeting' && ch.state === 'walking') return

    const bx = ch.pixelX
    const by = ch.pixelY  // renderer.js already positions above name label via SPRITE_H offset
    drawSpeechBubble(ctx, cfg.text, bx, by, cfg.color, cfg.type)
  }

  // ── Hover tooltip ─────────────────────────────────────────────
  _drawTooltip(ctx, ch) {
    const lines = [
      { text: ch.name,          color: ch.palette.shirt,  bold: true },
      { text: `Status: ${ch.agentStatus}`, color: '#6b7280' },
      { text: `Zone: ${ch.state}`,        color: '#6b7280' },
    ]

    ctx.font = '10px Inter, system-ui, sans-serif'
    const maxW = Math.max(...lines.map(l => ctx.measureText(l.text).width)) + 16
    const pad = 8
    const lh = 14
    const bh = lines.length * lh + pad * 2

    let bx = (this.mouseX || 0) + 16
    let by = (this.mouseY || 0) - 10
    bx = Math.min(bx, this.width - maxW - 4)
    by = Math.min(by, this.height - bh - 4)
    by = Math.max(by, 4)

    ctx.fillStyle = 'rgba(15,15,25,0.88)'
    ctx.beginPath(); ctx.roundRect(bx, by, maxW, bh, 6); ctx.fill()
    ctx.strokeStyle = 'rgba(255,255,255,0.12)'
    ctx.lineWidth = 1; ctx.stroke()

    ctx.textBaseline = 'top'
    lines.forEach((l, i) => {
      ctx.font = l.bold ? 'bold 10px Inter, system-ui, sans-serif' : '10px Inter, system-ui, sans-serif'
      ctx.textAlign = 'left'
      ctx.fillStyle = l.color
      ctx.fillText(l.text, bx + pad, by + pad + i * lh)
    })
  }
}
