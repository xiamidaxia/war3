import * as T from 'three'
import type { Atmosphere } from '../atmosphere'
import { clamp, elevation, type Point, type World } from '../data'
import { meadowForms } from './meadow-forms'

type Species = keyof ReturnType<typeof meadowForms>
type Plant = Point & {
  kind: Species
  z: number
  angle: number
  size: number
  tint: number
  placed?: boolean
}
const pageSize = 4
export const meadowAnchors: Readonly<Record<string, Species>> = {
  LPrs: 'rushes',
  ZPsh: 'fern',
  ZPfw: 'flowers',
}

const cover: Readonly<Record<string, number>> = {
  Lgrs: 0.8,
  Lgrd: 1,
  Ldrg: 0.32,
  Vgrs: 0.85,
  Vgrt: 1,
  Wgrs: 0.44,
  Yhdg: 0.3,
  Isnw: 0.055,
  Wsnw: 0.055,
  Wsng: 0.15,
}
const up = new T.Vector3(0, 0, 1)

// Per-cell seeds keep untouched terrain stable when an edit invalidates pages.
function stream(x: number, y: number) {
  let value = Math.imul(x + 31, 0x9e3779b1) ^ Math.imul(y - 97, 0x85ebca77)
  return () => {
    value = (Math.imul(value ^ (value >>> 15), 0x7feb352d) + 0x165667b1) | 0
    return (value >>> 0) / 4294967296
  }
}

