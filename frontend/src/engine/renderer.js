/**
 * renderer.js — Gather.town-style pixel-art office renderer
 *
 * Sprite sizes match sprites.js exactly (imported + re-exported).
 * Furniture is drawn at 2×TILE (64px) for readable, detailed art.
 * Building walls have windows. Room labels are large pill badges.
 */

import { SPRITE_W, SPRITE_H } from './sprites.js'
export { SPRITE_W, SPRITE_H }

import { TILE, COLS, ROWS, T } from './constants.js'
import { tileGrid, FURNITURE } from './tilemap.js'

const T2 = TILE * 2  // 64 — the standard furniture "canvas"

// ── Tile color palette (warm / bright) ───────────────────────────
const TC = {
  [T.VOID]:          '#7ab850',
  [T.FLOOR]:         '#e8dcc8',
  [T.WALL_TOP]:      '#8a7a68',
  [T.WALL_LEFT]:     '#9a8a78',
  [T.WALL_RIGHT]:    '#8a7a68',
  [T.WALL_BOT]:      '#9a8a78',
  [T.CARPET_BLUE]:   '#b8ccd8',
  [T.CARPET_RED]:    '#d8b8b8',
  [T.CARPET_GRN]:    '#b8d8c0',
  [T.CARPET_PUR]:    '#c8b8d8',
  [T.WOOD_FLOOR]:    '#d4b878',
  [T.TILE_FLOOR]:    '#d0d8d8',
  [T.GRASS]:         '#7ab850',
  [T.GRASS_DARK]:    '#68a840',
  [T.PATH]:          '#c8b888',
  [T.CARPET_TEAL]:   '#b8d4d0',
  [T.CARPET_ORANGE]: '#ddd0b0',
  [T.WALL_CORNER_TL]:'#8a7a68',
  [T.WALL_CORNER_TR]:'#8a7a68',
  [T.WALL_CORNER_BL]:'#8a7a68',
  [T.WALL_CORNER_BR]:'#8a7a68',
}
const TC_ALT = {
  [T.FLOOR]:        '#ede0cc',
  [T.CARPET_BLUE]:  '#c0d4e2',
  [T.CARPET_RED]:   '#e0c0c0',
  [T.CARPET_GRN]:   '#c0e0c8',
  [T.CARPET_PUR]:   '#d0c0e0',
  [T.CARPET_TEAL]:  '#c0dcd8',
  [T.CARPET_ORANGE]:'#e4d8b8',
  [T.WOOD_FLOOR]:   '#dcc080',
  [T.TILE_FLOOR]:   '#d8e0e0',
  [T.GRASS]:        '#82c058',
  [T.GRASS_DARK]:   '#70b048',
}

const WALLS = new Set([T.WALL_TOP,T.WALL_LEFT,T.WALL_RIGHT,T.WALL_BOT,
  T.WALL_CORNER_TL,T.WALL_CORNER_TR,T.WALL_CORNER_BL,T.WALL_CORNER_BR])
const CARPETS = new Set([T.CARPET_BLUE,T.CARPET_RED,T.CARPET_GRN,T.CARPET_PUR,
  T.CARPET_TEAL,T.CARPET_ORANGE])

function drawTile(ctx, type, px, py, col, row) {
  const alt = (col + row) % 2 === 0
  ctx.fillStyle = (alt && TC_ALT[type]) ? TC_ALT[type] : (TC[type] || '#ccc')
  ctx.fillRect(px, py, TILE, TILE)

  if (type === T.GRASS || type === T.GRASS_DARK) {
    // Grass blades
    ctx.fillStyle = 'rgba(0,0,0,0.06)'
    ctx.fillRect(px + 3, py + 5, 2, 8)
    ctx.fillRect(px + 10, py + 3, 2, 10)
    ctx.fillRect(px + 21, py + 8, 2, 6)
    ctx.fillRect(px + 27, py + 5, 2, 9)
    return
  }
  if (type === T.PATH) {
    ctx.strokeStyle = 'rgba(255,255,255,0.3)'
    ctx.strokeRect(px + 2, py + 2, TILE - 4, TILE - 4)
    return
  }
  if (WALLS.has(type)) {
    // 3-D wall bevel
    ctx.fillStyle = 'rgba(255,255,255,0.15)'
    ctx.fillRect(px, py, TILE, 3)
    ctx.fillStyle = 'rgba(0,0,0,0.2)'
    ctx.fillRect(px, py + TILE - 4, TILE, 4)
    ctx.fillStyle = 'rgba(255,255,255,0.08)'
    ctx.fillRect(px, py, 3, TILE)
    return
  }
  if (CARPETS.has(type)) {
    // Subtle diamond pattern
    ctx.strokeStyle = 'rgba(255,255,255,0.14)'
    ctx.lineWidth = 0.5
    ctx.beginPath()
    ctx.moveTo(px + TILE / 2, py)
    ctx.lineTo(px + TILE, py + TILE / 2)
    ctx.lineTo(px + TILE / 2, py + TILE)
    ctx.lineTo(px, py + TILE / 2)
    ctx.closePath()
    ctx.stroke()
    return
  }
  if (type === T.WOOD_FLOOR) {
    ctx.strokeStyle = 'rgba(0,0,0,0.08)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(px, py + 10); ctx.lineTo(px + TILE, py + 10)
    ctx.moveTo(px, py + 22); ctx.lineTo(px + TILE, py + 22)
    ctx.stroke()
    return
  }
  if (type === T.TILE_FLOOR) {
    ctx.strokeStyle = 'rgba(0,0,0,0.07)'
    ctx.lineWidth = 0.5
    ctx.strokeRect(px + 1, py + 1, TILE - 2, TILE - 2)
  }
}

