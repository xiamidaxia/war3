import { clamp, dist, type Point } from '../data'
import {
  END,
  inside,
  local,
  onSpan,
  randomAt,
  START,
  STRIDE,
  type Draft,
  type Item,
  type Tool,
} from './world'

const snap = (n: number) => (Math.round(n * 128 + 1e-8) || 0) / 128
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const along = (p: Point, angle: number, length: number) => ({
  x: p.x + length * Math.cos(angle),
  y: p.y + length * Math.sin(angle),
})
const isBuilding = (o: Item) => o.kind === 'lodge' || o.kind === 'shrine'
const fixed = (o: Item) => isBuilding(o) || o.kind === 'bridge'
const fade = (d: number, core: number, outer: number) => {
  const t = clamp((outer - d) / (outer - core), 0, 1)
  return t * t * (3 - 2 * t)
}

// Same two triangles as the rendered ground and the walking grid.
function height(h: number[], p: Point) {
  const x = Math.floor(p.x),
    y = Math.floor(p.y),
    i = x + STRIDE * y,
    u = p.x - x,
    v = p.y - y
  return u + v <= 1
    ? h[i] * (1 - u - v) + h[i + 1] * u + h[i + STRIDE] * v
    : h[i + STRIDE + 1] * (u + v - 1) + h[i + 1] * (1 - v) + h[i + STRIDE] * (1 - u)
}

// The footprint of a moving circular brush is a capsule. Evaluating the
// whole segment avoids seams when fast pointer events are several tiles apart.
function segment(a: Point, b: Point, r: number) {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    length2 = dx * dx + dy * dy
  const left = Math.min(a.x, b.x) - r,
    right = Math.max(a.x, b.x) + r
  const bottom = Math.min(a.y, b.y) - r,
    top = Math.max(a.y, b.y) + r
  const distance = (x: number, y: number) => {
    if (x < left || x > right || y < bottom || y > top) return Infinity
    const t = length2 ? clamp(((x - a.x) * dx + (y - a.y) * dy) / length2, 0, 1) : 0
    return Math.round(Math.hypot(x - a.x - dx * t, y - a.y - dy * t) * 1e6) / 1e6
  }
  return {
    distance,
    vertices(fn: (i: number, d: number) => void) {
      for (let y = Math.max(START, Math.ceil(bottom)); y <= Math.min(END, top); y++)
        for (let x = Math.max(START, Math.ceil(left)); x <= Math.min(END, right); x++) {
          const d = distance(x, y)
          if (d <= r) fn(x + y * STRIDE, d)
        }
    },
  }
}

// Clip the eraser stroke to the oriented bridge footprint, so even a fast
// swipe across one end of a long bridge removes it.
function touchesBridge(a: Point, b: Point, bridge: Item, pad: number) {
  const p = local(a, bridge),
    q = local(b, bridge)
  let lo = 0,
    hi = 1
  for (const k of ['x', 'y'] as const) {
    const radius = pad + (k === 'x' ? bridge.size / 2 : 0.8)
    const delta = q[k] - p[k]
    if (Math.abs(delta) < 1e-8) {
      if (Math.abs(p[k]) > radius) return false
      continue
    }
    const u = (-radius - p[k]) / delta,
      v = (radius - p[k]) / delta
    lo = Math.max(lo, Math.min(u, v))
    hi = Math.min(hi, Math.max(u, v))
  }
  return lo <= hi
}

/** One pointer-down to pointer-up gesture. Heights are always blended from
 * the starting surface, so revisiting a point cannot pile up extra height. */
export class Stroke {
  message = ''
  private last?: Point
  private nextSample = 0
  private crossing = false
  private original: number[]
  private closest: Float64Array
  private radius: number
  private tool: Tool

