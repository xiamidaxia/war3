import * as T from 'three'
type Kind = 'warden' | 'sentinel' | 'ranger'
type TeamColors = typeof palette.jade

const V = T.Vector3
const vec = (p: number[]) => new V(...p)
const tau = Math.PI * 2
const palette = {
  jade: {
    cloth: 0x0cb39e,
    dark: 0x094a53,
    light: 0x59ebbc,
    metal: 0x284360,
    steel: 0x96b9ca,
    gilt: 0xe8a542,
    shine: 0xffe39d,
    gem: 0x57ffef,
    glow: 0xd6fff5,
  },
  ember: {
    cloth: 0xd52d38,
    dark: 0x690e30,
    light: 0xff6a43,
    metal: 0x272438,
    steel: 0x837e99,
    gilt: 0xc48951,
    shine: 0xffce80,
    gem: 0xff783a,
    glow: 0xffe3ab,
  },
}
const black = 0x151522,
  leather = 0x44242a,
  saddle = 0x99512c,
  ivory = 0xfff2cc,
  pearl = 0xb2b9b7,
  silver = 0xe1f8ff

// Positions are in the standing bind pose, in model space (+X forward).
// Limbs and equipment share this rig across all three silhouettes.
const rig: { name: string; parent: number; p: number[] }[] = []
function joint(name: string, parent: number, ...p: number[]) {
  return rig.push({ name, parent, p }) - 1
}
const hips = joint('pelvis', -1, 0, 0, 0.345)
const chest = joint('ribcage', hips, 0, 0, 0.43)
const head = joint('head', chest, 0.016, 0, 0.715)
const mantle = joint('mantle', chest, -0.112, 0, 0.67)
const hem = joint('hem', mantle, -0.23, 0, 0.405)
const tabard = joint('tabard', hips, 0.088, 0, 0.395)
const plume = joint('crest', head, -0.044, 0, 0.94)
function limb(s: number) {
  const label = s < 0 ? 'right' : 'left'
  const thigh = joint(label + ' thigh', hips, 0, s * 0.09, 0.345)
  const knee = joint(label + ' knee', thigh, 0.071, s * 0.11, 0.198)
  const foot = joint(label + ' ankle', knee, -0.006, s * 0.112, 0.065)
  const upper = joint(label + ' shoulder', chest, 0, s * 0.181, 0.624)
  const lower = joint(label + ' elbow', upper, 0.027, s * 0.232, 0.454)
  const hand = joint(label + ' palm', lower, 0.195, s * 0.224, 0.444)
  return { s, thigh, knee, foot, upper, lower, hand }
}
const right = limb(-1),
  left = limb(1)
