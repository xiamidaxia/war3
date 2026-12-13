import type { Spawn } from './combat'
import { Navigation } from './squad'
import { clamp, dist, elevation, type Point, type World } from './data'

export const DRAFT = 'isleworks:terrain:draft:1',
  SAVE = 'isleworks:terrain:saved:1'
export const models = ['ogru', 'ohun', 'oshm', 'hfoo']
export const tiles = ['泥土', '粗土', '草泥', '岩石', '青草', '深草']
export const heights = {
  raise: '抬高',
  lower: '降低',
  level: '拉平',
  smooth: '平滑',
  plateau: '高台',
  land: '陆地',
  ford: '浅滩',
  lake: '深水',
  ramp: '坡道',
  noise: '起伏',
  sink: '低台',
}
export type Brush = keyof typeof heights | 'paint' | 'tree' | 'erase' | 'unit' | 'select'
type Tree = Point & { variant: number; scale: number }
export type Draft = { version: 1; height: number[]; tile: number[]; trees: Tree[]; units: Spawn[] }
export const inside = (p: Point) => p.x >= 12 && p.y >= 11 && p.x < 116 && p.y < 115
const vertex = (x: number, y: number) => x + 129 * y
const hash = (a: number) => Math.abs(Math.sin(17.4 * a + 5.3) * 1773.47) % 1
const altitude = (v: number) => Math.round(clamp(v, -2, 6) * 128) / 128
const tree = (p: Point): Tree => ({
  x: p.x,
  y: p.y,
  variant: Math.floor(hash(p.x * 7 + p.y) * 10),
  scale: 0.84 + hash(p.y * 17 + p.x) * 0.27,
})

export function blank(sample = false): Draft {
  const scene: Draft = {
    version: 1,
    height: Array(129 ** 2).fill(0.625),
    tile: Array(129 ** 2).fill(4),
    trees: [],
    units: [],
  }
  if (!sample) return scene
  for (let y = 0; y <= 128; y++)
    for (let x = 0; x <= 128; x++) {
      const dx = x - 64,
        dy = y - 64,
        i = vertex(x, y)
      const channel = Math.abs(dx - 1.4 * Math.sin(dy * 0.29))
      const crossing = Math.abs(dy) < 2.5
      const bank = clamp((channel - 1.2) * 0.49, 0, 1)
      const hills = Math.max(
        0,
        1 - dist({ x, y }, { x: 57, y: 70 }) / 5,
        1 - dist({ x, y }, { x: 72, y: 58 }) / 5,
      )
      const noise = 0.08 * Math.sin(x * 0.63 + y * 0.34) + 0.06 * Math.cos(y * 0.84 - x * 0.16)
      scene.height[i] = altitude(
        (0.7 + noise + 2.6 * hills) * bank + (crossing ? -0.19 : -1.16) * (1 - bank),
      )
      const road = Math.abs(dy - 0.75 * Math.sin(dx * 0.4))
      scene.tile[i] =
        hills > 0.56
          ? 3
          : road < 1
            ? 0
            : road < 1.7
              ? 2
              : channel < 1.9
                ? 1
                : Math.cos(dx * 0.64 + dy * 0.81) + Math.sin(dy) > 1
                  ? 5
                  : 4
      if (
        x > 13 &&
        x < 115 &&
        y > 12 &&
        y < 114 &&
        channel > 3.3 &&
        road > 3.4 &&
        (Math.cos(dx * 0.49 + 0.3 * dy) + Math.cos(dy * 0.83) > 0.95 || hills > 0.32) &&
        hash(i) > 0.4
      )
        scene.trees.push(tree({ x, y }))
    }
  for (const team of [1, 0])
    for (let j = -1; j <= 1; j++) {
      const x = team ? 59 : 69
      scene.units.push({
        id: team ? (j ? 'ogru' : 'oshm') : 'hfoo',
        team,
        x: x + (j ? 0 : team ? -1 : 1),
        y: 64 + j * 1.3,
        angle: team ? 0 : Math.PI,
      })
    }
  return scene
}

