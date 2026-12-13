import { clamp, dist, elevation, type Point, type World } from './data'

export type Sight = 'explored' | 'exploring' | 'clear'

// Separate exploration memory from instantaneous line of sight. One sample per 64 game units.
export class Visibility {
  readonly width: number
  readonly height: number
  explored: Uint8Array
  visible: Uint8Array
  mask: Uint8Array
  private ground: Float32Array
  private top: Float32Array
  private key = ''
  private index(x: number, y: number) {
    return (
      clamp(Math.floor(y * 2), 0, this.height - 1) * this.width +
      clamp(Math.floor(x * 2), 0, this.width - 1)
    )
  }
  constructor(w: World) {
    const width = (this.width = w.cols * 2)
    this.height = w.rows * 2
    const length = width * this.height
    this.explored = new Uint8Array(length)
    this.visible = new Uint8Array(length)
    this.mask = new Uint8Array(length)
    this.ground = new Float32Array(length)
    this.top = new Float32Array(length)
    for (let i = 0; i < length; i++)
      this.top[i] = this.ground[i] = elevation(
        w,
        ((i % width) + 0.5) / 2,
        (Math.floor(i / width) + 0.5) / 2,
        true,
      )
    for (const o of w.objects) {
      const height = w.specs[o.id].occluder
      if (!height) continue
      for (const x of [-0.25, 0.25])
        for (const y of [-0.25, 0.25]) {
          const i = this.index(o.x + x, o.y + y)
          this.top[i] = Math.max(this.top[i], o.z + height * o.scale)
        }
    }
  }
  sees(p: Point) {
    return !!this.visible[this.index(p.x, p.y)]
  }
  reset() {
    this.explored.fill(0)
    this.key = ''
  }
  update(mode: Sight, points: Point[], radius: number) {
    const key = mode + radius + ':' + points.map((p) => this.index(p.x, p.y)).join(',')
    if (this.key === key) return false
    this.key = key
    if (mode === 'clear') {
      this.visible.fill(1)
      this.mask.fill(255)
      return true
    }
    this.visible.fill(0)
    for (const p of points) {
      const base = this.index(p.x, p.y),
        sx = base % this.width,
        sy = Math.floor(base / this.width),
        eye = this.ground[base] + 1.1
      const r = Math.ceil(radius * 2)
      for (let y = Math.max(0, sy - r); y <= Math.min(this.height - 1, sy + r); y++)
        for (let x = Math.max(0, sx - r); x <= Math.min(this.width - 1, sx + r); x++) {
          const i = y * this.width + x,
            dx = x - sx,
            dy = y - sy,
            n = Math.max(Math.abs(dx), Math.abs(dy))
          if (this.visible[i] || dist({ x: sx, y: sy }, { x, y }) > r) continue
          let seen = true
          for (let k = 2; k < n; k++) {
            const at = Math.round(sy + (dy * k) / n) * this.width + Math.round(sx + (dx * k) / n)
            if (this.top[at] > eye + ((this.ground[i] + 0.18 - eye) * k) / n) {
              seen = false
              break
            }
          }
          if (seen) this.visible[i] = this.explored[i] = 1
        }
    }
    for (let i = 0; i < this.mask.length; i++)
      this.mask[i] = this.visible[i] ? 255 : mode === 'explored' || this.explored[i] ? 128 : 0
    return true
  }
}

// Two separable box passes soften cell boundaries while retaining the discrete simulation state.
export function blur(data: Uint8Array, width: number, radius: number) {
  const tmp = new Uint8Array(data.length)
  const out = new Uint8Array(data.length)
  function pass(input: Uint8Array, output: Uint8Array, cols: number) {
    const rows = input.length / cols
    for (let y = 0; y < rows; y++) {
      const offset = y * cols
      let sum = 0
      for (let x = -radius; x <= radius; x++) sum += input[offset + clamp(x, 0, cols - 1)]
      for (let x = 0; x < cols; x++) {
        output[x * rows + y] = Math.round(sum / (2 * radius + 1))
        sum +=
          input[offset + Math.min(x + radius + 1, cols - 1)] -
          input[offset + Math.max(0, x - radius)]
      }
    }
  }
  pass(data, tmp, width)
  pass(tmp, out, data.length / width)
  return out
}
