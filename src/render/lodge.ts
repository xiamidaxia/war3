import * as T from 'three'
import { randomSource } from './forest-atlas'
import { lamplight, weather } from './weathering'

const wood = 0x5c3926,
  bark = 0x2a1e20,
  pine = 0x896042,
  honey = 0xbd8952
const plaster = 0xc1ad8d,
  iron = 0x242733,
  brass = 0xcb9459,
  jade = 0x255566
const stones = [0x757477, 0x908679, 0x66656a, 0x8b7e68, 0x817b78, 0x766f63]
const tiles = [0x244973, 0x21466b, 0x325e7a, 0x284467, 0x1d3858, 0x355383, 0x253357, 0x315b7d]
const leaves = [0x4e7436, 0x697d32, 0xa0af53, 0x377052]
const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const up = v(0, 0, 1),
  tau = Math.PI * 2
type P = T.Vector3

// Keep the lit panes separate. Both meshes are shared when the editor
// clones a cottage, including the individual shingles, joinery and plants.
class Batch {
  private vertices: number[] = []
  private colors: number[] = []
  private triangles: number[] = []
  face(color: number, points: P[], value = 1, lights?: number[]) {
    const tint = new T.Color(color).multiplyScalar(value)
    const start = this.vertices.length / 3
    points.forEach((p, i) => {
      this.vertices.push(p.x, p.y, p.z)
      const k = lights?.[i] ?? 1
      this.colors.push(tint.r * k, tint.g * k, tint.b * k)
      if (i >= 2) this.triangles.push(start, start + i - 1, start + i)
    })
  }
  beam(a: P, b: P, wide: number, deep: number, color: number, across?: P) {
    const axis = b.clone().sub(a).normalize()
    const x = (across?.clone() ?? axis.clone().cross(Math.abs(axis.z) > 0.99 ? v(0, 1) : up)).normalize()
    const y = axis
      .clone()
      .cross(x)
      .multiplyScalar(deep * 0.5)
    x.multiplyScalar(wide * 0.5)
    const section = (center: P) =>
      [-1, 1, 1, -1].map((s, i) =>
        center
          .clone()
          .addScaledVector(x, s)
          .addScaledVector(y, i < 2 ? -1 : 1),
      )
    const bottom = section(a),
      top = section(b)
    this.face(color, bottom.slice().reverse(), 0.74)
    this.face(color, top, 1.14)
    for (let j = 0; j < 4; j++) {
      const k = (j + 1) % 4
      this.face(color, [bottom[j], bottom[k], top[k], top[j]], 1, [0.77, 0.77, 1.05, 1.05])
    }
  }
  block(x: number, y: number, z: number, w: number, d: number, h: number, color: number) {
    this.beam(v(x, y, z - h / 2), v(x, y, z + h / 2), w, d, color)
  }
  // Sections in increasing axial order. A profile can turn back inside
  // itself to form a rolled lip, an annular frame or the mouth of a pot.
  round(center: P, axis: P, profile: number[][], sides = 10) {
    const x = axis
      .clone()
      .cross(Math.abs(axis.z) > 0.99 ? v(0, 1) : up)
      .normalize()
    const y = axis.clone().cross(x)
    let prev: P[] = []
    for (const [offset, r, color] of profile) {
      const ring = Array.from({ length: sides }, (_, i) =>
        center
          .clone()
          .addScaledVector(axis, offset)
          .addScaledVector(x, Math.cos((tau * i) / sides) * r)
          .addScaledVector(y, Math.sin((tau * i) / sides) * r),
      )
      for (let i = 0; prev.length && i < sides; i++) {
        const j = (i + 1) % sides
        const face = [prev[i], prev[j], ring[j], ring[i]]
        if (!r) face.pop()
        if (prev[i].equals(prev[j])) face.shift()
        this.face(color, face, i % 2 ? 1 : 0.9)
      }
      prev = ring
    }
  }
  mesh(lit = false) {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.vertices, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3))
    g.setIndex(this.triangles)
    g.computeVertexNormals()
    const settings = { vertexColors: true, side: T.DoubleSide }
    const material = lit
      ? new T.MeshBasicMaterial({ ...settings, toneMapped: false })
      : new T.MeshPhongMaterial({ ...settings, specular: 0x222d36, shininess: 12 })
    if (material instanceof T.MeshPhongMaterial) weather(g, material, 'slate')
    const mesh = new T.Mesh(g, material)
    mesh.name = lit ? 'Hearthlight' : 'Wayfarer inn'
    mesh.castShadow = mesh.receiveShadow = !lit
    return mesh
  }
}

