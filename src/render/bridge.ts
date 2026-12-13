import * as T from 'three'
import { lamplight, weather } from './weathering'

// Palette in sRGB, shared between the planks, end posts and lantern housings.
export const bridgePalette = {
  boards: [0x865437, 0x956c46, 0x755034, 0x815037, 0x9e704e, 0x855c3c],
  grain: [0x442b20, 0xc69263, 0x5c3521],
  beam: [0x261c1c, 0x3d2820, 0x643927, 0x875435],
  iron: [0x202327, 0x384354, 0x895426, 0xbf8a48],
  hemp: [0x865036, 0xad865e, 0xd6a76e],
  rock: [0x373d47, 0x535969, 0x7b7e7a, 0xa49f8c],
  ivy: [0x193121, 0x305335, 0x609047, 0x96b64d],
  lamp: [0xed5813, 0xffa22f, 0xffda68, 0xffeda0],
}

type Point = T.Vector3
const point = (x: number, y: number, z: number) => new T.Vector3(x, y, z)
const zAxis = point(0, 0, 1)
const paint = bridgePalette

// Solid, flat-shaded pieces with the lighting baked into vertex colours at
// edges and joints. The only separate pass is the unlit lantern glass.
class Joinery {
  private positions: number[] = []
  private colors: number[] = []

  triangle(a: Point, b: Point, c: Point, hex: number, light = 1, second = light, third = light) {
    const tint = new T.Color(hex)
    this.positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z)
    for (const t of [light, second, third]) this.colors.push(tint.r * t, tint.g * t, tint.b * t)
  }

  face(a: Point, b: Point, c: Point, d: Point, hex: number, light = 1) {
    this.triangle(a, b, c, hex, light)
    this.triangle(a, c, d, hex, light)
  }

  // Tapered sections along any axis. Adjacent lengths overlap slightly at
  // bends so the handrail reads as an uninterrupted braid.
  rod(a: Point, b: Point, r: number, s: number, hex: number, n = 6, cap = false) {
    const axis = b.clone().sub(a).normalize()
    const u = axis
      .clone()
      .cross(Math.abs(axis.z) > 0.95 ? point(0, 1, 0) : zAxis)
      .normalize()
    const v = axis.clone().cross(u)
    const edge = (c: Point, radius: number, i: number) => {
      const t = (Math.PI * 2 * i) / n
      return c
        .clone()
        .addScaledVector(u, radius * Math.cos(t))
        .addScaledVector(v, radius * Math.sin(t))
    }
    for (let i = 0; i < n; i++) {
      const l = edge(a, r, i),
        m = edge(a, r, i + 1),
        p = edge(b, s, i + 1),
        q = edge(b, s, i)
      this.face(l, m, p, q, hex, i % 2 ? 0.87 : 1)
      if (cap) this.triangle(b, q, p, hex, 1.18)
    }
  }

  // Each course carries its height, half width, half depth and wall tint.
  block(x: number, y: number, courses: number[][], top: number) {
    let prev: Point[] = []
    for (const [z, w, d, color] of courses) {
      const bevel = Math.min(w, d) * 0.23
      const ring = [
        [-w + bevel, -d],
        [w - bevel, -d],
        [w, -d + bevel],
        [w, d - bevel],
        [w - bevel, d],
        [-w + bevel, d],
        [-w, d - bevel],
        [-w, -d + bevel],
      ].map(([a, b]) => point(x + a, y + b, z))
      if (prev.length)
        for (let i = 0; i < 8; i++) {
          const j = (i + 1) % 8
          this.face(prev[i], prev[j], ring[j], ring[i], color, i % 2 ? 1.12 : 0.89)
        }
      prev = ring
    }
    for (let i = 1; i < prev.length - 1; i++) this.triangle(prev[0], prev[i], prev[i + 1], top)
  }

  geometry() {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3))
    g.computeVertexNormals()
    return g
  }
}