export function decode(raw: string): Draft {
  if (raw.length > 1500000) throw Error('场景过大')
  const d = JSON.parse(raw)
  const valid = (a: unknown, ok: (p: any) => boolean, max: number) =>
    Array.isArray(a) && a.length <= max && a.every(ok)
  const point = (p: Point) => p && Number.isFinite(p.x) && Number.isFinite(p.y) && inside(p)
  if (
    !d ||
    d.version !== 1 ||
    d.tile?.length !== 129 ** 2 ||
    d.height?.length !== 129 ** 2 ||
    !valid(d.height, (n) => Number.isFinite(n) && n >= -2 && n <= 6, 129 ** 2) ||
    !valid(d.tile, (n) => Number.isInteger(n) && n >= 0 && n < tiles.length, 129 ** 2) ||
    !valid(
      d.trees,
      (t) =>
        point(t) &&
        Number.isInteger(t.variant) &&
        t.variant >= 0 &&
        t.variant < 10 &&
        Number.isFinite(t.scale) &&
        t.scale >= 0.65 &&
        t.scale <= 1.4,
      4096,
    ) ||
    !valid(
      d.units,
      (u) => point(u) && models.includes(u.id) && [0, 1].includes(u.team) && Number.isFinite(u.angle),
      64,
    )
  )
    throw Error('需要有效的场景 JSON 文件')
  return d
}