type Dice = () => number
function pick(list: number[], rand: Dice) {
  return list[Math.floor(rand() * list.length)]
}

// Swept roof with an upturn at the gable ends. Every course overlaps the
// previous one, darkening at its head before the next row casts a shadow.
function roof(m: Batch, rand: Dice, porch: boolean) {
  const rows = porch ? 5 : 9,
    columns = porch ? 5 : 12
  const span = porch ? 0.42 : 0.72
  const point = (u: number, slope: number, dz = 0) => {
    const t = 1 - Math.abs(slope)
    const lift = (porch ? 0.077 : 0.139) * Math.pow(u * 2 - 1, 4)
    const z = 0.859 + lift + (porch ? 0.602 : 0.886) * t * (0.52 + 0.48 * t) + dz
    return porch
      ? v(-0.266 + slope * span, -0.869 + 0.82 * u, z)
      : v((u - 0.5) * 1.916, 0.029 + slope * span, z)
  }
  for (const side of [-1, 1]) {
    const p = (u: number, q: number, h = 0) => point(u, (1 - q) * side, h)
    for (let row = 0; row < rows; row++) {
      const base = row / rows,
        head = (row + 1) / rows
      for (let section = 0; section < 6; section++) {
        const u = section / 6,
          w = (section + 1) / 6
        m.face(0x101d2a, [
          p(u, base, -0.035),
          p(w, base, -0.035),
          p(w, head, -0.035),
          p(u, head, -0.035),
        ])
      }
      for (let col = 0; col < columns + (row % 2); col++) {
        const start = (col - 0.5 * (row % 2)) / columns
        const a = Math.max(start, 0) + 0.0015,
          b = Math.min(start + 1 / columns, 1) - 0.0015
        const toe = base - (0.02 + rand() * 0.088) / rows
        const clip = 0.211 / rows,
          cut = (b - a) * 0.31
        const h = 0.044 + rand() * 0.014
        const c = pick(tiles, rand)
        const edge = [p(a, toe + clip, h), p(a + cut, toe, h), p(b - cut, toe, h), p(b, toe + clip, h)]
        m.face(
          c,
          [...edge, p(b, head, 0.003), p(a, head, 0.003)],
          0.82 + 0.29 * base,
          [1.17, 1.57, 1.38, 0.93, 0.48, 0.61],
        )
        for (let i = 1; i < 4; i++) {
          const x = edge[i - 1],
            y = edge[i]
          m.face(
            c,
            [x, y, y.clone().addScaledVector(up, -0.046), x.clone().addScaledVector(up, -0.046)],
            0.65,
          )
        }
        for (const [u, i] of [
          [a, 0],
          [b, 3],
        ])
          m.face(c, [edge[i], p(u, head, 0.003), edge[i].clone().addScaledVector(up, -0.046)], 0.47)
      }
    }
    const cross = porch ? v(0, 1) : v(1)
    for (const end of [0, 1]) {
      // Matching plaster inset and a two-tone carved bargeboard.
      const s = porch ? (end ? 0.5 : 0.171) : end ? 0.909 : 0.091
      for (let i = 0; i < 4; i++) {
        const a = i / 4,
          b = (i + 1) / 4
        m.face(plaster, [p(s, a, -0.045), p(s, b, -0.045), p(s, b).setZ(0.77), p(s, a).setZ(0.77)], 0.88)
        m.face(bark, [p(s, a, -0.045), p(s, b, -0.045), p(end, b, -0.068), p(end, a, -0.068)])
        m.beam(p(end, a, -0.042), p(end, b, -0.042), 0.064, 0.079, bark, cross)
        m.beam(
          p(end, a, -0.002),
          p(end, b, -0.002),
          0.078,
          0.036,
          i === 0 || i === 3 ? brass : pine,
          cross,
        )
        m.beam(p(end, a, 0.024), p(end, b, 0.024), 0.056, 0.033, 0x917142, cross)
      }
    }
    for (let j = 0; j < 6; j++) {
      m.beam(p(j / 6, 0, -0.063), p((j + 1) / 6, 0, -0.063), 0.081, 0.082, wood)
    }
    for (let i = 0; i <= columns; i++) {
      const s = i / columns
      m.beam(p(s, 0, -0.102), p(s, 0.25, -0.102), 0.043, 0.061, pine, cross)
    }
  }
  // Raised ceramic half-round ridge caps with rolled seams.
  for (let i = 0; i < columns; i++) {
    const start = i / columns,
      end = (i + 1) / columns
    const a = point(start, 0, 0.027),
      b = point(end, 0, 0.027)
    const dir = b.clone().sub(a)
    const l = dir.length(),
      r = porch ? 0.057 : 0.073
    m.round(
      a,
      dir.normalize(),
      [
        [0, 0],
        [0, r, 0x2f3137],
        [0.021, r * 1.012, i % 3 === 0 ? brass : 0x569497],
        [0.026, r * 0.87, 0x1d2e43],
        [l, r * 0.98, 0x2b4c6a],
        [l, 0, brass],
      ],
      8,
    )
  }
}

