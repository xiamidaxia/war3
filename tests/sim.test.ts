import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { Game } from '../src/game'
import { type Point, type World, dist } from '../src/data'
import { Grid, cell, snap } from '../src/path'
const { loadWorld } = createRequire(import.meta.url)('../electron/data.cjs')
const w: World = loadWorld()
const step = (g: Game, s: number) => {
  for (let i = 0; i < s * 30; i++) g.tick(1 / 30)
}
const farm = { x: 51, y: 99.5 }

test('Turtle Rock has real grids, starts, resources and matching runtime assets', () => {
  assert.equal(w.height.length, 129 ** 2)
  assert.equal(w.grid.length, 512 ** 2)
  assert.equal(w.starts.length, 4)
  assert.equal(w.objects.filter((o) => o.id === 'LTlt').length, 1745)
  assert.equal(w.units.filter((o) => o.id === 'ngol').length, 10)
  assert.equal(w.buildList.length, 11)
  for (const id of w.buildList) {
    const s = w.specs[id]
    assert.ok(w.textures[id] && w.models[id] && s.mask.length === s.size ** 2 && s.seconds > 0)
  }
})
test('TGA footprint distinguishes passable outer edge and reserved construction area', () => {
  const grid = new Grid(new Uint8Array(512 * 512))
  const p = { x: 10, y: 10 },
    s = w.specs.htow
  grid.footprint(p, s, 1)
  assert.ok(grid.walk[cell(p)])
  assert.ok(!grid.walk[cell({ x: 8, y: 8 })] && grid.build[cell({ x: 8, y: 8 })])
  grid.footprint(p, s, -1)
  assert.ok(grid.footprint(p, s))
  assert.deepEqual(snap({ x: 1.19, y: 1.78 }, w.specs.halt), { x: 1.25, y: 1.75 })
})
test('A* respects solid cells and diagonal blockers', () => {
  const grid = new Grid(new Uint8Array(512 ** 2))
  const from = { x: 2, y: 2 },
    to = { x: 3, y: 3 }
  grid.walk[cell(from) + 1] = 1
  grid.walk[cell(from) + 512] = 1
  const path = grid.route(from, to)!
  assert.ok(path.length > 4)
  for (const p of path) assert.equal(grid.walk[cell(p)], 0)
  assert.equal(cell(path.at(-1)!), cell(to))
})
test('blocked sites, unmet requirements and missing workers do not spend anything', () => {
  const g = new Game(w)
  assert.equal(g.build('hhou', g.home, g.units), undefined)
  assert.equal(g.build('hhou', farm, []), undefined)
  assert.equal(g.build('hhou', g.units[0], g.units), undefined)
  assert.equal(g.build('hhou', { x: 0, y: 0 }, g.units), undefined)
  assert.equal(g.build('harm', farm, g.units), undefined)
  assert.equal(g.gold, 1200)
  assert.equal(g.wood, 600)
  assert.equal(g.buildings.length, 1)
  assert.equal(g.check('hhou', farm), '')
})
test('stop, resume with another unit, complete once and apply food', () => {
  const g = new Game(w)
  const b = g.build('hhou', farm, [g.units[2]])!
  assert.ok(b)
  assert.equal(g.gold, 1120)
  assert.equal(g.wood, 580)
  assert.ok(g.check('hhou', farm))
  step(g, 9)
  const p = b.progress
  assert.ok(p > 0 && p < 1)
  g.stop(g.units[2])
  step(g, 10)
  assert.equal(b.progress, p)
  assert.equal(g.cap, 12)
  g.assign(b, [g.units[0], g.units[1]])
  step(g, 26)
  assert.equal(b.progress, 1)
  assert.equal(g.cap, 18)
  assert.ok(g.units.every((u) => u.task === 'idle'))
  g.cancel(b)
  assert.equal(g.cap, 18)
  assert.equal(g.gold, 1120)
})
test('cancelling a site is idempotent and restores occupancy', () => {
  const g = new Game(w),
    before = g.grid.build.slice()
  const b = g.build('hhou', farm, [g.units[2]])!
  g.cancel(b)
  g.cancel(b)
  assert.equal(g.gold, 1180)
  assert.equal(g.wood, 595)
  assert.deepEqual(g.grid.build, before)
  assert.equal(g.check('hhou', farm), '')
})
test('worker delivers gold and wood, and removes a depleted tree only once', () => {
  const g = new Game(w)
  const closest = (id: string) =>
    g.sources.filter((s) => s.id === id).sort((a, b) => dist(a, g.home) - dist(b, g.home))[0]
  const mine = closest('ngol'),
    tree = closest('LTlt')
  g.harvest(g.units[0], mine)
  g.harvest(g.units[4], tree)
  step(g, 2)
  assert.equal(g.gold, 1200)
  assert.equal(g.wood, 600)
  step(g, 65)
  assert.ok(g.gold > 1200)
  assert.ok(g.wood >= 650)
  assert.equal(tree.amount, 0)
  assert.equal(g.grid.walk[cell(tree)], 0)
  assert.equal(12500 - mine.amount, g.gold - 1200 + g.units[0].load)
})
test('queues reserve food, refund training, and allow upgrade before advanced construction', () => {
  const g = new Game(w)
  g.enqueue(g.home, 'hpea')
  assert.equal(g.used, 6)
  g.cancel(g.home)
  assert.equal(g.used, 5)
  assert.equal(g.gold, 1200)
  g.enqueue(g.home, 'hpea')
  step(g, 16)
  assert.equal(g.units.length, 6)
  assert.equal(g.used, 6)
  assert.ok(g.problem('hars'))
  g.enqueue(g.home, 'hkee')
  step(g, 141)
  assert.equal(g.home.id, 'hkee')
  assert.equal(g.problem('hars'), '')
  const b = g.build('hbar', { x: 52, y: 100 }, [g.units[3]])!
  assert.ok(b)
  step(g, 70)
  for (let i = 0; i < 4; i++) g.enqueue(b, 'hfoo')
  assert.equal(g.used, 12)
  assert.equal(b.queue.length, 3)
  step(g, 22)
  assert.equal(g.units.at(-1)!.id, 'hfoo')
})