const rest = rig.map((j) => vec(j.p))
class Figure {
  private positions: number[] = []
  private colors: number[] = []
  private triangles: number[] = []
  private joints: number[] = []
  private weights: number[] = []
  private paints = new Map<number, T.Color>()
  vertex(p: T.Vector3, color: number, brightness: number, bone: number, second = bone, blend = 0) {
    if (!this.paints.has(color)) this.paints.set(color, new T.Color(color))
    const c = this.paints.get(color)!
    const i = this.positions.length / 3
    this.positions.push(p.x, p.y, p.z)
    this.colors.push(brightness * c.r, brightness * c.g, brightness * c.b)
    this.joints.push(bone, second, 0, 0)
    this.weights.push(1 - blend, blend, 0, 0)
    return i
  }
  link(start: number, n: number, loop = true) {
    for (let i = 0; i < (loop ? n : n - 1); i++) {
      const a = start + i,
        b = start + ((i + 1) % n)
      this.triangles.push(a, b, a + n, a + n, b, b + n)
    }
  }
  loft(bone: number, x: number, y: number, rings: number[][], n = 12) {
    for (const [k, [z, rx, ry, color, shift = 0]] of rings.entries()) {
      const start = this.positions.length / 3
      for (let i = 0; i < n; i++) {
        const a = (i / n) * tau
        this.vertex(
          new V(x + shift + Math.cos(a) * rx, y + Math.sin(a) * ry, z),
          color,
          0.89 + 0.22 * Math.cos(a * 2 + 0.4),
          bone,
        )
      }
      if (k) this.link(start - n, n)
    }
  }
  // A raised spine with two bevels. Split normals along the centre fold so
  // one plane catches a broad highlight and the other keeps its deep colour.
  ridge(
    bone: number,
    path: number[][],
    across: number[],
    rise: number[],
    rim: number,
    face: number,
    gleam: number,
  ) {
    const x = vec(across).normalize(),
      z = vec(rise)
    for (const side of [-1, 1]) {
      for (const [i, [a, b, c, r, tone = 1]] of path.entries()) {
        const middle = new V(a, b, c)
        const base = this.positions.length / 3
        const w = side * r
        this.vertex(middle.clone().addScaledVector(x, w), rim, tone, bone)
        this.vertex(
          middle
            .clone()
            .addScaledVector(x, w * 0.79)
            .addScaledVector(z, r * 0.19),
          face,
          tone * (side > 0 ? 0.42 : 0.75),
          bone,
        )
        this.vertex(
          middle.clone().addScaledVector(z, r),
          side > 0 ? face : gleam,
          tone * (side > 0 ? 1.22 : 1.48),
          bone,
        )
        if (i) this.link(base - 3, 3, false)
      }
    }
  }
  arc(bone: number, path: number[][], radius: number | number[], color: number | number[], n = 6) {
    const points = path.map(vec)
    let axis = new V(0, 1, 0)
    for (let k = 0; k < points.length; k++) {
      const tangent = points[Math.min(points.length - 1, k + 1)]
        .clone()
        .sub(points[Math.max(0, k - 1)])
        .normalize()
      if (Math.abs(axis.dot(tangent)) > 0.97)
        axis = Math.abs(tangent.z) > 0.8 ? new V(1, 0, 0) : new V(0, 0, 1)
      const side = tangent.clone().cross(axis).normalize()
      axis = side.clone().cross(tangent).normalize()
      const r = typeof radius === 'number' ? radius : radius[k]
      const c = typeof color === 'number' ? color : color[k]
      const start = this.positions.length / 3
      for (let i = 0; i < n; i++) {
        const a = (i * tau) / n
        const p = points[k]
          .clone()
          .addScaledVector(axis, r * Math.cos(a))
          .addScaledVector(side, r * Math.sin(a))
        this.vertex(p, c, 0.92 + 0.1 * Math.cos(a), bone)
      }
      if (k) this.link(start - n, n)
    }
  }
  plaque(bone: number, shape: number[][], offset: number[], outer: number, inner: number) {
    const center = shape.reduce((p, t) => p.add(vec(t)), new V()).divideScalar(shape.length)
    const o = vec(offset),
      n = shape.length
    for (const [i, [f, h, c]] of [
      [0.88, -0.55, outer],
      [1, 0, outer],
      [0.81, 0.47, inner],
      [0.05, 1, inner],
    ].entries()) {
      const start = this.positions.length / 3
      for (const p of shape)
        this.vertex(
          vec(p)
            .lerp(center, 1 - f)
            .addScaledVector(o, h),
          c,
          i === 0 ? 0.46 : i === 3 ? 1.21 : 1,
          bone,
        )
      if (i) this.link(start - n, n)
    }
  }
  gem(bone: number, x: number, y: number, z: number, r: number, c: number, luster: number) {
    this.loft(
      bone,
      x,
      y,
      [
        [z - r * 1.18, 0.001, 0.001, c],
        [z - 0.12 * r, r, r, c],
        [z + r * 0.68, r * 0.72, r * 0.72, c],
        [z + r * 1.3, 0.001, 0.001, luster],
      ],
      6,
    )
  }
  finish() {
    const g = new T.BufferGeometry()
    g.setIndex(this.triangles)
    g.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3))
    g.setAttribute('skinIndex', new T.Uint16BufferAttribute(this.joints, 4))
    g.setAttribute('skinWeight', new T.Float32BufferAttribute(this.weights, 4))
    g.computeVertexNormals()
    g.boundingSphere = new T.Sphere(new V(0, 0, 0.48), 1.4)
    return g
  }
}