function chimney(m: Batch, rand: Dice) {
  const x = -0.562,
    y = 0.292
  m.block(x, y, 1.561, 0.241, 0.236, 0.83, 0x342f2d)
  for (let row = 0; row < 9; row++) {
    const z = 1.243 + row * 0.087
    for (const side of [-1, 1]) {
      const col = (row * 2 + side) % 5 === 0 ? 0x8a6854 : pick(stones, rand)
      const span = 0.263 + rand() * 0.038
      if (row % 2) m.block(x + 0.069 * side, y, z, 0.132, span, 0.082, col)
      else m.block(x, y + 0.069 * side, z, span, 0.132, 0.082, col)
    }
  }
  m.block(x, y, 1.98, 0.295, 0.298, 0.043, iron)
  m.block(x, y, 2.019, 0.336, 0.332, 0.06, 0x9a8d7b)
  m.block(x, y, 2.055, 0.291, 0.289, 0.023, 0x514846)
  for (const side of [-1, 1])
    m.round(
      v(x + side * 0.07, y, 2.056),
      up,
      [
        [0, 0.064],
        [0.092, 0.051, 0x734234],
        [0.103, 0.062, brass],
        [0.129, 0.062, iron],
        [0.129, 0.042, 0x827370],
        [0.063, 0.037, 0x432726],
        [0.062, 0, 0x231919],
      ],
      8,
    )
}

function structure(m: Batch, rand: Dice) {
  // Thick foundations continue into the hillside beneath the floor.
  m.block(0, 0, 0.057, 1.621, 1.11, 0.383, 0x66574e)
  for (let tier = 0; tier < 2; tier++) {
    for (const s of [-1, 1]) {
      for (let i = 0; i < 8; i++)
        m.block(
          (i - 3.5) * 0.208,
          s * 0.54,
          0.061 + 0.112 * tier,
          0.202,
          0.121,
          0.108,
          pick(stones, rand),
        )
      for (let i = 0; i < 5; i++)
        m.block(
          s * 0.794,
          (i - 2) * 0.222,
          0.061 + 0.112 * tier,
          0.109,
          0.212,
          0.108,
          pick(stones, rand),
        )
    }
  }
  m.block(0, 0, 0.609, 1.561, 1.06, 0.73, plaster)
  for (const sign of [-1, 1]) {
    for (const z of [0.254, 0.79]) {
      m.block(0, sign * 0.555, z, 1.69, 0.082, 0.085, wood)
      m.block(0.8 * sign, 0, z, 0.084, 1.108, 0.085, wood)
    }
    for (const side of [-1, 1]) {
      const x = 0.794 * side,
        y = 0.547 * sign
      m.block(x, y, 0.63, 0.116, 0.106, 0.741, wood)
      m.beam(v(x, y * 0.8, 0.641), v(x, y * 1.14, 0.822), 0.05, 0.062, pine)
      m.beam(v(x, y * 0.805, 0.803), v(x, 0, 1.288), 0.05, 0.044, wood)
    }
    m.block(sign * 0.795, 0, 1.109, 0.072, 0.065, 0.697, wood)
    for (const x of [-0.565, 0.058, 0.648]) m.block(x, 0.549 * sign, 0.54, 0.051, 0.06, 0.54, wood)
  }
  m.block(-0.266, -0.612, 0.51, 0.64, 0.231, 0.813, plaster)
  for (const s of [-1, 1]) {
    m.block(-0.266 + s * 0.298, -0.73, 0.477, 0.079, 0.084, 0.756, wood)
    m.beam(v(-0.266 + s * 0.299, -0.737, 0.756), v(-0.266, -0.737, 1.207), 0.048, 0.055, wood, v(0, 1))
    m.block(-0.266 + s * 0.296, -0.73, 0.111, 0.124, 0.156, 0.21, pick(stones, rand))
  }
  m.block(-0.266, -0.732, 0.766, 0.679, 0.091, 0.065, wood)
}