function deck(wood: Joinery, length: number, height: (x: number) => number) {
  // Odd board count keeps the arch crest on a solid plank.
  const n = Math.max(3, 2 * Math.floor(length / 0.516) + 1)
  const width = length / n
  const coordinate = (x: number, y: number, dz: number) => point(x, y, height(x) + dz)
  const { boards, beam, grain, iron } = paint
  let state = 71
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296
  // Laminated arch beams show beneath the front fascia and between boards.
  for (const y of [-0.68, 0, 0.68]) {
    for (let i = 0; i < n; i++) {
      const a = -length / 2 + i * width,
        b = a + width
      const profile = (x: number) => [
        coordinate(x, y - 0.086, -0.295),
        coordinate(x, y + 0.086, -0.295),
        coordinate(x, y + 0.092, -0.107),
        coordinate(x, y + 0.092, -0.078),
        coordinate(x, y - 0.092, -0.078),
        coordinate(x, y - 0.092, -0.107),
      ]
      const start = profile(a),
        end = profile(b)
      for (let j = 0; j < 6; j++) {
        const k = (j + 1) % 6
        wood.face(
          start[j],
          start[k],
          end[k],
          end[j],
          [beam[0], beam[1], beam[3], beam[0], beam[3], beam[1]][j],
        )
      }
    }
  }
  for (let i = 0; i < n; i++) {
    const center = (i + 0.5) * width - length / 2
    const left = i === 0 ? -length / 2 : center - width * 0.479
    const right = i === n - 1 ? length / 2 : center + width * 0.479
    const front = -0.8 - random() * 0.04,
      back = 0.798 + random() * 0.046
    const board = boards[(i * 7 + Math.floor(random() * 4)) % boards.length]
    const p = coordinate
    const loop = (inset: number, dz: number) => {
      const a = i === 0 ? left : left + inset,
        b = i === n - 1 ? right : right - inset
      return [
        p(a, front + inset, dz),
        p(b, front + inset, dz),
        p(b, back - inset, dz),
        p(a, back - inset, dz),
      ]
    }
    const low = loop(0, -0.105),
      edge = loop(0, -0.015),
      top = loop(Math.min(0.013, width * 0.08), 0)
    for (let j = 0; j < 4; j++) {
      const k = (j + 1) % 4
      wood.face(low[j], low[k], edge[k], edge[j], beam[2])
      wood.face(edge[j], edge[k], top[k], top[j], board, j === 3 ? 1.19 : 0.85)
    }
    // The walked centre wears pale. Recessed ends below the ropes are dark.
    let [a, b] = top,
      light = 0.43
    for (const [t, shade] of [
      [0.22, 1.03],
      [0.48, 1.22],
      [0.76, 1.08],
      [1, 0.38],
    ]) {
      const c = top[1].clone().lerp(top[2], t),
        d = top[0].clone().lerp(top[3], t)
      wood.triangle(a, b, c, board, light, light, shade)
      wood.triangle(a, c, d, board, light, shade, shade)
      a = d
      b = c
      light = shade
    }
    // Grain follows the sawn plank across the path, gradually tapering to
    // either end. No texture or separately composited decal is required.
    for (let j = 0; j < 5; j++) {
      const x = center + width * (j - 2) * 0.154
      const y = -0.61 + random() * 0.81
      const span = 0.13 + random() * 0.39
      const tint = j % 3 === 1 ? grain[1] : grain[2]
      wood.face(
        p(x, y, 0.003),
        p(x + 0.006, y + span * 0.46, 0.003),
        p(x - 0.004, y + span, 0.003),
        p(x - 0.008, y + span * 0.31, 0.003),
        tint,
        j % 3 === 1 ? 0.84 : 1,
      )
    }
    if (i % 4 === 2) {
      const y = 0.39 * Math.sin(i * 27)
      const x = center + width * 0.18
      wood.face(
        p(x, y - 0.102, 0.006),
        p(x + 0.021, y - 0.012, 0.006),
        p(x - 0.006, y + 0.095, 0.006),
        p(x - 0.023, y + 0.01, 0.006),
        grain[0],
      )
      wood.triangle(
        p(x - 0.013, y, 0.007),
        p(x + 0.008, y - 0.021, 0.007),
        p(x, y + 0.071, 0.007),
        grain[1],
      )
    }
    for (const side of [-1, 1]) {
      const y = side * 0.594
      const a = p(center, y, 0.001),
        b = p(center, y, 0.021)
      wood.rod(a, b, 0.032, 0.023, iron[0], 6, true)
      wood.triangle(
        b.clone().add(point(-0.017, 0, 0.001)),
        b.clone().add(point(0.008, -0.014, 0.001)),
        b.clone().add(point(0.006, 0.014, 0.001)),
        iron[3],
      )
    }
  }
  // Iron stays follow the arch, reinforced at intervals with a chased
  // bronze plate. Bolts are bedded into the stays rather than bare planks.
  for (const sign of [-1, 1]) {
    for (let i = 0; i < n; i++) {
      const a = i * width - length / 2,
        b = a + width,
        y = 0.594 * sign
      const p = (x: number, v: number, z: number) => coordinate(x, y + v, z)
      const plate = i % 5 === 0
      const w = plate ? 0.063 : 0.042
      wood.face(
        p(a, -w, 0.006),
        p(b, -w, 0.006),
        p(b, w, 0.006),
        p(a, w, 0.006),
        plate ? iron[2] : iron[1],
      )
      for (const side of [-1, 1]) {
        const s = w * side
        wood.face(
          p(a, s, 0.006),
          p(b, s, 0.006),
          p(b, s + 0.011 * side, 0.001),
          p(a, s + 0.011 * side, 0.001),
          iron[0],
        )
      }
    }
  }
}