  constructor(
    private d: Draft,
    tool: Tool,
    radius: number,
    private reverse: boolean,
    private angle: number,
  ) {
    this.radius = Number.isFinite(radius) ? clamp(radius, 0.65, 4) : 1.65
    if (!Number.isFinite(angle)) this.angle = 0
    this.tool = reverse && (tool === 'river' || tool === 'ford' || tool === 'road') ? 'grass' : tool
    this.original = d.height.slice()
    this.closest = new Float64Array(d.height.length).fill(Infinity)
  }

  private remove(hit: (item: Item) => boolean) {
    const next = this.d.items.filter((o) => !hit(o))
    if (next.length === this.d.items.length) return false
    this.d.items = next
    return true
  }

  private terrain(a: Point, b: Point) {
    const { tool, radius: r, d, original: h } = this
    const path = segment(a, b, r + 1.1)
    let changed = false
    path.vertices((i, distance) => {
      if (distance >= this.closest[i]) return
      this.closest[i] = distance
      const old = h[i]
      let z = old,
        tile = d.surface[i]
      const core = Math.max(tool === 'river' ? 0.22 : 0.73, r - 0.69)
      const fill = fade(distance, core, r + 1.02)
      const width = Math.max(0.74, r * 0.72)
      if (tool === 'road') {
        if (old < 0.015 || distance > Math.max(0.75, r + 0.09)) return
        if (distance <= width) tile = 0
        else if (tile !== 0) tile = 2
      } else if (tool === 'river' || tool === 'ford') {
        const deep = tool === 'river'
        const target = deep ? Math.min(old, -1.14) : -0.16
        z = mix(old, target, fill)
        if (z < 0.085 || distance <= core) tile = 1
      } else if (tool === 'grass') {
        z = mix(old, Math.max(old, 0.42), fill)
        if (distance <= Math.max(0.75, r) || (old < 0.12 && z >= 0.12)) tile = 4
      } else {
        const strength = fade(distance, Math.max(0, r * 0.3 - 0.1), r + 1.04)
        if (tool === 'hill') z = old + (this.reverse ? -0.9 : 0.9) * strength
        if (tool === 'smooth') {
          const sides = h[i - 1] + h[i + 1] + h[i - STRIDE] + h[i + STRIDE]
          const corners = h[i - STRIDE - 1] + h[i - STRIDE + 1] + h[i + STRIDE - 1] + h[i + STRIDE + 1]
          z = mix(old, (old * 4 + sides * 2 + corners) / 16, strength)
        }
        if (old >= 0 && z < 0) tile = 1
        if (old < 0 && z >= 0) tile = 4
      }
      const value = Math.abs(old - z) < 0.0039 ? old : clamp(snap(z), -2, 6)
      if (d.height[i] === value && d.surface[i] === tile) return
      d.height[i] = value
      d.surface[i] = tile
      changed = true
    })
    if (tool === 'road') {
      if (this.remove((o) => !fixed(o) && path.distance(o.x, o.y) < r + 0.2)) changed = true
    } else if (tool === 'river' || tool === 'ford' || tool === 'grass') {
      if (
        this.remove((o) => {
          // Sample the swept brush against the original riverbed. Reading a
          // partially updated triangle can erase props only on slow drags.
          const distance = path.distance(o.x, o.y)
          if (distance > r + 1) return false
          const old = height(h, o)
          if (tool === 'grass') {
            const fill = fade(distance, Math.max(0.73, r - 0.69), r + 1.02)
            const dry = mix(old, Math.max(0.42, old), fill) > 0.14
            return dry && (o.kind === 'reed' || (o.kind === 'bridge' && old < 0.14))
          }
          if (fixed(o)) return false
          if (tool === 'ford') return distance <= r + 0.14
          const z = mix(old, Math.min(old, -1.14), fade(distance, Math.max(0.22, r - 0.69), r + 1.02))
          return o.kind === 'reed' ? z < -0.21 : o.kind === 'stone' ? z < -0.52 : z < 0.04
        })
      )
        changed = true
    }
    return changed
  }