function entrance(m: Batch, light: Batch, rand: Dice) {
  const x = -0.266
  for (let i = 0; i < 3; i++)
    m.block(x, -0.958 + 0.091 * i, 0.018 + 0.046 * i, 0.549 - i * 0.046, 0.17, 0.071, pick(stones, rand))
  // Curved header enclosing a seven-plank, iron-bound oak door.
  for (let i = 0; i < 7; i++) {
    const dx = (i - 3) * 0.043,
      h = 0.35 + Math.sqrt(0.153 ** 2 - dx ** 2)
    m.block(x + dx, -0.754, 0.146 + h * 0.5, 0.041, 0.048, h, i % 2 ? pine : 0xb36530)
  }
  for (const s of [-1, 1]) m.block(x + 0.174 * s, -0.766, 0.314, 0.051, 0.078, 0.38, bark)
  let prev = v(x + 0.175, -0.766, 0.496)
  for (let i = 1; i <= 12; i++) {
    const p = v(x + 0.175 * Math.cos((i * tau) / 24), -0.766, 0.496 + 0.175 * Math.sin((i * tau) / 24))
    m.beam(prev, p, 0.079, 0.056, i === 6 || i === 7 ? brass : wood, v(0, 1))
    prev = p
  }
  for (const z of [0.226, 0.459]) {
    m.block(x - 0.085, -0.788, z, 0.164, 0.019, 0.026, iron)
    for (const dx of [-0.13, -0.033]) m.block(x + dx, -0.801, z, 0.011, 0.007, 0.012, brass)
  }
  const front = v(0, -1)
  m.round(
    v(x + 0.085, -0.78, 0.337),
    front,
    [
      [0, 0.029],
      [0.019, 0.038, iron],
      [0.035, 0.019, brass],
      [0.043, 0, brass],
    ],
    7,
  )
  const medallion = v(x, -0.78, 0.539)
  m.round(
    medallion,
    front,
    [
      [0, 0.045],
      [0.01, 0.052, jade],
      [0.021, 0.034, brass],
    ],
    6,
  )
  light.round(
    medallion,
    front,
    [
      [0.021, 0.034],
      [0.024, 0, 0xffd677],
    ],
    6,
  )
  const eye = v(x, -0.743, 0.964)
  m.round(
    eye,
    front,
    [
      [0, 0.14],
      [0.033, 0.149, bark],
      [0.056, 0.116, pine],
      [0.062, 0.104, brass],
    ],
    16,
  )
  light.round(
    eye,
    front,
    [
      [0.051, 0.116],
      [0.067, 0, 0xffcf64],
    ],
    16,
  )
  for (let i = 0; i < 3; i++) {
    const d = v(0.106 * Math.cos((i * tau) / 6), 0, 0.106 * Math.sin((i * tau) / 6))
    const center = eye.clone().addScaledVector(front, 0.07)
    m.beam(center.clone().add(d), center.sub(d), 0.012, 0.012, wood, front)
  }
  m.round(
    eye,
    front,
    [
      [0.069, 0.025],
      [0.079, 0, brass],
    ],
    6,
  )
  // Iron lantern hung on the right jamb.
  const lamp = v(0.04, -0.857, 0.469)
  m.block(lamp.x, -0.809, 0.698, 0.03, 0.179, 0.031, iron)
  m.block(lamp.x, lamp.y, 0.641, 0.012, 0.012, 0.121, brass)
  m.round(
    lamp,
    up,
    [
      [0, 0],
      [0.03, 0.058, iron],
      [0.046, 0.058, brass],
      [0.124, 0.068, iron],
      [0.16, 0, iron],
    ],
    6,
  )
  light.round(
    lamp,
    up,
    [
      [0.043, 0.06],
      [0.119, 0.071, 0xffc241],
    ],
    6,
  )
  m.round(
    lamp,
    up,
    [
      [0.12, 0.081],
      [0.169, 0.018, iron],
      [0.179, 0, brass],
    ],
    6,
  )
}