import { Visibility, blur } from '../src/visibility'
test('original cliff models, shadow samples, water and unit metadata', () => {
  assert.equal(w.cliffs.length, 799)
  assert.ok(w.cliffs.every((c) => w.models[c.key]))
  assert.equal(w.shadow.filter(Boolean).length, 19563)
  assert.equal(w.objects.length, 2255)
  assert.equal(w.units.length, 111)
  assert.equal(w.units.filter((o) => o.player === 12).length, 92)
  assert.equal(w.waterFrames.length, 45)
  assert.equal(w.waterRate, 15)
  assert.ok(w.waterFrames.every((id) => w.textures[id]))
  assert.ok(w.objects.every((o) => Number.isFinite(o.z) && w.models[o.key]))
  assert.equal(w.fog.FoggedTerrain[0], 170)
  const depth = (x: number, y: number) => (w.waterLevel - w.height[129 * y + x]) * 128
  assert.ok(Math.abs(depth(42, 73) - 38) < 2)
  assert.ok(Math.abs(depth(46, 78) - 166) < 2)
})
test('fog retains explored areas, hides unseen locations, and never leaks full-map knowledge', () => {
  const v = new Visibility(w)
  const [first, second] = w.starts
  v.update('exploring', [first], 9)
  assert.ok(v.sees(first) && !v.sees(second))
  v.update('clear', [second], 9)
  assert.ok(v.sees(first) && v.sees(second))
  v.update('exploring', [second], 9)
  assert.ok(!v.sees(first) && v.sees(second))
  const value = (p: Point) => v.mask[Math.floor(p.y * 2) * 256 + Math.floor(p.x * 2)]
  assert.equal(value(first), 128)
  assert.equal(value(second), 255)
  assert.equal(value(w.starts[2]), 0)
  v.reset()
  v.update('exploring', [second], 9)
  assert.equal(value(first), 0)
  const pixels = new Uint8Array(25)
  pixels[12] = 255
  assert.equal(blur(pixels, 5, 1)[12], 28)
})
test('forest occlusion blocks sight behind the first line of trees', () => {
  const flat = {
    ...w,
    objects: [{ ...w.objects[0], id: 'LTlt', x: 63, y: 64, z: 4, scale: 1 }],
    height: new Float32Array(129 ** 2).fill(4),
  }
  const v = new Visibility(flat)
  v.update('exploring', [{ x: 60, y: 64 }], 9)
  assert.ok(v.sees({ x: 62, y: 64 }))
  assert.ok(!v.sees({ x: 65, y: 64 }))
  assert.ok(v.sees({ x: 65, y: 67 }))
})
