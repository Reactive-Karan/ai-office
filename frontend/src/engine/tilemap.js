/**
 * tilemap.js — 58 × 38 tile office map
 *
 * Layout (left → right, top → bottom):
 *
 * cols 0-7   : OUTDOOR  (grass, trees, stone path to entrance)
 * cols 8-57  : BUILDING
 *
 *  Top section  (rows  0-13) : CEO | Conference | Kitchen | Server/Aquarium
 *  Hallway      (rows 14-15)
 *  Mid section  (rows 16-27) : Workspace (product team) | Lounge | CX Team
 *  Hallway      (rows 28-29)
 *  Bot section  (rows 30-37) : Library | Gaming | Rest Room | Vending/WC
 */

import { T, ZONE, COLS, ROWS, DIRS } from './constants.js'

// ── Helper functions ─────────────────────────────────────────────
function makeGrid(cols, rows, fill) {
  return Array.from({ length: rows }, () => Array(cols).fill(fill))
}
function fill(g, x, y, w, h, v) {
  for (let r = y; r < y + h && r < g.length; r++)
    for (let c = x; c < x + w && c < g[0].length; c++)
      g[r][c] = v
}
function walls(tg, x, y, w, h) {
  for (let c = x;     c < x + w; c++) tg[y    ][c] = T.WALL_TOP
  for (let c = x;     c < x + w; c++) tg[y+h-1][c] = T.WALL_BOT
  for (let r = y;     r < y + h; r++) tg[r    ][x] = T.WALL_LEFT
  for (let r = y;     r < y + h; r++) tg[r  ][x+w-1] = T.WALL_RIGHT
  tg[y    ][x    ] = T.WALL_CORNER_TL
  tg[y    ][x+w-1] = T.WALL_CORNER_TR
  tg[y+h-1][x    ] = T.WALL_CORNER_BL
  tg[y+h-1][x+w-1] = T.WALL_CORNER_BR
}

// ── Grids ─────────────────────────────────────────────────────────
export const tileGrid = makeGrid(COLS, ROWS, T.VOID)
export const zoneGrid = makeGrid(COLS, ROWS, ZONE.NONE)

// ── Outdoor area (cols 0-8) ───────────────────────────────────────
fill(tileGrid, 0, 0, 8, ROWS, T.GRASS)
fill(zoneGrid, 0, 0, 8, ROWS, ZONE.OUTDOOR)
// Darker alternating grass
for (let r = 0; r < ROWS; r++)
  for (let c = 0; c < 8; c++)
    if ((c + r) % 2 === 0) tileGrid[r][c] = T.GRASS_DARK
// Stone path (cols 6-8, rows 16-22) leading to building entrance
for (let r = 17; r <= 23; r++) {
  tileGrid[r][5] = T.PATH
  tileGrid[r][6] = T.PATH
  tileGrid[r][7] = T.PATH
  zoneGrid[r][5] = ZONE.OUTDOOR
  zoneGrid[r][6] = ZONE.OUTDOOR
  zoneGrid[r][7] = ZONE.OUTDOOR
}

// ── Building outer shell ──────────────────────────────────────────
fill(tileGrid, 8, 0, 50, ROWS, T.FLOOR)
fill(zoneGrid, 8, 0, 50, ROWS, ZONE.HALLWAY)
walls(tileGrid, 8, 0, 50, ROWS)

// Entrance gap (remove wall tiles at building left + path)
tileGrid[19][8] = T.FLOOR
tileGrid[20][8] = T.FLOOR
tileGrid[21][8] = T.FLOOR

// ─────────────────────────────────────────────────────────────────
// ROOM DEFINITIONS  { x, y, w, h, zone, floor }
// These are drawn INSIDE the outer shell
// ─────────────────────────────────────────────────────────────────
export const rooms = [
  // ── Top row ──────────────────────────────────────────────────
  { x:  9, y: 0, w: 13, h: 14, zone: ZONE.CEO,       floor: T.CARPET_PUR    },
  { x: 22, y: 0, w: 13, h: 14, zone: ZONE.CONF,      floor: T.CARPET_ORANGE },
  { x: 35, y: 0, w: 12, h: 14, zone: ZONE.KITCHEN,   floor: T.TILE_FLOOR    },
  { x: 47, y: 0, w: 11, h: 14, zone: ZONE.SERVER,    floor: T.CARPET_TEAL   },

  // ── Middle row ────────────────────────────────────────────────
  { x:  9, y:15, w: 28, h: 13, zone: ZONE.WORKSPACE, floor: T.CARPET_BLUE   },
  { x: 37, y:15, w: 12, h: 13, zone: ZONE.LOUNGE,    floor: T.CARPET_GRN    },
  { x: 49, y:15, w:  9, h: 13, zone: ZONE.CX_TEAM,   floor: T.CARPET_TEAL   },

  // ── Bottom row ────────────────────────────────────────────────
  { x:  9, y:29, w: 13, h:  9, zone: ZONE.LIBRARY,   floor: T.WOOD_FLOOR    },
  { x: 22, y:29, w: 15, h:  9, zone: ZONE.GAMING,    floor: T.CARPET_RED    },
  { x: 37, y:29, w: 12, h:  9, zone: ZONE.REST,      floor: T.CARPET_GRN    },
  { x: 49, y:29, w:  9, h:  9, zone: ZONE.VENDING,   floor: T.TILE_FLOOR    },
]

