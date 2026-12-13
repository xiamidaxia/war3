import * as T from 'three'

// All prototypes are Z-up. One local unit is one terrain tile. Leaves use
// upward normals so a thin blade stays lit when the camera sees its back.
/** Linear-space vertex shading is interpolated from these sRGB stops. */
export const meadowPalette = {
  grass: [0x113d31, 0x39834c, 0x90bc66],
  straw: [0x655d59, 0xad9a74, 0xe8e4ca],
  blossom: [0xeeaa35, 0xc3a2ff, 0xe9efff],
  stem: [0x3c652a, 0x9cae46],
  fern: [0x103734, 0x2c865c, 0x88b659],
  rush: [0x344322, 0x899042, 0xdbc16a],
  seed: [0x7e421d, 0xc78439],
  granite: [0x534e41, 0xb9ac93],
  frost: [0x525865, 0xe3eef6],
}

const turn = Math.PI * 2
const color = (hex: number) => new T.Color(hex)
const point = (r: number, a: number, z: number) => new T.Vector3(r * Math.cos(a), r * Math.sin(a), z)

class Form {
  private positions: number[] = []
  private colors: number[] = []
  private normals: number[] = []
  private indices: number[] = []

  vertex(p: T.Vector3, c: T.Color, n: T.Vector3) {
    this.positions.push(p.x, p.y, p.z)
    this.colors.push(c.r, c.g, c.b)
    this.normals.push(n.x, n.y, n.z)
    return this.positions.length / 3 - 1
  }

  triangle(a: number, b: number, c: number) {
    this.indices.push(a, b, c)
  }

  // Two segments give the blade an arch and a curved silhouette.
  blade(
    base: T.Vector3,
    mid: T.Vector3,
    tip: T.Vector3,
    axis: number,
    width: number,
    root: T.Color,
    leaf: T.Color,
    highlight: T.Color,
  ) {
    const span = point(width * 0.5, axis + Math.PI / 2, 0)
    const n = point(-0.4, axis, 0.92)
    const start = this.vertex(base.clone().addScaledVector(span, -0.58), root, n)
    this.vertex(base.clone().addScaledVector(span, 0.58), root, n)
    this.vertex(mid.clone().sub(span), leaf, n)
    this.vertex(mid.clone().add(span), leaf, n)
    this.vertex(tip, highlight, point(0.23, axis, 0.97))
    this.indices.push(
      start,
      start + 2,
      start + 1,
      start + 1,
      start + 2,
      start + 3,
      start + 2,
      start + 4,
      start + 3,
    )
  }

  // A short stalk with crossed faces remains visible in every orientation.
  stem(base: T.Vector3, tip: T.Vector3, radius: number, root: T.Color, top: T.Color) {
    for (const a of [0, Math.PI * 0.5]) {
      const span = point(radius, a, 0)
      const n = point(0.36, a, 0.93)
      const i = this.vertex(base.clone().sub(span), root, n)
      this.vertex(base.clone().add(span), root, n)
      this.vertex(tip.clone().sub(span), top, n)
      this.vertex(tip.clone().add(span), top, n)
      this.indices.push(i, i + 2, i + 1, i + 1, i + 2, i + 3)
    }
  }

  geometry() {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3))
    g.setAttribute('normal', new T.Float32BufferAttribute(this.normals, 3))
    g.setIndex(this.indices)
    return g
  }
}

function grass(winter: boolean) {
  const plant = new Form()
  const [root, mid, tip] = (winter ? meadowPalette.straw : meadowPalette.grass).map(color)
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4
    const r = 0.029 + i * 0.007,
      h = 0.19 - i * 0.01 + Math.sin(i * 3.5) * 0.03
    const base = point(r * 0.56, a, -0.016)
    const bend = point(r * 0.91, a - 0.16, h * 0.66)
    const end = point(r * 1.54, a - 0.28, h)
    end.x += 0.018
    plant.blade(base, bend, end, a, 0.026 + (i % 3) * 0.005, root, mid, tip.clone().lerp(mid, i * 0.07))
  }
  return plant
}