function footing(wood: Joinery, x: number, z: number, span: number) {
  const { rock } = paint
  for (let j = 0; j < 2; j++) {
    const count = 3 + j
    for (let i = 0; i < count; i++) {
      const y = ((i + 0.5 - count / 2) * 1.905) / count
      const d = 0.94 / count
      const cap = z - 0.127 - 0.293 * j
      wood.block(
        x,
        y,
        [
          [cap - (j ? 0.54 : 0.302), span, d],
          [cap - 0.042, span, d, rock[(i + j) % 2]],
          [cap, span - 0.019, d - 0.016, rock[2]],
        ],
        rock[2],
      )
    }
  }
  for (const s of [-1, 1]) {
    wood.block(
      x,
      s * 0.774,
      [
        [z - 0.177, span, 0.222],
        [z - 0.028, span, 0.214, rock[1]],
        [z + 0.035, span - 0.043, 0.182, rock[3]],
      ],
      rock[2],
    )
  }
}

function lantern(wood: Joinery, glass: Joinery, x: number, y: number, z: number) {
  const { iron, lamp } = paint
  const axis = (h: number) => point(x, y, z + h)
  const ring = (h: number, r: number, end: number, s: number, c: number) =>
    wood.rod(axis(h), axis(end), r, s, c, 8, true)
  ring(0, 0.144, 0.043, 0.173, iron[2])
  ring(0.043, 0.173, 0.073, 0.133, iron[0])
  glass.rod(axis(0.067), axis(0.127), 0.115, 0.129, lamp[0], 8)
  glass.rod(axis(0.127), axis(0.244), 0.129, 0.139, lamp[2], 8)
  glass.rod(axis(0.244), axis(0.322), 0.139, 0.143, lamp[3], 8)
  glass.rod(axis(0.322), axis(0.377), 0.143, 0.106, lamp[1], 8)
  for (let i = 0; i < 4; i++) {
    const angle = ((i + 0.5) * Math.PI) / 2
    const column = (h: number, r: number) =>
      point(x + r * Math.cos(angle), y + r * Math.sin(angle), z + h)
    wood.rod(column(0.054, 0.124), column(0.384, 0.153), 0.013, 0.016, iron[0], 4)
    wood.rod(column(0.405, 0.174), column(0.522, 0.037), 0.014, 0.009, iron[3], 4)
  }
  ring(0.366, 0.185, 0.391, 0.194, iron[3])
  ring(0.391, 0.194, 0.416, 0.178, iron[0])
  ring(0.416, 0.178, 0.49, 0.058, iron[1])
  ring(0.49, 0.058, 0.529, 0.039, iron[2])
  ring(0.529, 0.039, 0.602, 0.008, iron[3])
}