function body(m: Figure, p: TeamColors, kind: Kind) {
  const hero = kind === 'warden',
    scout = kind === 'ranger'
  const armor = hero ? pearl : scout ? leather : p.metal
  const edge = hero ? ivory : scout ? saddle : p.steel
  const coat = hero ? p.dark : armor
  m.loft(hips, 0, 0, [
    [0.249, 0.01, 0.01, black],
    [0.25, 0.14, 0.175, leather],
    [0.356, 0.113, 0.146, coat],
    [0.422, 0.105, 0.119, p.dark],
  ])
  m.loft(chest, 0, 0, [
    [0.379, 0.102, 0.122, p.dark],
    [0.453, 0.113, 0.136, armor],
    [0.562, 0.153, 0.199, edge, 0.016],
    [0.617, 0.146, 0.194, armor, 0.01],
    [0.682, 0.122, 0.139, edge],
    [0.69, 0.02, 0.035, p.dark],
  ])
  m.loft(hips, 0, 0, [
    [0.362, 0.121, 0.151, leather],
    [0.37, 0.131, 0.152, saddle],
    [0.411, 0.125, 0.149, leather],
    [0.419, 0.106, 0.13, p.gilt],
  ])
  m.plaque(
    hips,
    [
      [0.129, -0.058, 0.39],
      [0.129, 0, 0.437],
      [0.129, 0.058, 0.39],
      [0.131, 0, 0.343],
    ],
    [0.016, 0, 0],
    p.gilt,
    p.shine,
  )
  m.gem(hips, 0.147, 0, 0.39, 0.021, p.dark, p.gem)
  m.plaque(
    tabard,
    [
      [0.122, -0.072, 0.377],
      [0.122, 0.072, 0.377],
      [0.168, 0.066, 0.24],
      [0.185, 0, hero ? 0.149 : 0.204],
      [0.168, -0.066, 0.24],
    ],
    [0.016, 0, 0.002],
    p.gilt,
    p.cloth,
  )
  m.loft(chest, 0, 0, [
    [0.613, 0.15, 0.194, p.dark],
    [0.65, 0.159, 0.203, p.cloth],
    [0.689, 0.148, 0.185, p.light],
    [0.721, 0.109, 0.146, p.dark],
  ])
  for (const { s, thigh, knee, foot, upper, lower, hand } of [right, left]) {
    const y = s * 0.112
    m.arc(thigh, [rest[thigh].toArray(), rest[knee].toArray()], [0.095, 0.073], [black, p.dark], 8)
    m.arc(
      knee,
      [rest[knee].toArray(), [0.013, y, 0.113], rest[foot].toArray()],
      [0.077, 0.062, 0.053],
      [saddle, leather, black],
      8,
    )
    m.loft(
      foot,
      0.031,
      y,
      [
        [0.002, 0.114, 0.071, black],
        [0.019, 0.118, 0.074, black],
        [0.049, 0.117, 0.074, leather],
        [0.077, 0.091, 0.067, saddle, -0.01],
        [0.108, 0.056, 0.055, leather, -0.04],
        [0.11, 0.012, 0.01, leather],
      ],
      9,
    )
    m.loft(
      knee,
      0.05,
      y,
      [
        [0.115, 0.06, 0.062, armor, -0.03],
        [0.174, 0.083, 0.077, edge],
        [0.192, 0.084, 0.079, p.gilt, 0.014],
        [0.209, 0.076, 0.065, armor, 0.02],
      ],
      8,
    )
    m.plaque(
      knee,
      [
        [0.133, y, 0.126],
        [0.151, y - 0.05, 0.193],
        [0.151, y, 0.245],
        [0.151, y + 0.05, 0.193],
      ],
      [0.014, 0, 0],
      p.gilt,
      armor,
    )
    m.arc(upper, [rest[upper].toArray(), rest[lower].toArray()], [0.082, 0.059], [p.cloth, p.dark], 8)
    m.arc(
      lower,
      [
        rest[lower].toArray(),
        [0.054, s * 0.231, 0.45],
        [0.07, s * 0.23, 0.45],
        [0.152, s * 0.226, 0.445],
        [0.166, s * 0.226, 0.445],
        rest[hand].toArray(),
      ],
      [0.05, 0.076, 0.079, 0.062, 0.059, 0.046],
      [black, p.gilt, armor, edge, p.shine, leather],
      9,
    )
    m.loft(
      hand,
      0.195,
      s * 0.224,
      [
        [0.384, 0.021, 0.022, black],
        [0.409, 0.057, 0.052, leather],
        [0.475, 0.056, 0.052, saddle],
        [0.496, 0.024, 0.025, leather],
      ],
      8,
    )
    const width = scout ? 0.075 : 0.103
    m.loft(
      chest,
      0,
      s * 0.184,
      [
        [0.532, 0.087, width * 0.71, p.dark],
        [0.562, 0.137, width, armor],
        [0.581, 0.139, width * 1.04, edge],
        [0.587, 0.139, width * 1.05, black],
        [0.61, 0.142, width * 1.09, p.gilt],
        [0.627, 0.137, width * 1.08, p.shine],
        [0.64, 0.137, width * 1.07, armor],
        [0.686, 0.112, width * 0.86, edge, -0.019],
        [0.706, 0.007, 0.005, armor, -0.036],
      ],
      8,
    )
    // A swept pauldron overlaps the articulated upper arm. Leave enough
    // coloured sleeve visible to read the side from a steep camera angle.
    const span = scout ? 0.294 : hero ? 0.355 : 0.347
    m.ridge(
      chest,
      [
        [0.038, s * 0.102, 0.64, 0.046, 0.58],
        [0.014, s * 0.169, 0.687, 0.137, 1.16],
        [-0.027, s * (span - 0.076), 0.666, 0.119],
        [-0.108, s * span, scout ? 0.63 : 0.69, 0.002, 1.4],
      ],
      [1, s * 0.2, -0.036],
      [0, s * 0.14, 0.498],
      p.gilt,
      scout ? p.cloth : edge,
      hero ? ivory : scout ? p.light : silver,
    )
    if (!hero) {
      m.ridge(
        chest,
        [
          [0.082, s * 0.191, 0.633, 0.024],
          [0.019, s * (span - 0.052), 0.659, 0.063, 0.9],
          [-0.078, s * (span - 0.034), 0.638, 0.058],
          [-0.158, s * (span - 0.012), 0.595, 0.003],
        ],
        [0.22, 0, 1],
        [0, s * 0.47, 0.12],
        p.gilt,
        scout ? saddle : p.metal,
        scout ? p.gilt : p.steel,
      )
      m.plaque(
        chest,
        [
          [0.013, s * 0.178, 0.768],
          [0.044, s * 0.214, 0.732],
          [-0.013, s * 0.267, 0.72],
          [-0.05, s * 0.218, 0.73],
        ],
        [0, s * 0.006, 0.009],
        p.gilt,
        p.cloth,
      )
    }
    m.arc(
      chest,
      [
        [0.145, 0, 0.53],
        [0.159, s * 0.073, 0.61],
        [0.089, s * 0.156, 0.659],
      ],
      0.012,
      p.gilt,
    )
    if (hero)
      for (let i = 0; i < 3; i++) {
        const x = 0.092 - i * 0.064
        m.ridge(
          chest,
          [
            [x, s * 0.175, 0.68, 0.039, 0.7],
            [x - 0.018, s * 0.259, 0.713, 0.058],
            [x - 0.083, s * (0.301 + 0.021 * i), 0.755, 0.035],
            [x - 0.151 - i * 0.018, s * (0.32 + 0.037 * i), 0.784 + 0.038 * i, 0.001],
          ],
          [1, 0.085 * s, 0],
          [0, -s * 0.25, 0.51],
          p.gilt,
          pearl,
          ivory,
        )
      }
  }
  m.gem(chest, 0.16, 0, 0.6, 0.049, p.gilt, p.shine)
  m.gem(chest, 0.186, 0, 0.603, 0.033, p.gem, p.glow)
}