// ─────────────────────────────────────────────────────────────────
// FURNITURE — all drawn at T2 (64px) × T2 (64px) unless noted
// px, py = top-left pixel corner (tile coords × TILE)
// ─────────────────────────────────────────────────────────────────
const FD = {

  // ── Desk + monitor + chair (T2 × 96px, 2 tiles wide, 3 tall) ──
  desk(ctx, px, py) {
    const H = TILE * 3  // 96px total height

    // OFFICE CHAIR (bottom third)
    // Seat base
    ctx.fillStyle = '#2d3748'
    ctx.beginPath()
    ctx.ellipse(px + T2/2, py + H - 16, 24, 14, 0, 0, Math.PI * 2)
    ctx.fill()
    // Chair back
    ctx.fillStyle = '#374151'
    ctx.fillRect(px + 18, py + H - 48, 28, 28)
    ctx.fillStyle = '#4b5563'
    ctx.fillRect(px + 20, py + H - 46, 24, 24)  // cushion
    // Chair arm rests
    ctx.fillStyle = '#1f2937'
    ctx.fillRect(px + 13, py + H - 46, 7, 20)
    ctx.fillRect(px + 44, py + H - 46, 7, 20)

    // DESK SURFACE (middle)
    const deskY = py + 38
    // Desk legs
    ctx.fillStyle = '#8b6840'
    ctx.fillRect(px + 6, deskY + 20, 6, 14)
    ctx.fillRect(px + T2 - 12, deskY + 20, 6, 14)
    // Desk top surface
    ctx.fillStyle = '#b8885a'
    ctx.fillRect(px + 2, deskY, T2 - 4, 22)
    // Surface edge highlight
    ctx.fillStyle = '#c89a6a'
    ctx.fillRect(px + 2, deskY, T2 - 4, 4)
    // Under-desk trim
    ctx.fillStyle = '#7a5830'
    ctx.fillRect(px + 2, deskY + 18, T2 - 4, 4)

    // Keyboard on desk
    ctx.fillStyle = '#c8c8c8'
    ctx.fillRect(px + 8, deskY + 5, 28, 10)
    ctx.fillStyle = '#e0e0e0'
    ctx.fillRect(px + 9, deskY + 6, 26, 8)
    // Key rows
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 6; col++) {
        ctx.fillStyle = '#f0f0f0'
        ctx.fillRect(px + 10 + col * 4, deskY + 7 + row * 3, 3, 2)
      }
    }
    // Mouse
    ctx.fillStyle = '#d0d0d0'
    ctx.beginPath()
    ctx.ellipse(px + T2 - 14, deskY + 10, 5, 7, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#a0a0a0'
    ctx.fillRect(px + T2 - 15, deskY + 8, 10, 1)  // mouse click line
    // Coffee mug
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(px + T2 - 22, deskY + 4, 8, 10)
    ctx.fillStyle = '#6b3a1f'
    ctx.fillRect(px + T2 - 21, deskY + 5, 6, 7)  // coffee
    ctx.fillStyle = '#d0d0d0'
    ctx.fillRect(px + T2 - 14, deskY + 7, 3, 4)  // handle

    // MONITOR (top)
    const monY = py + 4
    // Monitor frame
    ctx.fillStyle = '#1a1a2e'
    ctx.fillRect(px + 4, monY, T2 - 8, 36)
    // Screen
    ctx.fillStyle = '#0d1520'
    ctx.fillRect(px + 6, monY + 2, T2 - 12, 30)
    // Screen content — code lines
    const codeColors = ['#60a5fa','#4ade80','#f59e0b','#f472b6','#a78bfa','#67e8f9']
    codeColors.forEach((c, i) => {
      ctx.fillStyle = c
      const lineW = 10 + (i * 7) % 24
      ctx.fillRect(px + 10, monY + 5 + i * 4, lineW, 2)
      // Indent for some
      if (i % 2 === 1) {
        ctx.fillStyle = 'rgba(255,255,255,0.3)'
        ctx.fillRect(px + 10, monY + 5 + i * 4, 4, 2)
      }
    })
    // Monitor stand
    ctx.fillStyle = '#333'
    ctx.fillRect(px + T2/2 - 5, monY + 36, 10, 4)
    ctx.fillRect(px + T2/2 - 10, monY + 38, 20, 3)
  },

  // ── Big CEO desk (T2 × T2) ─────────────────────────────────────
  big_desk(ctx, px, py) {
    // Chair (premium)
    ctx.fillStyle = '#0f172a'
    ctx.fillRect(px + 12, py + 44, 40, 20)
    ctx.fillStyle = '#1e293b'
    ctx.fillRect(px + 14, py + 46, 36, 16)
    // L-shaped desk surface
    ctx.fillStyle = '#5c3d1e'
    ctx.fillRect(px + 2, py + 22, 60, 20)
    ctx.fillStyle = '#6b4828'
    ctx.fillRect(px + 2, py + 22, 60, 5)
    // Return (side extension)
    ctx.fillRect(px + 44, py + 30, 18, 16)
    // Nameplate
    ctx.fillStyle = '#d4a020'
    ctx.fillRect(px + 16, py + 30, 24, 6)
    ctx.fillStyle = '#f0c040'
    ctx.fillRect(px + 17, py + 31, 22, 4)
    // Wide monitor
    ctx.fillStyle = '#1a1a2e'
    ctx.fillRect(px + 4, py + 3, 52, 20)
    ctx.fillStyle = '#0d1828'
    ctx.fillRect(px + 6, py + 5, 48, 16)
    // Dashboard on screen
    ctx.fillStyle = '#3b82f6'; ctx.fillRect(px + 8, py + 7, 20, 3)
    ctx.fillStyle = '#10b981'; ctx.fillRect(px + 30, py + 7, 20, 3)
    ctx.fillStyle = '#f59e0b'; ctx.fillRect(px + 8, py + 12, 14, 3)
    ctx.fillStyle = '#8b5cf6'; ctx.fillRect(px + 24, py + 12, 10, 3)
    ctx.fillStyle = '#ef4444'; ctx.fillRect(px + 36, py + 12, 14, 3)
    // Phone
    ctx.fillStyle = '#374151'
    ctx.fillRect(px + 50, py + 28, 10, 8)
    ctx.fillStyle = '#1f2937'
    ctx.fillRect(px + 51, py + 29, 8, 5)
  },

  // ── Bookcase (T2 × 96px — spans 2 tiles wide, 3 tall) ─────────
  bookcase(ctx, px, py) {
    const H = 96
    // Frame
    ctx.fillStyle = '#4a2e14'
    ctx.fillRect(px, py, T2, H)
    // Back panel
    ctx.fillStyle = '#5a3820'
    ctx.fillRect(px + 3, py + 3, T2 - 6, H - 6)
    // 3 shelves
    const shelfYs = [4, 35, 66]
    const bookPalettes = [
      ['#3b82f6','#ef4444','#10b981','#f59e0b','#8b5cf6','#ec4899','#06b6d4'],
      ['#0ea5e9','#f97316','#22c55e','#eab308','#a855f7','#14b8a6','#dc2626'],
      ['#64748b','#dc2626','#16a34a','#d97706','#7c3aed','#db2777','#0284c7'],
    ]
    shelfYs.forEach((sy, si) => {
      // Books
      bookPalettes[si].forEach((c, bi) => {
        ctx.fillStyle = c
        ctx.fillRect(px + 5 + bi * 8, py + sy + 2, 7, 26)
        // Book spine details
        ctx.fillStyle = 'rgba(255,255,255,0.15)'
        ctx.fillRect(px + 6 + bi * 8, py + sy + 3, 5, 2)
        ctx.fillStyle = 'rgba(0,0,0,0.15)'
        ctx.fillRect(px + 6 + bi * 8, py + sy + 7, 5, 14)
      })
      // Shelf board
      ctx.fillStyle = '#3a2010'
      ctx.fillRect(px + 3, py + sy + 28, T2 - 6, 5)
      ctx.fillStyle = '#4a2e14'
      ctx.fillRect(px + 3, py + sy + 29, T2 - 6, 3)
    })
  },

  // ── Round lounge table (T2 × T2) ─────────────────────────────
  round_table(ctx, px, py) {
    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.12)'
    ctx.beginPath()
    ctx.ellipse(px + T2/2, py + T2*0.75, 28, 10, 0, 0, Math.PI * 2)
    ctx.fill()
    // Table top
    ctx.fillStyle = '#c8a870'
    ctx.beginPath()
    ctx.ellipse(px + T2/2, py + T2/2 - 4, 26, 20, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#d8b880'
    ctx.beginPath()
    ctx.ellipse(px + T2/2, py + T2/2 - 6, 24, 18, 0, 0, Math.PI * 2)
    ctx.fill()
    // Stem + base
    ctx.fillStyle = '#8a6840'
    ctx.fillRect(px + T2/2 - 4, py + T2/2 + 14, 8, 12)
    ctx.fillRect(px + T2/2 - 14, py + T2/2 + 24, 28, 6)
    // Cup on table
    ctx.fillStyle = '#fff'
    ctx.fillRect(px + T2/2 - 4, py + T2/2 - 10, 8, 8)
    ctx.fillStyle = '#8b4513'
    ctx.fillRect(px + T2/2 - 3, py + T2/2 - 9, 6, 5)
  },

  // ── Conference table (3×T2 wide, T2 tall) ───────────────────
  conf_table(ctx, px, py) {
    const W = T2 * 3  // 192px
    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.1)'
    ctx.fillRect(px + 4, py + T2 - 4, W - 8, 8)
    // Table top
    ctx.fillStyle = '#7a5830'
    ctx.fillRect(px + 2, py + 12, W - 4, T2 - 20)
    ctx.fillStyle = '#8a6840'
    ctx.fillRect(px + 2, py + 12, W - 4, 6)
    // Legs
    ctx.fillStyle = '#5a4020'
    ctx.fillRect(px + 8, py + T2 - 10, 10, 10)
    ctx.fillRect(px + W - 18, py + T2 - 10, 10, 10)
    ctx.fillRect(px + W/2 - 5, py + T2 - 10, 10, 10)
    // Items on table: laptop, notebook, cups
    ctx.fillStyle = '#374151'
    ctx.fillRect(px + 24, py + 18, 24, 16)
    ctx.fillStyle = '#1f2937'
    ctx.fillRect(px + 25, py + 19, 22, 14)
    ctx.fillStyle = '#60a5fa'; ctx.fillRect(px + 27, py + 21, 12, 2)
    ctx.fillStyle = '#fff'
    ctx.fillRect(px + W/2 - 10, py + 18, 18, 22)
    ctx.fillStyle = '#93c5fd'
    for (let i = 0; i < 4; i++) {
      ctx.fillRect(px + W/2 - 8, py + 20 + i * 5, 14, 2)
    }
    ctx.fillStyle = '#fff'
    ctx.fillRect(px + W - 36, py + 18, 8, 10)
    ctx.fillStyle = '#92400e'
    ctx.fillRect(px + W - 35, py + 19, 6, 7)
  },

  // ── Chair (T2/2 × T2/2) ──────────────────────────────────────
  chair(ctx, px, py) {
    const S = 36
    ctx.fillStyle = '#2d3748'
    ctx.fillRect(px + 4, py + 6, S - 8, S - 10)
    ctx.fillStyle = '#4b5563'
    ctx.fillRect(px + 6, py + 8, S - 12, S - 14)
    ctx.fillStyle = '#1f2937'
    ctx.fillRect(px + 4, py + 4, S - 8, 4)  // back top
    // Legs
    ctx.fillStyle = '#9ca3af'
    ctx.fillRect(px + 6, py + S - 4, 4, 8)
    ctx.fillRect(px + S - 10, py + S - 4, 4, 8)
  },

  // ── Sofa (3×T2 wide × T2 tall) — Gather.town orange style ────
  sofa(ctx, px, py) {
    const W = T2 * 3  // 192px tall sofa
    // Frame
    ctx.fillStyle = '#b5622a'
    ctx.fillRect(px, py + 14, W, T2 - 10)
    // Back cushion row
    ctx.fillStyle = '#e08040'
    ctx.fillRect(px + 6, py + 12, W - 12, 22)
    ctx.fillStyle = '#f09050'
    ctx.fillRect(px + 8, py + 13, W - 16, 18)
    // Seat cushions (3)
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = '#f09050'
      ctx.fillRect(px + 8 + i * (W-16)/3, py + 32, (W-20)/3, T2 - 36)
      ctx.fillStyle = '#e88040'
      ctx.fillRect(px + 8 + i * (W-16)/3, py + 32, (W-20)/3, 4)
      if (i < 2) {
        ctx.fillStyle = '#c07030'
        ctx.fillRect(px + 8 + (i+1) * (W-16)/3, py + 32, 4, T2 - 36)
      }
    }
    // Armrests
    ctx.fillStyle = '#8b4520'
    ctx.fillRect(px, py + 14, 10, T2 - 10)
    ctx.fillRect(px + W - 10, py + 14, 10, T2 - 10)
    // Legs
    ctx.fillStyle = '#5a2e10'
    ctx.fillRect(px + 4, py + T2 - 4, 8, 8)
    ctx.fillRect(px + W - 12, py + T2 - 4, 8, 8)
    ctx.fillRect(px + W/2 - 4, py + T2 - 4, 8, 8)
  },

  // ── Bean bag (T2 × T2) ─────────────────────────────────────────
  bean_bag(ctx, px, py) {
    // Different color per position
    const colors = ['#ec4899','#3b82f6','#f59e0b','#10b981','#8b5cf6','#ef4444']
    const ci = Math.abs(Math.floor(px / TILE + py / TILE)) % colors.length
    const c = colors[ci]
    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.15)'
    ctx.beginPath()
    ctx.ellipse(px + T2/2, py + T2 - 4, 26, 8, 0, 0, Math.PI * 2)
    ctx.fill()
    // Bag body
    ctx.fillStyle = c
    ctx.beginPath()
    ctx.ellipse(px + T2/2, py + T2/2 + 4, 26, 22, 0, 0, Math.PI * 2)
    ctx.fill()
    // Top highlight
    ctx.fillStyle = 'rgba(255,255,255,0.22)'
    ctx.beginPath()
    ctx.ellipse(px + T2/2 - 6, py + T2/2 - 6, 12, 9, -0.5, 0, Math.PI * 2)
    ctx.fill()
    // Seam
    ctx.strokeStyle = 'rgba(0,0,0,0.18)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.ellipse(px + T2/2, py + T2/2 + 4, 26, 22, 0, 0, Math.PI * 2)
    ctx.stroke()
  },

  // ── Plant (T2 × 96px) ──────────────────────────────────────────
  plant(ctx, px, py) {
    const H = 96
    // Pot
    ctx.fillStyle = '#b5622a'
    ctx.fillRect(px + 18, py + H - 26, 28, 22)
    ctx.fillStyle = '#c87838'
    ctx.fillRect(px + 16, py + H - 30, 32, 8)  // rim
    ctx.fillStyle = '#3d2010'
    ctx.fillRect(px + 19, py + H - 24, 26, 6)  // soil
    // Main stem
    ctx.fillStyle = '#3d6b1a'
    ctx.fillRect(px + 30, py + H - 55, 4, 28)
    // Leaves
    ctx.fillStyle = '#2d8020'
    ctx.beginPath()
    ctx.ellipse(px + T2/2, py + H - 72, 22, 18, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#3d9a2a'
    ctx.beginPath()
    ctx.ellipse(px + T2/2, py + H - 80, 18, 16, 0, 0, Math.PI * 2)
    ctx.fill()
    // Side leaves
    ctx.fillStyle = '#2d8020'
    ctx.beginPath(); ctx.ellipse(px + 14, py + H - 60, 14, 10, -0.6, 0, Math.PI*2); ctx.fill()
    ctx.beginPath(); ctx.ellipse(px + 50, py + H - 60, 14, 10, 0.6, 0, Math.PI*2); ctx.fill()
    // Top highlight
    ctx.fillStyle = 'rgba(255,255,255,0.15)'
    ctx.beginPath()
    ctx.ellipse(px + T2/2 - 6, py + H - 86, 8, 6, 0, 0, Math.PI * 2)
    ctx.fill()
  },

  // ── Outdoor tree (T2 × 128px) ─────────────────────────────────
  tree(ctx, px, py) {
    const H = TILE * 4  // 128px
    // Ground shadow
    ctx.fillStyle = 'rgba(0,0,0,0.18)'
    ctx.beginPath()
    ctx.ellipse(px + T2/2, py + H - 6, 22, 8, 0, 0, Math.PI * 2)
    ctx.fill()
    // Trunk
    ctx.fillStyle = '#7a4e20'
    ctx.fillRect(px + T2/2 - 8, py + H - 32, 16, 32)
    ctx.fillStyle = '#8a5e2a'
    ctx.fillRect(px + T2/2 - 6, py + H - 30, 12, 28)
    // Bark texture
    ctx.strokeStyle = '#6a4018'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(px + T2/2 - 3, py + H - 28); ctx.lineTo(px + T2/2 - 4, py + H - 10)
    ctx.moveTo(px + T2/2 + 3, py + H - 25); ctx.lineTo(px + T2/2 + 4, py + H - 8)
    ctx.stroke()
    // Canopy — multiple layered circles (Gather.town style)
    ctx.fillStyle = '#1f6b10'
    ctx.beginPath(); ctx.arc(px + T2/2, py + H - 40, 28, 0, Math.PI*2); ctx.fill()
    ctx.fillStyle = '#2a8018'
    ctx.beginPath(); ctx.arc(px + T2/2, py + H - 56, 26, 0, Math.PI*2); ctx.fill()
    ctx.fillStyle = '#38a020'
    ctx.beginPath(); ctx.arc(px + T2/2, py + H - 70, 22, 0, Math.PI*2); ctx.fill()
    ctx.fillStyle = '#4abf28'
    ctx.beginPath(); ctx.arc(px + T2/2, py + H - 82, 18, 0, Math.PI*2); ctx.fill()
    ctx.fillStyle = '#5cd832'
    ctx.beginPath(); ctx.arc(px + T2/2, py + H - 92, 12, 0, Math.PI*2); ctx.fill()
    // Highlight blobs
    ctx.fillStyle = 'rgba(255,255,255,0.15)'
    ctx.beginPath(); ctx.arc(px + T2/2 - 8, py + H - 90, 7, 0, Math.PI*2); ctx.fill()
    ctx.beginPath(); ctx.arc(px + T2/2 + 10, py + H - 80, 5, 0, Math.PI*2); ctx.fill()
  },

  // ── Aquarium (T2 × T2) ─────────────────────────────────────────
  aquarium(ctx, px, py) {
    // Stand
    ctx.fillStyle = '#374151'
    ctx.fillRect(px + 6, py + T2 - 14, T2 - 12, 14)
    // Tank frame
    ctx.fillStyle = '#1e3a5f'
    ctx.fillRect(px + 2, py + 4, T2 - 4, T2 - 18)
    // Water
    ctx.fillStyle = '#1a5a80'
    ctx.fillRect(px + 4, py + 6, T2 - 8, T2 - 22)
    // Surface shimmer
    ctx.fillStyle = '#2d80a8'
    ctx.fillRect(px + 4, py + 6, T2 - 8, 6)
    ctx.fillStyle = 'rgba(255,255,255,0.2)'
    ctx.fillRect(px + 4, py + 6, T2 - 8, 2)
    // Sand
    ctx.fillStyle = '#c8b050'
    ctx.fillRect(px + 4, py + T2 - 30, T2 - 8, 8)
    ctx.fillStyle = '#d8c060'
    ctx.fillRect(px + 4, py + T2 - 30, T2 - 8, 3)
    // Seaweed
    ctx.fillStyle = '#20a040'
    for (let i = 0; i < 3; i++) {
      ctx.beginPath()
      ctx.moveTo(px + 12 + i * 16, py + T2 - 22)
      ctx.quadraticCurveTo(px + 8 + i * 16, py + T2 - 35, px + 12 + i * 16, py + T2 - 50)
      ctx.lineWidth = 2.5
      ctx.strokeStyle = '#28c050'
      ctx.stroke()
    }
    // Colorful fish
    // Fish 1 (orange)
    ctx.fillStyle = '#f97316'
    ctx.fillRect(px + 10, py + 20, 12, 6)
    ctx.fillStyle = '#fff'
    ctx.beginPath(); ctx.arc(px + 20, py + 22, 1.5, 0, Math.PI*2); ctx.fill()
    ctx.fillStyle = '#000'
    ctx.beginPath(); ctx.arc(px + 20, py + 22, 1, 0, Math.PI*2); ctx.fill()
    // Fish tail
    ctx.fillStyle = '#f97316'
    ctx.beginPath()
    ctx.moveTo(px + 10, py + 20); ctx.lineTo(px + 5, py + 17); ctx.lineTo(px + 5, py + 27); ctx.closePath(); ctx.fill()
    // Fish 2 (blue)
    ctx.fillStyle = '#60a5fa'
    ctx.fillRect(px + 38, py + 30, 10, 5)
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(px + 46, py + 32, 1.5, 0, Math.PI*2); ctx.fill()
    ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(px + 46, py + 32, 1, 0, Math.PI*2); ctx.fill()
    // Bubbles
    ctx.fillStyle = 'rgba(200,230,255,0.6)'
    ctx.beginPath(); ctx.arc(px + 14, py + 12, 2, 0, Math.PI*2); ctx.fill()
    ctx.beginPath(); ctx.arc(px + 28, py + 9, 1.5, 0, Math.PI*2); ctx.fill()
    ctx.beginPath(); ctx.arc(px + 46, py + 14, 2.5, 0, Math.PI*2); ctx.fill()
    // Tank glass reflection
    ctx.fillStyle = 'rgba(255,255,255,0.08)'
    ctx.fillRect(px + 4, py + 6, 5, T2 - 28)
  },

  // ── Server rack (T2/1.5 wide × T2 tall) ────────────────────────
  server_rack(ctx, px, py) {
    ctx.fillStyle = '#111827'
    ctx.fillRect(px + 8, py + 2, 48, T2 - 4)
    ctx.fillStyle = '#1f2937'
    ctx.fillRect(px + 10, py + 4, 44, T2 - 8)
    // Units
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = '#374151'
      ctx.fillRect(px + 12, py + 5 + i * 9, 40, 8)
      ctx.fillStyle = '#4b5563'
      ctx.fillRect(px + 13, py + 6 + i * 9, 30, 6)
      // LED indicators
      ctx.fillStyle = i % 3 === 0 ? '#22c55e' : '#3b82f6'
      ctx.beginPath(); ctx.arc(px + 48, py + 9 + i * 9, 2, 0, Math.PI*2); ctx.fill()
      ctx.fillStyle = '#10b981'
      ctx.beginPath(); ctx.arc(px + 44, py + 9 + i * 9, 1.5, 0, Math.PI*2); ctx.fill()
    }
    // Cable management at back
    ctx.fillStyle = '#6b7280'
    ctx.fillRect(px + 8, py + T2 - 10, 8, 8)
  },

  // ── Large monitoring screen ────────────────────────────────────
  monitor_large(ctx, px, py) {
    ctx.fillStyle = '#111827'
    ctx.fillRect(px + 4, py + 4, T2 - 8, T2 - 18)
    ctx.fillStyle = '#0d1a2e'
    ctx.fillRect(px + 6, py + 6, T2 - 12, T2 - 22)
    // Dashboard graphs
    ctx.fillStyle = '#1d4ed8'
    ctx.fillRect(px + 8, py + 8, 22, 12)
    ctx.fillStyle = '#0f766e'
    ctx.fillRect(px + 32, py + 8, 22, 12)
    // Bar graph
    const bars = [8, 14, 10, 16, 12, 18]
    bars.forEach((h, i) => {
      ctx.fillStyle = `hsl(${200 + i*20}, 70%, 60%)`
      ctx.fillRect(px + 8 + i * 9, py + 24, 7, h)
    })
    // Stand
    ctx.fillStyle = '#374151'
    ctx.fillRect(px + T2/2 - 6, py + T2 - 14, 12, 8)
    ctx.fillRect(px + T2/2 - 12, py + T2 - 8, 24, 4)
  },

  // ── Whiteboard (T2 × 96px) ─────────────────────────────────────
  whiteboard(ctx, px, py) {
    // Frame
    ctx.fillStyle = '#6b7280'
    ctx.fillRect(px + 4, py + 4, T2 - 8, 56)
    // Surface
    ctx.fillStyle = '#f8fafc'
    ctx.fillRect(px + 6, py + 6, T2 - 12, 52)
    // Drawings
    ctx.strokeStyle = '#2563eb'; ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(px + 10, py + 14); ctx.lineTo(px + 28, py + 22)
    ctx.lineTo(px + T2 - 12, py + 14); ctx.stroke()
    ctx.fillStyle = '#2563eb'
    ctx.fillRect(px + 10, py + 25, 32, 2)
    ctx.fillRect(px + 10, py + 30, 24, 2)
    ctx.strokeStyle = '#dc2626'; ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(px + 50, py + 22, 10, 0, Math.PI*2); ctx.stroke()
    ctx.fillStyle = '#16a34a'
    ctx.fillRect(px + 10, py + 36, 18, 2)
    ctx.fillRect(px + 10, py + 41, 30, 2)
    ctx.fillRect(px + 10, py + 46, 22, 2)
    // Tray + markers
    ctx.fillStyle = '#9ca3af'
    ctx.fillRect(px + 6, py + 56, T2 - 12, 6)
    ctx.fillStyle = '#dc2626'; ctx.fillRect(px + 10, py + 57, 8, 4)
    ctx.fillStyle = '#2563eb'; ctx.fillRect(px + 20, py + 57, 8, 4)
    ctx.fillStyle = '#16a34a'; ctx.fillRect(px + 30, py + 57, 8, 4)
    // Stand
    ctx.fillStyle = '#4b5563'
    ctx.fillRect(px + T2/2 - 6, py + 62, 12, 24)
    ctx.fillRect(px + T2/2 - 16, py + 84, 32, 6)
  },

  // ── Coffee machine ────────────────────────────────────────────
  coffee(ctx, px, py) {
    ctx.fillStyle = '#1a1a1a'
    ctx.fillRect(px + 8, py + 8, T2 - 16, T2 - 12)
    ctx.fillStyle = '#2d2d2d'
    ctx.fillRect(px + 10, py + 10, T2 - 20, T2 - 16)
    // Display
    ctx.fillStyle = '#052e16'
    ctx.fillRect(px + 12, py + 12, 24, 14)
    ctx.fillStyle = '#22c55e'
    ctx.fillRect(px + 14, py + 14, 16, 2)
    ctx.fillRect(px + 14, py + 18, 10, 2)
    // Water tank (visible top)
    ctx.fillStyle = '#bfdbfe'
    ctx.fillRect(px + 38, py + 10, 14, 20)
    ctx.fillStyle = '#93c5fd'
    ctx.fillRect(px + 39, py + 11, 12, 4)
    // Cup holder area
    ctx.fillStyle = '#111'
    ctx.fillRect(px + 16, py + T2 - 20, 24, 10)
    // Cup
    ctx.fillStyle = '#fff'
    ctx.fillRect(px + 22, py + T2 - 24, 10, 12)
    ctx.fillStyle = '#6b3a1f'
    ctx.fillRect(px + 23, py + T2 - 23, 8, 9)
    // Steam
    ctx.strokeStyle = 'rgba(220,220,220,0.5)'
    ctx.lineWidth = 1.5
    ctx.beginPath(); ctx.moveTo(px + 25, py + T2 - 28); ctx.quadraticCurveTo(px + 22, py + T2-36, px + 25, py + T2 - 42); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(px + 30, py + T2 - 28); ctx.quadraticCurveTo(px + 33, py + T2-36, px + 30, py + T2 - 42); ctx.stroke()
  },

  // ── Fridge (T2 × 96px) ────────────────────────────────────────
  fridge(ctx, px, py) {
    const H = 96
    ctx.fillStyle = '#d1d5db'
    ctx.fillRect(px + 6, py + 4, T2 - 12, H - 8)
    ctx.fillStyle = '#e5e7eb'
    ctx.fillRect(px + 8, py + 6, T2 - 16, 30)  // freezer top
    ctx.fillStyle = '#f3f4f6'
    ctx.fillRect(px + 8, py + 38, T2 - 16, H - 46) // main
    ctx.fillStyle = '#9ca3af'
    ctx.fillRect(px + 6, py + 36, T2 - 12, 4)  // divider
    // Handles
    ctx.fillStyle = '#6b7280'
    ctx.fillRect(px + T2 - 14, py + 12, 4, 12)
    ctx.fillRect(px + T2 - 14, py + 48, 4, 14)
    // Dispenser
    ctx.fillStyle = '#60a5fa'
    ctx.fillRect(px + 10, py + H - 28, 14, 12)
    ctx.fillStyle = '#fff'
    ctx.fillRect(px + 12, py + H - 26, 10, 8)
  },

  // ── Kitchen counter ────────────────────────────────────────────
  counter(ctx, px, py) {
    // Cabinet
    ctx.fillStyle = '#e0e0e0'
    ctx.fillRect(px + 2, py + 16, T2 - 4, T2 - 18)
    ctx.fillStyle = '#f0f0f0'
    ctx.fillRect(px + 2, py + 16, T2 - 4, 8)
    // Sink basin
    ctx.fillStyle = '#b0c0c8'
    ctx.fillRect(px + 8, py + 22, T2 - 16, 24)
    ctx.fillStyle = '#90a8b8'
    ctx.fillRect(px + 9, py + 23, T2 - 18, 22)
    // Faucet
    ctx.fillStyle = '#9ca3af'
    ctx.fillRect(px + T2/2 - 3, py + 10, 6, 14)
    ctx.fillStyle = '#d1d5db'
    ctx.fillRect(px + T2/2 - 6, py + 8, 12, 4)
    // Cabinet handle
    ctx.fillStyle = '#9ca3af'
    ctx.fillRect(px + T2/2 - 8, py + T2 - 12, 16, 3)
  },

  // ── Microwave ─────────────────────────────────────────────────
  microwave(ctx, px, py) {
    ctx.fillStyle = '#1a1a1a'
    ctx.fillRect(px + 4, py + 14, T2 - 8, 36)
    ctx.fillStyle = '#0a0a0a'
    ctx.fillRect(px + 6, py + 16, 32, 32)
    ctx.fillStyle = '#374151'
    ctx.fillRect(px + 40, py + 16, 18, 32)
    ctx.fillStyle = '#22c55e'
    ctx.fillRect(px + 42, py + 18, 10, 4)
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = '#4b5563'
      ctx.fillRect(px + 42, py + 25 + i * 5, 10, 3)
    }
  },

  // ── Table ─────────────────────────────────────────────────────
  table(ctx, px, py) {
    // Legs
    ctx.fillStyle = '#8a6840'
    ctx.fillRect(px + 6, py + 34, 8, 16)
    ctx.fillRect(px + T2 - 14, py + 34, 8, 16)
    // Surface
    ctx.fillStyle = '#c0a060'
    ctx.fillRect(px + 2, py + 18, T2 - 4, 18)
    ctx.fillStyle = '#d0b070'
    ctx.fillRect(px + 2, py + 18, T2 - 4, 5)
    ctx.fillStyle = '#a08040'
    ctx.fillRect(px + 2, py + 32, T2 - 4, 4)
  },

  // ── Ping pong table (3×T2 wide × T2+20 tall) ─────────────────
  ping_pong(ctx, px, py) {
    const W = T2 * 3   // 192px
    const H = T2 + 12
    // Legs
    ctx.fillStyle = '#9ca3af'
    ctx.fillRect(px + 6, py + H - 14, 10, 14)
    ctx.fillRect(px + W - 16, py + H - 14, 10, 14)
    ctx.fillRect(px + W/2 - 5, py + H - 14, 10, 14)
    // Table top
    ctx.fillStyle = '#166534'
    ctx.fillRect(px + 4, py + 18, W - 8, H - 32)
    // Net
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(px + W/2 - 2, py + 18, 4, H - 32)
    // White edge lines
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'
    ctx.lineWidth = 2
    ctx.strokeRect(px + 8, py + 22, W - 16, H - 40)
    ctx.beginPath()
    ctx.moveTo(px + 8, py + 22 + (H-40)/2); ctx.lineTo(px + W - 8, py + 22 + (H-40)/2)
    ctx.stroke()
    // Ping pong ball
    ctx.fillStyle = '#fef08a'
    ctx.beginPath(); ctx.arc(px + W/4, py + 36, 5, 0, Math.PI*2); ctx.fill()
    ctx.strokeStyle = '#ca8a04'; ctx.lineWidth = 0.5; ctx.stroke()
    // Paddles
    ctx.fillStyle = '#dc2626'
    ctx.fillRect(px + 16, py + 8, 20, 10)
    ctx.fillStyle = '#1d4ed8'
    ctx.fillRect(px + W - 36, py + 8, 20, 10)
    ctx.fillStyle = '#7c2d12'
    ctx.fillRect(px + 22, py + 16, 8, 6)
    ctx.fillStyle = '#1e3a8a'
    ctx.fillRect(px + W - 30, py + 16, 8, 6)
  },

  // ── Arcade machine (T2 × 128px) ───────────────────────────────
  arcade(ctx, px, py) {
    const H = TILE * 4  // 128px
    ctx.fillStyle = '#1e0a3a'
    ctx.fillRect(px + 6, py + 2, T2 - 12, H - 2)
    // Marquee header
    ctx.fillStyle = '#7c3aed'
    ctx.fillRect(px + 8, py + 4, T2 - 16, 14)
    ctx.fillStyle = '#a78bfa'
    for (let i = 0; i < 5; i++) {
      ctx.beginPath(); ctx.arc(px + 14 + i * 9, py + 11, 2, 0, Math.PI*2); ctx.fill()
    }
    // Screen
    ctx.fillStyle = '#050510'
    ctx.fillRect(px + 8, py + 20, T2 - 16, 36)
    // Game content
    ctx.fillStyle = '#22c55e'
    ctx.fillRect(px + 14, py + 25, 8, 5)
    ctx.fillRect(px + 26, py + 27, 8, 5)
    ctx.fillRect(px + 14, py + 34, 8, 5)
    ctx.fillStyle = '#f59e0b'
    ctx.fillRect(px + 24, py + 32, 4, 8)
    ctx.fillStyle = '#ef4444'
    ctx.fillRect(px + 32, py + 24, 12, 3)
    ctx.fillStyle = '#60a5fa'
    ctx.fillRect(px + 18, py + 44, 16, 2)  // ground line
    // Control panel
    ctx.fillStyle = '#2d1a4a'
    ctx.fillRect(px + 8, py + 58, T2 - 16, 28)
    ctx.fillStyle = '#dc2626'
    ctx.beginPath(); ctx.arc(px + 16, py + 68, 6, 0, Math.PI*2); ctx.fill()
    ctx.fillStyle = '#2563eb'
    ctx.beginPath(); ctx.arc(px + 30, py + 70, 5, 0, Math.PI*2); ctx.fill()
    ctx.fillStyle = '#16a34a'
    ctx.beginPath(); ctx.arc(px + 44, py + 66, 5, 0, Math.PI*2); ctx.fill()
    // Joystick
    ctx.fillStyle = '#1f2937'
    ctx.fillRect(px + 20, py + 78, 6, 8)
    ctx.fillStyle = '#374151'
    ctx.beginPath(); ctx.arc(px + 23, py + 77, 5, 0, Math.PI*2); ctx.fill()
    // Coin slot
    ctx.fillStyle = '#6b7280'
    ctx.fillRect(px + 16, py + H - 22, 32, 6)
    ctx.fillStyle = '#374151'
    ctx.fillRect(px + 28, py + H - 20, 8, 4)
  },

  // ── Bed (T2 × 80px) ───────────────────────────────────────────
  bed(ctx, px, py) {
    const H = 80
    // Bed frame
    ctx.fillStyle = '#7a4e20'
    ctx.fillRect(px + 2, py + 8, T2 - 4, H - 8)
    // Mattress base
    ctx.fillStyle = '#e8e0d0'
    ctx.fillRect(px + 4, py + 10, T2 - 8, H - 12)
    // Pillow
    ctx.fillStyle = '#f8f8f0'
    ctx.fillRect(px + 6, py + 12, 22, 16)
    ctx.fillStyle = '#eeeee8'
    ctx.fillRect(px + 8, py + 14, 18, 12)
    ctx.fillStyle = '#d0d0c8'
    ctx.fillRect(px + 10, py + 16, 14, 8)  // pillow center
    // Blanket
    ctx.fillStyle = '#4f46e5'
    ctx.fillRect(px + 4, py + 28, T2 - 8, H - 36)
    ctx.fillStyle = '#6366f1'
    ctx.fillRect(px + 4, py + 28, T2 - 8, 8)  // folded edge
    // Blanket pattern
    ctx.strokeStyle = 'rgba(255,255,255,0.12)'
    ctx.lineWidth = 1
    ctx.strokeRect(px + 8, py + 32, T2 - 16, H - 44)
    // Headboard
    ctx.fillStyle = '#6b4520'
    ctx.fillRect(px + 2, py + 4, T2 - 4, 8)
    ctx.fillStyle = '#8b5e30'
    ctx.fillRect(px + 4, py + 5, T2 - 8, 6)
    // Footboard
    ctx.fillStyle = '#6b4520'
    ctx.fillRect(px + 2, py + H - 4, T2 - 4, 4)
  },

  // ── Nightstand (TILE × TILE) ───────────────────────────────────
  nightstand(ctx, px, py) {
    ctx.fillStyle = '#7a4e20'
    ctx.fillRect(px + 4, py + 18, T2/2, 14)
    ctx.fillStyle = '#8a5e30'
    ctx.fillRect(px + 4, py + 18, T2/2, 4)
    ctx.fillStyle = '#6b3e14'
    ctx.fillRect(px + 4, py + 30, T2/2, 2)  // drawer gap
    // Lamp on top
    ctx.fillStyle = '#fbbf24'
    ctx.fillRect(px + 8, py + 6, 16, 12)
    ctx.fillStyle = '#f59e0b'
    ctx.fillRect(px + 9, py + 7, 14, 9)
    ctx.fillStyle = '#9ca3af'
    ctx.fillRect(px + 13, py + 17, 4, 2)
    // Glow
    ctx.fillStyle = 'rgba(251,191,36,0.15)'
    ctx.beginPath(); ctx.arc(px + 15, py + 12, 10, 0, Math.PI*2); ctx.fill()
  },

  // ── Lamp (T2/2 × 96px) ────────────────────────────────────────
  lamp(ctx, px, py) {
    // Base
    ctx.fillStyle = '#4b5563'
    ctx.fillRect(px + 12, py + 80, 16, 6)
    ctx.fillRect(px + 16, py + 76, 8, 6)
    // Pole
    ctx.fillStyle = '#6b7280'
    ctx.fillRect(px + 19, py + 24, 3, 52)
    // Shade
    ctx.fillStyle = '#fde047'
    ctx.fillRect(px + 6, py + 10, 28, 16)
    ctx.fillStyle = '#f59e0b'
    ctx.fillRect(px + 7, py + 12, 26, 10)
    // Glow
    ctx.fillStyle = 'rgba(253,224,71,0.25)'
    ctx.beginPath(); ctx.arc(px + 20, py + 40, 20, 0, Math.PI*2); ctx.fill()
    ctx.fillStyle = 'rgba(253,224,71,0.15)'
    ctx.beginPath(); ctx.arc(px + 20, py + 50, 28, 0, Math.PI*2); ctx.fill()
  },

  // ── TV (T2 × T2) ──────────────────────────────────────────────
  tv(ctx, px, py) {
    ctx.fillStyle = '#111827'
    ctx.fillRect(px + 2, py + 4, T2 - 4, T2 - 18)
    ctx.fillStyle = '#0d1520'
    ctx.fillRect(px + 4, py + 6, T2 - 8, T2 - 22)
    // Show content
    ctx.fillStyle = '#1d4ed8'
    ctx.fillRect(px + 4, py + 6, T2 - 8, 14)
    ctx.fillStyle = '#60a5fa'
    ctx.fillRect(px + 8, py + 9, 20, 4)
    ctx.fillStyle = '#0f172a'
    ctx.fillRect(px + 4, py + 20, T2 - 8, T2 - 26)
    // Thumbnails
    const tvc = ['#ef4444','#3b82f6','#22c55e','#f59e0b']
    tvc.forEach((c, i) => {
      ctx.fillStyle = c
      ctx.fillRect(px + 6 + (i%2)*28, py + 22 + Math.floor(i/2)*12, 24, 10)
    })
    // Stand
    ctx.fillStyle = '#374151'
    ctx.fillRect(px + T2/2 - 7, py + T2 - 14, 14, 8)
    ctx.fillRect(px + T2/2 - 14, py + T2 - 8, 28, 4)
  },

  // ── Vending machine (T2 × 128px) ─────────────────────────────
  vending(ctx, px, py) {
    const H = TILE * 4  // 128px
    ctx.fillStyle = '#b91c1c'
    ctx.fillRect(px + 6, py + 2, T2 - 12, H - 4)
    // Header with logo
    ctx.fillStyle = '#dc2626'
    ctx.fillRect(px + 8, py + 4, T2 - 16, 18)
    ctx.fillStyle = '#fde047'
    ctx.fillRect(px + 10, py + 6, T2 - 20, 12)
    ctx.fillStyle = '#dc2626'
    ctx.font = `bold ${8}px sans-serif`
    ctx.textAlign = 'center'
    ctx.fillText('SNACKS', (px + T2/2), py + 16)
    // Display window
    ctx.fillStyle = '#bfdbfe'
    ctx.fillRect(px + 8, py + 24, T2 - 16, 60)
    ctx.fillStyle = 'rgba(191,219,254,0.4)'
    ctx.fillRect(px + 9, py + 25, 6, 58)  // glass reflection
    // Snack rows (5 rows × 3 items)
    const snackColors = ['#f59e0b','#10b981','#3b82f6','#ec4899','#8b5cf6']
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 3; col++) {
        ctx.fillStyle = snackColors[row]
        ctx.fillRect(px + 10 + col * 16, py + 26 + row * 11, 13, 9)
        ctx.fillStyle = 'rgba(255,255,255,0.2)'
        ctx.fillRect(px + 10 + col * 16, py + 26 + row * 11, 13, 3)
      }
    }
    // Dispenser slot
    ctx.fillStyle = '#7f1d1d'
    ctx.fillRect(px + 8, py + 86, T2 - 16, 12)
    ctx.fillStyle = '#1f2937'
    ctx.fillRect(px + 10, py + 88, T2 - 20, 8)
    // Button panel
    ctx.fillStyle = '#1f2937'
    ctx.fillRect(px + 8, py + 100, T2 - 16, 22)
    ctx.fillStyle = '#22c55e'
    ctx.beginPath(); ctx.arc(px + T2/2, py + 108, 6, 0, Math.PI*2); ctx.fill()
    ctx.fillStyle = '#374151'
    ctx.fillRect(px + 10, py + 116, T2 - 20, 4)
  },

  // ── Water cooler (T2/2 × 96px) ────────────────────────────────
  water_cooler(ctx, px, py) {
    // Tank
    ctx.fillStyle = '#bfdbfe'
    ctx.fillRect(px + 14, py + 4, 28, 26)
    ctx.fillStyle = '#93c5fd'
    ctx.fillRect(px + 15, py + 5, 26, 6)
    ctx.fillStyle = '#60a5fa'
    ctx.fillRect(px + 16, py + 6, 24, 22)
    ctx.fillStyle = '#374151'
    ctx.fillRect(px + 18, py + 28, 20, 6)  // cap/neck
    // Body
    ctx.fillStyle = '#f3f4f6'
    ctx.fillRect(px + 10, py + 34, 36, 46)
    ctx.fillStyle = '#e5e7eb'
    ctx.fillRect(px + 10, py + 34, 36, 5)
    // Taps
    ctx.fillStyle = '#3b82f6'
    ctx.fillRect(px + 12, py + 46, 10, 8)
    ctx.fillStyle = '#2563eb'
    ctx.fillRect(px + 14, py + 47, 6, 6)
    ctx.fillStyle = '#ef4444'
    ctx.fillRect(px + 34, py + 46, 10, 8)
    ctx.fillStyle = '#dc2626'
    ctx.fillRect(px + 36, py + 47, 6, 6)
    // Cup dispenser
    ctx.fillStyle = '#d1d5db'
    ctx.fillRect(px + 18, py + 58, 20, 16)
    // Drip tray
    ctx.fillStyle = '#9ca3af'
    ctx.fillRect(px + 12, py + 72, 32, 5)
  },

  // ── Trophy ────────────────────────────────────────────────────
  trophy(ctx, px, py) {
    ctx.fillStyle = '#b45309'
    ctx.fillRect(px + 22, py + 46, 20, 12)  // base
    ctx.fillRect(px + 26, py + 36, 12, 12)  // stem
    ctx.fillStyle = '#d97706'
    ctx.fillRect(px + 18, py + 12, 28, 26)  // cup
    ctx.fillStyle = '#f59e0b'
    ctx.fillRect(px + 20, py + 14, 24, 22)  // cup face
    ctx.fillStyle = '#fbbf24'
    ctx.fillRect(px + 22, py + 16, 20, 14)  // cup highlight
    ctx.fillStyle = '#d97706'
    ctx.fillRect(px + 10, py + 20, 10, 10)  // handle L
    ctx.fillRect(px + 44, py + 20, 10, 10)  // handle R
    // Star
    ctx.fillStyle = '#fde047'
    ctx.font = `${14}px sans-serif`
    ctx.textAlign = 'center'
    ctx.fillText('★', px + T2/2, py + 30)
  },

  // ── Painting ──────────────────────────────────────────────────
  painting(ctx, px, py) {
    ctx.fillStyle = '#4a3820'
    ctx.fillRect(px + 6, py + 4, T2 - 12, T2 - 10)
    ctx.fillStyle = '#3b6b8f'
    ctx.fillRect(px + 9, py + 7, T2 - 18, T2 - 18)
    // Abstract art
    ctx.fillStyle = '#f97316'
    ctx.beginPath(); ctx.arc(px + 28, py + 24, 12, 0, Math.PI*2); ctx.fill()
    ctx.fillStyle = '#fde68a'
    ctx.fillRect(px + 38, py + 12, 10, 10)
    ctx.fillStyle = '#4ade80'
    ctx.fillRect(px + 12, py + 32, 14, 8)
    ctx.fillStyle = 'rgba(255,255,255,0.2)'
    ctx.beginPath(); ctx.arc(px + 22, py + 20, 5, 0, Math.PI*2); ctx.fill()
  },

  // ── Bulletin board (T2 × T2) ──────────────────────────────────
  bulletin(ctx, px, py) {
    ctx.fillStyle = '#6b4010'
    ctx.fillRect(px + 2, py + 4, T2 - 4, T2 - 8)
    ctx.fillStyle = '#92580a'
    ctx.fillRect(px + 4, py + 6, T2 - 8, T2 - 12)
    // Notes
    ctx.fillStyle = '#fde047'; ctx.fillRect(px + 6, py + 8, 22, 18)
    ctx.fillStyle = '#86efac'; ctx.fillRect(px + 32, py + 8, 22, 18)
    ctx.fillStyle = '#fca5a5'; ctx.fillRect(px + 6, py + 30, 22, 18)
    ctx.fillStyle = '#93c5fd'; ctx.fillRect(px + 32, py + 30, 22, 18)
    // Note content lines
    ctx.fillStyle = 'rgba(0,0,0,0.3)'
    ctx.fillRect(px + 8, py + 12, 14, 2); ctx.fillRect(px + 8, py + 16, 10, 2)
    ctx.fillRect(px + 34, py + 12, 14, 2); ctx.fillRect(px + 34, py + 16, 10, 2)
    // Pins
    ctx.fillStyle = '#dc2626'
    ctx.beginPath(); ctx.arc(px + 17, py + 9, 3, 0, Math.PI*2); ctx.fill()
    ctx.fillStyle = '#2563eb'
    ctx.beginPath(); ctx.arc(px + 43, py + 9, 3, 0, Math.PI*2); ctx.fill()
    ctx.fillStyle = '#16a34a'
    ctx.beginPath(); ctx.arc(px + 17, py + 31, 3, 0, Math.PI*2); ctx.fill()
    ctx.fillStyle = '#9333ea'
    ctx.beginPath(); ctx.arc(px + 43, py + 31, 3, 0, Math.PI*2); ctx.fill()
  },

  // ── Flower bed (T2 × T2) ──────────────────────────────────────
  flower_bed(ctx, px, py) {
    ctx.fillStyle = '#5a3a1a'
    ctx.fillRect(px + 4, py + 36, T2 - 8, 22)
    const colors = ['#ef4444','#f97316','#fbbf24','#ec4899','#8b5cf6','#22c55e']
    for (let i = 0; i < 6; i++) {
      const fx = px + 6 + i * 9
      ctx.fillStyle = '#16a34a'
      ctx.fillRect(fx + 2, py + 20, 4, 18)
      ctx.fillStyle = colors[i]
      ctx.beginPath(); ctx.arc(fx + 4, py + 14, 8, 0, Math.PI*2); ctx.fill()
      ctx.fillStyle = '#fde047'
      ctx.beginPath(); ctx.arc(fx + 4, py + 14, 3, 0, Math.PI*2); ctx.fill()
    }
  },

  // ── Outdoor bench (T2 × TILE) ─────────────────────────────────
  bench(ctx, px, py) {
    ctx.fillStyle = '#92580a'
    ctx.fillRect(px + 4, py + 18, T2 - 8, 10)
    ctx.fillStyle = '#a86820'
    ctx.fillRect(px + 4, py + 18, T2 - 8, 4)
    ctx.fillStyle = '#6b4010'
    ctx.fillRect(px + 8, py + 26, 8, 14)
    ctx.fillRect(px + T2 - 16, py + 26, 8, 14)
  },

  // ── Dog (outdoor) ─────────────────────────────────────────────
  dog(ctx, px, py) {
    // Body
    ctx.fillStyle = '#d4a050'
    ctx.fillRect(px + 8, py + 34, 28, 18)
    // Head
    ctx.fillStyle = '#d4a050'
    ctx.beginPath(); ctx.arc(px + 42, py + 36, 12, 0, Math.PI*2); ctx.fill()
    // Ear
    ctx.fillStyle = '#b07838'
    ctx.fillRect(px + 46, py + 24, 8, 10)
    // Eye
    ctx.fillStyle = '#1a1a1a'
    ctx.beginPath(); ctx.arc(px + 46, py + 32, 2, 0, Math.PI*2); ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.beginPath(); ctx.arc(px + 47, py + 31, 1, 0, Math.PI*2); ctx.fill()
    // Nose
    ctx.fillStyle = '#333'
    ctx.fillRect(px + 51, py + 34, 4, 3)
    // Tail
    ctx.strokeStyle = '#d4a050'; ctx.lineWidth = 4
    ctx.beginPath()
    ctx.moveTo(px + 8, py + 38); ctx.quadraticCurveTo(px + 0, py + 24, px + 6, py + 16)
    ctx.stroke()
    // Legs
    ctx.fillStyle = '#c09040'
    ctx.fillRect(px + 12, py + 50, 8, 14)
    ctx.fillRect(px + 24, py + 50, 8, 14)
    ctx.fillRect(px + 34, py + 50, 8, 14)
  },

  // ── Wall window (horizontal, draws on top wall tile) ──────────
  window_top(ctx, px, py) {
    // Window recess
    ctx.fillStyle = '#7a6a58'
    ctx.fillRect(px + 2, py + 2, T2 - 4, TILE - 4)
    // Glass
    ctx.fillStyle = '#b8d8f0'
    ctx.fillRect(px + 4, py + 4, T2 - 8, TILE - 8)
    // Sky reflection gradient
    ctx.fillStyle = '#d8eef8'
    ctx.fillRect(px + 4, py + 4, T2 - 8, (TILE - 8) / 3)
    // Window panes
    ctx.strokeStyle = '#8aaccf'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(px + T2/2, py + 4); ctx.lineTo(px + T2/2, py + TILE - 4)
    ctx.moveTo(px + 4, py + TILE/2); ctx.lineTo(px + T2 - 4, py + TILE/2)
    ctx.stroke()
    // Highlight
    ctx.fillStyle = 'rgba(255,255,255,0.4)'
    ctx.fillRect(px + 6, py + 5, 8, 4)
    // Frame border
    ctx.strokeStyle = '#9a8a70'
    ctx.lineWidth = 2
    ctx.strokeRect(px + 3, py + 3, T2 - 6, TILE - 6)
  },

  // ── Trash bin ─────────────────────────────────────────────────
  trash(ctx, px, py) {
    ctx.fillStyle = '#4b5563'
    ctx.fillRect(px + 16, py + 26, 28, 30)
    ctx.fillStyle = '#374151'
    ctx.fillRect(px + 14, py + 20, 32, 10)
    ctx.fillStyle = '#6b7280'
    ctx.fillRect(px + 18, py + 27, 24, 3)
    ctx.strokeStyle = '#9ca3af'; ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(px + 22, py + 20); ctx.arc(px + T2/2, py + 20, 8, Math.PI, 0)
    ctx.stroke()
  },
}

