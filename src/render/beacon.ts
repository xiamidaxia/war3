import * as T from 'three'
import { weather } from './weathering'

const tau = Math.PI * 2
const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const polar = (r: number, a: number, z: number) => v(r * Math.cos(a), r * Math.sin(a), z)
const gilt = 0x886341,
  edge = 0xc59761,
  bronze = 0x453733,
  patina = 0x253635
const marble = [0x454b55, 0x57616a, 0x636c72, 0x434555, 0x676165, 0x555a60]
const moss = [0x345b37, 0x546c31, 0x749240, 0x274333]
type P = T.Vector3

// Flat planes catch the light on bevels. Bake all the masonry into one mesh,
// keeping only the moving crystal and illuminated inlays separate.
class Carving {
  positions: number[] = []
  colors: number[] = []
  triangle(a: P, b: P, c: P, stone: number, light = 1) {
    const pigment = new T.Color(stone).multiplyScalar(light)
    for (const p of [a, b, c]) {
      this.positions.push(p.x, p.y, p.z)
      this.colors.push(pigment.r, pigment.g, pigment.b)
    }
  }
  facet(a: P, b: P, c: P, base: number, left: number, right: number) {
    this.positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z)
    for (const hex of [base, left, right]) {
      const color = new T.Color(hex)
      this.colors.push(color.r, color.g, color.b)
    }
  }
  face(a: P, b: P, c: P, d: P, tint: number, light = 1) {
    this.triangle(a, b, c, tint, light)
    this.triangle(a, c, d, tint, light)
  }

  // Revolve a radial section between two angles. Profiles start at the
  // outer bottom edge and run up to the inner lip.
  lathe(section: number[][], count = 40, a = 0, b = tau) {
    for (let i = 0; i < count; i++) {
      const start = a + (i * (b - a)) / count,
        end = a + ((i + 1) * (b - a)) / count
      for (let j = 1; j < section.length; j++) {
        const [r, z] = section[j - 1],
          [s, h, tint, light] = section[j]
        this.face(
          polar(r, start, z),
          polar(r, end, z),
          polar(s, end, h),
          polar(s, start, h),
          tint,
          light,
        )
      }
    }
    if (b - a < tau - 0.001 && section.length > 3) {
      const [r, z] = section[0]
      for (const angle of [a, b]) {
        for (let j = 2; j < section.length; j++) {
          const [s, h] = section[j - 1],
            [t, k, tint] = section[j]
          this.triangle(polar(r, angle, z), polar(s, angle, h), polar(t, angle, k), tint, 0.53)
        }
      }
    }
  }

  // Each pillar is a stack of octagonal, clipped-corner sections.
  pillar(x: number, y: number, a: number, profile: number[][], cap: number, ruined = false) {
    let prev: P[] = []
    for (let k = 0; k < profile.length; k++) {
      const [z, r, tint] = profile[k]
      const ring = [
        [-1, -0.67],
        [-0.67, -1],
        [0.67, -1],
        [1, -0.67],
        [1, 0.67],
        [0.67, 1],
        [-0.67, 1],
        [-1, 0.67],
      ].map(([u, w], i) => {
        const slope = ruined && k === profile.length - 1 ? 0.055 * u + 0.023 * Math.sin(i * 5.8) : 0
        return v(
          x + r * (u * Math.cos(a) - w * Math.sin(a)),
          y + r * (u * Math.sin(a) + w * Math.cos(a)),
          z + slope,
        )
      })
      for (let i = 0; i < 8; i++) {
        const next = (i + 1) % 8
        if (prev.length) this.face(prev[i], prev[next], ring[next], ring[i], tint, i % 2 ? 1 : 0.84)
        if (k === profile.length - 1) this.triangle(ring[i], ring[next], v(x, y, z), cap)
      }
      prev = ring
    }
  }

  // A faceted, double-pointed stone or ornament.
  shard(base: P, tip: P, r: number, tint: number, facets = 5) {
    const axis = tip.clone().sub(base).normalize()
    const left = axis
      .clone()
      .cross(Math.abs(axis.z) > 0.9 ? v(1, 0, 0) : v(0, 0, 1))
      .normalize()
    const up = axis.clone().cross(left)
    const belly = base.clone().lerp(tip, 0.42)
    const side = (i: number) =>
      belly
        .clone()
        .addScaledVector(left, r * Math.cos((tau * i) / facets))
        .addScaledVector(up, r * Math.sin((tau * i) / facets))
    for (let i = 0; i < facets; i++) {
      const a = side(i),
        b = side(i + 1)
      this.triangle(tip, a, b, tint, i % 2 ? 0.86 : 1)
      this.triangle(base, b, a, tint, 0.62)
    }
  }
  mesh<M extends T.Material>(material: M) {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3))
    g.computeVertexNormals()
    return new T.Mesh(g, material)
  }
}