function cloak(m: Figure, p: TeamColors, kind: Kind) {
  const scout = kind === 'ranger',
    hero = kind === 'warden'
  const n = 24
  const rows = [
    [0, p.dark],
    [0.065, p.light],
    [0.17, p.cloth],
    [0.36, p.dark],
    [0.55, p.cloth],
    [0.73, p.cloth],
    [0.78, p.dark],
    [0.835, p.cloth],
    [0.89, p.gilt],
    [0.927, p.shine],
    [0.947, p.dark],
    [1, p.dark],
  ]
  // The transition between mantle and hem uses two skin weights per vertex.
  const surface = (u: number, v: number) => {
    const fold = Math.cos(u * Math.PI * 3 + v * 0.47)
    const x =
      -0.138 - v * (hero ? 0.36 : scout ? 0.368 : 0.318) + 0.049 * u * u + 0.038 * fold * (0.3 + v)
    const y = u * (0.149 + v * (scout ? 0.083 : hero ? 0.194 : 0.134))
    const cut = Math.abs(Math.sin(Math.PI * u * (scout ? 3 : 2)))
    const z =
      0.688 -
      v * (scout ? 0.365 : hero ? 0.506 : 0.446) +
      v * v * (0.09 * u * u + 0.016 * fold + 0.042 * cut)
    return new V(x, y, z)
  }
  let base = 0
  for (const [row, [v, col]] of rows.entries()) {
    for (let i = 0; i <= n; i++) {
      const u = (2 * i) / n - 1
      const fluting = Math.cos(u * Math.PI * 3 + v * 0.47)
      const shade = 0.91 - 0.47 * fluting
      const blend = T.MathUtils.smoothstep(v, 0.28, 0.84)
      const piping = i === 0 || i === n
      const stripe = row === 6 && (i % 6 === 0 || i % 6 === 1)
      const pigment = piping || stripe ? p.gilt : fluting < -0.89 && col === p.cloth ? p.light : col
      const idx = m.vertex(surface(u, v), pigment, shade, mantle, hem, blend)
      if (!i) {
        if (row) m.link(base, n + 1, false)
        base = idx
      }
    }
  }
  // A single winged brooch is readable even when the cape faces the eye.
  const pin = scout ? -0.277 : hero ? -0.248 : -0.239
  for (const sign of [-1, 1])
    m.ridge(
      mantle,
      [
        [pin, sign * 0.006, 0.574, 0.012],
        [pin - 0.01, sign * 0.055, 0.568, 0.032],
        [pin + 0.039, sign * 0.127, 0.625, 0.001],
      ],
      [0.47, 0, 1],
      [-0.74, 0, 0.5],
      p.gilt,
      p.gilt,
      p.shine,
    )
  m.gem(mantle, pin, 0, 0.558, 0.042, p.gilt, p.shine)
  m.gem(mantle, pin - 0.022, 0, 0.567, 0.029, p.gem, p.glow)
}

