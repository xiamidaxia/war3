import * as T from 'three'
import { clamp, elevation, type World } from '../data'

// Sample a periodic lattice. One texture supplies both low frequency colour and
// the slopes of a much finer surface. Mip filtering keeps distant water stable.
export function pattern() {
  const size = 256
  const values = new Float32Array(size * size)
  let seed = 3247
  for (let i = 0; i < values.length; i++) {
    seed = Math.imul(seed, 1664525) + 1013904223
    values[i] = (seed >>> 0) / 4294967296
  }
  const smooth = (a: number) => a * a * (3 - 2 * a)
  function noise(u: number, v: number, n: number) {
    const x = Math.floor(u * n),
      y = Math.floor(v * n)
    const at = (dx: number, dy: number) => values[((y + dy) % n) * size + ((x + dx) % n)]
    const a = smooth(u * n - x),
      b = smooth(v * n - y)
    return (at(0, 0) * (1 - a) + at(1, 0) * a) * (1 - b) + (at(0, 1) * (1 - a) + at(1, 1) * a) * b
  }
  const data = new Uint8Array(size * size * 4)
  const waves = new Float32Array(size * size)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / size,
        v = y / size,
        i = y * size + x
      const a = noise(u, v, 4),
        b = noise(u, v, 8),
        c = noise(u, v, 16),
        d = noise(u, v, 32),
        e = noise(u, v, 64)
      waves[i] = b + 0.7 * c + 0.42 * d + 0.16 * e
      data[i * 4 + 2] = 255 * (0.51 * a + 0.26 * b + 0.14 * c + 0.06 * d + 0.03 * e)
      data[i * 4 + 3] = 255 * (0.58 * d + 0.42 * e)
    }
  const at = (x: number, y: number) => waves[((y + size) % size) * size + ((x + size) % size)]
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      data[i] = clamp(128 + 545 * (at(x + 1, y) - at(x - 1, y)), 0, 255)
      data[i + 1] = clamp(128 + 545 * (at(x, y + 1) - at(x, y - 1)), 0, 255)
    }
  const t = new T.DataTexture(data, size, size)
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.generateMipmaps = true
  t.magFilter = T.LinearFilter
  t.minFilter = T.LinearMipmapLinearFilter
  t.needsUpdate = true
  return t
}

// Static scenery only. Never bake mobile units into a field that can be seen
// through the fog. R = contact shadows, G = warm light, B = rock/water contact,
// A = saturation of the riverbed, in the first 0.16 tiles under the surface.
export function surroundings(w: World) {
  const density = 6,
    width = w.cols * density,
    height = w.rows * density
  const data = new Uint8Array(width * height * 4)
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const x = (i + 0.5) / density,
        y = (j + 0.5) / density
      const depth = elevation(w, x, y, true) - elevation(w, x, y)
      data[(j * width + i) * 4 + 3] = 255 * clamp(depth / 0.16, 0, 1)
    }
  function stamp(x: number, y: number, radius: number, channel: number, strength: number) {
    x = x * density - 0.5
    y = y * density - 0.5
    radius *= density
    for (let j = Math.max(0, Math.ceil(y - radius)); j <= Math.min(height - 1, y + radius); j++)
      for (let i = Math.max(0, Math.ceil(x - radius)); i <= Math.min(width - 1, x + radius); i++) {
        const falloff = 1 - ((i - x) ** 2 + (j - y) ** 2) / (radius * radius)
        if (falloff <= 0) continue
        const k = 4 * (j * width + i) + channel
        data[k] = Math.max(data[k], 255 * strength * falloff ** 3)
      }
  }
  for (const { x, y, scale, id } of w.objects) {
    if (w.specs[id].treeTexture) {
      stamp(x, y, 1.75 * scale, 0, 0.88)
    } else if (/Rr[kst]/.test(id)) {
      stamp(x, y, 1.05 * scale, 0, 0.94)
      stamp(x, y, 1.15 * scale, 2, 1)
    } else {
      stamp(x, y, 0.59 * scale, 0, 0.42)
    }
    if (['LObz', 'LOtz', 'NOfp'].includes(id)) stamp(x, y, 3.5 * scale, 1, 1)
  }
  const field = new T.DataTexture(data, width, height)
  field.magFilter = field.minFilter = T.LinearFilter
  field.needsUpdate = true
  return field
}
