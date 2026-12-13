import * as T from 'three'
import { atlasUV, randomSource } from './forest-atlas'

// sRGB pigments for the wet bark, inner canopy, exposed bough and young tips.
export const forestPalette = {
  grove: { bark: 0x97705b, shade: 0x103f42, mid: 0x2b805a, tip: 0x93c776 },
  oak: { bark: 0xac7853, shade: 0x1e4642, mid: 0x528344, tip: 0xc0ca67 },
  cedar: { bark: 0x8c695a, shade: 0x10383e, mid: 0x2b7159, tip: 0x7cbb82 },
  evergreen: { bark: 0x93604a, shade: 0x123441, mid: 0x24655b, tip: 0x6db196 },
  autumn: { bark: 0x805638, shade: 0x713546, mid: 0xbc4b26, tip: 0xffbf4c },
  spruce: { bark: 0x78543f, shade: 0x275165, mid: 0x9fcad2, tip: 0xfafcfa },
  fir: { bark: 0x79503c, shade: 0x38566e, mid: 0xaec9de, tip: 0xfffcfa },
}
export type Species = keyof typeof forestPalette
// Keep silhouettes stable when the art direction calls for a palette change.
const shapeSeed: Record<Species, number> = {
  grove: 0x97705b,
  oak: 0xac7853,
  cedar: 0x8c695a,
  evergreen: 0x93604a,
  autumn: 0x805638,
  spruce: 0x78543f,
  fir: 0x79503c,
}
const tau = Math.PI * 2
const V = T.Vector3
type P = T.Vector3
const up = new V(0, 0, 1)
function polar(a: number, r: number, z = 0) {
  return new V(r * Math.cos(a), r * Math.sin(a), z)
}