// Heights are relative to the water plane in the file. Convert only when
// binding to the renderer. Do not persist texture data or the derived grid.
export function prepare(w: World) {
  if (w.cols !== 128 || w.rows !== 128 || w.terrain.join() !== 'Ldrt,Ldro,Ldrg,Lrok,Lgrs,Lgrd')
    throw Error('请从海龟岛打开场景编辑器')
  w.workshop = true
  w.objects = []
  w.units = []
  w.cliffs = []
  w.shadow.fill(0)
  w.wet.fill(1)
  w.waterHeights.fill(w.waterLevel)
  w.variation.forEach((_, i) => (w.variation[i] = Math.floor(hash(i) * 17)))
}
// Derive the wall for each two-level quad from its four corners. Heights in
// the draft remain independent of which variations the local viewer has loaded.
export function updateCliffs(w: World) {
  w.cliffs = []
  if (!w.textures.Cliff0) return
  const h = w.height
  for (let y = 0; y < 128; y++)
    for (let x = 0; x < 128; x++) {
      const i = vertex(x, y),
        lo = Math.min(h[i], h[i + 1], h[i + 129], h[i + 130]),
        hi = Math.max(h[i], h[i + 1], h[i + 129], h[i + 130])
      if (hi - lo < 0.9999) continue
      const corners = [h[i], h[i + 129], h[i + 130], h[i + 1]]
      if (corners.some((z) => z !== hi && z !== lo)) continue
      const type = 'Cliffs' + corners.map((z) => (z === lo ? 'A' : 'B')).join('')
      const key = [type + (i % 2), type + '0', type + '1'].find((k) => w.models[k])
      if (key) {
        w.cliffs.push({ x, y, key, surface: 'Cliff0', base: lo, rise: hi - lo })
        for (const k of [i, i + 1, i + 129, i + 130]) w.tile[k] = 0
      }
    }
}
export function syncGround(w: World, d: Draft) {
  for (let i = 0; i < d.height.length; i++) {
    w.tile[i] = d.tile[i]
    w.height[i] = w.ground[i] = w.waterLevel + d.height[i]
  }
}
export function trees(w: World, d: Draft) {
  return d.trees.map((t) => ({
    x: t.x,
    y: t.y,
    scale: t.scale,
    id: 'LTlt',
    key: 'LTlt' + t.variant,
    angle: 1.5 * Math.PI,
    z: elevation(w, t.x, t.y),
  }))
}
export function passable(w: World, p: Point) {
  if (!inside(p)) return false
  const x = Math.floor(p.x),
    y = Math.floor(p.y),
    i = vertex(x, y)
  const h = w.height,
    z = h[i],
    z1 = h[i + 1],
    z2 = h[i + 129],
    z3 = h[i + 130]
  // Separate the local cliff step rule from the slope of a continuous hillside.
  const [a, b] = p.x - x + p.y - y <= 1 ? [z1 - z, z2 - z] : [z3 - z1, z3 - z2]
  return (
    elevation(w, p.x, p.y) >= w.waterLevel - 0.5 &&
    Math.max(Math.abs(a), Math.abs(b)) < 0.9999 &&
    Math.hypot(a, b) < 1.19
  )
}
export function bake(w: World, d: Draft) {
  prepare(w)
  syncGround(w, d)
  updateCliffs(w)
  w.objects = trees(w, d)
  bakeGrid(w)
}
function bakeGrid(w: World) {
  for (let y = 0; y < 512; y++)
    for (let x = 0; x < 512; x++)
      w.grid[x + y * 512] = passable(w, { x: (x + 0.5) / 4, y: (y + 0.5) / 4 }) ? 0 : 10
}
// Test the same clearance and reservation rules as Combat before leaving
// the editor. A misplaced unit should stay editable, not jump to another bank.
export function invalidSpawn(w: World, d: Draft) {
  const map = { ...w, objects: trees(w, d), units: [], grid: new Uint8Array(512 ** 2) }
  bakeGrid(map)
  const nav = new Navigation(map)
  const occupied: (Point & { radius: number })[] = []
  for (const u of d.units) {
    const radius = w.fighters[u.id].radius
    const p = nav.nearest(u, occupied, radius, 4)
    if (!passable(w, u) || !p || dist(p, u) > 0.6) return u
    occupied.push({ ...p, radius })
  }
}
export function readDraft(w: World) {
  const d = decode(localStorage.getItem(DRAFT) || '{}')
  bake(w, d)
  return d
}
export function miniature(w: World) {
  const out = document.createElement('canvas')
  out.width = out.height = 208
  const c = out.getContext('2d')!
  for (let y = 12; y <= 115; y++)
    for (let x = 12; x < 116; x++) {
      const i = vertex(x, y),
        z = w.height[i] - w.waterLevel
      c.fillStyle =
        z < -0.5
          ? '#184580'
          : z < 0
            ? '#3c8b9f'
            : ['#956439', '#664533', '#978553', '#85827a', '#497e33', '#31612a'][w.tile[i]]
      c.fillRect((x - 12) * 2, (115 - y) * 2, 2, 2)
      if (z > 1) {
        c.fillStyle = 'rgba(255,232,160,' + z * 0.1 + ')'
        c.fillRect((x - 12) * 2, (115 - y) * 2, 2, 2)
      }
    }
  c.fillStyle = '#0d3522'
  for (const t of w.objects) c.fillRect((t.x - 12) * 2, (115 - t.y) * 2, 3, 3)
  return out
}

