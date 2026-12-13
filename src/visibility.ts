import { clamp, dist, elevation, type Point, type World } from './data'

export type Sight = 'explored' | 'exploring' | 'clear'
export const SIDE = 256
const N = SIDE * SIDE
const index = (x: number, y: number) =>
  clamp(Math.floor(y * 2), 0, SIDE - 1) * SIDE + clamp(Math.floor(x * 2), 0, SIDE - 1)

// Separate exploration memory from instantaneous line of sight. One sample per 64 game units.
export class Visibility {
  explored = new Uint8Array(N)
  visible = new Uint8Array(N)
  mask = new Uint8Array(N)
  private ground = new Float32Array(N)
  private top = new Float32Array(N)
  private key = ''
  constructor(w: World) {
    for (let i = 0; i < N; i++)
      this.top[i] = this.ground[i] = Math.max(
        w.waterLevel,
        elevation(w, ((i % SIDE) + 0.5) / 2, ((i >> 8) + 0.5) / 2),
      )
    for (const o of w.objects) {
      const height = w.specs[o.id].occluder
      if (!height) continue
      for (const x of [-0.25, 0.25])
        for (const y of [-0.25, 0.25]) {
          const i = index(o.x + x, o.y + y)
          this.top[i] = Math.max(this.top[i], o.z + height * o.scale)
        }
    }
  }
  sees(p: Point) {
    return !!this.visible[index(p.x, p.y)]
  }
  reset() {
    this.explored.fill(0)
    this.key = ''
  }
  update(mode: Sight, points: Point[], radius: number) {
    const key = mode + radius + ':' + points.map((p) => index(p.x, p.y)).join(',')
    if (this.key === key) return false
    this.key = key
    if (mode === 'clear') {
      this.visible.fill(1)
      this.mask.fill(255)
      return true
    }
    this.visible.fill(0)
    for (const p of points) {
      const base = index(p.x, p.y),
        sx = base % SIDE,
        sy = base >> 8,
        eye = this.ground[base] + 1.1
      const r = Math.ceil(radius * 2)
      for (let y = Math.max(0, sy - r); y <= Math.min(255, sy + r); y++)
        for (let x = Math.max(0, sx - r); x <= Math.min(255, sx + r); x++) {
          const i = y * SIDE + x,
            dx = x - sx,
            dy = y - sy,
            n = Math.max(Math.abs(dx), Math.abs(dy))
          if (this.visible[i] || dist({ x: sx, y: sy }, { x, y }) > r) continue
          let seen = true
          for (let k = 2; k < n; k++) {
            const at = Math.round(sy + (dy * k) / n) * SIDE + Math.round(sx + (dx * k) / n)
            if (this.top[at] > eye + ((this.ground[i] + 0.18 - eye) * k) / n) {
              seen = false
              break
            }
          }
          if (seen) this.visible[i] = this.explored[i] = 1
        }
    }
    for (let i = 0; i < N; i++)
      this.mask[i] = this.visible[i] ? 255 : mode === 'explored' || this.explored[i] ? 128 : 0
    return true
  }
}

// Two separable box passes soften cell boundaries while retaining the discrete simulation state.
export function blur(data: Uint8Array, n: number, radius: number) {
  const out = data.slice(),
    tmp = new Uint8Array(data.length)
  for (let pass = 0; pass < 2; pass++)
    for (let i = 0; i < data.length; i += n) {
      let sum = 0
      for (let x = -radius; x <= radius; x++) sum += out[i + clamp(x, 0, n - 1)]
      for (let x = 0; x < n; x++) {
        tmp[x * n + i / n] = Math.round(sum / (2 * radius + 1))
        sum += out[i + Math.min(x + radius + 1, n - 1)] - out[i + Math.max(0, x - radius)]
      }
      if (i + n === data.length) out.set(tmp)
    }
  return out
}