// ── Render static background ──────────────────────────────────────
let bgBuffer = null

export function renderBackground() {
  const w = COLS * TILE
  const h = ROWS * TILE
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const ctx = c.getContext('2d')
  ctx.imageSmoothingEnabled = false

  // 1. Draw all tiles
  for (let r = 0; r < ROWS; r++)
    for (let col = 0; col < COLS; col++)
      drawTile(ctx, tileGrid[r][col], col * TILE, r * TILE, col, r)

  // 2. Draw furniture
  FURNITURE.forEach(f => {
    const fn = FD[f.type]
    if (fn) fn(ctx, f.x * TILE, f.y * TILE)
  })

  bgBuffer = c
  return c
}

export function getBackground() {
  if (!bgBuffer) renderBackground()
  return bgBuffer
}

// ── Draw a desk dynamically (per active agent) ────────────────────
export function drawDesk(ctx, px, py) {
  FD.desk(ctx, px, py)
}

// ── Draw a sprite (character frame) ───────────────────────────────
// Feet = bottom of sprite aligned to tile bottom
export function drawSprite(ctx, frame, x, y) {
  ctx.drawImage(frame,
    x + (TILE - SPRITE_W) / 2,  // center horizontally
    y + TILE - SPRITE_H           // align feet to tile bottom
  )
}

