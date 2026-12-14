/**
 * pathfinding.js — BFS on the tile grid
 *
 * Returns an array of { x, y } tile positions from start to goal (inclusive).
 * Returns [] if no path exists.
 */

import { COLS, ROWS, DIRS } from './constants.js'
import { isWalkable } from './tilemap.js'

/**
 * Breadth-First Search pathfinding.
 * @param {number} sx  start tile X
 * @param {number} sy  start tile Y
 * @param {number} gx  goal tile X
 * @param {number} gy  goal tile Y
 * @returns {{ x: number, y: number }[]}  path from start to goal (inclusive)
 */
export function bfs(sx, sy, gx, gy) {
  // Quick exits
  if (sx === gx && sy === gy) return [{ x: sx, y: sy }]
  if (!isWalkable(gx, gy)) return []

  const key = (x, y) => y * COLS + x
  const visited = new Set()
  const parent = new Map()

  const startKey = key(sx, sy)
  visited.add(startKey)
  const queue = [{ x: sx, y: sy }]
  let head = 0

  while (head < queue.length) {
    const { x, y } = queue[head++]

    for (const { dx, dy } of DIRS) {
      const nx = x + dx
      const ny = y + dy
      const nk = key(nx, ny)

      if (visited.has(nk)) continue
      if (!isWalkable(nx, ny)) continue

      visited.add(nk)
      parent.set(nk, key(x, y))

      if (nx === gx && ny === gy) {
        // Reconstruct path
        const path = []
        let ck = nk
        while (ck !== startKey) {
          const cy = Math.floor(ck / COLS)
          const cx = ck % COLS
          path.push({ x: cx, y: cy })
          ck = parent.get(ck)
        }
        path.push({ x: sx, y: sy })
        path.reverse()
        return path
      }

      queue.push({ x: nx, y: ny })
    }
  }

  return [] // unreachable
}

/**
 * Find the nearest walkable tile to (gx, gy).
 * Useful when the exact goal is blocked (furniture, wall).
 */
export function nearestWalkable(gx, gy) {
  if (isWalkable(gx, gy)) return { x: gx, y: gy }
  for (let r = 1; r < 5; r++) {
    for (const { dx, dy } of DIRS) {
      const nx = gx + dx * r
      const ny = gy + dy * r
      if (isWalkable(nx, ny)) return { x: nx, y: ny }
    }
  }
  // Spiral search
  for (let r = 1; r < 8; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue
        const nx = gx + dx, ny = gy + dy
        if (isWalkable(nx, ny)) return { x: nx, y: ny }
      }
    }
  }
  return null
}
