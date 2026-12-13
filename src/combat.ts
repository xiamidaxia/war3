import { type Point, type Fighter, type World, type Key, dist, clamp } from './data'
import { Navigation, pos, type Walker } from './squad'

export type Spawn = Point & { id: string; team: number; angle: number }
export type Order = 'idle' | 'move' | 'attackMove' | 'focus' | 'hold' | 'cast' | 'return'
export type Unit = Walker & {
  id: string
  team: number
  hero: boolean
  stats: Fighter
  origin: Point
  angle: number
  hp: number
  max: number
  mana: number
  pool: number
  skills: Record<Key, number>
  order: Order
  target?: Unit
  path: Point[]
  goal?: Point
  pace: number
  depart: number
  repath: number
  stuck: number
  checkpoint: Point
  checkAt: number
  next: number
  stun: number
  guardAt: number
  ability?: Key
  pending?: { victim: Unit; key?: Key; at: number }
  pose: string
  since: number
  chasing: boolean
}
export type Effect = {
  kind: 'hit' | 'heal' | 'q' | 'w' | 'e' | 'missile'
  from: Point
  to: Unit
  start: number
  duration: number
  value: number
}
export const step = 1 / 30
export const west: Spawn[] = []
for (const team of [1, 0]) {
  for (let i = -1; i <= 1; i++) {
    west.push({
      team,
      id: team ? 'ogru' : 'hfoo',
      x: team ? 33.8 : 40.5,
      y: 72.3 + i * 1.22,
      angle: team ? 0 : Math.PI,
    })
    west.push({
      team,
      id: i ? 'ohun' : team ? 'oshm' : 'ogru',
      x: team ? 32.35 : 42,
      y: 72.3 + i * 1.22,
      angle: team ? 0 : Math.PI,
    })
  }
}

