// ── Map dimensions ────────────────────────────────────────────────
export const TILE = 32          // px per tile
export const COLS = 58          // map width  in tiles
export const ROWS = 38          // map height in tiles

// ── Tile type enum ────────────────────────────────────────────────
export const T = {
  VOID: 0,            // outside building (shows as grass)
  FLOOR: 1,           // warm cream hallway / corridor
  WALL_TOP: 2,
  WALL_LEFT: 3,
  WALL_RIGHT: 4,
  WALL_BOT: 5,
  CARPET_BLUE: 6,     // main workspace / product team
  CARPET_RED: 7,      // gaming room
  CARPET_GRN: 8,      // lounge / rest zone
  CARPET_PUR: 9,      // CEO office
  WOOD_FLOOR: 10,     // library / café
  TILE_FLOOR: 11,     // kitchen / vending area
  GRASS: 12,          // outdoor bright green
  WALL_CORNER_TL: 13,
  WALL_CORNER_TR: 14,
  WALL_CORNER_BL: 15,
  WALL_CORNER_BR: 16,
  PATH: 17,           // outdoor stone path
  CARPET_TEAL: 18,    // conference room / CX team
  CARPET_ORANGE: 19,  // server room / aquarium area
  GRASS_DARK: 20,     // darker outdoor grass (alternating)
}

// ── Room zone IDs ─────────────────────────────────────────────────
export const ZONE = {
  NONE:      'none',
  OUTDOOR:   'outdoor',
  HALLWAY:   'hallway',
  CEO:       'ceo',
  CONF:      'conf',
  KITCHEN:   'kitchen',
  SERVER:    'server',
  WORKSPACE: 'workspace',
  CX_TEAM:   'cx_team',
  LOUNGE:    'lounge',
  LIBRARY:   'library',
  GAMING:    'gaming',
  REST:      'rest',
  VENDING:   'vending',
}

// ── BFS directions ────────────────────────────────────────────────
export const DIRS = [
  { dx: 0, dy: -1 },
  { dx: 0, dy:  1 },
  { dx: -1, dy: 0 },
  { dx:  1, dy: 0 },
]

// ── Agent name list (index = palette index) ───────────────────────
export const AGENT_NAMES = [
  'Victor','Lisa','Alex','Priya','Marcus','Sam','Jordan','Felix',
  'Nova','Echo','Zara','Rex','Sage',
  'Max','Ivy','Blake','Finn','Aria','Dana',
  'Diana','Morgan',
]

// ── Per-character color palettes — bright & distinct ─────────────
export const CHAR_PALETTES = [
  { skin: '#f5c5a3', hair: '#3d2b1a', shirt: '#3b82f6', pants: '#1e40af' }, // Victor  — navy blue
  { skin: '#e8a585', hair: '#c04000', shirt: '#ec4899', pants: '#9d174d' }, // Lisa    — hot pink
  { skin: '#ffd8a8', hair: '#1a1a1a', shirt: '#10b981', pants: '#065f46' }, // Alex    — emerald
  { skin: '#c8825a', hair: '#2d1b06', shirt: '#f59e0b', pants: '#92400e' }, // Priya   — amber
  { skin: '#f0c090', hair: '#8b4513', shirt: '#6366f1', pants: '#3730a3' }, // Marcus  — indigo
  { skin: '#ffe0c8', hair: '#d4b000', shirt: '#ef4444', pants: '#991b1b' }, // Sam     — red
  { skin: '#d4905a', hair: '#1a0a00', shirt: '#8b5cf6', pants: '#5b21b6' }, // Jordan  — violet
  { skin: '#ffc8a8', hair: '#cc5500', shirt: '#06b6d4', pants: '#0e7490' }, // Felix   — cyan
  { skin: '#e8b090', hair: '#7b3f00', shirt: '#22c55e', pants: '#15803d' }, // Nova    — green
  { skin: '#f8d8b8', hair: '#8b0000', shirt: '#f97316', pants: '#c2410c' }, // Echo    — orange
  { skin: '#b87048', hair: '#0a0a0a', shirt: '#a855f7', pants: '#7e22ce' }, // Zara    — purple
  { skin: '#ffe8d0', hair: '#4a4a4a', shirt: '#14b8a6', pants: '#0f766e' }, // Rex     — teal
  { skin: '#e8c090', hair: '#c8a000', shirt: '#f43f5e', pants: '#be123c' }, // Sage    — rose
  { skin: '#f5c8a8', hair: '#2d5a1b', shirt: '#84cc16', pants: '#3f6212' }, // Max     — lime
  { skin: '#d08060', hair: '#1a0a20', shirt: '#fb923c', pants: '#9a3412' }, // Ivy     — amber-orange
  { skin: '#ffd0b0', hair: '#9b1b1b', shirt: '#60a5fa', pants: '#1d4ed8' }, // Blake   — sky blue
  { skin: '#c8905a', hair: '#3a2000', shirt: '#4ade80', pants: '#15803d' }, // Finn    — bright green
  { skin: '#f0c0a0', hair: '#6b2737', shirt: '#e879f9', pants: '#86198f' }, // Aria    — fuchsia
  { skin: '#e8b888', hair: '#1a2560', shirt: '#fbbf24', pants: '#b45309' }, // Dana    — golden
  { skin: '#f2d0b0', hair: '#4a1a6e', shirt: '#7c3aed', pants: '#4c1d95' }, // Diana  — deep violet
  { skin: '#d0a880', hair: '#1a3a1a', shirt: '#0ea5e9', pants: '#0369a1' }, // Morgan — sky
]