function helmet(m: Figure, p: TeamColors, kind: Kind) {
  const hero = kind === 'warden',
    scout = kind === 'ranger'
  const bright = hero ? ivory : scout ? p.light : p.steel
  const base = hero ? pearl : scout ? p.cloth : p.metal
  m.loft(
    head,
    0.018,
    0,
    [
      [0.673, 0.031, 0.044, black],
      [0.712, 0.112, 0.112, p.dark],
      [0.777, 0.141, 0.134, black],
      [0.842, 0.144, 0.147, black],
      [0.9, 0.109, 0.112, p.metal],
      [0.92, 0.005, 0.005, black],
    ],
    12,
  )
  for (const sign of [-1, 1]) {
    m.arc(
      head,
      [
        [0.169, sign * 0.014, 0.774],
        [0.163, sign * 0.051, 0.788],
        [0.135, sign * 0.096, 0.807],
      ],
      [0.005, 0.016, 0.004],
      [p.gem, p.glow, p.gem],
      6,
    )
    m.plaque(
      head,
      [
        [0.119, sign * 0.082, 0.823],
        [0.074, sign * 0.144, 0.866],
        [0.053, sign * 0.151, 0.72],
        [0.123, sign * 0.088, 0.684],
      ],
      [0.018, sign * 0.015, 0.012],
      scout ? p.dark : p.gilt,
      base,
    )
    m.arc(
      head,
      [
        [0.181, 0, 0.809],
        [0.146, sign * 0.086, 0.84],
        [0.042, sign * 0.157, 0.846],
      ],
      [0.017, 0.021, 0.024],
      [p.gilt, p.shine, p.gilt],
    )
  }
  if (scout) {
    m.loft(
      head,
      0,
      0,
      [
        [0.817, 0.158, 0.166, p.dark, 0.022],
        [0.847, 0.18, 0.174, p.cloth, 0.021],
        [0.891, 0.166, 0.162, p.cloth],
        [0.924, 0.157, 0.13, p.dark, -0.022],
        [0.953, 0.148, 0.132, p.cloth, -0.05],
        [0.989, 0.079, 0.075, p.cloth, -0.109],
        [1.028, 0.006, 0.005, p.light, -0.246],
      ],
      10,
    )
    m.loft(
      head,
      0.055,
      0,
      [
        [0.683, 0.085, 0.119, p.dark],
        [0.735, 0.115, 0.132, p.cloth],
        [0.754, 0.113, 0.127, p.light],
      ],
      10,
    )
    m.ridge(
      head,
      [
        [0.208, 0, 0.825, 0.009, 0.63],
        [0.149, 0, 0.885, 0.093],
        [-0.027, 0, 0.945, 0.137],
        [-0.237, 0, 1.019, 0.013],
      ],
      [0, 1, 0],
      [0.03, 0, 0.42],
      p.gilt,
      p.cloth,
      p.light,
    )
    for (let i = 0; i < 2; i++) {
      const y = i * 0.066 - 0.104
      m.ridge(
        plume,
        [
          [-0.051, y, 0.94, 0.008],
          [-0.127, y - 0.051, 1.004, 0.051],
          [-0.226, y - 0.093, 1.031 - 0.056 * i, 0.037],
          [-0.33, y - 0.144, 1.07 - 0.092 * i, 0.001],
        ],
        [0.25, -0.85, 0.53],
        [0, -0.2, 0.41],
        p.gilt,
        i ? p.light : pearl,
        i ? p.light : ivory,
      )
    }
    for (const side of [-1, 1])
      m.arc(
        head,
        [
          [0.152, side * 0.074, 0.884],
          [0.032, side * 0.123, 0.947],
          [-0.057, side * 0.096, 0.986],
          [-0.186, side * 0.025, 1.007],
        ],
        [0.013, 0.009, 0.012, 0.002],
        [p.gilt, p.shine, p.gilt, p.light],
        5,
      )
    m.gem(head, 0.15, 0, 0.884, 0.029, p.gilt, p.shine)
    m.arc(
      chest,
      [
        [-0.095, 0.184, 0.387],
        [-0.14, -0.233, 0.739],
      ],
      [0.064, 0.076],
      leather,
      8,
    )
    for (let i = 0; i < 4; i++) {
      const q: [number, number, number] = [-0.17 + i * 0.027, -0.333, 0.867 - (i % 2) * 0.049]
      m.arc(chest, [[-0.148, -0.193, 0.691], q], 0.008, p.gilt, 5)
      m.gem(chest, ...q, 0.029, p.cloth, p.light)
    }
  } else {
    m.loft(
      head,
      0,
      0,
      [
        [0.81, 0.162, 0.158, black, 0.007],
        [0.828, 0.176, 0.163, p.gilt, 0.009],
        [0.842, 0.176, 0.163, p.shine, 0.009],
        [0.85, 0.167, 0.159, base, 0.008],
        [0.894, 0.163, 0.154, base],
        [0.924, 0.144, 0.138, bright, -0.012],
        [0.939, 0.13, 0.119, hero ? ivory : 0xc1def1, -0.019],
        [0.983, 0.044, 0.032, base, -0.048],
        [0.99, 0.003, 0.003, bright, -0.052],
      ],
      10,
    )
    // Temple plates taper away from the eye slit to leave a dark gap
    // between the collar and the crown even at map scale.
    for (const s of [-1, 1]) {
      m.ridge(
        head,
        [
          [0.115, 0.104 * s, 0.836, 0.031],
          [0.042, 0.151 * s, 0.815, 0.079],
          [-0.091, 0.15 * s, 0.79, 0.089],
          [-0.207, 0.144 * s, 0.728, 0.001],
        ],
        [-0.18, 0, 1],
        [0, 0.37 * s, 0.09],
        p.gilt,
        base,
        bright,
      )
      m.ridge(
        head,
        [
          [0.125, 0.103 * s, 0.85, 0.017],
          [0.022, 0.151 * s, 0.89, 0.05],
          [-0.076, 0.141 * s, 0.898, 0.055],
          [-0.205, 0.11 * s, 0.931, 0.002],
        ],
        [-0.15, -0.33 * s, 0.9],
        [0, 0.4 * s, 0.36],
        hero ? p.gilt : p.metal,
        bright,
        hero ? ivory : silver,
      )
    }
    m.plaque(
      head,
      [
        [0.16, -0.015, 0.807],
        [0.167, 0, 0.737],
        [0.16, 0.015, 0.807],
        [0.145, 0, 0.917],
      ],
      [0.037, 0, 0.016],
      p.gilt,
      p.shine,
    )
    m.ridge(
      head,
      [
        [0.182, 0, 0.839, 0.018],
        [0.11, 0, 0.933, 0.041],
        [-0.039, 0, 0.986, 0.053],
        [-0.161, 0, 0.921, 0.022],
      ],
      [0, 1, 0],
      [0.12, 0, 0.65],
      hero ? p.gilt : p.metal,
      p.gilt,
      p.shine,
    )
    if (hero) {
      for (const s of [-1, 1]) {
        m.gem(head, 0.009, s * 0.145, 0.876, 0.051, p.gilt, p.shine)
        m.arc(
          head,
          [
            [0, s * 0.118, 0.888],
            [-0.035, s * 0.224, 0.955],
            [-0.072, s * 0.297, 1.057],
            [-0.018, s * 0.35, 1.165],
          ],
          [0.048, 0.038, 0.027, 0.002],
          [p.gilt, pearl, ivory, p.shine],
          8,
        )
        m.arc(
          head,
          [
            [-0.055, s * 0.27, 1.01],
            [0.036, s * 0.281, 1.071],
            [0.068, s * 0.258, 1.155],
          ],
          [0.023, 0.017, 0.002],
          [pearl, ivory, p.shine],
        )
        m.arc(
          head,
          [
            [-0.058, s * 0.264, 1.011],
            [-0.166, s * 0.28, 1.065],
            [-0.21, s * 0.285, 1.13],
          ],
          [0.025, 0.016, 0.002],
          [pearl, ivory, p.shine],
        )
      }
      m.gem(head, 0.118, 0, 0.932, 0.049, p.gilt, p.shine)
      m.gem(head, 0.147, 0, 0.94, 0.031, p.gem, p.glow)
    } else {
      m.gem(head, 0.026, 0, 0.988, 0.036, p.gilt, p.shine)
      for (const sign of [-1, 1]) {
        m.ridge(
          plume,
          [
            [0.046, 0.013 * sign, 0.984, 0.018, 0.69],
            [-0.035, 0.011 * sign, 1.03, 0.064, 1.23],
            [-0.141, 0.017 * sign, 1.021, 0.061],
            [-0.233, 0.05 * sign, 0.963, 0.046, 0.85],
            [-0.334, 0.074 * sign, 0.866, 0.002, 0.57],
          ],
          [-0.35, sign * 0.4, 0.85],
          [0, sign * 0.53, 0.26],
          p.dark,
          p.cloth,
          p.light,
        )
      }
    }
  }
}

