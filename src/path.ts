import { type Point, type Spec, clamp } from './data'

export const cell = (p: Point, width = 512) => Math.floor(p.x * 4) + Math.floor(p.y * 4) * width
export const center = (i: number, width = 512) => ({
  x: ((i % width) + 0.5) / 4,
  y: (Math.floor(i / width) + 0.5) / 4,
})
export const snap = (p: Point, s: Spec) => {
  const offset = (s.size % 4) / 8
  const round = (v: number) => Math.round((v - offset) * 2) / 2 + offset
  return { x: round(p.x), y: round(p.y) }
}

export class Grid {
  walk: Uint16Array
  build: Uint16Array
  readonly height: number
  private cost: Float32Array
  private prev: Int32Array
  private seen: Int32Array
  private stamp = 0

  constructor(
    source: Uint8Array,
    readonly width = Math.sqrt(source.length),
  ) {
    const length = source.length
    this.height = length / width
    if (!Number.isInteger(width) || !Number.isInteger(this.height)) throw Error('无效的寻路网格')
    this.walk = new Uint16Array(length)
    this.build = new Uint16Array(length)
    this.cost = new Float32Array(length)
    this.prev = new Int32Array(length)
    this.seen = new Int32Array(length)
    source.forEach((flags, i) => {
      this.walk[i] = flags & 2
      this.build[i] = flags & 8
    })
  }

  footprint(pos: Point & { angle?: number }, s: Spec, delta = 0) {
    const cols = s.size,
      rows = s.maskRows ?? cols
    // Doodad masks are stored facing south. Rotate rectangular footprints with their model.
    const turn = pos.angle === undefined ? 0 : (Math.round((pos.angle * 2) / Math.PI) + 5) % 4
    const width = turn % 2 ? rows : cols,
      height = turn % 2 ? cols : rows
    const x = Math.round(pos.x * 4 - width / 2),
      y = Math.round(pos.y * 4 - height / 2)
    if (x < 0 || y < 0 || x + width > this.width || y + height > this.height) return false
    for (let j = 0; j < s.mask.length; j++) {
      const a = j % cols,
        b = Math.floor(j / cols)
      const dx = turn === 1 ? rows - 1 - b : turn === 2 ? cols - 1 - a : turn === 3 ? b : a
      const dy = turn === 1 ? a : turn === 2 ? rows - 1 - b : turn === 3 ? cols - 1 - a : b
      const i = x + dx + (y + dy) * this.width
      if (delta) {
        if (s.mask[j] & 2) this.walk[i] += delta
        if (s.mask[j] & 8) this.build[i] += delta
      } else if (s.mask[j] && (this.build[i] || this.walk[i])) return false
    }
    return true
  }

  nearest(p: Point, radius = 8, exclude?: Set<number>) {
    const x = clamp(Math.floor(p.x * 4), 0, this.width - 1),
      y = clamp(Math.floor(p.y * 4), 0, this.height - 1)
    for (let r = 0; r <= radius; r++)
      for (let j = -r; j <= r; j++)
        for (let k = -r; k <= r; k++) {
          if (
            Math.max(Math.abs(j), Math.abs(k)) !== r ||
            x + k < 0 ||
            y + j < 0 ||
            x + k >= this.width ||
            y + j >= this.height
          )
            continue
          const i = x + k + (y + j) * this.width
          if (!this.walk[i] && !exclude?.has(i)) return center(i, this.width)
        }
  }

  // A* to any walkable cell within contact distance. Diagonals cannot cut corners.
  route(from: Point, to: Point, reach = 0): Point[] | null {
    const N = this.width,
      length = this.walk.length
    const start = cell(from, N),
      tx = Math.floor(to.x * 4),
      ty = Math.floor(to.y * 4)
    const { prev, cost, seen, walk } = this,
      stamp = ++this.stamp
    const queue: number[] = [],
      score: number[] = []
    function push(i: number, s: number) {
      let k = queue.length
      while (k > 0) {
        const parent = (k - 1) >> 1
        if (score[parent] <= s) break
        queue[k] = queue[parent]
        score[k] = score[parent]
        k = parent
      }
      queue[k] = i
      score[k] = s
    }
    function pop() {
      const first = queue[0],
        last = queue.pop()!,
        s = score.pop()!
      if (queue.length) {
        let k = 0
        while (2 * k + 1 < queue.length) {
          let c = k * 2 + 1
          if (score[c + 1] < score[c]) c++
          if (score[c] >= s) break
          queue[k] = queue[c]
          score[k] = score[c]
          k = c
        }
        queue[k] = last
        score[k] = s
      }
      return first
    }
    push(start, 0)
    cost[start] = 0
    seen[start] = stamp
    while (queue.length) {
      const i = pop(),
        x = i % N,
        y = Math.floor(i / N)
      if (seen[i] === -stamp) continue
      seen[i] = -stamp
      if (
        reach
          ? Math.max(Math.abs(x + 0.5 - to.x * 4), Math.abs(y + 0.5 - to.y * 4)) <= reach
          : x === tx && y === ty
      ) {
        const result: Point[] = []
        for (let j = i; j !== start; j = prev[j]) result.push(center(j, N))
        return result.reverse()
      }
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const j = i + dx + dy * N
          if (x + dx < 0 || x + dx >= N || j < 0 || j >= length || walk[j] || seen[j] === -stamp)
            continue
          if (dx && dy && (walk[i + dx] || walk[i + dy * N])) continue
          const next = cost[i] + (dx && dy ? 14 : 10)
          if (seen[j] === stamp && cost[j] <= next) continue
          seen[j] = stamp
          cost[j] = next
          prev[j] = i
          const a = Math.abs(x + dx - tx),
            b = Math.abs(y + dy - ty)
          push(j, next + 10 * Math.max(a, b) + 4 * Math.min(a, b))
        }
    }
    return null
  }
}