rooms.forEach(({ x, y, w, h, zone, floor }) => {
  fill(tileGrid, x+1, y+1, w-2, h-2, floor)
  fill(zoneGrid,  x+1, y+1, w-2, h-2, zone)
  walls(tileGrid, x, y, w, h)
})

// ── Doorways ──────────────────────────────────────────────────────
// Each doorway: array of { x, y, tileType }  (2 tiles wide = door opening)
const DOORS = [
  // Top rooms → hallway (bottom walls, rows 13)
  { x: 13, y: 13, t: T.CARPET_PUR    }, { x: 14, y: 13, t: T.CARPET_PUR    }, // CEO
  { x: 26, y: 13, t: T.CARPET_ORANGE }, { x: 27, y: 13, t: T.CARPET_ORANGE }, // Conf
  { x: 39, y: 13, t: T.TILE_FLOOR    }, { x: 40, y: 13, t: T.TILE_FLOOR    }, // Kitchen
  { x: 51, y: 13, t: T.CARPET_TEAL   }, { x: 52, y: 13, t: T.CARPET_TEAL   }, // Server

  // Mid rooms → upper hallway (top walls, rows 15)
  { x: 18, y: 15, t: T.CARPET_BLUE   }, { x: 19, y: 15, t: T.CARPET_BLUE   }, // Workspace
  { x: 40, y: 15, t: T.CARPET_GRN    }, { x: 41, y: 15, t: T.CARPET_GRN    }, // Lounge
  { x: 52, y: 15, t: T.CARPET_TEAL   }, { x: 53, y: 15, t: T.CARPET_TEAL   }, // CX

  // Mid rooms → lower hallway (bottom walls, rows 27)
  { x: 18, y: 27, t: T.CARPET_BLUE   }, { x: 19, y: 27, t: T.CARPET_BLUE   },
  { x: 40, y: 27, t: T.CARPET_GRN    }, { x: 41, y: 27, t: T.CARPET_GRN    },
  { x: 52, y: 27, t: T.CARPET_TEAL   }, { x: 53, y: 27, t: T.CARPET_TEAL   },

  // Bot rooms → hallway (top walls, rows 29)
  { x: 13, y: 29, t: T.WOOD_FLOOR    }, { x: 14, y: 29, t: T.WOOD_FLOOR    }, // Library
  { x: 27, y: 29, t: T.CARPET_RED    }, { x: 28, y: 29, t: T.CARPET_RED    }, // Gaming
  { x: 41, y: 29, t: T.CARPET_GRN    }, { x: 42, y: 29, t: T.CARPET_GRN    }, // Rest
  { x: 52, y: 29, t: T.TILE_FLOOR    }, { x: 53, y: 29, t: T.TILE_FLOOR    }, // Vending

  // Side doors between rooms in same row (for pathfinding)
  { x: 22, y:  5, t: T.CARPET_PUR    }, { x: 22, y:  6, t: T.CARPET_PUR    }, // CEO→Conf
  { x: 35, y:  5, t: T.CARPET_ORANGE }, { x: 35, y:  6, t: T.CARPET_ORANGE }, // Conf→Kitchen
  { x: 47, y:  5, t: T.TILE_FLOOR    }, { x: 47, y:  6, t: T.TILE_FLOOR    }, // Kitchen→Server
  { x: 37, y: 19, t: T.CARPET_BLUE   }, { x: 37, y: 20, t: T.CARPET_BLUE   }, // WS→Lounge
  { x: 49, y: 19, t: T.CARPET_GRN    }, { x: 49, y: 20, t: T.CARPET_GRN    }, // Lounge→CX
  { x: 22, y: 32, t: T.WOOD_FLOOR    }, { x: 22, y: 33, t: T.WOOD_FLOOR    }, // Lib→Gaming
  { x: 37, y: 32, t: T.CARPET_RED    }, { x: 37, y: 33, t: T.CARPET_RED    }, // Gaming→Rest
  { x: 49, y: 32, t: T.CARPET_GRN    }, { x: 49, y: 33, t: T.CARPET_GRN    }, // Rest→Vending

  // Building entrance (left wall)
  { x: 8, y: 19, t: T.FLOOR }, { x: 8, y: 20, t: T.FLOOR }, { x: 8, y: 21, t: T.FLOOR },
]