// ── Name label (pill above character's head) ─────────────────────
export function drawNameLabel(ctx, name, x, y, color) {
  const cx = x + TILE / 2
  // Head top is approx at: y + TILE - SPRITE_H + SPRITE_H * 0.12 (head starts ~12% from sprite top)
  const ty = y + TILE - SPRITE_H - 4
  ctx.font = 'bold 10px Inter, system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'bottom'
  const tw = ctx.measureText(name).width + 12
  // Dark pill background
  ctx.fillStyle = 'rgba(10,10,20,0.75)'
  ctx.beginPath(); ctx.roundRect(cx - tw/2, ty - 13, tw, 13, 4); ctx.fill()
  // Colored text
  ctx.fillStyle = color || '#f0f0f0'
  ctx.fillText(name, cx, ty)
}

// ── Speech / thought bubble ───────────────────────────────────────
export function drawSpeechBubble(ctx, text, x, y, color, type = 'speech') {
  const cx = x + TILE / 2
  // Position above name label
  const by = y + TILE - SPRITE_H - 22
  ctx.font = 'bold 10px Inter, system-ui, sans-serif'
  ctx.textAlign = 'center'
  const tw = Math.max(ctx.measureText(text).width + 14, 32)
  const bh = 18

  if (type === 'thought') {
    ctx.fillStyle = 'rgba(255,255,255,0.94)'
    ctx.beginPath(); ctx.roundRect(cx - tw/2, by - bh - 2, tw, bh, 8); ctx.fill()
    ctx.strokeStyle = 'rgba(0,0,0,0.12)'; ctx.lineWidth = 1; ctx.stroke()
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = 'rgba(255,255,255,0.9)'
      ctx.beginPath(); ctx.arc(cx - 3 + i * 5, by + 3, 2.5 - i * 0.5, 0, Math.PI * 2); ctx.fill()
    }
    ctx.fillStyle = color || '#374151'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, cx, by - bh/2 - 2)
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.96)'
    ctx.beginPath(); ctx.roundRect(cx - tw/2, by - bh - 4, tw, bh, 6); ctx.fill()
    ctx.strokeStyle = color || 'rgba(0,0,0,0.12)'; ctx.lineWidth = 1.5; ctx.stroke()
    ctx.fillStyle = 'rgba(255,255,255,0.96)'
    ctx.beginPath()
    ctx.moveTo(cx - 5, by - 4); ctx.lineTo(cx + 5, by - 4); ctx.lineTo(cx, by)
    ctx.closePath(); ctx.fill()
    ctx.fillStyle = color || '#1f2937'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, cx, by - bh/2 - 4)
  }
}