function windows(m: Batch, light: Batch, rand: Dice) {
  function windowAt(center: P, out: P) {
    const right = up.clone().cross(out)
    const spot = (dx: number, dy: number, dz: number) =>
      center.clone().addScaledVector(right, dx).addScaledVector(out, dy).addScaledVector(up, dz)
    function strip(
      batch: Batch,
      x: number,
      y: number,
      z: number,
      w: number,
      d: number,
      h: number,
      c: number,
    ) {
      batch.beam(spot(x, y, z - h / 2), spot(x, y, z + h / 2), w, d, c, right)
    }
    strip(m, 0, 0, 0, 0.345, 0.057, 0.402, bark)
    strip(light, 0, 0.031, 0, 0.266, 0.011, 0.316, 0xffc34d)
    strip(light, 0, 0.037, -0.082, 0.264, 0.008, 0.128, 0xffe38b)
    strip(m, 0, 0.053, 0, 0.021, 0.026, 0.343, wood)
    strip(m, 0, 0.052, 0.018, 0.282, 0.026, 0.022, wood)
    for (const sign of [-1, 1]) {
      const x = sign * 0.224
      strip(m, x, 0.035, 0.01, 0.091, 0.037, 0.356, jade)
      for (let i = 0; i < 3; i++) strip(m, x, 0.057, -0.107 + i * 0.11, 0.092, 0.022, 0.026, 0x48a286)
      strip(m, x, 0.07, 0.119, 0.021, 0.008, 0.014, brass)
    }
    strip(m, 0, 0.061, -0.184, 0.406, 0.152, 0.044, pine)
    strip(m, 0, 0.119, -0.147, 0.396, 0.065, 0.055, wood)
    for (let i = 0; i < 16; i++) {
      const x = (rand() - 0.5) * 0.352,
        z = -0.109 + rand() * 0.07
      const origin = spot(x, 0.09, -0.14)
      const tip = spot(x, 0.124 + rand() * 0.071, z)
      m.face(pick(leaves, rand), [
        origin,
        tip.clone().addScaledVector(right, 0.037),
        tip.clone().addScaledVector(up, 0.045),
        tip.clone().addScaledVector(right, -0.037),
      ])
      if (i % 2)
        m.round(
          tip,
          up,
          [
            [-0.024, 0],
            [0, 0.029, 0xcb3945],
            [0.024, 0, i % 3 ? 0xff8366 : 0xffef8a],
          ],
          5,
        )
    }
  }
  windowAt(v(0.207, -0.558, 0.537), v(0, -1))
  windowAt(v(0.808, 0.153, 0.537), v(1))
  windowAt(v(-0.808, 0.022, 0.537), v(-1))
  windowAt(v(0.368, 0.549, 0.537), v(0, 1))
}

function garden(m: Batch, rand: Dice) {
  for (const sign of [1, -1]) {
    const x = sign > 0 ? 0.671 : -0.791,
      y = sign > 0 ? -0.931 : -0.761
    for (let i = 0; i < 3; i++) {
      const px = x + (i - 1) * 0.264
      const h = 0.279 + rand() * 0.098
      m.block(px, y, h * 0.43, 0.069, 0.069, h * 1.14, pine)
      m.round(
        v(px, y, h),
        up,
        [
          [0, 0.059],
          [0.027, 0.053, wood],
          [0.067, 0, honey],
        ],
        4,
      )
      if (i)
        for (const z of [0.111, 0.228])
          m.beam(
            v(px - 0.27, y - 0.04, z),
            v(px, y - 0.04, z + 0.019),
            0.036,
            0.045,
            i === 1 ? pine : 0xaf6431,
          )
    }
    for (let i = 0; i < 23; i++) {
      const center = v(x + (rand() - 0.5) * 0.632, y + (rand() - 0.45) * 0.184, -0.028)
      const a = rand() * tau
      const tip = center.clone().add(v(0.072 * Math.cos(a), 0.072 * Math.sin(a), 0.125 + rand() * 0.093))
      const half = v(-0.05 * Math.sin(a), 0.05 * Math.cos(a), 0)
      const bend = center.clone().lerp(tip, 0.62)
      const peak = bend.clone().addScaledVector(up, 0.036)
      const shade = pick(leaves, rand)
      m.face(shade, [center, bend.clone().add(half), tip, peak], 1, [0.36, 0.85, 1.4, 1])
      m.face(shade, [center, peak, tip, bend.sub(half)], 0.8, [0.36, 1, 1.4, 0.85])
    }
  }
  // Rain barrel tucked under the eaves and the bright cut ends of a woodpile.
  const barrel = v(0.936, 0.437, 0)
  m.round(
    barrel,
    up,
    [
      [-0.035, 0.094],
      [0.145, 0.119, pine],
      [0.285, 0.094, 0xa56332],
      [0.291, 0.08, honey],
      [0.258, 0.072, bark],
      [0.26, 0, 0x396960],
    ],
    12,
  )
  for (const z of [0.047, 0.216])
    m.round(
      barrel,
      up,
      [
        [z, 0.111],
        [z + 0.023, 0.113, iron],
      ],
      12,
    )
  for (let row = 0; row < 3; row++)
    for (let i = 0; i < 4 - row; i++) {
      const root = v(-0.72 + row * 0.046 + i * 0.092, 0.576, 0.052 + 0.078 * row)
      const length = 0.305 + 0.05 * rand()
      m.round(
        root,
        v(0, 1),
        [
          [0, 0.048],
          [length, 0.047, bark],
          [length + 0.005, 0.036, 0xd39754],
          [length + 0.007, 0, pine],
        ],
        8,
      )
    }
}

