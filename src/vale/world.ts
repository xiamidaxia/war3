import { clamp, dist, elevation, type Point, type Prop, type Spec, type World } from '../data'
import { Grid, cell } from '../path'

export const SIZE = 128,
  STRIDE = 129,
  START = 40,
  END = 88,
  SIDE = END - START
export const hub = { x: 64, y: 64 }
export const tools = {
  grass: '草地',
  river: '河流',
  road: '道路',
  forest: '森林',
  hill: '山丘',
  rock: '岩石',
  house: '小屋',
  relic: '遗迹',
  erase: '橡皮擦',
  smooth: '平滑',
  ford: '浅滩',
} as const
export type Tool = keyof typeof tools
export type Item = Point & {
  kind: 'tree' | 'stone' | 'lodge' | 'shrine' | 'bridge' | 'flowers' | 'fern' | 'reed'
  size: number
  angle: number
}
export type Actor = Point & { team: 0 | 1; kind: 'warden' | 'sentinel' | 'ranger'; angle: number }
export type Draft = {
  format: 'vale/1'
  title: string
  height: number[]
  surface: number[]
  items: Item[]
  actors?: Actor[]
}
const actorLimit = 96
const validActor = (a: Actor) =>
  a != null &&
  (a.team === 0 || a.team === 1) &&
  (a.kind === 'warden' || a.kind === 'sentinel' || a.kind === 'ranger') &&
  Number.isFinite(a.angle) &&
  Number.isFinite(a.x) &&
  Number.isFinite(a.y) &&
  inside(a)