function steps(stone: Carving, sigils: Carving) {
  stone.lathe([
    [1.035, -0.18],
    [1.035, 0.072, 0x34333b],
    [0.922, 0.14, 0x302d39],
    [0.9, 0.21, 0x212233],
    [0, 0.21, 0x191b21],
  ])
  for (let tier = 0; tier < 2; tier++) {
    const radius = tier ? 0.915 : 1.07
    const count = tier ? 14 : 18
    for (let i = 0; i < count; i++) {
      const a = ((i + tier * 0.37) * tau) / count,
        b = a + tau / count - 0.016
      const h = (tier ? 0.24 : 0.144) + Math.sin(i * 31) * (tier ? 0.014 : 0.024)
      const r = radius + Math.cos(i * 2.74) * (tier ? 0.018 : 0.051)
      const tint = marble[(i * 5 + tier) % marble.length]
      stone.lathe(
        [
          [r - 0.01, h - 0.115],
          [r, h - 0.083, tint, 0.48],
          [r, h - 0.032, tint, 0.79],
          [r - 0.027, h, tint, 1.53],
          [r - (tier ? 0.315 : 0.173), h, tint],
          [r - (tier ? 0.32 : 0.18), h - 0.068, tint, 0.65],
        ],
        3,
        a,
        b,
      )
    }
  }
  stone.lathe(
    [
      [0.664, 0.178],
      [0.664, 0.24, patina],
      [0.647, 0.272, 0x75737a],
      [0.613, 0.272, 0x3c4656],
      [0.59, 0.262, 0x1a2933],
      [0.565, 0.262, 0x232532],
      [0.56, 0.268, gilt],
      [0.54, 0.268, edge],
      [0.532, 0.258, bronze],
      [0.43, 0.258, 0x16232e],
      [0.416, 0.269, gilt],
      [0.387, 0.269, edge],
      [0.37, 0.254, bronze],
      [0, 0.254, 0x182f2e],
    ],
    48,
  )
  for (let i = 0; i < 16; i++) {
    const a = (i * tau) / 16
    const tip = polar(i % 4 ? 0.808 : 0.886, a, 0.257),
      end = polar(0.639, a, 0.26)
    const l = polar(0.68, a - 0.075, 0.255),
      r = polar(0.68, a + 0.075, 0.255),
      ridge = polar(0.711, a, 0.292)
    if (i % 2 === 0) {
      stone.face(tip, r, end, l, bronze)
      stone.triangle(tip, r, ridge, gilt)
      stone.triangle(tip, ridge, l, edge)
      stone.triangle(l, ridge, end, bronze)
      stone.triangle(end, ridge, r, patina)
    }
    // Radial inlay with a chevron, dash and diamond on the obsidian ring.
    const q = (x: number, y: number) => polar(x, a + y, 0.265)
    sigils.face(q(0.45, -0.071), q(0.467, -0.071), q(0.53, 0), q(0.511, 0), 0x65dbea)
    sigils.face(q(0.511, 0), q(0.53, 0), q(0.467, 0.071), q(0.45, 0.071), 0x65dbea)
    sigils.face(q(0.49, 0.11), q(0.49, 0.145), q(0.456, 0.145), q(0.456, 0.11), 0x32cbbf)
    sigils.lathe(
      [
        [0.607, 0.264],
        [0.58, 0.264, 0x41cad2],
      ],
      3,
      a + 0.03,
      a + tau / 16 - 0.05,
    )
  }
  // The moonstone seat is a patinated bronze cup with four curved claws.
  stone.lathe(
    [
      [0.365, 0.241],
      [0.365, 0.292, patina],
      [0.333, 0.325, gilt],
      [0.3, 0.325, edge],
      [0.252, 0.35, bronze],
      [0.226, 0.412, 0x313542],
      [0.241, 0.431, gilt],
      [0.207, 0.462, edge],
      [0.17, 0.462, bronze],
      [0.139, 0.404, 0x5b381f],
      [0, 0.404, 0x234740],
    ],
    16,
  )
  sigils.lathe(
    [
      [0.15, 0.423],
      [0, 0.423, 0x98fff3],
    ],
    20,
  )
  for (let i = 0; i < 4; i++) {
    const a = (tau * (i + 0.5)) / 4
    stone.shard(polar(0.308, a, 0.308), polar(0.286, a, 0.63), 0.071, gilt)
    sigils.shard(polar(0.31, a, 0.409), polar(0.296, a, 0.61), 0.029, 0x6bffe8)
  }
}

