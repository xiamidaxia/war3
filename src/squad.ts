import { type Point, type World, clamp, dist } from './data'
import { Grid, cell, center } from './path'

export type Walker = Point & { radius: number; rank: number; speed: number }
export const pos = (p: Point) => ({ x: p.x, y: p.y })
export function mean(list: Point[]) {
  return {
    x: list.reduce((s, p) => s + p.x, 0) / list.length,
    y: list.reduce((s, p) => s + p.y, 0) / list.length,
  }
}
function axis(a: Point, b: Point) {
  const len = dist(a, b)
  return len < 1e-6 ? { x: 1, y: 0 } : { x: (b.x - a.x) / len, y: (b.y - a.y) / len }
}
function offset(p: Point, d: Point, front: number, side: number) {
  return { x: p.x + d.x * front - d.y * side, y: p.y + d.y * front + d.x * side }
}

export class Navigation {
  raw: Grid
  private regions = new Int32Array(512 ** 2)
  // The largest member of the current roster has a 32-unit radius, one path cell.
  lane = new Grid(new Uint8Array(512 ** 2))
  constructor(w: World) {
    if (w.cols !== 128 || w.rows !== 128) throw Error('对战只支持 128 × 128 的场景')
    const raw = (this.raw = new Grid(w.grid))
    for (const p of [...w.objects, ...w.units]) raw.footprint(p, w.specs[p.id], 1)
    for (let i = 0; i < raw.walk.length; i++) {
      if (i % 512 < 1 || i % 512 === 511 || i < 512 || i >= 511 * 512) this.lane.walk[i] = 1
      else if (raw.walk[i])
        for (const row of [-512, 0, 512]) this.lane.walk.fill(1, i + row - 1, i + row + 2)
    }
    // Without corner cutting, diagonal steps never connect two otherwise
    // disconnected regions. Label once to reject unreachable targets cheaply.
    const queue = new Int32Array(raw.walk.length)
    for (let i = 0; i < raw.walk.length; i++) {
      if (this.lane.walk[i] || this.regions[i]) continue
      this.regions[i] = i
      queue[0] = i
      let end = 1
      for (let k = 0; k < end; k++) {
        const p = queue[k]
        for (const j of [p - 1, p + 1, p - 512, p + 512])
          if (!this.regions[j] && !this.lane.walk[j]) {
            queue[end++] = j
            this.regions[j] = i
          }
      }
    }
  }
  connected(a: Point, b: Point) {
    return this.free(a) && this.free(b) && this.regions[cell(a)] === this.regions[cell(b)]
  }
  free(p: Point) {
    return p.x >= 0 && p.y >= 0 && p.x < 128 && p.y < 128 && !this.lane.walk[cell(p)]
  }
  // Supercover traversal, including both sides of a corner crossing.
  clear(a: Point, b: Point) {
    if (!this.free(a) || !this.free(b)) return false
    const dx = (b.x - a.x) * 4,
      dy = (b.y - a.y) * 4,
      sx = Math.sign(dx),
      sy = Math.sign(dy)
    let x = Math.floor(a.x * 4),
      y = Math.floor(a.y * 4)
    const x1 = Math.floor(b.x * 4),
      y1 = Math.floor(b.y * 4)
    const blocked = this.lane.walk
    while (x !== x1 || y !== y1) {
      const tx = x === x1 ? Infinity : (x + (sx > 0 ? 1 : 0) - a.x * 4) / dx
      const ty = y === y1 ? Infinity : (y + (sy > 0 ? 1 : 0) - a.y * 4) / dy
      if (tx === ty && (blocked[x + sx + y * 512] || blocked[x + (y + sy) * 512])) return false
      if (tx <= ty) x += sx
      if (ty <= tx) y += sy
      if (blocked[x + y * 512]) return false
    }
    return true
  }
  route(a: Point, b: Point): Point[] | null {
    if (this.clear(a, b)) return [pos(b)]
    if (!this.connected(a, b)) return null
    const steps = this.lane.route(a, b)
    if (!steps) return null
    const result: Point[] = []
    let last = a
    for (let i = 1; i < steps.length; i++) {
      if (!this.clear(last, steps[i])) {
        last = steps[i - 1]
        result.push(last)
      }
    }
    if (steps.length && !this.clear(last, b)) result.push(steps.at(-1)!)
    result.push(pos(b))
    return result
  }
  nearest(
    p: Point,
    occupied: (Point & { radius: number })[] = [],
    radius = 0.25,
    limit = 16,
    origin?: Point,
  ) {
    let best: Point | undefined,
      score = Infinity
    const test = (q: Point) => {
      const d = dist(p, q)
      if (
        d < score &&
        this.free(q) &&
        (!origin || this.clear(origin, q)) &&
        !occupied.some((o) => dist(o, q) < o.radius + radius + 0.05)
      ) {
        score = d
        best = q
      }
    }
    test(p)
    const x = clamp(Math.floor(p.x * 4), 1, 510),
      y = clamp(Math.floor(p.y * 4), 1, 510)
    for (let r = 0; r <= limit && score > (r - 1) / 4; r++) {
      for (let j = -r; j <= r; j++)
        for (let k = -r; k <= r; k++) {
          if (
            Math.max(Math.abs(j), Math.abs(k)) === r &&
            x + k > 0 &&
            x + k < 511 &&
            y + j > 0 &&
            y + j < 511
          )
            test(center(x + k + (y + j) * 512))
        }
    }
    return best && pos(best)
  }
  // Allocate slots in the direction of the final leg. Open ground keeps
  // lateral order. At a blocked shoulder the column folds onto the spine.
  plan<U extends Walker>(members: U[], destination: Point) {
    if (!members.length) return
    const from = mean(members),
      anchor = this.nearest(destination, [], 0.25, 32)
    if (!anchor) return
    const leader = members.slice().sort((a, b) => dist(a, from) - dist(b, from))[0]
    const spine = this.route(leader, anchor)
    if (!spine) return
    const heading = axis(spine.at(-2) ?? from, anchor)
    const columns = Math.ceil(Math.sqrt(members.length)),
      rows = Math.ceil(members.length / columns)
    const reserved: (Point & { radius: number })[] = [],
      paths = new Map<U, Point[]>()
    const lateral = (p: Point) => p.y * heading.x - p.x * heading.y
    const sorted = members.slice().sort((a, b) => a.rank - b.rank || lateral(a) - lateral(b))
    for (let row = 0; row < rows; row++) {
      const line = sorted
        .slice(row * columns, (row + 1) * columns)
        .sort((a, b) => lateral(a) - lateral(b))
      for (const [j, u] of line.entries()) {
        const side = (j - (line.length - 1) / 2) * 0.9,
          front = ((rows - 1) / 2 - row) * 0.94
        const desired = offset(anchor, heading, front, side)
        let slot = this.nearest(desired, reserved, u.radius, 8)
        if (!slot || !this.clear(anchor, slot))
          slot = this.nearest(anchor, reserved, u.radius, 16, anchor)
        if (!slot) return
        const path: Point[] = []
        let prev: Point = u
        for (let i = 0; i < spine.length - 1; i++) {
          const turn = spine[i],
            next = spine[i + 1]
          if (this.clear(prev, slot)) break
          const outside = offset(turn, axis(turn, next), 0, side)
          const via = this.clear(prev, outside) && this.clear(outside, next) ? outside : turn
          const leg = this.route(prev, via)
          if (!leg) return
          path.push(...leg)
          prev = via
        }
        const last = this.route(prev, slot)
        if (!last) return
        path.push(...last)
        reserved.push({ ...slot, radius: u.radius })
        paths.set(u, path)
      }
    }
    let last: Point = leader,
      narrow = false
    for (const q of spine) {
      const d = axis(last, q)
      for (let i = 0; i < dist(last, q); i += 0.2) {
        const p = offset(last, d, i, 0)
        if (!this.free(offset(p, d, 0, 0.45)) && !this.free(offset(p, d, 0, -0.45))) {
          narrow = true
          break
        }
      }
      last = q
    }
    return { spine, paths, narrow, speed: Math.min(...members.map((u) => u.speed)) }
  }
  // Briefly include neighbouring stopped units when a member cannot advance.
  detour(p: Walker, target: Point, obstacles: Walker[]) {
    const marked: number[] = []
    for (const o of obstacles) {
      if (o === p || dist(o, p) > 3) continue
      for (let j = -2; j <= 2; j++)
        for (let k = -2; k <= 2; k++) {
          const i = cell(o) + j * 512 + k,
            q = center(i)
          if (
            i !== cell(p) &&
            i !== cell(target) &&
            dist(q, p) > 0.26 &&
            dist(q, o) < o.radius + p.radius + 0.07
          ) {
            marked.push(i)
            this.lane.walk[i]++
          }
        }
    }
    try {
      return this.route(p, target)
    } finally {
      for (const i of marked) this.lane.walk[i]--
    }
  }
  slide(p: Point, x: number, y: number) {
    const next = { x: p.x + x, y: p.y + y }
    if (this.clear(p, next)) Object.assign(p, next)
    else if (x && this.free({ x: next.x, y: p.y })) p.x = next.x
    else if (y && this.free({ x: p.x, y: next.y })) p.y = next.y
  }
  separate(units: Walker[]) {
    for (let iter = 0; iter < 8; iter++) {
      let changed = false
      for (let i = 0; i < units.length; i++)
        for (let j = i + 1; j < units.length; j++) {
          const a = units[i],
            b = units[j],
            overlap = a.radius + b.radius - dist(a, b)
          if (overlap <= 0.0001) continue
          const d = axis(a, b),
            s = overlap * 0.51
          this.slide(a, -d.x * s, -d.y * s)
          this.slide(b, d.x * s, d.y * s)
          changed = true
        }
      if (!changed) break
    }
  }
}