export function treeModel(species: Species, distant = false) {
  const palette = forestPalette[species]
  const fir = species === 'evergreen' || species === 'fir'
  const conifer = fir || species === 'cedar' || species === 'spruce'
  const arch = species === 'grove'
  const random = randomSource(shapeSeed[species])
  const trunk = new T.Color(palette.bark),
    shade = new T.Color(palette.shade)
  const mid = new T.Color(palette.mid),
    tip = new T.Color(palette.tip)
  const pigment = (f: number) =>
    f < 0.56 ? shade.clone().lerp(mid, f / 0.56) : mid.clone().lerp(tip, (f - 0.56) / 0.44)
  const vertices: number[] = [],
    normals: number[] = [],
    uvs: number[] = []
  const colors: number[] = [],
    indices: number[] = [],
    flex: number[] = []
  function point(p: P, n: P, c: T.Color, page: number, u: number, v: number, w: number) {
    vertices.push(p.x, p.y, p.z)
    normals.push(n.x, n.y, n.z)
    colors.push(c.r, c.g, c.b)
    uvs.push(...atlasUV(page, u, v))
    flex.push(w)
  }
  function bridge(i: number, step: number) {
    indices.push(i, i + 1, i + step, i + step, i + 1, i + step + 1)
  }

  // Rotate the section with the branch tangent. Uneven flutes on the trunk
  // continue down into the buttress roots, with moss on upward-facing planes.
  function wood(path: P[], radii: number[], sides: number) {
    const ridges = Array.from({ length: sides }, () => 0.81 + random() * 0.41)
    if (distant) {
      if (sides < 6) return
      sides = sides > 7 ? 5 : 3
    }
    let across = new V(0, 1, 0)
    for (let i = 0; i < path.length; i++) {
      const axis = path[Math.min(i + 1, path.length - 1)]
        .clone()
        .sub(path[Math.max(i - 1, 0)])
        .normalize()
      if (Math.abs(axis.dot(across)) > 0.978) across.set(1, 0, 0)
      const xAxis = across.clone().cross(axis).normalize()
      across = axis.clone().cross(xAxis)
      const z = path[i].z
      const tone = trunk.clone().multiplyScalar(0.39 + Math.min(0.75, Math.max(0, z) * 2.1))
      for (let j = 0; j <= sides; j++) {
        const a = (j * tau) / sides + 0.11 * i
        const n = xAxis.clone().multiplyScalar(Math.cos(a)).addScaledVector(across, Math.sin(a))
        const p = path[i].clone().addScaledVector(n, radii[i] * ridges[j % sides])
        const moss = Math.max(0, n.z - 0.3) * (i === 0 ? 0.29 : 0.72)
        if (i && j < sides) bridge(vertices.length / 3 - sides - 1, sides + 1)
        point(p, n, tone.clone().lerp(mid, moss), 0, j / sides, i / (path.length - 1), 0)
      }
    }
  }

  // A folded, swept fan of foliage. The centre rib stands proud of both
  // edges. Shared crown normals keep card seams dark instead of sparkling.
  function fan(
    o: P,
    a: number,
    len: number,
    width: number,
    end: number,
    archHeight: number,
    tint: T.Color,
    page: number,
    flare = 0,
  ) {
    const dir = polar(a, 1),
      across = polar(a + Math.PI / 2, 1)
    const tilt = (random() - 0.5) * 0.56,
      bend = (random() - 0.5) * 0.38
    const mirror = random() > 0.5
    const steps = distant ? 1 : 2
    for (let i = 0; i <= steps; i++) {
      const t = i / steps,
        ridge = 4 * t * (1 - t)
      const r = width * (0.45 + 0.55 * t + 0.25 * ridge)
      const p = o
        .clone()
        .addScaledVector(dir, len * t)
        .addScaledVector(across, len * bend * t * t)
      p.z += end * t + archHeight * ridge
      for (let j = 0; j <= steps; j++) {
        const side = (2 * j) / steps - 1
        const q = p.clone().addScaledVector(across, side * r)
        q.z += r * (tilt * side - 0.28 * Math.abs(side) * (0.24 + 0.76 * ridge))
        const n = up
          .clone()
          .multiplyScalar(1.13 - 0.59 * t + 0.16 * ridge)
          .addScaledVector(dir, t * 0.97 - 0.14)
          .addScaledVector(across, side * 0.55 - tilt)
          .normalize()
        const power = distant ? 0.95 : (0.61 + 0.53 * t + 0.35 * ridge) * (1 - 0.16 * Math.abs(side))
        const c = tint
          .clone()
          .lerp(tip, flare * t * t)
          .multiplyScalar(power)
        if (i && j < steps) bridge(vertices.length / 3 - steps - 1, steps + 1)
        point(q, n, c, page, mirror ? 1 - j / steps : j / steps, t, 0.095 + 0.9 * t)
      }
    }
  }

  const lean = polar(random() * tau, fir ? 0.112 : 0.236)
  function spine(z: number) {
    if (conifer) return new V(0, 0, z).addScaledVector(lean, 0.12 * z + Math.pow(z / 3, 3) * 0.95)
    const bend = arch ? 0.143 : -0.117
    return new V(Math.sin(3.92 * z) * bend - 0.044 * z, 0.056 * Math.sin(4.19 * z), z)
  }
  const height = conifer ? (fir ? 2.89 : 2.58) : arch ? 2.34 : 2.21
  const girth = fir ? 0.72 : conifer ? 0.87 : arch ? 0.94 : 1.12
  wood(
    [-0.21, 0.04, 0.265, 0.56, 0.89, 1.22, 1.61, height - 0.11].map(spine),
    [0.225, 0.209, 0.161, 0.133, 0.122, 0.089, 0.071, 0.012].map((r) => r * girth),
    9,
  )
  for (let i = 0; i < 6; i++) {
    const a = (i * tau) / 6 + random() * 0.39
    const size = girth * (0.417 + random() * 0.23)
    wood(
      [
        spine(0.28 + random() * 0.14),
        polar(a, size * 0.374, 0.108),
        polar(a + 0.19, size * 0.64, 0.031),
        polar(a - 0.17, size, -0.135),
      ],
      [0.113, 0.096, 0.072, 0.019].map((r) => r * girth),
      4,
    )
  }

  if (conifer) {
    // Alternating sunlit and shaded whorls, with broken outlines and
    // swept lower limbs. The two leaders differ in breadth, lean and spacing.
    const levels = fir ? 9 : 8
    for (let row = 0; row < levels; row++) {
      const f = row / (levels - 1)
      const z = (fir ? 0.98 : 1.04) + f * (height - (fir ? 1.19 : 1.25))
      const count = 8 - Math.floor(f * 4)
      const size = (fir ? 0.736 : 0.924) * (1 - 0.76 * f) * (row % 2 ? 0.884 : 1.03)
      const tone = Math.max(0, 0.06 + 0.78 * f + (row % 2 ? -0.12 : 0.05))
      const start = row * 2.4 + random() * 0.31
      for (let i = 0; i < count; i++) {
        const a = start + (i * tau) / count + random() * 0.24
        const o = spine(z + random() * 0.103)
        const reach = size * (0.81 + random() * 0.34)
        const drop = (fir ? 0.63 : 0.53) * reach + 0.081 * random() - 0.079 * f
        const c = pigment(tone).multiplyScalar(0.87 + random() * 0.31)
        if (row < 2 && i % 2 === 0)
          wood(
            [
              o.clone().addScaledVector(up, -0.16),
              o.clone().add(polar(a, reach * 0.45, -drop * 0.65)),
              o.clone().add(polar(a, reach * 0.84, -drop * 0.96)),
            ],
            [0.038, 0.027, 0.005],
            4,
          )
        fan(o, a, reach, reach * (0.57 + f * 0.19), -drop, -0.042 + random() * 0.079, c, 3, 0.1)
        if ((row + i) % 3 === 0 && row + 1 < levels) {
          const side = i % 2 ? 1 : -1
          fan(
            o.clone().add(polar(a, 0.33 * reach, -drop * 0.33)),
            a + side * 0.43,
            reach * 0.72,
            reach * 0.333,
            -drop * 0.78,
            0.03,
            c.clone().multiplyScalar(0.83),
            3,
            0.06,
          )
        }
      }
    }
    for (let i = 0; i < 5; i++) {
      const a = i * 2.4
      fan(spine(height - 0.177), a, 0.142, 0.093, 0.198 - 0.021 * i, 0.015, pigment(0.85), 3, 0.29)
    }
  } else {
    for (let i = 0; i < 11; i++) {
      const a = 2.4 * i
      const z = 1.19 + i * 0.066
      fan(spine(z), a, 0.56 + random() * 0.19, 0.36, -0.34, 0.036, pigment(0.076 + 0.032 * i), 2)
    }
    // Old broadleaf trees carry their canopy on long, crooked forks.
    // Each bough defines its own bearing, span, shoulder height, leaf spread
    // and exposure. The central leader is deliberately off-centre.
    const arms = arch
      ? [
          [-1.21, 0.48, 1.26, 0.47, 0.14],
          [1.66, 0.55, 1.48, 0.582, 0.23],
          [3.21, 0.53, 1.74, 0.59, 0.54],
          [0.31, 0.45, 1.98, 0.573, 0.68],
          [2.04, 0.153, 2.23, 0.581, 0.9],
        ]
      : [
          [3.35, 0.61, 1.42, 0.57, 0.21],
          [0.47, 0.596, 1.45, 0.64, 0.38],
          [1.62, 0.47, 1.83, 0.63, 0.54],
          [-0.82, 0.474, 1.79, 0.637, 0.63],
          [2.91, 0.26, 2.046, 0.736, 0.84],
        ]
    for (const [k, [a, r, z, size, f]] of arms.entries()) {
      const root = spine(z - 0.74),
        elbow = spine(z - 0.48).add(polar(a - 0.18, r * 0.44))
      const hinge = polar(a + 0.2, r * 0.88, z - 0.36),
        shoulder = polar(a, r, z)
      wood([root, elbow, hinge, shoulder], [0.096, 0.081, 0.056, 0.027], 6)
      const sign = k % 2 ? 1 : -1
      const fork = shoulder.clone().add(polar(a + 1.05 * sign, size * 0.5, -0.12))
      wood(
        [
          hinge,
          hinge
            .clone()
            .lerp(fork, 0.57)
            .add(polar(a, 0.063, -0.054)),
          fork,
        ],
        [0.044, 0.031, 0.009],
        4,
      )
      if (k < 3) {
        const stub = elbow.clone().add(polar(a - 0.67 * sign, 0.284, -0.019))
        wood(
          [elbow, stub, stub.clone().add(polar(a - 0.51 * sign, 0.137, 0.13))],
          [0.043, 0.025, 0.006],
          4,
        )
      }
      // Sweep outwards from the stem, opening gaps between longer fingers.
      const glow = pigment(f)
      for (let j = 0; j < 8; j++) {
        const angle = a + (j * tau) / 8 + (random() - 0.5) * 0.44
        const reach = size * (0.74 + random() * 0.33) * (1 + 0.112 * Math.cos(angle - a))
        const c = glow.clone().multiplyScalar(0.82 + random() * 0.34)
        const droop = reach * (arch ? 0.77 : 0.44) * (0.67 + random() * 0.52)
        fan(
          shoulder,
          angle,
          reach,
          reach * 0.65,
          -droop,
          0.033 + random() * 0.087,
          c,
          j % 2 ? 1 : 2,
          0.06,
        )
      }
      for (let j = 0; j < 4; j++) {
        const angle = a + (j - 1.5) * 0.87 + sign
        fan(
          fork,
          angle,
          size * 0.62,
          size * 0.36,
          arch ? -0.344 : -0.154,
          0.12,
          glow.clone().multiplyScalar(0.82),
          2,
          0.099,
        )
      }
      for (let j = 0; j < 4; j++) {
        const angle = a + j * 1.46 + random() * 0.43 - 0.49
        const h = (k === 4 ? 0.165 : 0.109) * random()
        const offset = shoulder.clone().add(polar(angle, -size * (0.27 + random() * 0.28), 0.027))
        fan(
          offset,
          angle,
          size * (0.8 + random() * 0.36),
          size * 0.41,
          h,
          0.096,
          glow.clone().lerp(tip, 0.12),
          1,
          0.144,
        )
      }
    }
  }

  // Little sprays emerging from the exposed roots break the hard soil seam.
  if (!distant)
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4
      fan(
        polar(a, 0.136, 0.058),
        a + 0.14,
        0.196 + random() * 0.16,
        0.144,
        0.02 + random() * 0.07,
        0.062,
        pigment(0.46),
        2,
        0.09,
      )
    }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  geo.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geo.setAttribute('leafFlex', new T.Float32BufferAttribute(flex, 1))
  geo.setIndex(indices)
  geo.computeBoundingSphere()
  return geo
}