  private room() {
    if (this.d.items.filter(fixed).length >= 72) this.message = '桥梁、小屋和遗迹合计最多 72 座'
    else if (this.d.items.length >= 3400) this.message = '地图物件已达 3400 个，请先擦除一些物件'
    else return true
    return false
  }

  private building(p: Point) {
    if (!this.room()) return false
    const kind = this.tool === 'house' ? 'lodge' : 'shrine'
    const size = clamp(0.67 + 0.2 * this.radius, 0.8, 1.38)
    const base = height(this.original, p)
    const radius = (kind === 'lodge' ? 1.22 : 1.14) * size
    if (base < 0.12) {
      this.message = '请在陆地上放置，或先用草地填平水面'
      return false
    }
    if (Math.min(p.x - START, p.y - START, END - p.x, END - p.y) < radius) {
      this.message = '请将建筑移到地图边界以内'
      return false
    }
    if (
      this.d.items.some((o) =>
        o.kind === 'bridge'
          ? onSpan(p, o, radius)
          : isBuilding(o) && dist(o, p) < radius + o.size * 1.25,
      )
    ) {
      this.message = '这里已有建筑或桥梁，请留出空地'
      return false
    }
    this.remove((o) => !fixed(o) && dist(o, p) < radius + 0.46)
    // Set a small level foundation with a feathered edge into the hillside.
    segment(p, p, radius + 1.15).vertices((i, distance) => {
      this.d.height[i] = snap(mix(this.original[i], base, fade(distance, radius, radius + 1.15)))
      if (distance <= radius) this.d.surface[i] = kind === 'lodge' ? 0 : 6
    })
    this.d.items.push({ kind, x: p.x, y: p.y, size, angle: this.angle })
    return true
  }

  private cluster(p: Point) {
    const forest = this.tool === 'forest'
    const count = Math.max(1, Math.round(this.radius ** 2 * (forest ? 2.35 : 1.47)))
    const start = randomAt(p.x, p.y) * Math.PI * 2
    let added = false
    for (let i = 0; i < count; i++) {
      if (this.d.items.length >= 3400) {
        this.message = '地图物件已达 3400 个，请先擦除一些物件'
        break
      }
      const q = along(p, start + i * 2.39996, this.radius * Math.sqrt(i / count))
      q.x = snap(q.x)
      q.y = snap(q.y)
      if (!inside(q)) continue
      const h = height(this.original, q)
      if (h < (forest ? -0.12 : -0.38)) continue
      const noise = randomAt(q.x, q.y)
      const kind = !forest ? 'stone' : h < 0.1 ? 'reed' : i && noise < 0.17 ? 'fern' : 'tree'
      const size = kind === 'stone' ? 0.55 + noise * 0.61 : 0.8 + noise * 0.39
      const gap = kind === 'tree' ? 0.53 : kind === 'stone' ? 0.46 : 0.26
      if (
        this.d.items.some((o) => {
          if (o.kind === 'bridge') return onSpan(q, o, gap)
          const separation = isBuilding(o)
            ? 1.2 * o.size
            : o.kind === 'tree'
              ? 0.52 * o.size
              : o.kind === 'stone'
                ? 0.46 * o.size
                : 0.23
          const r = gap + separation,
            dx = q.x - o.x,
            dy = q.y - o.y
          return dx * dx + dy * dy < r * r
        })
      )
        continue
      this.d.items.push({ ...q, kind, size, angle: this.angle + randomAt(q.y, q.x) * Math.PI * 2 })
      added = true
    }
    if (!added && !this.message && height(this.original, p) < -0.38)
      this.message = '深水区无法摆放，请靠近岸边'
    return added
  }