function flowers() {
  const plant = grass(false)
  const n = new T.Vector3(0, 0, 1)
  const [stem, top] = meadowPalette.stem.map(color)
  const [inner, gold, ivory] = meadowPalette.blossom.map(color)
  for (let j = 0; j < 4; j++) {
    const a = j * 2.4,
      r = 0.045 + j * 0.043
    const base = point(r * 0.7, a, -0.018)
    const center = point(r, a, 0.244 - j * 0.027)
    plant.stem(base, center, 0.006, stem, top)
    const outer = j % 2 ? gold : ivory
    const anchor = plant.vertex(center, inner, n)
    for (let i = 0; i < 5; i++) {
      const b = (i * turn) / 5 + a
      const start = plant.vertex(point(0.025, b - 0.56, 0.009).add(center), outer, n)
      plant.vertex(point(0.025, b + 0.56, 0.009).add(center), outer, n)
      plant.vertex(point(0.042, b, 0.013).add(center), outer, n)
      plant.triangle(anchor, start, start + 1)
      plant.triangle(start, start + 2, start + 1)
    }
  }
  return plant.geometry()
}

function fern() {
  const plant = new Form()
  const [root, mid, tip] = meadowPalette.fern.map(color)
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4,
      reach = 0.17 + 0.15 * (i / 7),
      h = 0.23 + 0.08 * Math.sin(i * 2.1)
    const arc = (t: number) => point(t * reach, a, -0.02 + h * (2.2 * t - 1.52 * t * t))
    plant.blade(arc(0), arc(0.48), arc(1), a, 0.026, root, mid, tip)
    for (let j = 1; j <= 5; j++)
      for (const sign of [-1, 1]) {
        const t = 0.13 + j * 0.142 + sign * 0.016
        const b = a + sign * 0.98
        const end = arc(t).add(point(0.096 - j * 0.009, b, 0.025))
        const p = plant.vertex(arc(t - 0.09), mid, point(-0.25, a, 0.97))
        plant.vertex(arc(t + 0.075), mid, point(-0.25, a, 0.97))
        plant.vertex(end, tip, point(0.28, b, 0.96))
        plant.triangle(p, p + 1, p + 2)
      }
  }
  return plant.geometry()
}

function rushes() {
  const plant = new Form()
  const [root, stem, tips] = meadowPalette.rush.map(color)
  const [husk, head] = meadowPalette.seed.map(color)
  for (let i = 0; i < 16; i++) {
    const a = i * 2.4,
      r = 0.05 + 0.013 * i,
      h = 0.47 - i * 0.015 + 0.09 * Math.sin(i * 5.8)
    plant.blade(
      point(r * 0.45, a, -0.085),
      point(r * 0.77, a - 0.13, h * 0.67),
      point(r * 1.23, a - 0.2, h),
      a,
      0.03,
      root,
      stem,
      tips.clone().lerp(stem, (i % 4) * 0.19),
    )
    if (i >= 3) continue
    const top = point(0.092, a, h + 0.04)
    plant.stem(point(0.062, a, -0.055), top, 0.009, root, tips)
    plant.stem(top, top.clone().add(point(0.011, a, 0.092)), 0.017, husk, head)
  }
  return plant.geometry()
}

function stones(winter: boolean) {
  const group = new Form()
  const rock = new T.IcosahedronGeometry(1, 0)
  const v = rock.getAttribute('position')
  const [shade, light] = (winter ? meadowPalette.frost : meadowPalette.granite).map(color)
  const zAxis = new T.Vector3(0, 0, 1)
  for (let i = 0; i < 5; i++) {
    const a = i * 2.4,
      r = 0.112 * (1 - 0.16 * i)
    const center = point(i === 0 ? 0 : 0.126 + 0.027 * i, a, -0.005)
    const tone = light.clone().lerp(shade, (i % 3) * 0.16)
    for (let j = 0; j < v.count; j++) {
      const n = new T.Vector3().fromBufferAttribute(v, j).applyAxisAngle(zAxis, a)
      const p = n
        .clone()
        .multiply(new T.Vector3(r, r * 0.75, r * 0.57))
        .add(center)
      const id = group.vertex(p, shade.clone().lerp(tone, Math.max(0, n.z)), n)
      if (j % 3 === 2) group.triangle(id - 2, id - 1, id)
    }
  }
  rock.dispose()
  return group.geometry()
}

export function meadowForms(winter: boolean) {
  return {
    grass: grass(winter).geometry(),
    flowers: flowers(),
    fern: fern(),
    rushes: rushes(),
    stones: stones(winter),
  }
}