export const kinds = {
  tree: 'LTlt',
  stone: 'LRrk',
  lodge: 'lodge',
  shrine: 'shrine',
  bridge: 'bridge',
  flowers: 'ZPfw',
  fern: 'ZPsh',
  reed: 'LPrs',
}
const gridIndex = (x: number, y: number) => x + y * STRIDE
const nearIndex = (p: Point) => gridIndex(Math.round(p.x), Math.round(p.y))
const round = (v: number) => Math.round(v * 128) / 128
export const inside = (p: Point) => p.x >= START && p.y >= START && p.x < END && p.y < END
const ease = (v: number) => {
  const t = clamp(v, 0, 1)
  return t * t * (3 - 2 * t)
}
export function randomAt(x: number, y: number) {
  let h = Math.imul(Math.floor(x * 129), 0x9e3779b1) ^ Math.imul(Math.floor(y * 137), 0x16340c3)
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b)
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296
}
function spec(key: string): Spec {
  return {
    key,
    shadowWidth: 0,
    baseWidth: 0,
    tint: [255, 255, 255],
    size: 0,
    mask: new Uint8Array(),
    scale: 1,
    selection: 1,
    slot: 0,
    needs: [],
    gold: 0,
    wood: 0,
    food: 0,
    hp: 0,
    seconds: 0,
    speed: 0,
  }
}
// The renderer shares only the typed geometry contract. No archive, model or texture is required.
export function newWorld(): World {
  const n = STRIDE ** 2
  const specs = Object.fromEntries(Object.values(kinds).map((k) => [k, spec(k)]))
  specs.LTlt.treeTexture = 'grove'
  specs.LTlt.occluder = 2.1
  return {
    cols: SIZE,
    rows: SIZE,
    bounds: { left: START, bottom: START, right: END, top: END },
    terrain: ['Ldrt', 'Ldro', 'Ldrg', 'Lrok', 'Lgrs', 'Lgrd', 'Vcbp'],
    specs,
    grid: new Uint8Array(512 ** 2),
    height: new Float32Array(n),
    tile: new Uint8Array(n),
    ground: new Float32Array(n),
    wet: new Uint8Array(n),
    waterLevel: 0,
    waterHeights: new Float32Array(n),
    objects: [],
    cliffs: [],
    units: [],
    mapId: 'vale',
    title: '星炬谷',
    name: 'vale',
    models: {},
    textures: {},
    buildList: [],
    starts: [],
    guard: { start: 0, max: 0, timeout: 0 },
    smoothWeights: [],
    fighters: {},
    spells: {} as World['spells'],
    fog: {},
    camera: {},
    zFog: {},
    shadow: new Uint8Array(0),
    waterRate: 0,
    waterColors: [],
    waterFrames: [],
    variation: new Uint8Array(n),
  }
}
export function sync(w: World, d: Draft) {
  w.title = d.title
  w.height.set(d.height)
  w.tile.set(d.surface)
  for (let i = 0; i < w.height.length; i++) w.wet[i] = +(w.height[i] < 0.12)
  w.objects = d.items.map((o): Prop => ({
    id: kinds[o.kind],
    key: kinds[o.kind],
    scale: o.size,
    angle: o.angle,
    x: o.x,
    y: o.y,
    z: elevation(w, o.x, o.y),
  }))
}
export function validate(raw: string): Draft {
  if (raw.length > 2e6) throw Error('文件过大')
  const d = JSON.parse(raw)
  const plane = (a: unknown, fn: (v: number) => boolean) =>
    Array.isArray(a) && a.length === STRIDE ** 2 && a.every(fn)
  if (
    !d ||
    d.format !== 'vale/1' ||
    typeof d.title !== 'string' ||
    d.title.length > 36 ||
    !plane(d.height, (n) => Number.isFinite(n) && n >= -2 && n <= 6) ||
    !plane(d.surface, (n) => Number.isInteger(n) && n >= 0 && n <= 6) ||
    !Array.isArray(d.items) ||
    d.items.length > 3400 ||
    (d.actors !== undefined &&
      (!Array.isArray(d.actors) || d.actors.length > actorLimit || !d.actors.every(validActor))) ||
    !d.items.every(
      (o: Item) =>
        o &&
        typeof o.kind === 'string' &&
        Object.hasOwn(kinds, o.kind) &&
        Number.isFinite(o.x) &&
        Number.isFinite(o.y) &&
        o.x > 1 &&
        o.x < 127 &&
        o.y > 1 &&
        o.y < 127 &&
        Number.isFinite(o.angle) &&
        Number.isFinite(o.size) &&
        o.size > 0.05 &&
        o.size <= (o.kind === 'bridge' ? 14 : 3),
    ) ||
    d.items.filter((o: Item) => ['bridge', 'shrine', 'lodge'].includes(o.kind)).length > 72
  )
    throw Error('无法读取地图格式')
  return d
}
export function blank(): Draft {
  return {
    format: 'vale/1',
    title: '未命名林地',
    height: Array(STRIDE ** 2).fill(0.42),
    surface: Array(STRIDE ** 2).fill(4),
    items: [],
  }
}
function channel(y: number) {
  return 64 + 1.85 * Math.sin((y - 64) * 0.37) + 1.2 * Math.sin((y - 64) * 0.16)
}
function road(x: number) {
  return 64 + 0.58 * Math.sin((x - 64) * 0.55) + 0.035 * (x - 64)
}
// Each shore has its own winding route. The narrower shortcuts go through
// gaps in the ridges, leaving both the river and the two ponds unobstructed.
function trail(points: number[][]) {
  const segments = points.slice(1).map(([x, y], i) => {
    const [u, v] = points[i],
      dx = x - u,
      dy = y - v
    return { u, v, dx, dy, inv: 1 / (dx * dx + dy * dy) }
  })
  return (x: number, y: number) => {
    let d2 = 16
    for (const { u, v, dx, dy, inv } of segments) {
      const a = x - u,
        b = y - v,
        t = clamp((a * dx + b * dy) * inv, 0, 1)
      d2 = Math.min(d2, (a - t * dx) ** 2 + (b - t * dy) ** 2)
    }
    return Math.sqrt(d2)
  }
}
const westBank = trail([
  [60.5, 74.6],
  [60.7, 77.9],
  [60.1, 81.6],
  [58.5, 84.25],
  [55.7, 84.8],
  [52.2, 83.4],
  [49, 80.4],
  [46.4, 79.4],
  [45.1, 76.7],
  [45.3, 73.7],
  [47.8, 69.8],
  [48.3, 66.1],
  [48, 63.2],
  [45.7, 59.7],
  [45, 56.5],
  [46, 54],
  [48.2, 51.9],
  [49.6, 48.6],
  [52.2, 46.8],
  [55.6, 46.1],
  [58.7, 48.5],
  [60, 51.1],
  [59, 54.5],
])
const eastBank = trail([
  [69.5, 74.1],
  [70, 77.6],
  [72.5, 80.5],
  [75.3, 80.8],
  [78.6, 79.3],
  [80.3, 76.4],
  [79.9, 72.7],
  [78.8, 69.9],
  [79.8, 66.9],
  [81.3, 64.4],
  [82.3, 61.5],
  [81.9, 58],
  [79.7, 53.4],
  [79.1, 50.3],
  [79.6, 47.3],
  [77.7, 44.8],
  [74.5, 43.9],
  [71, 44.9],
  [69.1, 47.5],
  [68.8, 50.7],
  [70.3, 54.4],
])
const spurs = [
  trail([
    [47.8, 80.2],
    [50.9, 77.3],
    [51.9, 73.8],
  ]),
  trail([
    [76.9, 80.2],
    [76.3, 77.6],
    [74.2, 74.1],
  ]),
  trail([
    [54.6, 46.2],
    [55.7, 49.5],
    [53.6, 54.5],
  ]),
  trail([
    [79.6, 51.9],
    [77.7, 52.2],
    [76.5, 53.7],
  ]),
]
function distanceToRoad(x: number, y: number) {
  const main = Math.abs(y - road(x)) + Math.max(0, 48 - x, x - 81)
  const outer =
    Math.abs(Math.abs(y - 64) - (9.6 + 1.1 * Math.sin(x * 0.54))) + Math.max(0, 45 - x, x - 80)
  const loop =
    Math.abs(Math.abs(x - 64) - (10 + 0.8 * Math.cos(y * 0.39))) + Math.max(0, Math.abs(y - 64) - 10)
  const pathToLodge = Math.abs(y - (66.6 + 0.22 * (x - 58))) + Math.max(0, Math.abs(x - 57) - 2.2)
  const fork = Math.abs(x - 55.7 + 0.6 * (y - 64)) + Math.max(0, Math.abs(y - 64) - 3.4)
  const shrine = Math.abs(y - 64 - (x - 68) * 1.23) + Math.max(0, Math.abs(x - 69) - 1.75) * 2
  const crossing = Math.min(
    main,
    outer + 0.22,
    loop + 0.27,
    pathToLodge + 0.54,
    fork + 0.52,
    shrine * 0.8 + 0.35,
  )
  if (Math.abs(x - 64) <= 10 && Math.abs(y - 64) <= 7.5) return crossing
  const bank = x < 64 ? westBank : eastBank
  const branch = spurs[(x < 64 ? 0 : 1) + (y < 64 ? 2 : 0)]
  return Math.min(crossing, bank(x, y) + 0.16, branch(x, y) + 0.42)
}

