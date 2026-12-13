import * as T from 'three'

type Finish = 'oak' | 'slate' | 'granite'
type Surface = T.MeshPhongMaterial | T.MeshLambertMaterial
type Sheet = { texture: T.DataTexture; users: number }
const sheets = new Map<Finish, Sheet>()
const side = 256
const clamp = (t: number) => Math.max(0, Math.min(1, t))
const mix = (a: number, b: number, t: number) => a + (b - a) * t

// Periodic value noise. All brush scales are integer divisors or multiples
// of the sheet, so the colour and surface derivatives meet at the wrap.
function field(seed: number) {
  const values = new Float32Array(side * side)
  for (let i = 0; i < values.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    values[i] = seed / 4294967296
  }
  return (x: number, y: number, n: number, m = n) => {
    const a = Math.floor(x * n),
      b = Math.floor(y * m)
    const x0 = a & (n - 1),
      x1 = (a + 1) & (n - 1),
      y0 = (b & (m - 1)) * side,
      y1 = ((b + 1) & (m - 1)) * side
    const dx = x * n - a,
      dy = y * m - b,
      u = dx * dx * (3 - 2 * dx),
      v = dy * dy * (3 - 2 * dy)
    return mix(mix(values[x0 + y0], values[x1 + y0], u), mix(values[x0 + y1], values[x1 + y1], u), v)
  }
}

function paint(kind: Finish) {
  const noise = field(55825)
  const pixels = new Uint8Array(side * side * 4)
  for (let j = 0; j < side; j++)
    for (let i = 0; i < side; i++) {
      const u = i / side,
        v = j / side,
        k = 4 * (j * side + i)
      const stain = noise(u, v, 4)
      const dab = noise(u + 0.047 * stain, v + 0.09 * stain, 16)
      const granule = noise(u, v, 256)
      const wear = noise(u, v, 64)
      let tone: number
      if (kind === 'oak') {
        const x = u + 0.051 * noise(u, v, 8, 4) + 0.01 * dab + 0.002 * wear
        const line = noise(x, v, 64, 4)
        const split = clamp((0.245 - line) * 8) * noise(x, v, 16, 8)
        const curl = Math.cos(2 * Math.PI * (x * 35 + 0.88 * noise(x, v, 16, 2)))
        const flake = noise(x, v, 128, 16)
        tone = 0.43 + 0.2 * line + 0.12 * stain + 0.08 * dab + 0.13 * flake + 0.062 * curl - 0.27 * split
      } else {
        const x = u + 0.034 * dab + 0.005 * wear
        const y = v + 0.084 * stain + 0.019 * dab + 0.005 * wear
        const vein = Math.abs(noise(x, y, 8) - 0.5)
        const chip = noise(x, y, 32, 64)
        const streak = noise(x, y, 32, 8)
        // Pale mineral lines fracture into dark hairlines, chipped pigment
        // and small deposits of lichen on the grain of the rock.
        const seam = clamp(1 - 22 * vein) * (0.24 - 0.54 * streak)
        const fleck = chip > 0.77 ? 0.11 : chip < 0.17 ? -0.13 : 0
        tone =
          0.71 +
          (0.31 * (stain - 0.5) + 0.38 * (dab - 0.5) + 0.25 * (streak - 0.5) + seam + fleck) *
            (kind === 'granite' ? 1.25 : 0.77)
      }
      const value = tone + 0.113 * (wear - 0.5) + 0.16 * (granule - 0.5)
      const patina = 0.076 * (dab - stain)
      pixels[k] = Math.round(255 * clamp(value + patina))
      pixels[k + 1] = Math.round(255 * clamp(value))
      pixels[k + 2] = Math.round(255 * clamp(value - patina))
      pixels[k + 3] = 255
    }
  const texture = new T.DataTexture(pixels, side, side)
  texture.name = 'Weathered ' + kind
  texture.wrapS = texture.wrapT = T.RepeatWrapping
  texture.magFilter = T.LinearFilter
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}

/** Project in object space before instancing, so the grain stays attached
 * to rotated pieces. One shared sheet per finish, released with its last
 * material. Lodge clones share the original material and geometry. */
export function weather(geometry: T.BufferGeometry, material: Surface, kind: Finish) {
  const p = geometry.getAttribute('position')
  const uv = new Float32Array(p.count * 2)
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i)
    uv[i * 2] = kind === 'oak' ? x * 1.13 + 0.11 * z : 1.14 * x - 0.21 * y + 0.61 * z
    uv[i * 2 + 1] = kind === 'oak' ? y * 0.58 + 0.81 * z : y * 0.95 + 0.47 * x + 0.88 * z
  }
  geometry.setAttribute('uv', new T.BufferAttribute(uv, 2))
  if (material.map) return
  let sheet = sheets.get(kind)
  if (!sheet) {
    sheet = { texture: paint(kind), users: 0 }
    sheets.set(kind, sheet)
  }
  const ref = sheet
  ref.users++
  material.map = ref.texture
  material.bumpMap = ref.texture
  material.bumpScale = kind === 'granite' ? 0.006 : kind === 'oak' ? 0.0025 : 0.002
  material.color.multiplyScalar(1.35)
  function release() {
    material.removeEventListener('dispose', release)
    if (!--ref.users) {
      ref.texture.dispose()
      sheets.delete(kind)
    }
  }
  material.addEventListener('dispose', release)
}

// Small pools of warm reflected light on the surrounding masonry. Bake in
// local space so instanced districts never need dozens of runtime lights.
export function lamplight(geometry: T.BufferGeometry, lamps: [number, number, number, number][]) {
  const { position, color } = geometry.attributes
  for (let i = 0; i < position.count; i++) {
    const px = position.getX(i),
      py = position.getY(i),
      pz = position.getZ(i)
    let warmth = 0
    for (const [x, y, z, r] of lamps) {
      const d = ((x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2) / (r * r)
      if (d < 1) warmth = Math.max(warmth, (1 - d) ** 3)
    }
    if (warmth > 0)
      color.setXYZ(
        i,
        color.getX(i) + 0.24 * warmth,
        color.getY(i) + 0.066 * warmth,
        color.getZ(i) + 0.009 * warmth,
      )
  }
}
