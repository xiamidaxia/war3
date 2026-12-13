import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { Combat, west, step } from '../src/combat'
import { type World, dist } from '../src/data'
import { bake, blank, decode, passable, syncGround, Workshop, invalidSpawn } from '../src/scene'
import { cell } from '../src/path'
const { loadWorld } = createRequire(import.meta.url)('../electron/data.cjs')
const w: World = loadWorld(true)
const allies = west.filter((p) => p.team)
function flat(): World {
  return {
    ...w,
    grid: new Uint8Array(512 ** 2),
    objects: [],
    units: [],
    tile: w.tile.slice(),
    variation: w.variation.slice(),
    wet: w.wet.slice(),
    waterHeights: w.waterHeights.slice(),
    height: w.height.slice(),
    ground: w.ground.slice(),
    shadow: w.shadow.slice(),
  }
}
const advance = (game: Combat, seconds: number) => {
  for (let n = 0; n < Math.round(seconds / step); n++) game.tick()
}
test('local unit metadata distinguishes formation, collision, timing and ability targets', () => {
  assert.deepEqual(
    ['ogru', 'ohun', 'oshm'].map((id) => w.fighters[id].rank),
    [0, 2, 2],
  )
  assert.equal(w.fighters.ogru.windup, 0.33)
  assert.equal(w.fighters.oshm.radius, 0.125)
  assert.equal(w.spells.q.order, 'chainlightning')
  assert.equal(w.spells.w.count, 3)
  assert.equal(w.spells.e.stun, 3)
})
function traverse(g: Combat, p: { x: number; y: number }) {
  assert.ok(g.move(g.units, p))
  const goals = g.units.map((u) => u.goal!)
  assert.equal(new Set(goals.map((x) => cell(x))).size, g.units.length)
  for (let t = 0; t < 18 / step; t++) {
    g.tick()
    for (const [i, a] of g.units.entries()) {
      assert.ok(g.nav.free(a))
      for (const b of g.units.slice(i + 1)) assert.ok(dist(a, b) >= a.radius + b.radius - 0.005)
    }
    if (g.units.every((u) => u.order === 'idle')) break
  }
  g.units.forEach((u, i) =>
    assert.ok(dist(u, goals[i]) < 0.15, JSON.stringify([u.id, u.x, u.y, goals[i]])),
  )
}
test('a six-unit group goes around the actual west-shore tree line', () => {
  const g = new Combat(w, allies),
    p = { x: 34, y: 62 }
  assert.ok(!g.nav.clear(g.units[0], p))
  traverse(g, p)
})
test('a single-file choke releases the squad back into front and rear ranks', () => {
  const map = flat()
  for (let y = 0; y < 512; y++) if (y < 288 || y >= 291) map.grid.fill(2, y * 512 + 144, y * 512 + 155)
  const g = new Combat(map, allies)
  traverse(g, { x: 43, y: 72 })
  assert.ok(g.units.every((u) => (u.rank ? u.x < 43 : u.x > 43)))
})
test('an impassable barrier refuses a group order atomically and does not cancel a prior command', () => {
  const map = flat()
  for (let y = 0; y < 512; y++) map.grid[512 * y + 156] = 2
  const g = new Combat(map, allies)
  assert.ok(g.move(g.units, { x: 30, y: 73 }))
  const goals = g.units.map((u) => u.goal)
  assert.ok(!g.move(g.units, { x: 42, y: 73 }))
  assert.deepEqual(
    g.units.map((u) => u.goal),
    goals,
  )
})
test('attack wind-up is cancellable, projectile impact is later than launch', () => {
  const g = new Combat(flat(), [allies[1], { id: 'hfoo', team: 0, x: 35, y: 71, angle: Math.PI }])
  const [a, t] = g.units
  g.focus([a], t)
  advance(g, 0.15)
  assert.equal(a.pose, 'Attack')
  g.stop([a])
  advance(g, 0.35)
  assert.equal(t.hp, t.max)
  advance(g, 2.23)
  assert.ok(g.events.some((e) => e.kind === 'missile'))
  assert.equal(t.hp, t.max)
  advance(g, 0.4)
  assert.ok(t.hp < t.max)
})
test('hero moves into range, pays mana once, chains to four distinct enemies and respects cooldown', () => {
  const g = new Combat(w),
    u = g.hero!,
    enemies = g.alive(0)
  assert.ok(g.cast(u, 'q', u))
  assert.equal(g.cast(u, 'q', enemies[0]), '')
  advance(g, 0.5)
  assert.equal(u.mana, u.pool)
  assert.equal(u.pose, 'Walk')
  for (let i = 0; i < 150 && u.mana === u.pool; i++) g.tick()
  assert.equal(u.mana, u.pool - w.spells.q.cost)
  assert.equal(enemies.filter((t) => t.hp < t.max).length, 4)
  assert.match(g.cast(u, 'q', enemies[0]), /冷却/)
})
test('healing jumps to wounded allies and stomp interrupts nearby enemies', () => {
  const g = new Combat(w, allies),
    u = g.hero!
  for (const a of g.units) a.hp -= 160
  g.cast(u, 'w', u)
  advance(g, 0.8)
  assert.equal(g.units.filter((a) => a.hp > a.max - 160).length, 3)
  assert.equal(u.hp, u.max - 30)
  const h = new Combat(flat(), [allies[3], { id: 'ogru', team: 0, x: 33.5, y: 72, angle: Math.PI }])
  h.cast(h.hero!, 'e')
  advance(h, 0.8)
  const enemy = h.alive(0)[0]
  assert.equal(enemy.hp, enemy.max - 30)
  assert.ok(enemy.stun > h.clock)
  const health = h.hero!.hp
  advance(h, 2)
  assert.equal(h.hero!.hp, health)
})
test('attack-move fights to victory then continues toward the original slots', () => {
  const g = new Combat(w)
  assert.ok(g.move(g.alive(1), { x: 43, y: 72 }, true))
  advance(g, 1)
  g.cast(g.hero!, 'q', g.alive(0)[1])
  advance(g, 65)
  assert.equal(g.winner, 1)
  assert.equal(g.alive(0).length, 0)
  assert.ok(
    g
      .alive(1)
      .filter((u) => !u.hero)
      .every((u) => u.x > 42 && u.order === 'idle'),
  )
})
test('edit history is per stroke. Imported JSON is validated. Terrain affects passability', () => {
  const scene = blank(),
    map = flat(),
    edit = new Workshop(scene),
    p = { x: 64, y: 64 }
  bake(map, scene)
  assert.ok(passable(map, p))
  edit.tool = 'lake'
  edit.start(p)
  edit.stroke(map, p)
  edit.stroke(map, { x: 65, y: 64 })
  edit.end()
  bake(map, edit.data)
  assert.ok(map.grid[cell(p)] & 2)
  assert.equal(edit.undo.length, 1)
  edit.restore()
  syncGround(map, edit.data)
  assert.ok(passable(map, p))
  edit.restore(true)
  assert.deepEqual(decode(JSON.stringify(scene)), edit.data)
  assert.throws(() =>
    decode(JSON.stringify({ ...scene, units: [{ id: '__proto__', x: 20, y: 20, team: 0, angle: 0 }] })),
  )
  assert.throws(() => decode(JSON.stringify({ ...scene, tile: [77] })))
  edit.tool = 'ford'
  edit.start(p)
  edit.stroke(map, p)
  edit.end()
  bake(map, edit.data)
  assert.ok(passable(map, p))
})
test('custom forest and spawn placements survive export and the sample can be played', () => {
  const map = flat(),
    sample = decode(JSON.stringify(blank(true)))
  bake(map, sample)
  const g = new Combat(map, sample.units)
  assert.equal(g.units.length, 6)
  assert.ok(g.nav.raw.walk[cell(map.objects[0])])
  assert.ok(!g.nav.free({ x: 65, y: 69 }))
  assert.ok(g.move(g.alive(1), { x: 70, y: 64 }, true))
  advance(g, 85)
  assert.equal(g.winner, 1)
})
test('ramp joins levels and shallow water joins both dry banks', () => {
  const map = flat(),
    d = blank(),
    edit = new Workshop(d)
  const a = { x: 55, y: 60 },
    b = { x: 61, y: 60 }
  edit.tool = 'plateau'
  edit.start(a)
  edit.stroke(map, a)
  edit.end()
  bake(map, d)
  assert.ok(map.cliffs.length > 0 && map.cliffs.every((c) => c.rise === 1 && w.models[c.key]))
  assert.equal(new Combat(map, []).nav.connected(a, b), false)
  edit.start(a)
  edit.ramp(a, b)
  edit.end()
  bake(map, d)
  assert.equal(new Combat(map, []).nav.clear(a, b), true)
  const q = { x: 69, y: 60 }
  edit.tool = 'ford'
  edit.start(q)
  edit.stroke(map, q)
  edit.end()
  bake(map, d)
  assert.ok(new Combat(map, []).nav.clear(b, { x: 74, y: 60 }))
})
test('smooth uses the local 80/20 blend and radius one plants exactly one tree', () => {
  const map = flat(),
    d = blank(),
    edit = new Workshop(d),
    p = { x: 55, y: 60 }
  d.height[55 + 60 * 129] = 1.625
  edit.tool = 'smooth'
  edit.start(p)
  edit.stroke(map, p)
  edit.end()
  assert.ok(Math.abs(d.height[55 + 60 * 129] - 1.425) < 0.005)
  bake(map, d)
  edit.tool = 'tree'
  edit.radius = 1
  edit.start(p)
  edit.stroke(map, p)
  edit.stroke(map, p)
  edit.end()
  assert.equal(d.trees.length, 1)
})
test('guard returns after a long chase and skips unreachable melee targets', () => {
  const map = flat(),
    origin = { x: 36, y: 72, id: 'hfoo', team: 0, angle: 0 }
  const g = new Combat(map, [origin])
  g.units[0].x += g.world.guard.max + 0.2
  g.tick()
  assert.equal(g.units[0].order, 'return')
  advance(g, 6)
  assert.ok(dist(g.units[0], origin) < 0.1)
  for (let y = 0; y < 512; y++) map.grid[y * 512 + 140] = 2
  const h = new Combat(map, [origin, allies[0]])
  advance(h, 1)
  assert.ok(h.units.every((u) => u.pose === 'Stand' && !u.target))
})

test('trial validates spawn clearance without modifying the editable world', () => {
  const d = blank(true),
    map = flat()
  syncGround(map, d)
  assert.equal(invalidSpawn(map, d), undefined)
  const u = d.units[0]
  u.x = 65
  u.y = 69
  assert.equal(invalidSpawn(map, d), u)
  assert.ok(map.grid.every((v) => !v))
})
