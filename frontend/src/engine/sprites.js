/**
 * sprites.js — Gather.town-style pixel-art characters
 *
 * Art canvas: 20 × 32 pixels, rendered at 3× scale = 60 × 96 px output.
 * At TILE=32, characters are ~1.9 tiles wide and 3 tiles tall —
 * matching the Gather.town proportion where characters clearly stand out.
 */

const SC = 3           // pixel scale (each dot = 3×3 screen pixels)
const AW = 20          // art width in pixels
const AH = 32          // art height
export const SPRITE_W = AW * SC   // 60
export const SPRITE_H = AH * SC   // 96

function newCanvas() {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(SPRITE_W, SPRITE_H)
  const c = document.createElement('canvas')
  c.width = SPRITE_W; c.height = SPRITE_H; return c
}

// Draw one "art pixel" (SC × SC screen pixels)
function px(ctx, ax, ay, color, w = 1, h = 1) {
  ctx.fillStyle = color
  ctx.fillRect(ax * SC, ay * SC, w * SC, h * SC)
}

// ── Character drawing ─────────────────────────────────────────────
function drawChar(ctx, pal, facing, frame, opts = {}) {
  const { skin, hair, shirt, pants } = pal
  const shoe  = '#2d2d2d'
  const { sitting = false, sleeping = false, typing = false, walkPhase = 0 } = opts

  // Drop shadow
  ctx.fillStyle = 'rgba(0,0,0,0.18)'
  ctx.beginPath()
  ctx.ellipse(10 * SC, 31 * SC, 7 * SC, 2.5 * SC, 0, 0, Math.PI * 2)
  ctx.fill()

  // ── Sleeping pose ──────────────────────────────────────────────
  if (sleeping) {
    px(ctx, 2, 22, skin,  10, 3)  // body
    px(ctx, 2, 22, shirt,  5, 3)
    px(ctx, 7, 22, pants,  5, 3)
    px(ctx, 13, 20, skin,  5, 6)  // head on side
    px(ctx, 13, 19, hair,  5, 3)
    px(ctx, 13, 20, hair,  1, 4)  // side hair
    // ZZZ
    const a = 0.4 + 0.6 * (frame % 2)
    ctx.font = `bold ${SC * 3}px sans-serif`
    ctx.fillStyle = `rgba(80,160,255,${a})`
    ctx.textAlign = 'left'
    ctx.fillText('z', 15 * SC, 16 * SC)
    ctx.font = `bold ${SC * 4}px sans-serif`
    ctx.fillText('Z', 13 * SC, 11 * SC)
    return
  }

  // ── Sitting ────────────────────────────────────────────────────
  if (sitting) {
    const sy = 18
    // Legs bent
    px(ctx, 5, sy,   pants, 3, 4);  px(ctx, 10, sy, pants, 3, 4)
    px(ctx, 5, sy+4, shoe,  3, 2);  px(ctx, 10, sy+4, shoe, 3, 2)
    // Torso
    px(ctx, 4, sy - 9, shirt, 12, 9)
    // Collar
    px(ctx, 8, sy - 9, skin, 4, 2)
    // Arms
    if (typing) {
      const tb = frame % 2
      // Forearms extend forward (alternate up/down)
      px(ctx, 2, sy - 7, shirt, 3, 4);  px(ctx, 1, sy - 4 + tb, skin, 2, 3)
      px(ctx, 15, sy - 7, shirt, 3, 4); px(ctx, 17, sy - 3 - tb, skin, 2, 3)
    } else {
      px(ctx, 2, sy - 8, shirt, 3, 5); px(ctx, 2, sy - 3, skin, 3, 3)
      px(ctx, 15, sy - 8, shirt, 3, 5); px(ctx, 15, sy - 3, skin, 3, 3)
    }
    drawHead(ctx, pal, facing === 'up' ? 'up' : 'down', frame, sy - 18)
    return
  }

  // ── Standing / walking ─────────────────────────────────────────
  const lp = walkPhase % 4
  const legSwings = [[0, 0], [1, -1], [0, 0], [-1, 1]]  // [leftOffset, rightOffset] per phase
  const [lOff, rOff] = legSwings[lp]

  // Legs & shoes
  const lx = 5 + lOff
  const rx = 10 + rOff
  px(ctx, lx, 19, pants, 3, 8);  px(ctx, rx, 19, pants, 3, 8)
  px(ctx, lx - 1, 27, shoe,  4, 3)  // left shoe (slightly wider)
  px(ctx, rx - 1, 27, shoe,  4, 3)

  // Torso
  px(ctx, 4, 10, shirt, 12, 9)
  // Collar
  px(ctx, 8, 10, skin, 4, 2)
  // Shirt pocket (small detail)
  px(ctx, 5, 13, 'rgba(0,0,0,0.15)', 3, 2)

  // Arms (swing opposite legs)
  const armSwing = lp % 4
  const la = armSwing < 2 ? 0 : 1
  const ra = la === 0 ? 1 : 0
  px(ctx, 2, 11 + la, shirt, 3, 7);  px(ctx, 2, 18 + la, skin, 3, 3) // left arm/hand
  px(ctx, 15, 11 + ra, shirt, 3, 7); px(ctx, 15, 18 + ra, skin, 3, 3)

  // Head
  const bob = (lp === 1 || lp === 3) ? 0 : -1
  drawHead(ctx, pal, facing, frame, 0 + bob)
}