// ── Room label badges ─────────────────────────────────────────────
const ROOM_INFO = {
  ceo:       { label: '🏢 CEO Office',   color: '#7c3aed', bg: 'rgba(124,58,237,0.15)' },
  conf:      { label: '🤝 Conference',   color: '#b45309', bg: 'rgba(180,83,9,0.15)' },
  kitchen:   { label: '☕ Kitchen',      color: '#dc2626', bg: 'rgba(220,38,38,0.12)' },
  server:    { label: '🖥️ Server Room',  color: '#0891b2', bg: 'rgba(8,145,178,0.12)' },
  workspace: { label: '💻 Product Team', color: '#1d4ed8', bg: 'rgba(29,78,216,0.12)' },
  lounge:    { label: '🛋️ Lounge',       color: '#059669', bg: 'rgba(5,150,105,0.12)' },
  cx_team:   { label: '🎧 CX Team',      color: '#0e7490', bg: 'rgba(14,116,144,0.12)' },
  library:   { label: '📚 Library',      color: '#92400e', bg: 'rgba(146,64,14,0.12)' },
  gaming:    { label: '🎮 Game Room',    color: '#b91c1c', bg: 'rgba(185,28,28,0.12)' },
  rest:      { label: '😴 Rest Zone',    color: '#6d28d9', bg: 'rgba(109,40,217,0.12)' },
  vending:   { label: '🥤 Vending',      color: '#475569', bg: 'rgba(71,85,105,0.12)' },
}

export function drawRoomLabels(ctx, rooms) {
  rooms.forEach(({ x, y, w, h, zone }) => {
    const info = ROOM_INFO[zone]
    if (!info) return

    const cx = (x + w / 2) * TILE
    const labelY = (y + 1) * TILE + 6

    ctx.font = 'bold 12px Inter, "Segoe UI", system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'

    const tw = ctx.measureText(info.label).width + 20
    const th = 20

    // Pill background
    ctx.fillStyle = info.bg
    ctx.beginPath(); ctx.roundRect(cx - tw/2, labelY - th/2, tw, th, th/2); ctx.fill()
    // Border
    ctx.strokeStyle = info.color + '60'
    ctx.lineWidth = 1
    ctx.beginPath(); ctx.roundRect(cx - tw/2, labelY - th/2, tw, th, th/2); ctx.stroke()
    // Label text
    ctx.fillStyle = info.color
    ctx.fillText(info.label, cx, labelY)
  })
}
