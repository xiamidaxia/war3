import { type World, type Point, type Spec, names, dist } from './data'
import { Grid, cell, snap } from './path'

export type Task = 'idle' | 'move' | 'build' | 'harvest' | 'return'
export type Cargo = 'wood' | 'gold'
export type Site = Point & { id: string; amount: number; spec: Spec }
export type Building = Point & {
  id: string
  spec: Spec
  progress: number
  queue: string[]
  elapsed: number
  rally?: Point
}
export type Unit = Point & {
  id: string
  angle: number
  spec: Spec
  task: Task
  path: Point[]
  time: number
  destination?: Point
  job?: Building
  source?: Site
  cargo?: Cargo
  load: number
}
export const isHall = (id: string) => ['htow', 'hkee', 'hcas'].includes(id)
const tier = (id: string) => ['htow', 'hkee', 'hcas'].indexOf(id)
export const taskName = {
  idle: '空闲',
  move: '移动中',
  build: '建造中',
  harvest: '采集中',
  return: '运送中',
}
export const foodCost = (id: string) => (id === 'hfoo' ? 2 : id === 'hpea' ? 1 : 0)

export class Game {
  grid: Grid
  gold = 1200
  wood = 600
  time = 0
  rate = 1
  units: Unit[] = []
  buildings: Building[] = []
  sources: Site[] = []
  home: Building
  notice = (message: string, _p?: Point) => {}
  depleted = (_s: Site) => {}