// Signed distances to overlapping lobes give the upland lake and the lower
// cove different shorelines, without a second water mesh or elevation grid.
function pondEdge(x: number, y: number) {
  const lake = Math.min(
    Math.hypot((x - 54.9) * 0.78, y - 80.1) - 2.53,
    Math.hypot(x - 57.1, (y - 81.8) * 1.24) - 1.81,
    Math.hypot((x - 73.45) * 0.76, y - 47.63) - 2.03,
    Math.hypot((x - 75.63) * 0.91, (y - 46.88) * 1.28) - 1.69,
    Math.hypot((x - 72.13) * 1.11, y - 49.1) - 1.48,
  )
  return lake + 0.16 * Math.sin(1.4 * x + y * 0.5) + 0.12 * Math.cos(y * 1.53 - x * 0.25)
}
function uplands(x: number, y: number) {
  const rise = (u: number, v: number, w: number, h: number) =>
    ease((1 - Math.hypot((x - u) / w, (y - v) / h)) * 1.65)
  return Math.max(
    rise(47.9, 79.8, 5.6, 6) * 1.15,
    rise(76.5, 82, 9.2, 6.6) * 1.62,
    rise(82.7, 78.6, 5.7, 8.6) * 2.48,
    rise(48.3, 47.6, 8.2, 6.6) * 1.96,
    rise(54, 48, 7.1, 5.2) * 1.02,
    rise(83.3, 55.4, 5, 7.2) * 0.95,
    rise(43.3, 66.5, 4.8, 5.9) * 1.46,
    rise(84.6, 67.8, 5.6, 5.8) * 1.25,
  )
}
export function riverVale(): Draft {
  const d = blank()
  d.title = '晨溪渡口'
  for (let y = 0; y <= SIZE; y++)
    for (let x = 0; x <= SIZE; x++) {
      const i = gridIndex(x, y),
        r = randomAt(x, y),
        bank = Math.abs(x - channel(y)),
        dy = y - 64
      const water = 1.55 + 0.29 * Math.sin(0.77 * y) + 0.28 * Math.cos(y * 0.32)
      const ford = Math.abs(Math.abs(dy) - 9.6)
      const rise = Math.max(
        0,
        1 - dist({ x, y }, { x: 71, y: 68 }) / 5.7,
        1 - dist({ x, y }, { x: 57, y: 58 }) / 4,
      )
      const hills =
        ease((Math.abs(dy) - 4) / 6) *
        Math.max(0, 0.53 * Math.sin(x * 0.54 + y * 0.18) + 0.47 * Math.cos(y * 0.75 - x * 0.18) + 0.12)
      const fringe = ease(Math.max(Math.abs(x - 64) - 10, Math.abs(dy) - 7.5) / 4.6)
      const relief = uplands(x, y)
      const dry =
        0.44 +
        0.08 * Math.cos(0.85 * x + y * 0.34) +
        0.075 * Math.cos(0.76 * y - x * 0.36) +
        0.06 * r +
        rise ** 1.55 * 1.38 +
        hills * 1.36 * (1 - 0.85 * fringe) +
        relief * fringe
      const level = ease((bank - water + 1.27) / 2.65)
      const low = -0.21 - 0.96 * ease((ford - 1.5) / 1.35)
      const edge = pondEdge(x, y)
      const ground = low + (dry - low) * level
      d.height[i] = round(edge >= 1 ? ground : -1.1 + (ground + 1.1) * ease((edge + 1.3) / 2.3))
      const road = distanceToRoad(x, y)
      const scree = hills * (1 - 0.5 * fringe) + relief * fringe * 0.22
      const shadow =
        Math.sin(y * 1.54 + x * 0.44) +
        Math.cos(0.65 * x - y * 0.47) +
        r * 0.7 +
        ease((Math.max(Math.abs(x - 64), Math.abs(dy)) - 22) / 6)
      d.surface[i] =
        bank < water + 0.3 || edge < 0.52
          ? 1
          : road < 0.9 + r * 0.13
            ? 0
            : road < 1.38
              ? 2
              : rise > 0.72
                ? 6
                : scree > 0.68
                  ? 3
                  : shadow > 0.98
                    ? 5
                    : 4
    }
  const add = (kind: Item['kind'], x: number, y: number, size = 1, angle = 0) =>
    d.items.push({ kind, x, y, size, angle })
  add('bridge', 64, 64, 5.55, 0.04)
  add('lodge', 58.1, 66.65, 1.05, -0.39)
  add('lodge', 55.35, 67.7, 0.8, 0.32)
  add('lodge', 70.85, 61.5, 0.86, 0.46)
  add('shrine', 70.85, 67.35, 0.99, -0.28)
  add('shrine', 57.3, 57.75, 0.82)
  // Small groups face their own trail. Flatten just the foundations, keeping
  // the routes below them and the central battle area untouched.
  const houses = [
    [46.2, 81.8, 0.94, -0.23],
    [48.9, 82.65, 0.8, 0.52],
    [47.55, 77.23, 0.84, -0.59],
    [73.8, 82.98, 1.04, 0.04],
    [77, 82.49, 0.81, -0.65],
    [51.9, 49.33, 1.06, 0.46],
    [52.65, 51.95, 0.83, -0.09],
    [56.32, 44.22, 0.75, 0.07],
    [81.75, 50.28, 0.91, -0.45],
    [82.13, 47.4, 0.81, 0.42],
  ]
  for (const [x, y, size, angle] of houses) {
    add('lodge', x, y, size, angle)
    const base = d.height[nearIndex({ x, y })]
    for (let j = Math.floor(y) - 2; j <= y + 2; j++)
      for (let k = Math.floor(x) - 2; k <= x + 2; k++) {
        const i = gridIndex(k, j),
          radius = Math.hypot(k - x, j - y)
        const weight = ease((2.2 * size - radius) / size)
        d.height[i] = round(d.height[i] + (base - d.height[i]) * weight)
        if (radius < size + 0.28) d.surface[i] = 6
      }
  }
  const outcrops = [
    [44.1, 78.6, 0.99],
    [51.8, 80.1, 0.72],
    [57.4, 79.3, 0.76],
    [80.8, 81.4, 1.28],
    [82.8, 80.8, 1.16],
    [82.5, 76.2, 1.4],
    [84.1, 74.2, 0.76],
    [43.2, 66.9, 1.18],
    [84, 67.9, 1.14],
    [44.1, 48, 1.19],
    [46.1, 47.1, 1.32],
    [47.1, 45.7, 0.86],
    [56.8, 51.4, 0.73],
    [71.16, 50.36, 0.64],
    [77.55, 47.4, 0.84],
    [84.2, 54.85, 1.14],
  ]
  for (const [x, y, size] of outcrops) {
    const angle = randomAt(x, y) * Math.PI * 2
    add('stone', x, y, size, angle)
    add('stone', x + 0.63 * Math.cos(angle), y + 0.63 * Math.sin(angle), size * 0.51, angle + 0.9)
  }
  // Clusters on the waterline, with small breaks between patches of rushes.
  for (const [u, v] of [
    [55.5, 80.76],
    [73.85, 47.61],
  ]) {
    for (let j = 0; j < 22; j++) {
      const angle = (Math.PI * j) / 11,
        dx = Math.cos(angle),
        dy = Math.sin(angle)
      if (Math.sin(angle * 3 + 0.62) < -0.26) continue
      let radius = 1
      while (radius < 5 && pondEdge(u + dx * radius, v + dy * radius) < 0.28) radius += 0.08
      const x = u + dx * radius,
        y = v + dy * radius
      add('reed', x, y, 0.82 + randomAt(x, y) * 0.46, angle)
      if (j % 3 === 1) add('stone', x - 0.32 * dy, y + 0.32 * dx, 0.5 + randomAt(y, x) * 0.3, angle)
    }
  }
  for (const [x, y, s] of [
    [61.28, 62.18, 0.88],
    [61, 62.64, 0.55],
    [62.1, 66.9, 1.15],
    [62.3, 66.35, 0.55],
    [66.12, 61.22, 0.97],
    [65.7, 60.92, 0.58],
    [68, 66.85, 0.8],
    [69, 67.55, 0.58],
    [66.76, 67.75, 0.93],
    [57, 60.5, 1.12],
    [56.44, 61, 0.79],
    [61.75, 59.62, 0.58],
    [59.65, 65.95, 0.46],
    [58.65, 65.85, 0.36],
    [67.25, 64.97, 0.38],
    [69.65, 60.31, 0.6],
  ])
    add('stone', x, y, s, randomAt(x, y) * 6)
  for (let j = 0; j < 62; j++)
    for (let i = 0; i < 62; i++) {
      const x = 28 + i * 1.2 + randomAt(j, i) * 0.7,
        y = 28 + j * 1.2 + randomAt(i, j) * 0.72
      const p = { x, y },
        t = nearIndex(p),
        h = d.height[t],
        s = randomAt(x, y)
      const density =
        Math.cos(0.6 * x - 0.15 * y) +
        0.7 * Math.sin(y * 0.86 - 0.4 * x) +
        Math.sin(0.4 * x + 0.55 * y) * 0.58
      const edge = Math.max(Math.abs(x - 64), Math.abs(y - 64)) - SIDE * 0.5
      const rim = edge > 0
      if (edge > 10) continue
      const cluster = Math.max(0, Math.abs(y - 64) - 4.7, Math.abs(x - 64) - 9)
      if (
        h < 0.2 ||
        (!rim && distanceToRoad(x, y) < 1.6) ||
        (!rim && Math.abs(y - 64) < 3.5 && Math.abs(x - 64) < 9.7)
      )
        continue
      const central = Math.abs(y - 64) < 8 && Math.abs(x - 64) < 12
      if (central) {
        if (s > 0.26 * cluster + density * 0.3 + 0.32) continue
        if (d.items.some((o) => dist(o, p) < (o.kind === 'lodge' || o.kind === 'shrine' ? 2.25 : 1.05)))
          continue
      } else {
        // Outside the edit boundary the woods gradually thin into the dark
        // terrain. Inside it, clearings follow the paths and the high meadows.
        const cover = rim
          ? (1 - ease((edge - 0.48 * density) / 9)) * (0.87 + 0.13 * density)
          : 0.63 + 0.29 * density + 0.29 * ease((edge + 4) / 4) - 0.08 * uplands(x, y)
        if (
          s > cover ||
          pondEdge(x, y) < 1.18 ||
          houses.some(([u, v]) => (x - u) ** 2 + (y - v) ** 2 < 4.2)
        )
          continue
        if (outcrops.some(([u, v]) => (x - u) ** 2 + (y - v) ** 2 < 1.16)) continue
      }
      add('tree', x, y, 0.82 + 0.37 * randomAt(y, x), s * 6)
    }
  for (const [x, y] of [
    [46.6, 80.38],
    [48.5, 78.12],
    [51.6, 81.6],
    [72.9, 81.53],
    [76.02, 81.73],
    [79, 77.1],
    [82.25, 75.3],
    [46.8, 49.51],
    [51.85, 47.8],
    [53.4, 50.67],
    [57.4, 45.8],
    [74, 50.21],
    [80.42, 51.25],
    [80.75, 48.05],
  ]) {
    const a = randomAt(x, y) * 6
    add('flowers', x, y, 1.19, a)
    add('flowers', x + 0.38 * Math.cos(a), y + 0.38 * Math.sin(a), 0.8, a + 1)
  }
  for (const [x, y] of [
    [59.2, 67.95],
    [60.3, 67.1],
    [56, 65.72],
    [69.4, 61.14],
    [67.9, 60.25],
    [68.7, 59.91],
    [58.55, 60.6],
    [59.6, 60.55],
    [54.7, 61.9],
    [55.4, 61.45],
    [72.75, 66.1],
    [73.65, 65.9],
    [73.7, 62.15],
    [68.6, 68.68],
  ]) {
    if (d.items.every((o) => dist(o, { x, y }) > 0.95))
      add('tree', x, y, 0.96 + randomAt(x, y) * 0.17, randomAt(y, x) * 6)
  }
  for (const [x, y] of [
    [56.69, 65.98],
    [59.5, 65.7],
    [60.1, 62.48],
    [61.3, 65.58],
    [58.9, 61.38],
    [67, 62.7],
    [71.4, 65.1],
    [70, 61.16],
    [67.7, 66.02],
  ])
    add('flowers', x, y, 0.94)
  return d
}