// Tapered ashlar gateposts with a corbelled stone crown and a metal lozenge.
function gatepost(wood: Joinery, x: number, y: number, z: number) {
  const { rock, iron } = paint
  wood.block(
    x,
    y,
    [
      [z - 0.08, 0.206, 0.206],
      [z + 0.106, 0.203, 0.203, rock[1]],
      [z + 0.14, 0.181, 0.181, rock[3]],
      [z + 0.176, 0.174, 0.174, iron[1]],
      [z + 0.192, 0.17, 0.17, iron[3]],
      [z + 0.334, 0.161, 0.161, rock[2]],
      [z + 0.351, 0.154, 0.154, rock[0]],
      [z + 0.369, 0.161, 0.161, rock[2]],
      [z + 0.541, 0.149, 0.149, rock[1]],
      [z + 0.573, 0.181, 0.181, iron[2]],
      [z + 0.61, 0.181, 0.181, iron[0]],
      [z + 0.629, 0.187, 0.187, iron[3]],
      [z + 0.718, 0.211, 0.211, rock[2]],
      [z + 0.768, 0.179, 0.179, rock[3]],
    ],
    rock[2],
  )
  const sign = Math.sign(y)
  const mark = (dx: number, dz: number, r: number) => point(x + dx, y + sign * r, z + dz)
  for (const [r, w, h, c] of [
    [0.168, 0.106, 0.187, iron[0]],
    [0.173, 0.085, 0.154, iron[3]],
    [0.176, 0.048, 0.102, iron[1]],
  ]) {
    wood.face(mark(-w, 0.369, r), mark(0, 0.369 + h, r), mark(w, 0.369, r), mark(0, 0.369 - h, r), c)
  }
}

function ivy(wood: Joinery, x: number, y: number, z: number, side: number, dir: number) {
  const colors = paint.ivy
  let prev = point(x, y, z)
  for (let i = 1; i <= 9; i++) {
    const stem = point(
      x + dir * (0.039 * i + 0.052 * Math.sin(i)),
      y + side * (0.041 + 0.039 * Math.sin(i * 1.1)),
      z - 0.081 * i,
    )
    wood.rod(prev, stem, 0.013, 0.01, colors[0], 4)
    const sign = i % 2 ? 1 : -1
    const r = 0.083 + 0.023 * Math.sin(i * 3.93)
    const leaf = (u: number, v: number, dz: number) =>
      stem.clone().add(point(sign * dir * r * u, side * r * v, r * dz))
    const a = leaf(0.82, -0.17, 0.24),
      b = leaf(0.18, 1.01, -0.6)
    const tip = leaf(1.71, 1.05, -0.62),
      ridge = leaf(0.86, 0.74, 0.11)
    wood.face(stem, a, tip, ridge, colors[2 + (i % 2)])
    wood.face(stem, ridge, tip, b, colors[1 + (i % 2)])
    prev = stem
  }
}

/** Local X runs between the two ends, both at z=0. Only the caller needs
 * to know the bridge orientation and terrain slope. */