  private bridge(p: Point, direction?: number) {
    const { items } = this.d
    if (items.some((o) => o.kind === 'bridge' && onSpan(p, o, 0.42))) return false
    // Sweep the channel in both directions. Prefer the drag axis if it
    // reaches solid banks without a substantially longer span.
    const bank = (angle: number) => {
      for (let t = 0.125; t < 14; t += 0.125) {
        const q = along(p, angle, t)
        if (!inside(q)) break
        if (height(this.original, q) < 0.19) continue
        const back = along(p, angle, t + 0.35)
        if (inside(back) && height(this.original, back) > 0.14) return t + 0.35
      }
      return Infinity
    }
    let score = Infinity,
      best: Item | undefined
    const preferred = direction === undefined ? this.angle : Math.round(direction * 1e7) / 1e7
    for (let i = -1; i < 16; i++) {
      const angle = i < 0 ? preferred : (i * Math.PI) / 16
      const left = bank(angle + Math.PI),
        right = bank(angle)
      const size = snap(left + right)
      if (size > 14) continue
      const rank =
        size * (1 + (direction === undefined ? 0.03 : 0.4) * Math.abs(Math.sin(angle - preferred)))
      if (rank >= score) continue
      const center = along(p, angle, (right - left) / 2)
      best = { x: snap(center.x), y: snap(center.y), kind: 'bridge', size, angle }
      score = rank
    }
    if (!best) {
      this.message = '河面过宽或岸边太陡，请在较窄处架桥或改用浅滩'
      return false
    }
    const span = best
    const a = along(span, span.angle, -span.size / 2),
      b = along(span, span.angle, span.size / 2)
    if (
      items.some((o) =>
        o.kind === 'bridge' ? touchesBridge(a, b, o, 1) : isBuilding(o) && onSpan(o, span, 1.2 * o.size),
      )
    ) {
      this.message = '桥位与现有建筑或桥梁重叠'
      return false
    }
    if (!this.room()) return false
    this.remove((o) => !fixed(o) && onSpan(o, span, 0.56))
    this.d.items.push(span)
    this.terrain(a, b)
    this.message = '已自动架桥'
    return true
  }

  paint(p: Point): boolean {
    this.message = ''
    if (!inside(p)) {
      this.last = undefined
      this.nextSample = 0
      this.crossing = false
      this.message = '请在地图范围内绘制'
      return false
    }
    const { tool, last, radius } = this
    const a = last ?? p
    this.last = { x: p.x, y: p.y }
    if (tool === 'erase' || (this.reverse && ['forest', 'rock', 'house', 'relic'].includes(tool))) {
      const path = segment(a, p, radius)
      return this.remove((o) => {
        if (o.kind === 'bridge') return tool === 'erase' && touchesBridge(a, p, o, radius)
        if (path.distance(o.x, o.y) > radius) return false
        return (
          tool === 'erase' ||
          (tool === 'forest' && ['tree', 'fern', 'reed'].includes(o.kind)) ||
          (tool === 'rock' && o.kind === 'stone') ||
          (tool === 'house' && o.kind === 'lodge') ||
          (tool === 'relic' && o.kind === 'shrine')
        )
      })
    }
    if (tool === 'house' || tool === 'relic') return !last && this.building(p)
    if (tool !== 'road' && tool !== 'forest' && tool !== 'rock') return this.terrain(a, p)
    let changed = tool === 'road' && this.terrain(a, p)
    // Carry the unspent distance over pointer events. Clusters and bridge
    // probes occur at fixed world-space intervals, including the first click.
    const length = dist(a, p),
      step = tool === 'road' ? 0.3 : Math.max(0.55, radius * 0.62)
    while (this.nextSample <= length + 1e-8) {
      const t = length ? clamp(this.nextSample / length, 0, 1) : 0
      const q = { x: snap(mix(a.x, p.x, t)), y: snap(mix(a.y, p.y, t)) }
      if (tool === 'road') {
        const wet = height(this.original, q) < 0
        if (wet && !this.crossing && this.bridge(q, last ? Math.atan2(p.y - a.y, p.x - a.x) : undefined))
          changed = true
        this.crossing = wet
      } else if (this.cluster(q)) changed = true
      this.nextSample += step
    }
    this.nextSample -= length
    return changed
  }
}