export const local = (p: Point, b: Item) => {
  const x = p.x - b.x,
    y = p.y - b.y,
    cs = Math.cos(b.angle),
    sn = Math.sin(b.angle)
  return { x: x * cs + y * sn, y: -x * sn + y * cs }
}
export const onSpan = (p: Point, b: Item, pad = 0) => {
  const v = local(p, b)
  return Math.abs(v.x) < b.size * 0.5 + pad && Math.abs(v.y) < 0.8 + pad
}
export function walkGrid(w: World, d: Draft) {
  const g = new Grid(new Uint8Array(512 ** 2))
  g.walk.fill(1)
  for (let y = START * 4; y < END * 4; y++)
    for (let x = START * 4; x < END * 4; x++) {
      const p = { x: x / 4 + 0.125, y: y / 4 + 0.125 }
      const h = elevation(w, p.x, p.y)
      if (
        h >= -0.38 &&
        Math.hypot(
          elevation(w, p.x + 0.25, p.y) - elevation(w, p.x - 0.25, p.y),
          elevation(w, p.x, p.y + 0.25) - elevation(w, p.x, p.y - 0.25),
        ) < 0.5
      )
        g.walk[cell(p)] = 0
    }
  for (const o of d.items) {
    const r =
      { tree: 0.55, lodge: 1.13, stone: 0.5, shrine: 1, fern: 0, flowers: 0, bridge: 0, reed: 0 }[
        o.kind
      ] * o.size
    if (!r) continue
    for (let y = Math.floor((o.y - r) * 4); y <= (o.y + r) * 4; y++)
      for (let x = Math.floor((o.x - r) * 4); x <= (o.x + r) * 4; x++)
        if (Math.hypot(x / 4 + 0.125 - o.x, y / 4 + 0.125 - o.y) < r) g.walk[x + y * 512] = 1
  }
  for (const b of d.items.filter((o) => o.kind === 'bridge')) {
    for (let y = Math.floor((b.y - b.size) * 4); y < (b.y + b.size) * 4; y++)
      for (let x = Math.floor((b.x - b.size) * 4); x < (b.x + b.size) * 4; x++) {
        const p = { x: x / 4 + 0.125, y: y / 4 + 0.125 }
        if (inside(p) && onSpan(p, b)) g.walk[cell(p)] = 0
      }
  }
  return g
}