function drawHead(ctx, pal, facing, frame, oy = 0) {
  const { skin, hair } = pal

  if (facing === 'up') {
    // Back of head — all hair
    px(ctx, 5, 1 + oy, hair, 10, 9)
    // Ear nubs visible from behind
    px(ctx, 4, 4 + oy, skin, 2, 3)
    px(ctx, 14, 4 + oy, skin, 2, 3)
    px(ctx, 8, 10 + oy, skin, 4, 1) // neck
    return
  }

  // Front-ish face
  // Hair top
  px(ctx, 5, 1 + oy, hair, 10, 3)
  // Hair sides
  px(ctx, 4, 3 + oy, hair, 2, 6)
  px(ctx, 14, 3 + oy, hair, 2, 6)
  // Face
  px(ctx, 6, 2 + oy, skin, 8, 8)

  // Ears
  px(ctx, 4, 4 + oy, skin, 2, 3)
  px(ctx, 14, 4 + oy, skin, 2, 3)

  // Eyes
  const blink = (frame % 10 === 9)
  if (!blink) {
    if (facing === 'left') {
      px(ctx, 6, 5 + oy, '#1a1a1a', 1, 1)
      px(ctx, 9, 5 + oy, '#1a1a1a', 1, 1)
    } else if (facing === 'right') {
      px(ctx, 9, 5 + oy, '#1a1a1a', 1, 1)
      px(ctx, 12, 5 + oy, '#1a1a1a', 1, 1)
    } else {
      px(ctx, 7, 5 + oy, '#1a1a1a', 1, 1)
      px(ctx, 11, 5 + oy, '#1a1a1a', 1, 1)
    }
    // Eye shine
    const eyeShine = 'rgba(255,255,255,0.7)'
    px(ctx, facing === 'left' ? 6 : 7, 4 + oy, eyeShine, 1, 1)
  } else {
    // Closed eyes (blink line)
    px(ctx, 7, 5 + oy, '#1a1a1a', 2, 1)
    px(ctx, 11, 5 + oy, '#1a1a1a', 2, 1)
  }

  // Nose
  px(ctx, 9, 6 + oy, 'rgba(0,0,0,0.2)', 1, 1)

  // Smile (front facing only)
  if (facing === 'down') {
    ctx.strokeStyle = 'rgba(0,0,0,0.3)'
    ctx.lineWidth = SC * 0.7
    ctx.beginPath()
    ctx.arc(9 * SC, (7 + oy) * SC, 2.5 * SC, 0.15, Math.PI - 0.15)
    ctx.stroke()
  }

  // Neck
  px(ctx, 8, 9 + oy, skin, 4, 2)
}

// ── Build all frames for one palette ─────────────────────────────
function makeFrame(pal, facing, animFrame, opts) {
  const c = newCanvas()
  const ctx = c.getContext('2d')
  ctx.imageSmoothingEnabled = false
  drawChar(ctx, pal, facing, animFrame, opts)
  return c
}

export function buildSpriteSheet(pal) {
  const s = {}

  // Idle
  s.idle = [0, 1].map(f => makeFrame(pal, 'down', f, {}))

  // Walk (4 dirs × 4 frames)
  for (const dir of ['down', 'up', 'left', 'right']) {
    s[`walk_${dir}`] = [0, 1, 2, 3].map(f =>
      makeFrame(pal, dir, f, { walkPhase: f })
    )
  }

  // Sit + type at desk
  s.sit  = [makeFrame(pal, 'down', 0, { sitting: true })]
  s.type = [0, 1].map(f => makeFrame(pal, 'up', f, { sitting: true, typing: true }))

  // Sleep
  s.sleep = [0, 1].map(f => makeFrame(pal, 'down', f, { sleeping: true }))

  return s
}

// ── Cache ─────────────────────────────────────────────────────────
const _cache = new Map()
export function getSpriteSheet(idx, pal) {
  if (_cache.has(idx)) return _cache.get(idx)
  const s = buildSpriteSheet(pal)
  _cache.set(idx, s)
  return s
}
