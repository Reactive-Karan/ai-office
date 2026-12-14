/**
 * character.js — Character entity with state machine
 *
 * States:
 *   idle      → wander recreational rooms (lounge, gaming, library, kitchen)
 *   walking   → following BFS path
 *   sitting   → at desk
 *   working   → typing at desk
 *   meeting   → in conference room
 *   sleeping  → in rest room
 */

import { TILE, ZONE, CHAR_PALETTES } from './constants.js'
import { DESK_POSITIONS, randomTileInZone } from './tilemap.js'
import { bfs, nearestWalkable } from './pathfinding.js'
import { getSpriteSheet, SPRITE_W } from './sprites.js'

const SPEED = 1.8  // px/frame
const WANDER_MIN = 200
const WANDER_MAX = 420

// Idle zones agents wander to when not working
const IDLE_ZONES = [ZONE.LOUNGE, ZONE.GAMING, ZONE.LIBRARY, ZONE.KITCHEN, ZONE.HALLWAY]

export class Character {
  constructor(index, name, emoji) {
    this.index = index
    this.name = name
    this.emoji = emoji || '🧑‍💻'
    this.palette = CHAR_PALETTES[index % CHAR_PALETTES.length]

    // Position (tile + sub-pixel)
    this.tileX = 0
    this.tileY = 0
    this.pixelX = 0
    this.pixelY = 0

    // State machine
    this.state = 'idle'
    this.facing = 'down'
    this.animFrame = 0
    this.animTimer = 0

    // Pathfinding
    this.path = []
    this.pathIndex = 0

    // Wander
    this.wanderTimer = Math.random() * WANDER_MIN  // staggered start

    // Work assignment
    this.deskIndex = -1
    this._targetState = null

    // Backend status
    this.agentStatus = 'idle'
    this.statusEmoji = ''

    // Sprite cache
    this._sprites = null
  }

  get sprites() {
    if (!this._sprites) this._sprites = getSpriteSheet(this.index, this.palette)
    return this._sprites
  }

  // ── Placement ──────────────────────────────────────────────────
  placeAt(tx, ty) {
    this.tileX = tx; this.tileY = ty
    this.pixelX = tx * TILE; this.pixelY = ty * TILE
    this.path = []; this.pathIndex = 0
  }

  // ── Navigation ─────────────────────────────────────────────────
  navigateTo(tx, ty) {
    const g = nearestWalkable(tx, ty)
    if (!g) return
    const p = bfs(this.tileX, this.tileY, g.x, g.y)
    if (p.length > 1) {
      this.path = p
      this.pathIndex = 1
      this.state = 'walking'
    }
  }

  _goZone(zone) {
    const t = randomTileInZone(zone)
    if (t) this.navigateTo(t.x, t.y)
  }

  // ── Status from backend ────────────────────────────────────────
  setAgentStatus(status, emoji) {
    this.agentStatus = status
    this.statusEmoji = emoji || ''

    switch (status) {
      case 'working':
      case 'thinking':
        if (this.deskIndex >= 0 && this.deskIndex < DESK_POSITIONS.length) {
          const d = DESK_POSITIONS[this.deskIndex]
          this.navigateTo(d.x, d.y + 1)
          this._targetState = 'working'
        }
        break
      case 'meeting':
        this._goZone(ZONE.CONF)
        this._targetState = 'meeting'
        break
      case 'idle':
        this._targetState = 'idle'
        this.wanderTimer = 30
        break
      case 'done':
        // Briefly stay at desk, then wander
        this._targetState = 'idle'
        this.wanderTimer = 180
        break
      default:
        this._targetState = 'idle'
    }
  }

  // ── Per-frame update ───────────────────────────────────────────
  update() {
    this.animTimer++
    switch (this.state) {
      case 'walking':  this._walk(); break
      case 'working':  this._work(); break
      case 'sleeping': this._sleep(); break
      case 'meeting':
      case 'sitting':
        if (this.animTimer % 30 === 0) this.animFrame = (this.animFrame + 1) % 2
        break
      default: this._idle(); break
    }
  }

  _walk() {
    if (this.pathIndex >= this.path.length) {
      this.state = this._targetState || 'idle'
      this._targetState = null
      this.path = []; this.pathIndex = 0
      this.wanderTimer = WANDER_MIN + Math.random() * (WANDER_MAX - WANDER_MIN)
      return
    }
    const tgt = this.path[this.pathIndex]
    const tx = tgt.x * TILE, ty = tgt.y * TILE
    const dx = tx - this.pixelX, dy = ty - this.pixelY
    const dist = Math.hypot(dx, dy)

    if (dist < SPEED) {
      this.pixelX = tx; this.pixelY = ty
      this.tileX = tgt.x; this.tileY = tgt.y
      this.pathIndex++
    } else {
      this.pixelX += (dx / dist) * SPEED
      this.pixelY += (dy / dist) * SPEED
      this.facing = Math.abs(dx) > Math.abs(dy)
        ? (dx > 0 ? 'right' : 'left')
        : (dy > 0 ? 'down'  : 'up')
    }
    if (this.animTimer % 7 === 0) this.animFrame = (this.animFrame + 1) % 4
  }

  _work() {
    if (this.animTimer % 14 === 0) this.animFrame = (this.animFrame + 1) % 2
    this.facing = 'up'
  }

  _sleep() {
    if (this.animTimer % 50 === 0) this.animFrame = (this.animFrame + 1) % 2
  }

  _idle() {
    if (this.animTimer % 45 === 0) this.animFrame = (this.animFrame + 1) % 2
    this.wanderTimer--
    if (this.wanderTimer <= 0) {
      this.wanderTimer = WANDER_MIN + Math.random() * (WANDER_MAX - WANDER_MIN)
      // Weighted zone selection: rest room gets weight if timer is long
      const zone = IDLE_ZONES[Math.floor(Math.random() * IDLE_ZONES.length)]
      // Special: occasionally go sleep in rest room
      const goSleep = Math.random() < 0.08
      if (goSleep) {
        this._goZone(ZONE.REST)
        this._targetState = 'sleeping'
      } else {
        this._goZone(zone)
        this._targetState = 'idle'
      }
    }
  }

  // ── Current animation frame ────────────────────────────────────
  getCurrentFrame() {
    const s = this.sprites
    switch (this.state) {
      case 'walking': {
        const key = `walk_${this.facing}`
        const anim = s[key] || s.walk_down
        return anim[this.animFrame % anim.length]
      }
      case 'working':  return s.type[this.animFrame % s.type.length]
      case 'sleeping': return s.sleep[this.animFrame % s.sleep.length]
      case 'sitting':
      case 'meeting':  return s.sit[0]
      default:         return s.idle[this.animFrame % s.idle.length]
    }
  }
}
