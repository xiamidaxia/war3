import * as T from 'three'

export function randomSource(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

const size = 256,
  side = size * 2,
  pad = 6
export const atlasUV = (cell: number, u: number, v: number) => [
  ((cell % 2) * size + pad + u * (size - 2 * pad)) / side,
  (Math.floor(cell / 2) * size + pad + v * (size - 2 * pad)) / side,
]

// A common atlas for the colour and shadow passes. Keep large areas of
// similar value within a spray so the light and dark shapes survive minification.
export function forestAtlas() {
  const data = new Uint8ClampedArray(side * side * 4)
  const random = randomSource(74053)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = 4 * (y * side + x)
      const u = ((x - pad) * Math.PI * 2) / (size - 2 * pad)
      const twist = u + 0.055 * Math.sin(u * 3 + y * 0.036) + 0.11 * Math.sin(u * 2 + y * 0.019)
      const groove = twist * 9 + 0.23 * Math.sin(twist * 7 + y * 0.09)
      const fissure = Math.max(0, Math.cos(groove)) ** 5
      const ridge = Math.max(0, Math.cos(groove + 0.74)) ** 10
      const pigment =
        172 + 22 * Math.cos(twist * 5) - 51 * fissure + 36 * ridge + 9 * Math.sin(groove * 3.3)
      data[i] = pigment * 1.04
      data[i + 1] = pigment
      data[i + 2] = pigment * (0.93 + 0.27 * fissure)
      data[i + 3] = 255
    }
  for (let cell = 1; cell <= 3; cell++) {
    const offset = (cell % 2) * size + Math.floor(cell / 2) * size * side
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const i = (offset + y * side + x) * 4
        data[i] = 180
        data[i + 1] = 192
        data[i + 2] = 186
      }
    // Each brushstroke bends away from a stem. Its folded centre, darker
    // start and broken highlight give the same mark a warm and a cool plane.
    function mark(
      x: number,
      y: number,
      dx: number,
      dy: number,
      width: number,
      tone: number,
      curve: number,
    ) {
      const len = Math.hypot(dx, dy),
        nx = dx / len,
        ny = dy / len
      const reach = width * (1 + Math.abs(curve))
      const x0 = Math.max(pad, Math.floor(x + Math.min(dx, 0) - reach))
      const y0 = Math.max(pad, Math.floor(y + Math.min(dy, 0) - reach))
      const x1 = Math.min(size - pad, Math.ceil(x + Math.max(dx, 0) + reach))
      const y1 = Math.min(size - pad, Math.ceil(y + Math.max(dy, 0) + reach))
      for (let py = y0; py < y1; py++)
        for (let px = x0; px < x1; px++) {
          const t = ((px - x) * nx + (py - y) * ny) / len
          if (t < 0 || t > 1) continue
          const mid = 4 * t * (1 - t)
          const f = ((py - y) * nx - (px - x) * ny) / width - mid * curve
          const flank = mid * (1.21 - t * 0.53)
          if (Math.abs(f) > flank) continue
          const i = (offset + py * side + px) * 4
          const glint = width > 9 && Math.abs(f - 0.35 * mid) < 0.074 && t > 0.19 && t < 0.84
          const v = tone * (0.81 + 0.23 * t) * (f < 0 ? 0.87 : 1.02) + (glint ? 22 : 0)
          data[i] = v * (0.82 + 0.24 * t)
          data[i + 1] = v
          data[i + 2] = v * (1.04 - 0.15 * t)
          data[i + 3] = 255
        }
    }
    if (cell === 3) {
      // Broad, ragged vanes with pale outer cuts and dark V-shaped seams.
      mark(128, -4, 0, 234, 12, 91, 0)
      for (let j = 0; j < 7; j++) {
        const t = j / 7
        for (const sign of [-1, 1]) {
          const base = 1 + t * 180 + random() * 16
          const length = (0.88 + random() * 0.2) * (109 - 57 * t)
          const sweep = 46 + random() * 18
          const tone = 194 + random() * 46 + 15 * t
          mark(128, base, sign * length, sweep, 29 - 7 * t, tone * 0.78, -sign * 0.36)
          for (let n = 0; n < 5; n++) {
            const f = n / 5
            const x = 128 + sign * length * 0.68 * f,
              y = base + sweep * 0.74 * f
            const dx = sign * length * (0.38 + random() * 0.12)
            const dy = sweep * (0.76 - 0.54 * f) + random() * 13
            mark(x, y, dx, dy, 12 + random() * 7, tone * (0.9 + 0.23 * f), sign * 0.36)
          }
          mark(128, base + 7, sign * length * 0.84, sweep + 7, 12, tone, sign * 0.36)
        }
      }
      mark(128, 159, 5, 89, 19, 256, 0.29)
      for (const sign of [-1, 1]) mark(128, 182, sign * 28, 56, 15, 237, sign * 0.31)
    } else {
      // Interlocking clusters, with one dominant lobe. Compose from the
      // underside out, reserving clear negative spaces along the perimeter.
      const split = cell === 2
      for (let i = 0; i < 4; i++) {
        const a = (i - 1.5) * 0.44
        mark(127, 0, Math.sin(a) * 126, Math.cos(a) * 168, 35, 132, 0.21)
      }
      const fans = split
        ? [
            [54, 93, -1.04],
            [89, 138, -0.32],
            [173, 96, 0.94],
            [154, 171, 0.18],
          ]
        : [
            [182, 72, 0.78],
            [75, 87, -0.8],
            [183, 149, 0.78],
            [72, 152, -0.69],
            [125, 182, -0.04],
          ]
      for (const [cx, cy, tilt] of fans) {
        mark(128, 2, cx - 128, cy - 2, 8, 117, 0.2)
        const tone = 181 + random() * 24 + cy * 0.29
        for (const j of [-3, 3, -2, 2, -1, 1, 0]) {
          const a = tilt + j * 0.345 + (random() - 0.5) * 0.31
          const r = 54 + random() * 24 - Math.abs(j) * 2.7
          const x = cx - 18 * Math.sin(tilt) + Math.sin(a) * 5
          const y = cy - 21 * Math.cos(tilt) + Math.cos(a) * 8
          mark(
            x,
            y,
            Math.sin(a) * r,
            Math.cos(a) * r,
            r * (split ? 0.237 : 0.277),
            tone - Math.abs(j) * 14,
            (j > 0 ? 1 : -1) * 0.36,
          )
        }
      }
      for (const s of [-1, 1]) {
        mark(split ? 136 : 110, 76, s * 65, 89, 19, 194, s * 0.4)
        mark(split ? 158 : 114, 88, s * 32, 68, 16, 229, s * 0.45)
      }
    }
  }
  const tex = new T.DataTexture(new Uint8Array(data.buffer), side, side)
  tex.name = 'Forest • brush atlas'
  tex.generateMipmaps = true
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.magFilter = T.LinearFilter
  tex.colorSpace = T.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}