function regalia(m: Figure, p: TeamColors, kind: Kind) {
  const a = right.hand,
    b = left.hand
  if (kind === 'warden') {
    m.arc(
      a,
      [
        [0.195, -0.224, 0.035],
        [0.195, -0.224, 0.134],
        [0.195, -0.224, 0.401],
        [0.195, -0.224, 0.492],
        [0.195, -0.224, 0.837],
        [0.195, -0.224, 0.886],
      ],
      [0.009, 0.026, 0.017, 0.022, 0.023, 0.043],
      [p.shine, p.gilt, saddle, p.gilt, leather, p.shine],
      8,
    )
    for (const s of [-1, 1]) {
      m.arc(
        a,
        [
          [0.195, -0.224, 0.873],
          [0.195 + s * 0.081, -0.224, 0.938],
          [0.195 + s * 0.088, -0.224, 1.03],
          [0.195 + s * 0.05, -0.224, 1.09],
        ],
        [0.026, 0.019, 0.015, 0.002],
        [p.gilt, p.shine, p.gilt, ivory],
      )
    }
    m.gem(a, 0.195, -0.224, 0.999, 0.066, p.gem, p.glow)
    m.gem(a, 0.195, -0.224, 0.848, 0.031, p.cloth, p.light)
    m.gem(b, 0.215, 0.228, 0.526, 0.055, p.gem, p.glow)
  } else if (kind === 'sentinel') {
    function face(r: number, z: number, border: number, field: number) {
      const outline = [
        [-1, 0.61],
        [-0.71, 0.97],
        [0, 1.18],
        [0.71, 0.97],
        [1, 0.61],
        [0.88, -0.24],
        [0, -1.34],
        [-0.88, -0.24],
      ]
      m.plaque(
        b,
        outline.map(([x, y]) => shield(x * 0.182 * r, y * 0.197 * r, z)),
        [0.046, 0.016, 0.017],
        border,
        field,
      )
    }
    m.arc(
      a,
      [
        [0.195, -0.224, 0.308],
        [0.195, -0.224, 0.697],
      ],
      [0.021, 0.029],
      saddle,
    )
    m.loft(
      a,
      0.195,
      -0.224,
      [
        [0.593, 0.04, 0.04, p.gilt],
        [0.636, 0.081, 0.081, p.steel],
        [0.716, 0.095, 0.095, p.metal],
        [0.748, 0.096, 0.096, p.shine],
        [0.815, 0.025, 0.025, p.steel],
      ],
      7,
    )
    m.gem(a, 0.195, -0.224, 0.786, 0.036, p.gem, p.glow)
    const center = new V(0.265, 0.224, 0.461)
    const shield = (x: number, y: number, z: number) =>
      center
        .clone()
        .add(new V(0.898, 0.31, 0.313).multiplyScalar(z))
        .add(new V(-0.33, 0.94, 0).multiplyScalar(x))
        .add(new V(-0.295, -0.104, 0.947).multiplyScalar(y))
        .toArray()
    face(1, 0, black, p.gilt)
    face(0.81, 0.029, p.metal, p.cloth)
    for (const s of [-1, 1])
      m.plaque(
        b,
        [shield(0, -0.132, 0.073), shield(s * 0.1, 0.092, 0.053), shield(0, 0.051, 0.077)],
        [0.019, 0.005, 0.005],
        p.gilt,
        p.shine,
      )
    m.gem(b, ...shield(0, 0.024, 0.091), 0.041, p.light, p.glow)
  } else {
    for (const s of [-1, 1]) {
      m.arc(
        b,
        [
          [0.195, 0.224, 0.444],
          [0.213, 0.224, 0.444 + s * 0.125],
          [0.139, 0.224, 0.444 + s * 0.258],
          [0.076, 0.224, 0.444 + s * 0.327],
          [0.121, 0.224, 0.444 + s * 0.384],
        ],
        [0.018, 0.026, 0.019, 0.011, 0.001],
        [p.gilt, saddle, p.gilt, p.light, p.shine],
        7,
      )
      m.arc(
        b,
        [
          [0.076, 0.224, 0.444 + s * 0.327],
          [0.076, 0.224, 0.444],
        ],
        [0.004, 0.004],
        p.light,
        4,
      )
    }
    m.gem(b, 0.213, 0.224, 0.446, 0.034, p.gem, p.glow)
  }
}