DOORS.forEach(({ x, y, t }) => { tileGrid[y][x] = t })

// ── Desk positions (in workspace + CX team) ───────────────────────
export const DESK_POSITIONS = []
// Main workspace (CEO etc.) — 3 rows × 5 cols = 15 desks
for (let row = 0; row < 3; row++)
  for (let col = 0; col < 5; col++)
    DESK_POSITIONS.push({ x: 12 + col * 5, y: 18 + row * 3 })
// CX team — 2 rows × 2 cols = 4 desks
for (let row = 0; row < 2; row++)
  for (let col = 0; col < 2; col++)
    DESK_POSITIONS.push({ x: 51 + col * 3, y: 18 + row * 3 })

// ── Furniture / decoration positions ─────────────────────────────
export const FURNITURE = [
  // ── CEO OFFICE ──────────────────────────────────────────────
  { type: 'big_desk',      x: 14, y:  2, zone: ZONE.CEO      },
  { type: 'bookcase',      x: 10, y:  2, zone: ZONE.CEO      },
  { type: 'bookcase',      x: 10, y:  4, zone: ZONE.CEO      },
  { type: 'round_table',   x: 14, y:  8, zone: ZONE.CEO      },
  { type: 'chair',         x: 13, y:  9, zone: ZONE.CEO      },
  { type: 'chair',         x: 16, y:  9, zone: ZONE.CEO      },
  { type: 'plant',         x: 20, y:  2, zone: ZONE.CEO      },
  { type: 'plant',         x: 20, y: 11, zone: ZONE.CEO      },
  { type: 'trophy',        x: 10, y:  9, zone: ZONE.CEO      },
  { type: 'painting',      x: 15, y:  1, zone: ZONE.CEO      },

  // ── CONFERENCE ROOM ──────────────────────────────────────────
  { type: 'conf_table',    x: 25, y:  4, zone: ZONE.CONF     },
  { type: 'chair',         x: 24, y:  5, zone: ZONE.CONF     },
  { type: 'chair',         x: 26, y:  5, zone: ZONE.CONF     },
  { type: 'chair',         x: 28, y:  5, zone: ZONE.CONF     },
  { type: 'chair',         x: 30, y:  5, zone: ZONE.CONF     },
  { type: 'chair',         x: 26, y:  9, zone: ZONE.CONF     },
  { type: 'chair',         x: 28, y:  9, zone: ZONE.CONF     },
  { type: 'whiteboard',    x: 23, y:  2, zone: ZONE.CONF     },
  { type: 'plant',         x: 33, y:  2, zone: ZONE.CONF     },
  { type: 'plant',         x: 33, y: 11, zone: ZONE.CONF     },

  // ── KITCHEN ─────────────────────────────────────────────────
  { type: 'counter',       x: 36, y:  2, zone: ZONE.KITCHEN  },
  { type: 'fridge',        x: 37, y:  2, zone: ZONE.KITCHEN  },
  { type: 'coffee',        x: 39, y:  2, zone: ZONE.KITCHEN  },
  { type: 'microwave',     x: 41, y:  2, zone: ZONE.KITCHEN  },
  { type: 'table',         x: 37, y:  7, zone: ZONE.KITCHEN  },
  { type: 'chair',         x: 36, y:  8, zone: ZONE.KITCHEN  },
  { type: 'chair',         x: 39, y:  8, zone: ZONE.KITCHEN  },
  { type: 'plant',         x: 45, y:  2, zone: ZONE.KITCHEN  },
  { type: 'trash',         x: 45, y: 11, zone: ZONE.KITCHEN  },

  // ── SERVER / AQUARIUM ────────────────────────────────────────
  { type: 'server_rack',   x: 48, y:  2, zone: ZONE.SERVER   },
  { type: 'server_rack',   x: 50, y:  2, zone: ZONE.SERVER   },
  { type: 'aquarium',      x: 52, y:  2, zone: ZONE.SERVER   },
  { type: 'monitor_large', x: 48, y:  8, zone: ZONE.SERVER   },
  { type: 'plant',         x: 55, y: 10, zone: ZONE.SERVER   },

  // ── MAIN WORKSPACE ───────────────────────────────────────────
  // Desks drawn dynamically from DESK_POSITIONS
  { type: 'plant',         x: 10, y: 17, zone: ZONE.WORKSPACE },
  { type: 'plant',         x: 34, y: 17, zone: ZONE.WORKSPACE },
  { type: 'plant',         x: 10, y: 25, zone: ZONE.WORKSPACE },
  { type: 'plant',         x: 34, y: 25, zone: ZONE.WORKSPACE },
  { type: 'water_cooler',  x: 34, y: 22, zone: ZONE.WORKSPACE },
  { type: 'bulletin',      x: 10, y: 16, zone: ZONE.WORKSPACE },

  // ── LOUNGE ─────────────────────────────────────────────────
  { type: 'sofa',          x: 38, y: 17, zone: ZONE.LOUNGE   },
  { type: 'sofa',          x: 43, y: 17, zone: ZONE.LOUNGE   },
  { type: 'round_table',   x: 41, y: 20, zone: ZONE.LOUNGE   },
  { type: 'bean_bag',      x: 38, y: 22, zone: ZONE.LOUNGE   },
  { type: 'bean_bag',      x: 40, y: 23, zone: ZONE.LOUNGE   },
  { type: 'bean_bag',      x: 42, y: 22, zone: ZONE.LOUNGE   },
  { type: 'bean_bag',      x: 44, y: 23, zone: ZONE.LOUNGE   },
  { type: 'plant',         x: 47, y: 17, zone: ZONE.LOUNGE   },
  { type: 'lamp',          x: 38, y: 25, zone: ZONE.LOUNGE   },
  { type: 'tv',            x: 47, y: 22, zone: ZONE.LOUNGE   },

  // ── CX TEAM ──────────────────────────────────────────────────
  // Desks dynamic (DESK_POSITIONS 15-18)
  { type: 'plant',         x: 50, y: 25, zone: ZONE.CX_TEAM  },
  { type: 'water_cooler',  x: 56, y: 25, zone: ZONE.CX_TEAM  },

  // ── LIBRARY ──────────────────────────────────────────────────
  { type: 'bookcase',      x: 10, y: 30, zone: ZONE.LIBRARY  },
  { type: 'bookcase',      x: 10, y: 32, zone: ZONE.LIBRARY  },
  { type: 'bookcase',      x: 10, y: 34, zone: ZONE.LIBRARY  },
  { type: 'bookcase',      x: 12, y: 30, zone: ZONE.LIBRARY  },
  { type: 'bookcase',      x: 12, y: 32, zone: ZONE.LIBRARY  },
  { type: 'table',         x: 16, y: 32, zone: ZONE.LIBRARY  },
  { type: 'chair',         x: 15, y: 33, zone: ZONE.LIBRARY  },
  { type: 'chair',         x: 17, y: 33, zone: ZONE.LIBRARY  },
  { type: 'lamp',          x: 19, y: 30, zone: ZONE.LIBRARY  },
  { type: 'plant',         x: 20, y: 36, zone: ZONE.LIBRARY  },

  // ── GAMING ROOM ──────────────────────────────────────────────
  { type: 'ping_pong',     x: 23, y: 31, zone: ZONE.GAMING   },
  { type: 'arcade',        x: 31, y: 30, zone: ZONE.GAMING   },
  { type: 'arcade',        x: 33, y: 30, zone: ZONE.GAMING   },
  { type: 'sofa',          x: 23, y: 35, zone: ZONE.GAMING   },
  { type: 'tv',            x: 29, y: 36, zone: ZONE.GAMING   },
  { type: 'plant',         x: 35, y: 36, zone: ZONE.GAMING   },
  { type: 'bean_bag',      x: 28, y: 34, zone: ZONE.GAMING   },
  { type: 'bean_bag',      x: 30, y: 35, zone: ZONE.GAMING   },

  // ── REST ROOM ────────────────────────────────────────────────
  { type: 'bed',           x: 38, y: 31, zone: ZONE.REST     },
  { type: 'bed',           x: 40, y: 31, zone: ZONE.REST     },
  { type: 'bed',           x: 42, y: 31, zone: ZONE.REST     },
  { type: 'bed',           x: 44, y: 31, zone: ZONE.REST     },
  { type: 'nightstand',    x: 39, y: 31, zone: ZONE.REST     },
  { type: 'nightstand',    x: 43, y: 31, zone: ZONE.REST     },
  { type: 'plant',         x: 48, y: 30, zone: ZONE.REST     },
  { type: 'lamp',          x: 38, y: 36, zone: ZONE.REST     },

  // ── VENDING / WC ─────────────────────────────────────────────
  { type: 'vending',       x: 50, y: 30, zone: ZONE.VENDING  },
  { type: 'vending',       x: 52, y: 30, zone: ZONE.VENDING  },
  { type: 'water_cooler',  x: 54, y: 30, zone: ZONE.VENDING  },
  { type: 'trash',         x: 55, y: 35, zone: ZONE.VENDING  },
  { type: 'chair',         x: 51, y: 35, zone: ZONE.VENDING  },
  { type: 'chair',         x: 53, y: 35, zone: ZONE.VENDING  },

  // ── WINDOWS (outer top wall, row 0) ─────────────────────────
  // CEO room windows (cols 9-21 → place at 10, 14, 18)
  { type: 'window_top',    x: 10, y:  0, zone: ZONE.CEO      },
  { type: 'window_top',    x: 14, y:  0, zone: ZONE.CEO      },
  { type: 'window_top',    x: 18, y:  0, zone: ZONE.CEO      },
  // Conference room windows (cols 22-34 → place at 23, 27, 31)
  { type: 'window_top',    x: 23, y:  0, zone: ZONE.CONF     },
  { type: 'window_top',    x: 27, y:  0, zone: ZONE.CONF     },
  { type: 'window_top',    x: 31, y:  0, zone: ZONE.CONF     },
  // Kitchen windows (cols 35-46 → place at 36, 40, 44)
  { type: 'window_top',    x: 36, y:  0, zone: ZONE.KITCHEN  },
  { type: 'window_top',    x: 40, y:  0, zone: ZONE.KITCHEN  },
  { type: 'window_top',    x: 44, y:  0, zone: ZONE.KITCHEN  },
  // Server/Aquarium windows (cols 47-57 → place at 48, 52, 55)
  { type: 'window_top',    x: 48, y:  0, zone: ZONE.SERVER   },
  { type: 'window_top',    x: 52, y:  0, zone: ZONE.SERVER   },
  { type: 'window_top',    x: 55, y:  0, zone: ZONE.SERVER   },

  // ── OUTDOOR ──────────────────────────────────────────────────
  { type: 'tree',          x:  1, y:  1, zone: ZONE.OUTDOOR  },
  { type: 'tree',          x:  4, y:  2, zone: ZONE.OUTDOOR  },
  { type: 'tree',          x:  1, y:  6, zone: ZONE.OUTDOOR  },
  { type: 'tree',          x:  4, y:  9, zone: ZONE.OUTDOOR  },
  { type: 'tree',          x:  1, y: 12, zone: ZONE.OUTDOOR  },
  { type: 'tree',          x:  5, y: 14, zone: ZONE.OUTDOOR  },
  { type: 'tree',          x:  1, y: 25, zone: ZONE.OUTDOOR  },
  { type: 'tree',          x:  4, y: 28, zone: ZONE.OUTDOOR  },
  { type: 'tree',          x:  1, y: 32, zone: ZONE.OUTDOOR  },
  { type: 'tree',          x:  4, y: 35, zone: ZONE.OUTDOOR  },
  { type: 'flower_bed',    x:  2, y: 17, zone: ZONE.OUTDOOR  },
  { type: 'flower_bed',    x:  2, y: 22, zone: ZONE.OUTDOOR  },
  { type: 'bench',         x:  3, y: 19, zone: ZONE.OUTDOOR  },
  { type: 'dog',           x:  3, y: 15, zone: ZONE.OUTDOOR  },
]

// ── Walkability ───────────────────────────────────────────────────
const WALL_TILES = new Set([
  T.VOID, T.WALL_TOP, T.WALL_LEFT, T.WALL_RIGHT, T.WALL_BOT,
  T.WALL_CORNER_TL, T.WALL_CORNER_TR, T.WALL_CORNER_BL, T.WALL_CORNER_BR,
])
const FURNITURE_BLOCKED = new Set()
FURNITURE.forEach(f => FURNITURE_BLOCKED.add(`${f.x},${f.y}`))

export function isWalkable(x, y) {
  if (x < 0 || x >= COLS || y < 0 || y >= ROWS) return false
  if (WALL_TILES.has(tileGrid[y][x])) return false
  if (FURNITURE_BLOCKED.has(`${x},${y}`)) return false
  return true
}

export function randomTileInZone(zone) {
  const candidates = []
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      if (zoneGrid[r][c] === zone && isWalkable(c, r))
        candidates.push({ x: c, y: r })
  if (!candidates.length) return null
  return candidates[Math.floor(Math.random() * candidates.length)]
}
