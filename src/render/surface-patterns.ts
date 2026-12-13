// Tileable brush and stone patterns in material space. One texel stores local
// value, fleck colour weight and a signed two-component relief normal.
export type Pattern = 'sward' | 'earth' | 'slate' | 'cobbles' | 'snow'
export const textureSize = 512
const N = textureSize
const mask = N - 1
const index = (x: number, y: number) => (x & mask) + (y & mask) * N
const clamp = (v: number) => Math.max(0, Math.min(1, v))
const byte = (v: number) => Math.round(255 * clamp(v))
const fade = (a: number) => a * a * (3 - 2 * a)
function generator(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

// Cubic interpolation on periodic lattices. Keep the broad channels smooth
// so they can also bend UVs without amplifying derivatives in the mip chain.
export function noiseField() {
  const random = generator(14728),
    size = N * N
  const output = new Uint8Array(size * 4)
  function band(period: number) {
    const cells = N / period
    const lattice = Float32Array.from({ length: cells * cells }, random)
    const values = new Float32Array(size)
    for (let y = 0; y < N; y++) {
      const a = Math.floor(y / period) * cells,
        b = (a + cells) % lattice.length,
        v = fade((y % period) / period)
      for (let x = 0; x < N; x++) {
        const i = Math.floor(x / period),
          j = (i + 1) % cells,
          u = fade((x % period) / period)
        const top = lattice[a + i] * (1 - u) + lattice[a + j] * u
        const bottom = lattice[b + i] * (1 - u) + lattice[b + j] * u
        values[y * N + x] = top + (bottom - top) * v
      }
    }
    return values
  }
  const a = band(128),
    b = band(64),
    c = band(32),
    d = band(16),
    e = band(8),
    f = band(4),
    g = band(2)
  for (let i = 0; i < size; i++) {
    output[i * 4] = byte(a[i] * 0.7 + b[i] * 0.3)
    output[i * 4 + 1] = byte(b[i] * 0.64 + c[i] * 0.36)
    output[i * 4 + 2] = byte(c[i] * 0.42 + d[i] * 0.28 + e[i] * 0.2 + f[i] * 0.1)
    output[i * 4 + 3] = byte(f[i] * 0.25 + g[i] * 0.38 + random() * 0.37)
  }
  return output
}

export function makePattern(kind: Pattern, noise: Uint8Array) {
  const random = generator(194760)
  const value = new Float32Array(N * N)
  const height = new Float32Array(N * N)
  const tint = new Float32Array(N * N)
  for (let i = 0; i < value.length; i++) {
    const grain = noise[4 * i + 3] / 255 - 0.5,
      wash = noise[4 * i + 2] / 255 - 0.5
    value[i] = 0.47 + wash * 0.32 + grain * 0.14
    height[i] = grain * 0.048 + wash * 0.3
  }

  if (kind === 'sward') {
    // Overlapping fans of curved blades. The broad wash underneath carries
    // the silhouette of each tuft even when its fine strokes shrink away.
    for (let k = 0; k < 1130; k++) {
      const x = random() * N,
        y = random() * N
      const at = 4 * index(x, y)
      const heading = 1.29 + 1.73 * (noise[at + 1] / 255 - 0.5)
      const bright = (random() - 0.5) * 0.19 + (noise[at + 2] / 255 - 0.5) * 0.46
      const size = 0.7 + random() * 0.57,
        bend = (random() - 0.5) * 11
      for (let j = 0; j < 7; j++) {
        const a = heading + (j - 3) * 0.216 + (random() - 0.5) * 0.43,
          dx = Math.cos(a),
          dy = Math.sin(a)
        const length = (11 + random() * 16) * size,
          width = (1.42 + random() * 1.89) * size
        const ox = x + random() * 7,
          oy = y + random() * 7
        const shade = (random() - 0.5) * 0.22 + bright
        for (let l = 0; l <= length; l++) {
          const t = l / length,
            w = width * (0.76 + 0.85 * t - 1.49 * t * t)
          const curvature = bend * t * t
          for (let r = -4; r <= 4; r++) {
            const coverage = clamp((w + 0.49 - Math.abs(r)) * 0.8)
            if (!coverage) continue
            const i = index(
              Math.floor(ox + dx * l - dy * (r + curvature)),
              Math.floor(oy + dy * l + dx * (r + curvature)),
            )
            const blade = 0.286 + t * 0.376 + shade + (r > 0 ? 0.055 : -0.018)
            value[i] += (blade - value[i]) * coverage
            height[i] += (t * 0.18 + 0.135 * coverage - 0.04 * Math.abs(r) - height[i]) * coverage
            tint[i] += (t * clamp(shade * 2.3) - tint[i]) * coverage
          }
        }
      }
    }
  }

  if (kind === 'slate' || kind === 'cobbles' || kind === 'earth') {
    // Rounded cuts around offset stone centres. Use the difference of the
    // nearest two distances as a bevel coordinate, including across seams.
    const blocks = kind === 'cobbles',
      earth = kind === 'earth',
      cols = blocks ? 14 : earth ? 20 : 9,
      rows = blocks ? 20 : earth ? 24 : 12
    const jitter = blocks ? 0.24 : 0.78
    const centers = Array.from({ length: cols * rows }, () => ({
      x: (random() - 0.5) * jitter,
      y: (random() - 0.5) * jitter,
      tone: random(),
    }))
    for (let i = 0; i < N * N; i++) {
      const scale = blocks ? 0.08 : 0.23
      const u = ((i % N) * cols) / N + scale * (noise[4 * i + 2] / 255 - 0.5)
      const v =
        (Math.floor(i / N) * rows) / N +
        scale * (noise[4 * index((i % N) + 130, Math.floor(i / N)) + 2] / 255 - 0.5)
      let first = 10,
        second = 10,
        tone = 0
      for (let y = Math.floor(v) - 1; y <= Math.floor(v) + 1; y++) {
        const px = u - (y & 1) * 0.5
        for (let x = Math.floor(px) - 1; x <= Math.floor(px) + 1; x++) {
          const p = centers[((y + rows) % rows) * cols + ((x + cols) % cols)]
          const dx = x + 0.5 + p.x - px,
            dy = y + 0.5 + p.y - v
          const s = dx * dx + dy * dy
          if (s < first) {
            second = first
            first = s
            tone = p.tone
          } else if (s < second) second = s
        }
      }
      const gap = Math.sqrt(second) - Math.sqrt(first)
      if (earth) {
        // Patches of exposed bedrock worn almost flush with the track. Keep
        // only scattered hairline joints in the smoother, sandy areas.
        const cut = fade(clamp(1 - gap * 8))
        const exposed = fade(clamp((noise[4 * i + 1] / 255 - 0.39) * 3))
        value[i] += exposed * ((tone - 0.5) * 0.15 - 0.255 * cut) + 0.036 * (tone - 0.5)
        height[i] += exposed * (0.106 * (1 - cut) + 0.088 * gap)
        tint[i] = Math.max(0, tone - 0.42) * exposed * 0.58
        continue
      }
      const bevel = fade(clamp(gap * (blocks ? 6 : 7)))
      value[i] += (tone - 0.5) * 0.27 - (1 - bevel) * 0.35 + bevel * (1 - bevel) * 0.15
      height[i] += bevel * 0.65 + gap * 0.18
      tint[i] = bevel * clamp((tone - 0.53) * 1.45)
    }
  }

  if (kind === 'earth') {
    // Small gravel clusters. The dark contact lip, light broken edge and
    // raised centre are baked together so shadows turn with the sun.
    for (let k = 0; k < 425; k++) {
      const x = random() * N,
        y = random() * N
      const patch = noise[4 * index(x, y) + 1] / 255
      if (patch < 0.36 && random() > 0.23) continue
      const size = 1.45 + Math.pow(random(), 2.5) * 9.2
      for (let j = 0; j < 4; j++) {
        const r = j ? size * (0.16 + 0.34 * random()) : size
        const cx = Math.floor(x + (random() - 0.5) * size * 4.3),
          cy = Math.floor(y + (random() - 0.5) * size * 3.6)
        const tone = random(),
          skew = (random() - 0.5) * 1.1,
          aspect = 1 + random() * 0.6
        for (let v = -Math.ceil(r); v <= r; v++)
          for (let u = -Math.ceil(r * 1.4); u <= r * 1.4; u++) {
            const i = index(cx + u, cy + v),
              dx = (u + v * skew) / r,
              dy = (v * aspect) / r
            // Break the elliptical outline with an uneven set of chipped faces.
            const cut = Math.max(
              1.12 * dx + 0.58 * dy,
              0.86 * dy - 0.77 * dx,
              -0.72 * dx - dy,
              0.37 * dx - 1.08 * dy,
            )
            const q = Math.max(dx * dx + dy * dy, cut * cut) + 0.25 * (noise[4 * i + 3] / 255 - 0.5)
            if (q > 1) continue
            const edge = clamp((1 - q) * 4),
              top = clamp((0.76 - q) * 4)
            const face = 0.08 * dy - 0.08 * dx + 0.052 * (q < 0.41 ? 1 : -1)
            value[i] += (0.17 + (0.4 + face) * top + 0.32 * (tone - 0.5) - value[i]) * edge
            tint[i] = top * (0.46 + tone * 0.52)
            height[i] += top * (0.27 + 0.29 * Math.min(1, r / 8) - 0.18 * q)
          }
      }
    }
  }
  const result = new Uint8Array(N * N * 4)
  for (let i = 0; i < N * N; i++) {
    const x = i % N,
      y = Math.floor(i / N)
    result[4 * i] = byte(value[i])
    result[4 * i + 1] = byte(tint[i])
    result[4 * i + 2] = byte(0.5 + (height[index(x - 1, y)] - height[index(x + 1, y)]) * 0.68)
    result[4 * i + 3] = byte(0.5 + (height[index(x, y - 1)] - height[index(x, y + 1)]) * 0.68)
  }
  return result
}