const shapes = new Map<string, T.BufferGeometry>()
function geometry(kind: Kind, team: number) {
  const key = kind + team
  if (!shapes.has(key)) {
    const m = new Figure()
    const p = team === 1 ? palette.jade : palette.ember
    body(m, p, kind)
    cloak(m, p, kind)
    helmet(m, p, kind)
    regalia(m, p, kind)
    shapes.set(key, m.finish())
  }
  return shapes.get(key)!
}

// Analytic two-bone IK. Project the pole onto the plane orthogonal to
// the target direction to keep elbows and knees facing the right way.
class Chain {
  constructor(
    bones: T.Bone[],
    a: number,
    b: number,
    c: number,
    private pole: T.Vector3,
  ) {
    this.root = bones[a]
    this.middle = bones[b]
    this.end = bones[c]
    this.origin = rest[a]
    this.first = rest[b].clone().sub(rest[a])
    this.second = rest[c].clone().sub(rest[b])
    this.a = this.first.length()
    this.b = this.second.length()
    this.first.normalize()
    this.second.normalize()
  }
  root
  middle
  end
  origin
  first
  second
  a
  b
  delta = new V()
  bend = new V()
  q = new T.Quaternion()
  angles = new T.Euler()
  move(x: number, y: number, z: number, roll: number, pitch: number, yaw: number) {
    const dir = this.delta.set(x, y, z).sub(this.origin)
    const span = T.MathUtils.clamp(
      dir.length(),
      Math.abs(this.a - this.b) + 1e-4,
      this.a + this.b - 1e-4,
    )
    dir.normalize()
    const projected = (this.a * this.a - this.b * this.b + span * span) / (2 * span)
    const height = Math.sqrt(Math.max(0, this.a * this.a - projected * projected))
    const off = this.bend
      .copy(this.pole)
      .addScaledVector(dir, -dir.dot(this.pole))
      .normalize()
      .multiplyScalar(height)
      .addScaledVector(dir, projected)
    dir.multiplyScalar(span).sub(off).normalize()
    this.root.quaternion.setFromUnitVectors(this.first, off.normalize())
    this.q.setFromUnitVectors(this.second, dir)
    this.middle.quaternion.copy(this.root.quaternion).invert().multiply(this.q)
    this.end.quaternion
      .setFromEuler(this.angles.set(roll, pitch, yaw, 'ZYX'))
      .premultiply(this.q.invert())
  }
}

