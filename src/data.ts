export type Point = { x: number; y: number }
export type Spec = {
  shadowKey?: string
  treeTexture?: string
  maskRows?: number
  shadowWidth: number
  occluder?: number
  tint: number[]
  baseTexture?: string
  baseWidth: number
  key: string
  scale: number
  selection: number
  size: number
  mask: Uint8Array
  slot: number
  needs: string[]
  gold: number
  wood: number
  food: number
  hp: number
  seconds: number
  speed: number
}
export type Prop = Point & { z: number; id: string; key: string; angle: number; scale: number }
export type Key = 'q' | 'w' | 'e'
export type Spell = {
  id: string
  cost: number
  cooldown: number
  range: number
  area: number
  power: number
  count: number
  decay: number
  stun: number
  order: string
}
export type Fighter = {
  radius: number
  rank: number
  turn: number
  armor: number
  defense: number
  armorFactor: number
  multipliers: number[]
  acquire: number
  range: number
  cooldown: number
  windup: number
  recovery: number
  dice: number
  sides: number
  bonus: number
  missile: number
  cast: number
  mana: number
}
export type MapEntry = { id: string; title: string; name: string; players: number }
export type World = {
  workshop?: boolean
  guard: { start: number; max: number; timeout: number }
  smoothWeights: number[]
  mapId: string
  title: string
  cols: number
  rows: number
  bounds: { left: number; right: number; bottom: number; top: number }
  fighters: Record<string, Fighter>
  spells: Record<Key, Spell>
  name: string
  models: Record<string, ArrayBuffer>
  textures: Record<string, ArrayBuffer>
  buildList: string[]
  specs: Record<string, Spec>
  objects: Prop[]
  starts: (Point & { z: number })[]
  units: (Point & {
    id: string
    angle: number
    gold: number
    player: number
    z: number
    scale: number
  })[]
  fog: Record<string, number[]>
  camera: Record<string, number[]>
  zFog: Record<string, number[]>
  cliffs: { x: number; y: number; key: string; surface: string; base: number; rise?: number }[]
  shadow: Uint8Array
  waterColors: number[][]
  waterRate: number
  ground: Float32Array
  wet: Uint8Array
  grid: Uint8Array
  terrain: string[]
  waterFrames: string[]
  waterLevel: number
  waterHeights: Float32Array
  height: Float32Array
  tile: Uint8Array
  variation: Uint8Array
}
declare global {
  interface Window {
    island: {
      exportScene: (data: string) => Promise<boolean>
      openMode: (mode: 'vale' | 'map' | 'practice' | 'battle' | 'editor' | 'preview', mapId?: string) => void
      maps: () => Promise<MapEntry[]>
      load: () => Promise<World>
    }
  }
}
export const names: Record<string, string> = {
  ogru: '兽族步兵',
  ohun: '猎头者',
  oshm: '萨满祭司',
  hpea: '农民',
  hfoo: '步兵',
  htow: '城镇大厅',
  hkee: '主城',
  hcas: '城堡',
  hhou: '农场',
  hbar: '兵营',
  halt: '国王祭坛',
  hlum: '伐木场',
  hwtw: '哨塔',
  hbla: '铁匠铺',
  hvlt: '神秘藏宝室',
  harm: '车间',
  hars: '神秘圣地',
  hgra: '狮鹫笼',
  ngol: '金矿',
  LTlt: '树木',
}
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
export const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
export function elevation(w: World, x: number, y: number, includeWater = false) {
  x = clamp(x, 0, w.cols - 0.001)
  y = clamp(y, 0, w.rows - 0.001)
  const stride = w.cols + 1,
    i = Math.floor(y) * stride + Math.floor(x),
    u = x % 1,
    v = y % 1
  const sample = (h: Float32Array) =>
    u + v <= 1
      ? h[i] * (1 - u - v) + h[i + 1] * u + h[i + stride] * v
      : h[i + stride + 1] * (u + v - 1) + h[i + 1] * (1 - v) + h[i + stride] * (1 - u)
  const ground = sample(w.height)
  if (!includeWater || !(w.wet[i] || w.wet[i + 1] || w.wet[i + stride] || w.wet[i + stride + 1]))
    return ground
  return Math.max(ground, sample(w.waterHeights))
}