export function deck(w: World, b: Item) {
  const end = (sign: number) =>
    Math.max(
      0.16,
      elevation(
        w,
        b.x + Math.cos(b.angle) * b.size * 0.5 * sign,
        b.y + Math.sin(b.angle) * b.size * 0.5 * sign,
      ),
    ) + 0.045
  const a = end(-1),
    z = end(1)
  return { base: (a + z) * 0.5, slope: (z - a) / b.size }
}
export function floorAt(w: World, p: Point, bridges: Item[]) {
  for (const b of bridges)
    if (onSpan(p, b)) {
      const { base, slope } = deck(w, b),
        { x } = local(p, b)
      return base + slope * x + 0.35 * (1 - ((x * 2) / b.size) ** 2)
    }
  return elevation(w, p.x, p.y, true)
}

// Static figures and the temporary scale preview need the same clearance
// around scenery. Ground cover and raised decks do not block a footprint.
export const actorClearance: Record<Item['kind'], number> = {
  tree: 0.88,
  lodge: 1.36,
  stone: 0.55,
  shrine: 1.11,
  bridge: 0,
  flowers: 0,
  fern: 0,
  reed: 0,
}

export function stampActor(w: World, d: Draft, actor: Actor, erase: boolean): string {
  if (!validActor(actor)) return '请在地图范围内选择角色落点'
  const actors = d.actors ?? []
  if (erase) {
    let index = -1,
      nearest = 0.85
    for (const [i, other] of actors.entries()) {
      const distance = dist(actor, other)
      if (distance < nearest) {
        nearest = distance
        index = i
      }
    }
    if (index < 0) return '这里没有角色'
    actors.splice(index, 1)
    return ''
  }
  if (actors.length >= actorLimit) return '每张地图最多放置 96 名角色'
  if (actors.some((a) => dist(actor, a) < 0.94)) return '离其他角色太近了'

  let onBridge = false
  for (const item of d.items) {
    if (item.kind === 'bridge' && onSpan(actor, item)) {
      if (Math.abs(local(actor, item).y) > 0.46) return '请把角色放在桥面中间'
      onBridge = true
    }
    const radius = actorClearance[item.kind]
    if (radius && dist(actor, item) < radius * item.size + 0.32) return '请避开树木、岩石和建筑'
  }
  const { x, y, team, kind, angle } = actor
  if (!onBridge) {
    const h = elevation(w, x, y)
    if (h < -0.38) return '水太深了，试试浅滩或桥面'
    const heights = [
      h,
      elevation(w, x - 0.32, y),
      elevation(w, x + 0.32, y),
      elevation(w, x, y - 0.32),
      elevation(w, x, y + 0.32),
    ]
    if (Math.max(...heights) - Math.min(...heights) > 0.42) return '坡度太陡，请换一块平地'
  }
  actors.push({ x, y, team, kind, angle })
  d.actors = actors
  return ''
}