export class Trooper {
  readonly group = new T.Group()
  private bones = rig.map(() => new T.Bone())
  private arms: Chain[]
  private legs: Chain[]
  private model: T.SkinnedMesh<T.BufferGeometry, T.MeshStandardMaterial>
  constructor(
    private kind: Kind,
    team: number,
  ) {
    this.group.name = kind + ' · ' + team
    const material = new T.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.58,
      metalness: 0.095,
      side: T.DoubleSide,
    })
    this.model = new T.SkinnedMesh(geometry(kind, team), material)
    this.model.name = kind + ' · skinned'
    this.model.castShadow = this.model.receiveShadow = true
    this.model.boundingSphere = this.model.geometry.boundingSphere!.clone()
    this.group.add(this.model)
    this.model.scale.setScalar(kind === 'warden' ? 1.155 : 1)
    for (const [i, { name, parent }] of rig.entries()) {
      const bone = this.bones[i]
      bone.name = name
      bone.position.copy(rest[i])
      if (parent >= 0) {
        this.bones[parent].add(bone)
        bone.position.sub(rest[parent])
      } else this.model.add(bone)
    }
    this.model.bind(new T.Skeleton(this.bones))
    this.arms = [right, left].map(
      ({ s, upper, lower, hand }) =>
        new Chain(this.bones, upper, lower, hand, new V(-0.4, 0.71 * s, -1)),
    )
    this.legs = [right, left].map(
      ({ s, thigh, knee, foot }) => new Chain(this.bones, thigh, knee, foot, new V(1, s * 0.07, 0.05)),
    )
    this.pose('Stand', 0)
  }

  pose(action: string, time: number) {
    const t = Math.max(0, time)
    const walk = action === 'Walk' ? 1 : 0
    const phase = t * tau * 1.98
    const stride = walk * Math.sin(phase),
      breath = Math.sin(t * 2.8)
    const bob = -walk * (0.011 + 0.018 * Math.abs(stride))
    const B = this.bones
    B[hips].position.set(0, 0.014 * stride, 0.345 + bob)
    B[hips].rotation.z = -0.107 * stride
    const turn = 0.19 * stride
    B[chest].rotation.set(-0.038 * stride, 0.02 * breath + 0.12 * walk, turn, 'ZYX')
    B[head].rotation.set(
      -0.016 * breath,
      -0.109 - 0.078 * walk,
      -0.71 * turn + 0.078 * Math.sin(1.26 * t) * (1 - walk),
      'ZYX',
    )
    B[mantle].rotation.set(0.075 * stride, 0.26 * walk + 0.04 * breath, -0.15 * turn)
    B[hem].rotation.set(0.14 * stride, 0.24 * walk + 0.096 * Math.sin(t * 3.1), -0.35 * turn)
    B[tabard].rotation.set(0.13 * stride, -0.31 * walk, 0)
    B[plume].rotation.set(0.08 * stride, -0.096 * stride + 0.047 * breath, -0.18 * turn)
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1
      const swing = side * stride
      const airborne = walk * Math.max(0, Math.cos(phase) * side)
      this.legs[i].move(
        0.014 * side + 0.149 * swing,
        0.128 * side,
        0.065 - bob + 0.088 * airborne,
        0,
        0.37 * airborne,
        side * 0.118,
      )
    }
    if (this.kind === 'ranger') {
      this.arms[0].move(0.198 + 0.133 * stride, -0.209, 0.481, 0, 0, 0)
      this.arms[1].move(0.216 - 0.079 * stride, 0.223, 0.52, 0.64, -0.215, 0.21)
    } else {
      this.arms[0].move(
        0.182 + 0.122 * stride,
        -0.243,
        0.476 + 0.011 * breath,
        0.17,
        0.196 - 0.046 * stride,
        0.021 * stride,
      )
      this.arms[1].move(
        0.213 - 0.114 * stride,
        0.232,
        (this.kind === 'warden' ? 0.44 : 0.512) + 0.015 * breath,
        -0.17,
        -0.27 - 0.11 * stride,
        -0.36 * turn - 0.19,
      )
    }
  }
  dispose() {
    this.group.removeFromParent()
    this.model.skeleton.dispose()
    this.model.material.dispose()
  }
}