  constructor(
    public w: World,
    start = 0,
  ) {
    this.grid = new Grid(w.grid, w.cols * 4)
    for (const o of [...w.objects, ...w.units]) {
      const spec = w.specs[o.id]
      this.grid.footprint(o, spec, 1)
      if (spec.treeTexture || o.id === 'ngol')
        this.sources.push({ ...o, amount: 'gold' in o ? o.gold : spec.hp, spec })
    }
    this.home = this.add('htow', w.starts[start], 1)
    for (const dx of [-1.6, -0.8, 0, 0.8, 1.6]) {
      this.spawn('hpea', { x: this.home.x + dx, y: this.home.y - 2.25 + dx * dx * 0.14 })
    }
  }
  get cap() {
    return Math.min(
      100,
      this.buildings.reduce((v, b) => v + (b.progress === 1 ? b.spec.food : 0), 0),
    )
  }
  get used() {
    return (
      this.units.reduce((n, u) => n + foodCost(u.id), 0) +
      this.buildings.reduce((n, b) => n + b.queue.reduce((m, id) => m + foodCost(id), 0), 0)
    )
  }
  private add(id: string, p: Point, progress: number) {
    const b: Building = { x: p.x, y: p.y, id, spec: this.w.specs[id], progress, queue: [], elapsed: 0 }
    this.grid.footprint(b, b.spec, 1)
    this.buildings.push(b)
    return b
  }
  private spawn(id: string, p: Point) {
    const u: Unit = {
      ...p,
      id,
      angle: -Math.PI / 2,
      spec: this.w.specs[id],
      task: 'idle',
      path: [],
      load: 0,
      time: 0,
    }
    this.units.push(u)
    return u
  }
  price(id: string, b?: Building) {
    const base = this.w.specs[id],
      old = b && isHall(id) ? b.spec : undefined
    return { gold: base.gold - (old?.gold || 0), wood: base.wood - (old?.wood || 0) }
  }
  problem(id: string, b?: Building) {
    const needs = this.w.specs[id].needs.filter(
      (n) =>
        !this.buildings.some(
          (o) => o.progress === 1 && (o.id === n || (isHall(n) && tier(o.id) >= tier(n))),
        ),
    )
    if (needs.length) return '需要' + needs.map((i) => names[i] || i).join('、')
    const price = this.price(id, b)
    if (this.gold < price.gold) return '黄金不足'
    if (this.wood < price.wood) return '木材不足'
    if (foodCost(id) && this.used + foodCost(id) > this.cap) return '人口不足，请建造农场'
    return ''
  }
  check(id: string, p: Point) {
    const spec = this.w.specs[id]
    if (!this.grid.footprint(p, spec)) return '此处无法建造'
    if (
      this.units.some((u) => Math.max(Math.abs(u.x - p.x), Math.abs(u.y - p.y)) < spec.size / 8 + 0.06)
    )
      return '有单位阻挡'
    if (
      this.sources.some((s) => s.id === 'ngol' && dist(s, p) < (id === 'htow' ? 5.8 : spec.size / 8 + 2))
    )
      return '距离金矿太近'
    return this.problem(id)
  }
  build(id: string, where: Point, workers: Unit[]) {
    if (!this.w.buildList.includes(id)) return
    const p = snap(where, this.w.specs[id]),
      reason = this.check(id, p)
    if (reason) {
      this.notice(reason)
      return
    }
    const b = this.add(id, p, 0)
    if (!this.assign(b, workers)) {
      this.remove(b)
      this.notice('农民无法到达工地')
      return
    }
    this.gold -= b.spec.gold
    this.wood -= b.spec.wood
    return b
  }
  assign(b: Building, workers: Unit[]) {
    let count = 0
    for (const u of workers) {
      if (u.id !== 'hpea' || b.progress >= 1) continue
      const route = this.grid.route(u, b, b.spec.size / 2 + 1)
      if (!route) continue
      this.stop(u)
      u.task = 'build'
      u.job = b
      u.path = route
      count++
    }
    return count
  }
  private remove(b: Building) {
    this.grid.footprint(b, b.spec, -1)
    this.buildings.splice(this.buildings.indexOf(b), 1)
    for (const u of this.units) if (u.job === b) this.stop(u)
  }
  cancel(b: Building, index = 0) {
    if (!this.buildings.includes(b)) return
    if (b.progress < 1) {
      this.remove(b)
      const g = Math.floor(b.spec.gold * 0.75),
        l = Math.floor(b.spec.wood * 0.75)
      this.gold += g
      this.wood += l
      this.notice('已取消，返还 ' + g + ' 黄金、' + l + ' 木材')
    } else if (b.queue[index]) {
      const cost = this.price(b.queue.splice(index, 1)[0], b)
      this.gold += cost.gold
      this.wood += cost.wood
      if (index === 0) b.elapsed = 0
    }
  }
  enqueue(b: Building, id: string) {
    if (b.progress < 1 || !this.buildings.includes(b)) return
    if (!(
      (id === 'hpea' && isHall(b.id)) ||
      (id === 'hfoo' && b.id === 'hbar') ||
      (isHall(id) && isHall(b.id) && tier(id) === tier(b.id) + 1)
    ))
      return
    const reason = this.problem(id, b)
    if (reason) {
      this.notice(reason)
      return
    }
    if (b.queue.length >= 5 || b.queue.some(isHall) || (isHall(id) && b.queue.length)) {
      this.notice('生产队列忙碌')
      return
    }
    const price = this.price(id, b)
    this.gold -= price.gold
    this.wood -= price.wood
    b.queue.push(id)
  }
  stop(u: Unit) {
    u.task = 'idle'
    u.time = 0
    u.path = []
    u.source = undefined
    u.job = undefined
    u.destination = undefined
  }
  move(group: Unit[], p: Point) {
    const taken = new Set<number>()
    for (const u of group) {
      const target = this.grid.nearest(p, 10, taken)
      const route = target && this.grid.route(u, target)
      if (!target || !route) {
        this.notice('无法到达目标')
        continue
      }
      this.stop(u)
      u.path = route
      u.task = 'move'
      u.destination = target
      const i = cell(target, this.grid.width)
      for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) taken.add(i + j * this.grid.width + k)
    }
  }
  harvest(u: Unit, s: Site) {
    if (u.id !== 'hpea') return
    if (u.load) {
      u.source = s
      this.deliver(u)
      return
    }
    const route = this.grid.route(u, s, s.id === 'ngol' ? 5.5 : 3)
    if (!route) {
      this.notice('没有可通行的采集路线')
      this.stop(u)
      return
    }
    this.stop(u)
    u.task = 'harvest'
    u.source = s
    u.path = route
  }
  deliver(u: Unit) {
    if (!u.load) return
    const sinks = this.buildings.filter(
      (b) => b.progress === 1 && (isHall(b.id) || (b.id === 'hlum' && u.cargo === 'wood')),
    )
    for (const b of sinks.sort((a, b) => dist(a, u) - dist(b, u))) {
      const route = this.grid.route(u, b, b.spec.size / 2 + 0.5)
      if (route) {
        u.task = 'return'
        u.job = b
        u.path = route
        u.time = 0
        return
      }
    }
    this.stop(u)
    this.notice('没有可到达的交付点')
  }
  private gatherMore(u: Unit, s: Site) {
    if (s.amount > 0) {
      this.harvest(u, s)
      return
    }
    this.stop(u)
    if (s.spec.treeTexture) {
      const nearby = this.sources
        .filter((a) => a.spec.treeTexture && a.amount && dist(a, s) < 5)
        .sort((a, b) => dist(u, a) - dist(u, b))
      for (const tree of nearby) {
        if (this.grid.route(u, tree, 3)) {
          this.harvest(u, tree)
          return
        }
      }
    }
  }
  private advance(u: Unit, dt: number) {
    if (u.task === 'idle') return
    if (u.path.length) {
      const p = u.path[0]
      if (this.grid.walk[cell(p, this.grid.width)]) {
        if (u.task === 'build' && u.job) {
          const b = u.job
          this.stop(u)
          this.assign(b, [u])
        } else if (u.task === 'harvest' && u.source) this.harvest(u, u.source)
        else if (u.task === 'return') this.deliver(u)
        else if (u.destination) this.move([u], u.destination)
        return
      }
      const step = (u.spec.speed / 128) * dt
      u.angle = Math.atan2(p.y - u.y, p.x - u.x)
      if (dist(p, u) <= step) {
        u.x = p.x
        u.y = p.y
        u.path.shift()
      } else {
        u.x += Math.cos(u.angle) * step
        u.y += Math.sin(u.angle) * step
      }
      return
    }
    const target = u.job || u.source
    if (target) u.angle = Math.atan2(target.y - u.y, target.x - u.x)
    u.time += dt
    if (u.task === 'build' && u.job) {
      const b = u.job
      b.progress = Math.min(1, b.progress + (dt * this.rate) / b.spec.seconds)
      if (b.progress === 1) {
        for (const worker of this.units)
          if (worker.job === b && worker.task === 'build') this.stop(worker)
        this.notice(names[b.id] + '建造完成', b)
      }
    } else if (u.task === 'harvest' && u.source) {
      const s = u.source
      if (!s.amount) {
        this.gatherMore(u, s)
        return
      }
      if (u.time < (s.id === 'ngol' ? 1.5 : 4)) return
      u.cargo = s.id === 'ngol' ? 'gold' : 'wood'
      u.load = Math.min(10, s.amount)
      s.amount -= u.load
      if (!s.amount) {
        this.grid.footprint(s, s.spec, -1)
        this.depleted(s)
      }
      this.deliver(u)
    } else if (u.task === 'return' && u.cargo) {
      this[u.cargo] += u.load
      this.notice('+' + u.load + (u.cargo === 'gold' ? ' 金' : ' 木'), u)
      u.cargo = undefined
      u.load = 0
      if (u.source) this.gatherMore(u, u.source)
      else this.stop(u)
    } else this.stop(u)
  }
  tick(dt: number) {
    this.time += dt
    for (const u of this.units) this.advance(u, dt)
    for (const b of this.buildings) {
      const id = b.queue[0]
      if (!id) continue
      const spec = this.w.specs[id]
      b.elapsed += dt * this.rate
      if (b.elapsed < spec.seconds) continue
      if (isHall(id)) {
        b.id = id
        b.spec = spec
      } else {
        const p = this.grid.nearest(
          { x: b.x, y: b.y - b.spec.size / 8 - 0.25 },
          8,
          new Set(this.units.map((u) => cell(u, this.grid.width))),
        )
        if (!p) continue
        const u = this.spawn(id, p)
        if (b.rally) this.move([u], b.rally)
      }
      b.queue.shift()
      b.elapsed = 0
      this.notice(names[id] + (isHall(id) ? '升级完成' : '训练完成'), b)
    }
  }
}