// A little octagonal watch room is built into the south-east corner of
// the inn. Each bay has an individual lancet and an extended stone corbel.
function watchRoom(m: Batch, light: Batch, rand: Dice) {
  const center = v(0.703, -0.43, 0)
  const at = (a: number, r: number, z: number) =>
    center.clone().add(v(r * Math.cos(a), r * Math.sin(a), z))
  m.round(
    center,
    up,
    [
      [-0.12, 0.351],
      [0.16, 0.346, 0x494646],
      [0.195, 0.326, 0x958877],
      [0.226, 0.309, wood],
      [0.93, 0.298, 0x797471],
      [0.955, 0.339, iron],
      [0.996, 0.349, brass],
      [1.028, 0.338, bark],
      [1.05, 0.389, wood],
      [1.088, 0.377, pine],
      [1.11, 0.32, brass],
      [1.478, 0.316, 0x494854],
      [1.493, 0.389, wood],
      [1.533, 0.46, iron],
      [1.554, 0.46, brass],
    ],
    8,
  )
  for (let i = 0; i < 8; i++) {
    const a = (i * tau) / 8,
      b = ((i + 1) * tau) / 8,
      axis = (a + b) * 0.5
    const across = v(-Math.sin(axis), Math.cos(axis))
    const spot = (r: number, z: number, x = 0) => at(axis, r, z).addScaledVector(across, x)
    for (let row = 0; row < 6; row++) {
      const z = 0.225 + row * 0.118
      const r = 0.319 + rand() * 0.019
      m.face(
        pick(stones, rand),
        [at(a, r, z), at(b, r, z), at(b, r - 0.005, z + 0.107), at(a, r - 0.005, z + 0.107)],
        1,
        [0.72, 0.7, 0.91, 1.24],
      )
    }
    m.beam(at(a, 0.289, 0.718), at(a, 0.361, 1.053), 0.071, 0.062, wood)
    m.beam(at(a, 0.315, 1.072), at(a, 0.335, 1.529), 0.056, 0.068, wood)
    m.beam(at(a, 0.357, 1.077), at(a, 0.357, 1.17), 0.035, 0.055, brass)
    const pane = (batch: Batch, r: number, s: number, color: number) => {
      const bottom = 1.129,
        spring = 1.322
      batch.face(
        color,
        [
          spot(r, bottom, -s),
          spot(r, bottom, s),
          spot(r, spring, s),
          spot(r, spring + s * 0.93),
          spot(r, spring, -s),
        ],
        1,
        [1.36, 1.13, 0.81, 0.43, 0.79],
      )
    }
    pane(m, 0.301, 0.098, iron)
    pane(light, 0.308, 0.074, 0xffb13e)
    m.beam(spot(0.317, 1.116), spot(0.317, 1.38), 0.014, 0.016, wood, across)
    m.beam(spot(0.319, 1.307, -0.082), spot(0.319, 1.307, 0.082), 0.014, 0.015, brass)
    for (const sign of [-1, 1])
      m.beam(spot(0.32, 1.314, 0.087 * sign), spot(0.32, 1.416), 0.015, 0.025, brass)
  }
  // Staggered courses flare at the base and steepen toward the brass cap.
  const cone = (a: number, t: number, offset = 0) =>
    at(a, 0.035 + 0.425 * (1 - t) ** 1.53 + offset, 1.545 + 0.774 * t)
  m.round(
    center,
    up,
    Array.from({ length: 8 }, (_, i) => [
      1.545 + (0.774 * i) / 7,
      0.024 + 0.425 * (1 - i / 7) ** 1.53,
      0x132940,
    ]),
    16,
  )
  for (let row = 0; row < 7; row++) {
    const count = row < 3 ? 16 : row < 5 ? 12 : 8
    const bottom = row / 7,
      top = (row + 1) / 7
    for (let i = 0; i < count; i++) {
      const a = (tau * (i + 0.5 * (row % 2))) / count,
        b = a + tau / count
      const z = bottom - 0.021 * rand()
      const left = cone(a, z, 0.013),
        right = cone(b, z, 0.013),
        tip = cone((a + b) / 2, z - 0.036, 0.027)
      m.face(
        pick(tiles, rand),
        [left, tip, right, cone(b, top), cone(a, top)],
        0.95,
        [1.1, 1.65, 1.17, 0.42, 0.53],
      )
      const inset = cone((a + b) / 2, z - 0.036, -0.045)
      m.face(0x122436, [left, cone(a, z, -0.04), inset, tip])
      m.face(0x122436, [tip, inset, cone(b, z, -0.04), right])
    }
  }
  for (let i = 0; i < 4; i++) {
    const a = (tau * i) / 4 + 0.391
    for (let j = 0; j < 7; j++)
      m.beam(cone(a, j / 7, 0.023), cone(a, (j + 1) / 7, 0.023), 0.019, 0.024, j % 3 ? 0x54707a : brass)
  }
  m.round(
    center,
    up,
    [
      [2.164, 0.079],
      [2.193, 0.081, brass],
      [2.218, 0.058, iron],
      [2.316, 0.023, brass],
      [2.357, 0.044, 0xedd598],
      [2.396, 0.017, brass],
      [2.623, 0.015, iron],
      [2.658, 0.027, brass],
      [2.716, 0, 0xede2b3],
    ],
    8,
  )
  // A forked, folded pennant. The gold piping follows the cloth contours.
  const flag = (t: number, h: number) => {
    const r = 0.406 * t
    const cut = Math.max(0, t - 0.64) * (1 - Math.abs(h * 2 - 1))
    return center
      .clone()
      .add(
        v(
          r - cut * 0.274,
          0.06 * Math.sin(8 * t) + r * 0.37,
          2.386 + 0.213 * h + 0.041 * Math.sin(t * 5) - r * 0.11,
        ),
      )
  }
  for (let i = 0; i < 12; i++) {
    const a = i / 12,
      b = (i + 1) / 12
    for (const [low, high, color] of [
      [0, 0.073, brass],
      [0.073, 0.5, 0x167588],
      [0.5, 0.937, 0x22969a],
      [0.937, 1, brass],
    ]) {
      m.face(
        color,
        [flag(a, low), flag(b, low), flag(b, high), flag(a, high)],
        0.93 + 0.19 * Math.sin(i * 0.76),
      )
    }
  }
}

export function makeLodge(): T.Group {
  const solid = new Batch(),
    light = new Batch(),
    rand = randomSource(528)
  structure(solid, rand)
  roof(solid, rand, false)
  roof(solid, rand, true)
  entrance(solid, light, rand)
  windows(solid, light, rand)
  chimney(solid, rand)
  watchRoom(solid, light, rand)
  garden(solid, rand)
  const lodge = new T.Group()
  lodge.name = 'Lodge'
  const inn = solid.mesh()
  lamplight(inn.geometry, [
    [0.04, -0.881, 0.56, 0.42],
    [-0.266, -0.816, 0.963, 0.33],
    [0.207, -0.624, 0.533, 0.347],
    [-0.874, 0.022, 0.54, 0.352],
    [0.874, 0.15, 0.54, 0.352],
    [0.703, -0.43, 1.29, 0.536],
  ])
  lodge.add(inn, light.mesh(true))
  return lodge
}