export class Combat {
  inSight = (_unit: Unit) => true
  nav: Navigation
  units: Unit[] = []
  events: Effect[] = []
  clock = 0
  winner?: number
  private seed = 42
  private contested = false
  constructor(
    public world: World,
    roster = west,
  ) {
    this.nav = new Navigation(world)
    for (const entry of roster) {
      const { id, team } = entry,
        s = world.fighters[id],
        spec = world.specs[id]
      const hero = team === 1 && id === 'oshm' && !this.units.some((u) => u.hero)
      const p = this.nav.nearest(entry, this.units, s.radius, 20)
      if (!p) throw Error('单位附近没有可通行的地面')
      const max = hero ? 620 : spec.hp,
        pool = hero ? 400 : s.mana,
        speed = spec.speed / 128
      this.units.push({
        ...entry,
        ...p,
        hero,
        max,
        hp: max,
        mana: pool,
        pool,
        speed,
        pace: speed,
        stats: s,
        rank: s.rank,
        radius: s.radius,
        skills: { q: 0, w: 0, e: 0 },
        origin: p,
        order: 'idle',
        path: [],
        next: 0,
        stun: 0,
        guardAt: 0,
        depart: 0,
        repath: 0,
        stuck: 0,
        checkpoint: p,
        checkAt: 0,
        pose: 'Stand',
        since: 0,
        chasing: false,
      })
    }
    this.contested = new Set(this.units.map((u) => u.team)).size > 1
  }
  alive(team?: number) {
    return this.units.filter((u) => u.hp > 0 && (team === undefined || u.team === team))
  }
  get hero() {
    return this.alive(1).find((u) => u.hero)
  }
  private pose(u: Unit, action: string) {
    if (u.pose !== action) {
      u.pose = action
      u.since = this.clock
    }
  }
  private reset(u: Unit, order: Order) {
    u.order = order
    u.path = []
    u.goal = undefined
    u.target = undefined
    u.ability = undefined
    u.pending = undefined
    u.depart = 0
    u.pace = u.speed
    u.repath = 0
    u.stuck = 0
    u.chasing = false
    u.checkpoint = pos(u)
    u.checkAt = this.clock + 0.4
    this.pose(u, 'Stand')
  }
  stop(list: Unit[], hold = false) {
    for (const u of list) if (u.hp > 0) this.reset(u, hold ? 'hold' : 'idle')
  }
  move(list: Unit[], point: Point, attack = false) {
    const plan = this.nav.plan(
      list.filter((u) => u.hp > 0),
      point,
    )
    if (!plan) return false
    const queue = Array.from(plan.paths.keys()).sort(
      (a, b) => dist(a, plan.spine[0]) - dist(b, plan.spine[0]),
    )
    for (const [u, path] of plan.paths) {
      this.reset(u, attack ? 'attackMove' : 'move')
      if (plan.narrow) u.depart = this.clock + (queue.indexOf(u) * 1.25) / plan.speed
      u.goal = path.at(-1)
      u.path = path
      u.pace = plan.speed
    }
    return true
  }
  focus(list: Unit[], target: Unit) {
    if (!target.hp) return false
    const members = list.filter((u) => u.hp > 0 && u.team !== target.team && this.reachable(u, target))
    if (!members.length) return false
    const plan = this.nav.plan(members, target)
    for (const u of members) {
      this.reset(u, 'focus')
      u.target = target
      u.path = plan?.paths.get(u) ?? []
      u.chasing = !!u.path.length
      u.repath = this.clock + 0.55
    }
    return true
  }
  private reachable(u: Unit, t: Unit) {
    return this.nav.connected(u, t) || (!!u.stats.missile && dist(u, t) <= u.stats.range + t.radius)
  }
  available(u: Unit, key: Key) {
    if (!u.hero || !u.hp) return '需要选中英雄'
    if (u.stun > this.clock) return '眩晕中'
    if (u.skills[key] > this.clock) return '技能冷却中'
    if (u.mana < this.world.spells[key].cost) return '魔法不足'
    return ''
  }
  cast(u: Unit, key: Key, target?: Unit) {
    const reason = this.available(u, key)
    if (reason) return reason
    if (key === 'e') target = u
    if (!target?.hp || (u.team === target.team) !== (key !== 'q'))
      return key === 'q' ? '请选择敌方单位' : '请选择友方单位'
    if (dist(u, target) > this.world.spells[key].range + target.radius && !this.nav.connected(u, target))
      return '目标不在射程内，且没有可达路径'
    this.reset(u, 'cast')
    u.ability = key
    u.target = target
    return ''
  }
  private effect(kind: Effect['kind'], from: Point, to: Unit, duration: number, value = 0) {
    this.events.push({ kind, from: pos(from), to, start: this.clock, duration, value })
  }
  private hit(u: Unit, value: number) {
    if (u.hp <= 0) return
    if (value > 0) u.guardAt = 0
    if (value < 0) value = Math.max(value, u.hp - u.max)
    u.hp = Math.max(0, u.hp - value)
    if (value) this.effect(value < 0 ? 'heal' : 'hit', u, u, 0.84, Math.abs(value))
    if (!u.hp) {
      this.reset(u, 'idle')
      this.pose(u, 'Death')
    }
  }
  private release(caster: Unit, key: Key, first: Unit) {
    const s = this.world.spells[key]
    caster.mana -= s.cost
    caster.skills[key] = this.clock + s.cooldown
    if (key === 'e') {
      this.effect('e', caster, caster, 0.55, s.area)
      for (const u of this.alive())
        if (u.team !== caster.team && dist(caster, u) <= s.area) {
          this.hit(u, s.power)
          if (u.hp) {
            u.stun = this.clock + s.stun
            u.pending = undefined
            this.pose(u, 'Stand')
          }
        }
    } else {
      // Both spells share one bounce walk, but their eligible targets differ.
      const used = new Set<Unit>()
      let prev = caster,
        current: Unit | undefined = first
      for (let n = 0; current && n < s.count; n++) {
        this.effect(key, prev, current, 0.52)
        this.hit(current, Math.round(s.power * (1 - s.decay) ** n) * (key === 'q' ? 1 : -1))
        used.add(current)
        prev = current
        current = this.alive(first.team)
          .filter((u) => !used.has(u) && dist(prev, u) <= s.area && (key === 'q' || u.hp < u.max))
          .sort((a, b) => dist(prev, a) - dist(prev, b))[0]
      }
    }
    caster.order = 'idle'
    caster.target = undefined
    caster.ability = undefined
    caster.next = Math.max(caster.next, this.clock + 0.38)
  }
  private strike(u: Unit, t: Unit) {
    const a = u.stats,
      d = t.stats
    let damage = a.bonus
    for (let i = 0; i < a.dice; i++) {
      this.seed = (Math.imul(1664525, this.seed) + 1013904223) >>> 0
      damage += 1 + Math.floor((this.seed / 2 ** 32) * a.sides)
    }
    damage = Math.round((damage * a.multipliers[d.defense]) / (1 + d.armorFactor * d.armor))
    if (a.missile) this.effect('missile', u, t, Math.max(0.08, dist(u, t) / a.missile), damage)
    else this.hit(t, damage)
  }
  private face(u: Unit, t: Point) {
    if (u === t) return true
    const diff = Math.atan2(t.y - u.y, t.x - u.x) - u.angle,
      angle = Math.atan2(Math.sin(diff), Math.cos(diff))
    const cap = u.stats.turn * step * 24
    u.angle += clamp(angle, -cap, cap)
    return Math.abs(angle) < 0.48
  }
  private travel(u: Unit, nearby: Unit[]) {
    if (this.clock < u.depart) return true
    while (u.path.length && dist(u, u.path[0]) < 0.04) u.path.shift()
    if (!u.path.length) {
      this.pose(u, 'Stand')
      return false
    }
    if (this.clock >= u.checkAt) {
      u.stuck = dist(u, u.checkpoint) < 0.12 ? u.stuck + 1 : 0
      u.checkAt = this.clock + 0.4
      u.checkpoint = pos(u)
      if (u.stuck) {
        const end = u.path.at(-1)!
        if (dist(u, end) < 0.36 && !u.chasing) {
          u.path = []
          return false
        }
        const route = this.nav.detour(u, end, nearby)
        if (route) u.path = route
      }
    }
    if (!this.nav.clear(u, u.path[0])) {
      const leg = this.nav.route(u, u.path[0])
      if (leg) u.path.splice(0, 1, ...leg)
    }
    const t = u.path[0],
      r = dist(u, t)
    if (this.face(u, t) && r > 0.0001) {
      const f = Math.min(1, (step * (u.chasing ? u.speed : u.pace)) / r)
      this.nav.slide(u, (t.x - u.x) * f, (t.y - u.y) * f)
    }
    this.pose(u, 'Walk')
    return true
  }
  private act(u: Unit, list: Unit[]) {
    const now = this.clock,
      s = u.stats
    u.mana = Math.min(u.pool, u.mana + step * 3)
    if (u.stun > now) return
    if (u.pending) {
      const { victim, key, at } = u.pending
      if (at > now) return
      u.pending = undefined
      if (victim.hp > 0) {
        if (key) this.release(u, key, victim)
        else if (s.missile || dist(u, victim) < s.range + victim.radius + 0.4) this.strike(u, victim)
      }
      return
    }
    if (
      (u.pose === 'Attack' && now - u.since < s.windup + s.recovery) ||
      (u.pose === 'Spell' && now - u.since < s.cast + 0.38)
    )
      return
    if (u.order === 'move' || u.order === 'return') {
      if (!this.travel(u, list)) this.reset(u, 'idle')
      return
    }
    if (u.target && (!u.target.hp || (u.team === 1 && !this.inSight(u.target)))) {
      u.target = undefined
      if (u.order === 'focus' || u.order === 'cast') this.reset(u, 'idle')
    }
    if (u.team === 0) {
      const home = dist(u, u.origin),
        guard = this.world.guard
      if (home <= guard.start) u.guardAt = 0
      else if (!u.guardAt) u.guardAt = now + guard.timeout
      if (home > guard.max || (u.guardAt && now >= u.guardAt)) {
        this.reset(u, 'return')
        u.guardAt = 0
        u.path = this.nav.route(u, u.origin) ?? []
        return
      }
    }
    if (u.order === 'hold' || u.order === 'idle' || u.order === 'attackMove') {
      const range = u.order === 'hold' ? s.range : s.acquire
      if (u.target && dist(u, u.target) > range + u.target.radius + (u.order === 'hold' ? 0 : 1.3))
        u.target = undefined
      if (!u.target)
        u.target = list
          .filter(
            (t) =>
              t.hp &&
              t.team !== u.team &&
              dist(u, t) <= range + t.radius &&
              (!u.team || this.inSight(t)) &&
              this.reachable(u, t),
          )
          .sort((a, b) => dist(a, u) - dist(b, u))[0]
    }
    const t = u.target
    if (!t) {
      if (u.chasing) {
        u.path = u.goal ? (this.nav.route(u, u.goal) ?? []) : []
        u.chasing = false
      }
      if (u.order === 'attackMove' && this.travel(u, list)) return
      if (u.order === 'attackMove') this.reset(u, 'idle')
      this.pose(u, 'Stand')
      return
    }
    const key = u.ability,
      range = key ? this.world.spells[key].range : s.range
    const close = dist(u, t) <= range + t.radius
    if (!close || (!key && !s.missile && !this.nav.clear(u, t))) {
      if (u.order === 'hold') {
        this.pose(u, 'Stand')
        return
      }
      if (!u.chasing || now >= u.repath) {
        u.path = this.nav.route(u, t) ?? []
        u.repath = now + 0.46
        u.chasing = true
        if (!u.path.length) {
          this.reset(u, 'idle')
          return
        }
      }
      this.travel(u, list)
      return
    }
    u.path = []
    u.chasing = true
    this.pose(u, 'Stand')
    if (!this.face(u, t) || (!key && u.next > now)) return
    this.pose(u, key ? 'Spell' : 'Attack')
    u.pending = { victim: t, key, at: now + (key ? s.cast : s.windup) }
    if (!key) u.next = now + s.cooldown
  }
  tick() {
    this.clock += step
    for (const e of [...this.events]) {
      if (e.start + e.duration > this.clock) continue
      if (e.kind === 'missile') this.hit(e.to, e.value)
      this.events.splice(this.events.indexOf(e), 1)
    }
    const list = this.alive()
    for (const u of list) if (u.hp) this.act(u, list)
    const living = this.alive()
    this.nav.separate(living)
    if (this.contested && living.every((u) => u.team === living[0].team))
      this.winner = living[0]?.team ?? 0
  }
}