function ruins(stone: Carving, sigils: Carving) {
  for (const side of [-1, 1]) {
    const x = side * 0.79,
      y = 0.406,
      a = side * 0.317,
      h = side === 1 ? 0.921 : 1.25
    stone.pillar(
      x,
      y,
      a,
      [
        [0.18, 0.199],
        [0.294, 0.199, 0x454356],
        [0.34, 0.166, 0x77767a],
        [0.36, 0.16, bronze],
        [0.4, 0.16, gilt],
        [0.44, 0.153, 0x6f788a],
        [h - 0.22, 0.129, 0x373d50],
        [h - 0.196, 0.137, patina],
        [h - 0.143, 0.137, gilt],
        [h - 0.11, 0.121, edge],
        [h - 0.11, 0.158, bronze],
        [h, 0.158, 0x565d6f],
      ],
      0x858789,
      true,
    )
    const face = (dy: number, z: number) => v(x + dy * Math.sin(a), y - dy * Math.cos(a), z)
    stone.shard(face(0.169, 0.425), face(0.142, h - 0.179), 0.09, bronze, 4)
    sigils.shard(face(0.226, 0.496), face(0.183, h - 0.223), 0.039, 0x52cbef, 4)
    for (let j = 0; j < 3; j++) {
      const angle = side > 0 ? -0.42 - j * 0.215 : Math.PI + 0.55 + j * 0.319
      const ht = (side === 1 ? 0.544 : 0.43) - j * 0.061
      stone.pillar(
        0.93 * Math.cos(angle),
        0.93 * Math.sin(angle),
        angle,
        [
          [0.064, 0.102],
          [0.243, 0.13, 0x414055],
          [ht, 0.112, 0x525463],
        ],
        0x7c7a79,
        true,
      )
    }
    // Moss spill and hinged ivy leaves break up the deliberate symmetry.
    for (let j = 0; j < 42; j++) {
      const angle = j * 2.41,
        r = j < 9 ? 0.087 + 0.042 * Math.cos(j * 1.31) : 0.13 + 0.1 * Math.cos(j * 1.31),
        size = 0.04 + 0.03 * Math.cos(j * 1.673)
      const x0 = x + r * Math.cos(angle),
        y0 = y + r * Math.sin(angle),
        z = j < 9 ? h + (0.055 * r * Math.cos(angle - a)) / 0.158 : 0.228 + Math.abs(r - 0.2) * 0.54
      if (Math.hypot(x0, y0) > 1.055) continue
      const start = v(x0, y0, z - 0.026)
      stone.shard(
        start,
        start.clone().add(polar(size, angle, size * 1.4 + 0.025)),
        size * 0.72,
        moss[j % 4],
      )
    }
    for (let i = 0; i < 13; i++) {
      const base = v(x + side * (0.07 + 0.031 * Math.sin(i * 0.81)), y - 0.147, h - 0.04 - 0.035 * i)
      const end = base.clone().add(v((i % 2 ? 1 : -1) * 0.055, -0.023, -0.069))
      stone.shard(base, end, 0.024, moss[i % 4], 4)
    }
  }
}