export function makeBridge(length: number): T.Group {
  if (!(length > 0 && Number.isFinite(length))) throw new RangeError('Bridge length must be positive')
  // A short live preview can be narrower than a single post. Keep the
  // joinery in proportion along X until the two ends have room to separate.
  const fit = Math.min(1, length / 2)
  length = Math.max(2, length)
  const group = new T.Group()
  group.name = 'Bridge'
  const wood = new Joinery(),
    glass = new Joinery()
  const height = (x: number) => 0.35 * (1 - ((2 * x) / length) ** 2)
  deck(wood, length, height)
  const { beam, hemp, iron } = paint
  const half = length * 0.5
  const inset = Math.min(0.225, length * 0.124)
  const reach = half - inset
  const spans = Math.max(1, Math.round((reach * 2) / 1.69))
  for (const d of [-1, 1]) footing(wood, d * reach, height(reach), inset)
  for (const side of [-1, 1]) {
    const y = side * 0.752
    const station = (i: number) => reach * ((i * 2) / spans - 1)
    for (let i = 0; i <= spans; i++) {
      const x = station(i),
        z = height(x)
      const end = i === 0 || i === spans
      const radius = end ? 0.103 : 0.079
      const top = z + (end ? 0.768 : 0.551)
      const pier = !end && spans >= 3 && (i === 1 || i === spans - 1)
      if (end) gatepost(wood, x, y, z)
      else
        wood.block(
          x,
          y,
          [
            [pier ? -0.96 : z - 0.337, radius * 1.16, radius * 1.16],
            [z - 0.11, radius, radius, beam[1]],
            [z + 0.078, radius * 1.1, radius * 1.1, iron[0]],
            [z + 0.098, radius * 1.07, radius * 1.07, iron[3]],
            [top - 0.08, radius, radius, beam[2]],
            [top - 0.054, radius * 1.06, radius * 1.06, iron[0]],
            [top - 0.022, radius * 1.06, radius * 1.06, iron[1]],
            [top, radius * 0.96, radius * 0.96, iron[3]],
          ],
          beam[3],
        )
      if (pier)
        for (const dir of [-1, 1]) {
          const foot = point(x, y, -0.58),
            tip = point(x + dir * 0.5, y, height(x + dir * 0.5) - 0.19)
          wood.rod(foot, tip, 0.081, 0.074, beam[1], 6)
        }
      if (!end)
        for (let j = 0; j < 3; j++) {
          const w = radius * 1.12
          const a = z + 0.395 + 0.029 * j
          wood.block(
            x,
            y,
            [
              [a, w, w],
              [a + 0.022, w, w, hemp[1 + (j % 2)]],
            ],
            hemp[0],
          )
        }
      if (end) {
        const s = i === 0 ? -1 : 1
        if (s === side) lantern(wood, glass, x, y, top)
        else {
          const p = (z: number) => point(x, y, top + z)
          wood.rod(p(0), p(0.041), 0.145, 0.136, iron[0], 8, true)
          wood.rod(p(0.041), p(0.057), 0.136, 0.128, iron[3], 8, true)
          wood.rod(p(0.057), p(0.15), 0.128, 0.035, iron[1], 8, true)
          wood.rod(p(0.15), p(0.218), 0.047, 0.013, iron[3], 8, true)
        }
        if (s === side || length > 4) ivy(wood, x - s * 0.153, y + side * 0.166, top - 0.049, side, -s)
      }
      if (i === 0) continue
      const x0 = station(i - 1)
      for (const level of [0, 1]) {
        const at = (t: number) => {
          const px = x0 + (x - x0) * t
          const sag = 4 * t * (1 - t) * (level ? 0.119 : 0.091)
          return point(px, y, height(px) + (level ? 0.441 : 0.254) - sag)
        }
        const r = level ? 0.029 : 0.016
        for (let j = 0; j < 8; j++) {
          const a = at(j / 8),
            b = at((j + 1) / 8)
          a.x -= 0.004
          b.x += 0.004
          wood.rod(a, b, r, r, hemp[level], 5)
          if (level && j % 2 === 1) {
            const post = point(a.x, y, height(a.x) - 0.082)
            wood.rod(post, a, 0.024, 0.02, beam[2], 5, true)
            const mid = post.clone().lerp(a, 0.79)
            wood.rod(mid, mid.clone().add(point(0, 0, 0.041)), 0.035, 0.031, iron[2], 5)
          }
        }
      }
    }
  }
  const body = new T.Mesh(
    wood.geometry(),
    new T.MeshPhongMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      specular: 0x25211b,
      shininess: 10,
    }),
  )
  body.name = 'Bridge/wood'
  body.castShadow = body.receiveShadow = true
  const lamps = new T.Mesh(
    glass.geometry(),
    new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: T.DoubleSide }),
  )
  lamps.name = 'Bridge/lamps'
  const glow = height(reach) + 0.97
  lamplight(body.geometry, [
    [-reach, -0.752, glow, 0.64],
    [reach, 0.752, glow, 0.64],
  ])
  if (fit < 1) for (const m of [body, lamps]) m.geometry.scale(fit, 1, 1)
  weather(body.geometry, body.material, 'oak')
  group.add(body, lamps)
  return group
}