function meadowMaterial(
  air: Pick<Atmosphere, 'apply'>,
  time: T.Uniform<number>,
  growth: T.Uniform<number>,
  foliage: boolean,
) {
  const m = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })
  air.apply(m, 'object')
  const shade = m.onBeforeCompile,
    baseKey = m.customProgramCacheKey()
  m.customProgramCacheKey = () => baseKey + '-meadow-' + (foliage ? 'foliage' : 'stone')
  m.onBeforeCompile = (shader, renderer) => {
    shade.call(m, shader, renderer)
    shader.uniforms.meadowTime = time
    shader.uniforms.meadowDensity = growth
    shader.vertexShader =
      'uniform float meadowTime, meadowDensity; attribute float meadowPlaced;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      vec2 anchor=instanceMatrix[3].xy;
      float seed=fract(dot(anchor,vec2(1.857,3.47)));
      float scale=max(meadowPlaced,smoothstep(seed*.84,seed*.84+.16,meadowDensity));
      ${
        foliage
          ? `
      // Bend along the same world-space wind as the crowns, with a quicker,
      // weaker secondary wave. The roots remain attached to the ground.
      float phase=meadowTime*1.6-dot(anchor,vec2(.75,.23));
      float gust=meadowTime*.73-dot(anchor,vec2(.22,.08));
      float sway=.09+.105*sin(phase+seed*.37)+.07*sin(gust)
                      +.042*sin(phase*2.6+seed*2.+position.y*12.);
      vec2 breeze=vec2(1.,.35);
      vec2 localWind=vec2(dot(instanceMatrix[0].xy,breeze),dot(instanceMatrix[1].xy,breeze))
                        /max(.001,length(instanceMatrix[0].xy));
      transformed.xy+=localWind*sway*max(0.,position.z)*smoothstep(0.,.23,position.z);
      `
          : ''
      }
      transformed*=scale;
      `,
      )
    if (foliage) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        '#include <normal_fragment_begin>\nif(!gl_FrontFacing)normal=-normal;',
      )
    }
  }
  return m
}

class Batch {
  private mesh?: T.InstancedMesh
  private transform = new T.Matrix4()
  private tint = new T.Color()
  private orientation = new T.Quaternion()
  private size = new T.Vector3()
  constructor(
    private group: T.Group,
    private kind: Species,
    private geom: T.BufferGeometry,
    private material: T.Material,
  ) {}

  set(plants: Plant[]) {
    let m = this.mesh
    if (!plants.length) {
      if (m) {
        m.visible = false
        m.count = 0
      }
      return
    }
    if (!m || m.instanceMatrix.count < plants.length) {
      if (m) {
        m.removeFromParent()
        m.dispose()
        // Release the previous per-instance placement buffer and VAO before
        // reusing this prototype with a larger attribute.
        this.geom.dispose()
      }
      const capacity = T.MathUtils.ceilPowerOfTwo(Math.max(plants.length, 64))
      this.geom.setAttribute(
        'meadowPlaced',
        new T.InstancedBufferAttribute(new Uint8Array(capacity), 1).setUsage(T.DynamicDrawUsage),
      )
      this.mesh = m = new T.InstancedMesh(this.geom, this.material, capacity)
      m.name = 'Meadow/' + this.kind
      m.instanceMatrix.setUsage(T.DynamicDrawUsage)
      m.instanceColor = new T.InstancedBufferAttribute(new Float32Array(capacity * 3), 3)
      m.instanceColor.setUsage(T.DynamicDrawUsage)
      m.receiveShadow = true
      m.frustumCulled = false // Only pages touching this camera are submitted.
      this.group.add(m)
    }
    m.visible = true
    m.count = plants.length
    const placed = this.geom.getAttribute('meadowPlaced') as T.InstancedBufferAttribute
    const scale = this.size,
      rotation = this.orientation
    for (let i = 0; i < plants.length; i++) {
      const p = plants[i]
      placed.setX(i, p.placed ? 1 : 0)
      rotation.setFromAxisAngle(up, p.angle)
      this.transform
        .makeRotationFromQuaternion(rotation)
        .scale(scale.setScalar(p.size))
        .setPosition(p.x, p.y, p.z)
      m.setMatrixAt(i, this.transform)
      m.setColorAt(i, this.tint.setRGB(p.tint, p.tint, 1 + (p.tint - 1) * 0.6))
    }
    for (const attribute of [m.instanceMatrix, m.instanceColor!, placed]) {
      attribute.clearUpdateRanges()
      attribute.addUpdateRange(0, m.count * attribute.itemSize)
      attribute.needsUpdate = true
    }
  }
  dispose() {
    this.mesh?.dispose()
    this.geom.dispose()
  }
}

/** Camera-local environmental details, independent of gameplay occupancy. */
export class Meadow {
  private group = new T.Group()
  private pages = new Map<number, Plant[]>()
  private anchors = new Map<number, Plant[]>()
  private boundsKey = ''
  private walls: Uint8Array
  private grove: Uint8Array
  private winter: boolean
  private cover: number[]
  private time = new T.Uniform(0)
  private density = new T.Uniform(1)
  private foliage: T.Material
  private rock: T.Material
  private batches = new Map<Species, Batch>()
  private pageWidth: number

  constructor(
    scene: T.Scene,
    air: Pick<Atmosphere, 'apply'>,
    private world: World,
    forms = meadowForms,
  ) {
    this.group.name = 'Meadow'
    this.group.visible = false
    scene.add(this.group)
    this.walls = new Uint8Array(world.cols * world.rows)
    this.grove = new Uint8Array(world.cols * world.rows)
    this.pageWidth = Math.ceil(world.cols / pageSize)
    this.winter = world.terrain.some((id) => id === 'Isnw' || id === 'Wsnw')
    this.cover = world.terrain.map((id) => cover[id] ?? 0)
    this.foliage = meadowMaterial(air, this.time, this.density, true)
    this.rock = meadowMaterial(air, this.time, this.density, false)
    const models = forms(this.winter)
    for (const kind of Object.keys(models) as Species[]) {
      this.batches.set(
        kind,
        new Batch(this.group, kind, models[kind], kind === 'stones' ? this.rock : this.foliage),
      )
    }
    this.rebuild()
  }

  /** Supply the edited brush disk for local changes. Undo, imports and
   * global changes invalidate all pages by calling rebuild without it. */
  rebuild(center?: Point, radius = 0) {
    const w = this.world
    if (center) {
      // A corner affects adjacent tiles and trees shade their neighbours.
      const reach = radius + 2
      const left = Math.max(0, Math.floor((center.x - reach) / pageSize))
      const right = Math.min(this.pageWidth - 1, Math.floor((center.x + reach) / pageSize))
      const bottom = Math.max(0, Math.floor((center.y - reach) / pageSize))
      const top = Math.min(Math.ceil(w.rows / pageSize) - 1, Math.floor((center.y + reach) / pageSize))
      for (let y = bottom; y <= top; y++)
        for (let x = left; x <= right; x++) this.pages.delete(x + y * this.pageWidth)
    } else this.pages.clear()
    this.anchors.clear()
    this.boundsKey = ''
    this.walls.fill(0)
    this.grove.fill(0)
    for (const p of w.cliffs) this.walls[p.x + p.y * w.cols] = 1
    for (const p of w.objects) {
      if (p.id === 'LTlt' || w.specs[p.id]?.treeTexture) {
        const x = Math.floor(p.x),
          y = Math.floor(p.y)
        for (let j = Math.max(0, y - 1); j <= Math.min(y + 1, w.rows - 1); j++)
          for (let i = Math.max(0, x - 1); i <= Math.min(x + 1, w.cols - 1); i++)
            this.grove[i + j * w.cols]++
      }
      const kind = meadowAnchors[p.id]
      if (!kind) continue
      const key = Math.floor(p.x / pageSize) + Math.floor(p.y / pageSize) * this.pageWidth
      if (!this.anchors.has(key)) this.anchors.set(key, [])
      this.anchors.get(key)!.push({
        kind,
        x: p.x,
        y: p.y,
        z: elevation(w, p.x, p.y, kind === 'rushes'),
        angle: p.angle,
        size: p.scale * (kind === 'rushes' ? 1.2 : 1.55),
        tint: 1,
        placed: true,
      })
    }
  }

  private scatter(x: number, y: number, out: Plant[]) {
    const w = this.world,
      cell = x + y * w.cols
    if (this.walls[cell]) return
    const stride = w.cols + 1,
      i = x + y * stride
    const wet = w.wet[i] || w.wet[i + 1] || w.wet[i + stride] || w.wet[i + stride + 1]
    const grove = this.grove[cell]
    const a = this.cover[w.tile[i]],
      b = this.cover[w.tile[i + 1]],
      c = this.cover[w.tile[i + stride]],
      d = this.cover[w.tile[i + stride + 1]]
    // Keep automatic vegetation off the exposed faces of steep hills.
    const heights = w.height
    const south = heights[i + 1] - heights[i],
      west = heights[i + stride] - heights[i]
    const north = heights[i + stride + 1] - heights[i + stride],
      east = heights[i + stride + 1] - heights[i + 1]
    const bareLower = south * south + west * west > 0.67
    const bareUpper = north * north + east * east > 0.67
    const random = stream(x, y)
    const add = (kind: Species, px: number, py: number, z: number, size: number, tint: number) => {
      out.push({ kind, x: px, y: py, z, size, angle: random() * Math.PI * 2, tint })
    }
    const winter = this.winter
    const patch = Math.sin(x * 1.12 + y * 0.88) * 0.21 + Math.cos(x * 1.74 - y * 1.21) * 0.17
    const gravel = /rok|rck|rbk|dro/.test(w.terrain[w.tile[i]])
    const density = 0.54 + patch
    // Use stratified samples rather than a screen-space noise field. Ground
    // cover thins out towards painted paths and disappears in the channel.
    const count = winter ? 2 : 3
    for (let j = 0; j < count; j++)
      for (let k = 0; k < count; k++) {
        const u = (k + random()) / count,
          v = (j + random()) / count
        if (u + v <= 1 ? bareLower : bareUpper) continue
        const px = x + u,
          py = y + v
        const grass = (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v
        const h = elevation(w, px, py)
        if (wet) {
          const water = w.waterHeights
          const z =
            u + v <= 1
              ? water[i] * (1 - u - v) + water[i + 1] * u + water[i + stride] * v
              : water[i + stride + 1] * (u + v - 1) +
                water[i + 1] * (1 - v) +
                water[i + stride] * (1 - u)
          const bank = h - z
          if (bank < -0.16) continue
          if (bank < 0.115) {
            const chance = random()
            if (!winter && chance < 0.24 * density)
              add('rushes', px, py, Math.max(z, h), 0.66 + random() * 0.46, 0.78 + random() * 0.32)
            else if (chance > 0.917 && bank > -0.042)
              add('stones', px, py, h, 0.56 + random() * 0.66, 0.76 + random() * 0.4)
            continue
          }
        }
        if (random() < grass * density * (grove > 4 ? 0.25 : 1)) {
          const size = (0.6 + 0.54 * random()) * (0.75 + 0.35 * grass)
          if (!winter && grove <= 2 && random() < 0.032 && density > 0.55) {
            add('flowers', px, py, h, size, 0.92 + random() * 0.22)
          } else add('grass', px, py, h, size, 0.68 + 0.43 * random() + patch * 0.42)
        } else if (!winter && grove > 0 && grove < 6 && grass > 0.4 && random() < 0.048) {
          add('fern', px, py, h, 0.7 + random() * 0.52, 0.73 + random() * 0.38)
        } else if (random() < (gravel ? 0.013 : winter ? 0.009 : 0.002)) {
          add('stones', px, py, h, 0.51 + random() * 0.61, 0.76 + random() * 0.44)
        }
      }
  }

  private page(x: number, y: number) {
    const key = x + y * this.pageWidth
    let page = this.pages.get(key)
    if (!page) {
      page = []
      const w = this.world
      for (let j = y * pageSize; j < Math.min(w.rows, (y + 1) * pageSize); j++)
        for (let i = x * pageSize; i < Math.min(w.cols, (x + 1) * pageSize); i++)
          this.scatter(i, j, page)
      this.pages.set(key, page)
    }
    return page
  }

  update(focus: Point, distance: number, amount: number, time: number) {
    this.time.value = time
    this.density.value = clamp(amount, 0, 1) * (1 - T.MathUtils.smoothstep(distance, 21, 35))
    this.group.visible = amount > 0 && (this.density.value > 0 || this.anchors.size > 0)
    if (!this.group.visible) return
    const w = this.world,
      aspect = typeof window === 'undefined' ? 1.6 : window.innerWidth / window.innerHeight
    const rx = 0.54 * distance * aspect + 2
    const left = Math.max(0, Math.floor((focus.x - rx) / pageSize))
    const right = Math.min(this.pageWidth - 1, Math.floor((focus.x + rx) / pageSize))
    const bottom = Math.max(0, Math.floor((focus.y - distance * 0.53 - 2) / pageSize))
    const top = Math.min(
      Math.ceil(w.rows / pageSize) - 1,
      Math.floor((focus.y + distance * 0.76 + 2) / pageSize),
    )
    // Raise the distance budget in coarse steps. The shader smooths the
    // transition inside each step so only invisible instances are skipped.
    const threshold = Math.ceil(this.density.value * 8) / 8
    const key = [left, right, bottom, top, threshold].join(',')
    if (key === this.boundsKey) return
    this.boundsKey = key
    const groups: Record<Species, Plant[]> = { grass: [], flowers: [], rushes: [], fern: [], stones: [] }
    for (let y = bottom; y <= top; y++)
      for (let x = left; x <= right; x++) {
        // Hand-placed props survive zooming out even when automatic detail
        // is culled, so a stamp never disappears while editing.
        const placed = this.anchors.get(x + y * this.pageWidth)
        if (placed) for (const p of placed) groups[p.kind].push(p)
        if (!threshold) continue
        for (const p of this.page(x, y)) {
          const seed = p.x * 1.857 + p.y * 3.47
          // Matches the vertex shader. Preserve the wrap around 0/1, where
          // Float32 rounding could otherwise pop a fully grown plant.
          if ((seed % 1) * 0.84 > threshold + 0.002 && seed % 1 < 0.998) continue
          groups[p.kind].push(p)
        }
      }
    for (const [kind, batch] of this.batches) batch.set(groups[kind])
  }

  dispose() {
    this.group.removeFromParent()
    this.pages.clear()
    this.anchors.clear()
    for (const batch of this.batches.values()) batch.dispose()
    this.foliage.dispose()
    this.rock.dispose()
  }
}