// A pair of tapering stone crescents around the floating moonstone. Each
// carved voussoir is a closed solid with its own bevels and recessed inlay.
function halo(stone: Carving, sigils: Carving) {
  for (const side of [-1, 1]) {
    const point = (t: number, w: number, d: number) => {
      const a = -1.054 + t * 2.341
      const thickness = 0.231 * (1 - t ** 3.5) + 0.027
      const r = 0.431 + 0.094 * t + thickness * w
      return v(
        side * Math.cos(a) * r,
        0.187 + r * 0.623 * Math.sin(a) - d * 0.783,
        1.208 + r * 0.783 * Math.sin(a) + d * 0.623,
      )
    }
    const base = v(side * 0.42, 0.205, 0.31)
    stone.shard(base, point(0.23, 0.62, 0.01), 0.161, 0x37404b, 7)
    stone.shard(v(0.38 * side, 0.18, 0.33), point(0.18, 0.56, 0.091), 0.087, gilt, 5)
    for (let i = 0; i < 8; i++) {
      const lo = i / 8 + 0.002,
        hi = (i + 1) / 8 - 0.002
      const tone = marble[(i * 3 + (side === 1 ? 0 : 1)) % marble.length]
      const profile = [
        [0, -0.063],
        [0, 0.07, 0x294352],
        [0.11, 0.103, 0x718893],
        [0.18, 0.115, gilt],
        [0.25, 0.11, 0x24313b],
        [0.64, 0.11, 0x313441],
        [0.74, 0.127, tone],
        [0.87, 0.121, 0x86858a],
        [1, 0.077, tone],
        [1, -0.057, 0x3c3941],
        [0, -0.063, patina],
      ]
      for (let j = 1; j < profile.length; j++) {
        const [u, d] = profile[j - 1],
          [w, e, c] = profile[j]
        const p = (t: number) => point(t, u, d)
        const q = (t: number) => point(t, w, e)
        const mid = (hi + lo) / 2
        stone.face(p(lo), p(mid), q(mid), q(lo), c)
        stone.face(p(mid), p(hi), q(hi), q(mid), c)
        for (const t of [lo, hi]) stone.triangle(p(t), q(t), point(t, 0.48, 0), 0x2d3037)
      }
      if (i < 7) {
        const stroke = (x: number, y: number) => point(lo + (hi - lo) * x, y, 0.118)
        sigils.face(
          stroke(0.19, 0.43),
          stroke(0.5, 0.599),
          stroke(0.81, 0.43),
          stroke(0.5, 0.287),
          i % 2 === 0 ? 0x59cbd7 : 0x89f2f1,
        )
        const a = point(hi, 0.08, 0.097),
          b = point(lo, 0.08, 0.097)
        sigils.face(a, b, point(lo, 0.032, 0.088), point(hi, 0.032, 0.088), 0x36b9d7)
      }
    }
  }
}

function crystal() {
  const cut = new Carving()
  const tints = [0x1491cb, 0x45e4e4, 0x1a729a, 0x205d8e, 0x1eacc2, 0x48c6db, 0x14598e, 0x4a9ddd]
  for (let i = 0; i < 8; i++) {
    const a = (i * tau) / 8,
      b = ((i + 1) * tau) / 8
    const bottom = polar(0.203, a, -0.071),
      next = polar(0.203, b, -0.071)
    const upper = polar(0.229, a + 0.23, 0.111),
      corner = polar(0.229, b + 0.23, 0.111)
    const tip = v(0, 0, 0.615),
      base = v(0, 0, -0.58)
    cut.facet(tip, upper, corner, i % 3 === 0 ? 0x73dce6 : 0xefffee, tints[i], tints[(i + 1) % 8])
    cut.facet(base, next, bottom, 0x13345b, tints[(i + 5) % 8], 0x239bcb)
    cut.facet(bottom, next, upper, 0x18576d, tints[(i + 2) % 8], 0x3cbaba)
    cut.facet(upper, next, corner, 0x72e7ed, 0xf1fff9, tints[i])
    cut.shard(tip, upper, i % 3 ? 0.003 : 0.009, 0xbffffa, 4)
    cut.shard(base, bottom, 0.005, 0x59cce8, 4)
    cut.shard(upper, corner, 0.008, 0x99f6ff, 4)
  }
  return cut.mesh(new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }))
}