export class Workshop {
  undo: string[] = []
  redo: string[] = []
  private pending = ''
  private touched = new Set<number>()
  private level = 0
  radius = 2
  square = false
  tool: Brush = 'raise'
  type = 4
  model = 'ogru'
  team = 1
  angle = 0
  constructor(public data: Draft) {}
  start(p: Point) {
    this.pending = JSON.stringify(this.data)
    this.touched.clear()
    this.level = this.data.height[vertex(Math.round(p.x), Math.round(p.y))]
  }
  end() {
    if (!this.pending || this.pending === JSON.stringify(this.data)) {
      this.pending = ''
      return false
    }
    this.undo.push(this.pending)
    if (this.undo.length > 40) this.undo.shift()
    this.pending = ''
    this.redo = []
    return true
  }
  restore(forward = false) {
    const from = forward ? this.redo : this.undo,
      to = forward ? this.undo : this.redo
    const raw = from.pop()
    if (!raw) return false
    to.push(JSON.stringify(this.data))
    this.data = decode(raw)
    return true
  }
  placeable(w: World, p: Point, ignore?: Spawn) {
    return (
      inside(p) &&
      passable(w, p) &&
      !this.data.trees.some((t) => dist(t, p) < 0.91) &&
      !this.data.units.some((u) => u !== ignore && dist(u, p) < 0.76)
    )
  }
  ramp(a: Point, b: Point) {
    const len = dist(a, b)
    if (len < 1 || !inside(b)) return false
    const end = this.data.height[vertex(Math.round(b.x), Math.round(b.y))]
    for (
      let y = Math.floor(Math.min(a.y, b.y)) - this.radius;
      y <= Math.ceil(Math.max(a.y, b.y)) + this.radius;
      y++
    )
      for (
        let x = Math.floor(Math.min(a.x, b.x)) - this.radius;
        x <= Math.ceil(Math.max(a.x, b.x)) + this.radius;
        x++
      ) {
        if (!inside({ x, y })) continue
        const t = clamp(((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / (len * len), 0, 1)
        if (dist({ x, y }, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }) <= this.radius)
          this.data.height[vertex(x, y)] = altitude(this.level * (1 - t) + end * t)
      }
    return true
  }
  distance(a: Point, b: Point) {
    return this.square ? Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) : dist(a, b)
  }
  stroke(w: World, p: Point) {
    if (!inside(p)) return false
    const d = this.data,
      tool = this.tool,
      r = this.radius
    if (tool === 'unit') {
      if (this.placeable(w, p) && d.units.length < 64) {
        d.units.push({ x: p.x, y: p.y, id: this.model, team: this.team, angle: this.angle })
        return true
      }
      return false
    }
    if (tool === 'erase') {
      const n = d.units.length + d.trees.length
      d.trees = d.trees.filter((t) => this.distance(t, p) > r)
      d.units = d.units.filter((u) => this.distance(u, p) > r)
      return d.units.length + d.trees.length !== n
    }
    if (tool === 'select' || tool === 'ramp') return false
    if (tool === 'tree' && r === 1) {
      const q = { x: Math.round(p.x), y: Math.round(p.y) }
      if (d.trees.length >= 4096 || !this.placeable(w, q)) return false
      d.trees.push(tree(q))
      return true
    }
    let changed = false
    const sample = tool === 'smooth' ? d.height.slice() : d.height
    for (let y = Math.ceil(p.y - r); y <= p.y + r; y++)
      for (let x = Math.ceil(p.x - r); x <= p.x + r; x++) {
        const q = { x, y },
          s = this.distance(q, p),
          i = vertex(x, y)
        if (!inside(q) || s > r || this.touched.has(i)) continue
        if (tool === 'tree') {
          if (d.trees.length >= 4096 || (r > 1.2 && hash(i) < 0.26) || !this.placeable(w, q)) continue
          d.trees.push(tree(q))
          changed = true
        } else if (tool === 'paint') {
          changed ||= d.tile[i] !== this.type
          d.tile[i] = this.type
        } else {
          const h = d.height[i],
            weight = clamp((1 - s / (r + 0.3)) * 1.55, 0.12, 1)
          const avg =
            (sample[i - 1] +
              sample[i + 1] +
              sample[i - 129] +
              sample[i + 129] +
              sample[i - 128] +
              sample[i + 128] +
              sample[i - 130] +
              sample[i + 130]) /
            8
          const [old, near] = w.smoothWeights
          const target = {
            raise: h + 0.52 * weight,
            lower: h - 0.52 * weight,
            level: this.level,
            smooth: h * old + avg * near,
            ford: -0.1875,
            lake: -1.25,
            land: 0.625,
            plateau: this.level + 1,
            sink: this.level - 1,
            noise: h + (hash(i + h) - 0.5) * 0.45,
          }
          d.height[i] = altitude(target[tool])
          changed ||= d.height[i] !== h
        }
        this.touched.add(i)
      }
    return changed
  }
}