function glowTexture() {
  const n = 96,
    pixels = new Uint8Array(n * n * 4)
  for (let i = 0; i < n * n; i++) {
    const x = (((i % n) + 0.5) / n) * 2 - 1,
      y = ((Math.floor(i / n) + 0.5) / n) * 2 - 1
    const r = Math.min(1, Math.hypot(x, y))
    pixels.set([255, 255, 255, Math.round(255 * (1 - r) ** 2.8)], i * 4)
  }
  const tex = new T.DataTexture(pixels, n, n)
  tex.magFilter = tex.minFilter = T.LinearFilter
  tex.needsUpdate = true
  return tex
}

export class Beacon {
  readonly group = new T.Group()
  private gem = crystal()
  private glyphs = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, toneMapped: false })
  private glow = glowTexture()
  private aura = new T.Sprite(
    new T.SpriteMaterial({
      map: this.glow,
      color: 0x35d3eb,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  )
  private sparks = new T.InstancedMesh(
    new T.OctahedronGeometry(1),
    new T.MeshBasicMaterial({ color: 0xb0fdff, toneMapped: false }),
    18,
  )
  private transform = new T.Matrix4()

  constructor() {
    this.group.name = 'Beacon'
    const stone = new Carving(),
      runes = new Carving()
    steps(stone, runes)
    ruins(stone, runes)
    halo(stone, runes)
    const relic = stone.mesh(
      new T.MeshPhongMaterial({
        vertexColors: true,
        side: T.DoubleSide,
        shininess: 14,
        specular: 0x26293a,
      }),
    )
    weather(relic.geometry, relic.material, 'granite')
    relic.castShadow = relic.receiveShadow = true
    relic.name = 'Beacon/crescents'
    this.gem.name = 'Beacon/moonstone'
    this.gem.castShadow = true
    this.sparks.frustumCulled = false
    this.sparks.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.group.add(relic, runes.mesh(this.glyphs), this.gem, this.aura, this.sparks)
    this.update(0, 0)
  }

  update(time: number, progress: number) {
    const power = T.MathUtils.clamp(progress, 0, 1)
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.7)
    const height = 1.313 + 0.066 * Math.sin(time * 1.84) + 0.078 * power
    this.gem.position.z = height
    this.gem.rotation.z = 0.61 * time
    this.gem.material.color.setScalar(0.896 + 0.09 * pulse + 0.26 * power)
    this.glyphs.color.setRGB(
      0.79 + 0.21 * power,
      0.68 + 0.13 * pulse + 0.4 * power,
      0.69 + 0.21 * pulse + 0.92 * power,
    )
    this.aura.position.set(0, -0.183, height + 0.243)
    this.aura.scale.setScalar(1.61 + 0.14 * pulse + 0.31 * power)
    this.aura.material.opacity = 0.36 + 0.11 * pulse + 0.21 * power
    this.sparks.material.color.setRGB(0.23 + 0.36 * power, 0.86 + 0.09 * power, 0.93 + 0.07 * power)
    for (let i = 0; i < this.sparks.count; i++) {
      const age = (time * (0.25 + 0.031 * (i % 7)) + i * 0.371) % 1
      const a = i * 2.4 + 0.35 * time
      const r = 0.355 + 0.21 * Math.sin(i * 23.9) + age * 0.115
      const s = Math.sin(Math.PI * age) * (0.011 + 0.005 * pulse + 0.009 * power)
      this.transform.makeScale(s, s, 1.85 * s)
      this.transform.setPosition(r * Math.cos(a), r * Math.sin(a), 0.425 + 1.42 * age)
      this.sparks.setMatrixAt(i, this.transform)
    }
    this.sparks.instanceMatrix.needsUpdate = true
  }

  dispose() {
    this.group.removeFromParent()
    for (const item of this.group.children) {
      if (item instanceof T.InstancedMesh) item.dispose()
      if (item instanceof T.Mesh) {
        item.geometry.dispose()
        item.material.dispose()
      }
    }
    this.aura.material.dispose()
    this.glow.dispose()
  }
}
