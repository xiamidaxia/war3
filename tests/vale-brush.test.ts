import assert from 'node:assert/strict'
import { test } from 'node:test'
import { elevation, type Point } from '../src/data'
import { cell } from '../src/path'
import { Stroke } from '../src/vale/brush'
import {
  blank,
  riverVale,
  validate,
  STRIDE,
  newWorld,
  sync,
  walkGrid,
  onSpan,
  type Draft,
  type Tool,
} from '../src/vale/world'

const point = (x: number, y: number) => ({ x, y })
const hub = point(64, 64)
const center = 64 + 64 * STRIDE

function draw(d: Draft, tool: Tool, a: Point, b: Point, n = 1, radius = 1.65) {
  const brush = new Stroke(d, tool, radius, false, 0)
  for (let i = 0; i <= n; i++)
    brush.paint({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n })
  return brush
}
function channel() {
  const d = blank()
  draw(d, 'river', point(64, 40), point(64, 87.9))
  return d
}

test('sparse and dense samples of the same stroke generate identical terrain and placements', () => {
  const start = riverVale()
  start.items = start.items.filter((o) => o.kind !== 'bridge')
  for (const tool of [
    'grass',
    'forest',
    'rock',
    'river',
    'hill',
    'smooth',
    'ford',
    'road',
    'erase',
  ] as const) {
    const a = structuredClone(start),
      b = structuredClone(start)
    const p = point(51.6, 70.78),
      q = point(71.89, 57.23)
    draw(a, tool, p, q)
    draw(b, tool, p, q, 127)
    assert.deepEqual(a, b, tool)
    validate(JSON.stringify(a))
  }
})

test('hill strength depends on coverage, not time held, and smooth averages from a consistent snapshot', () => {
  const d = blank(),
    up = new Stroke(d, 'hill', 1.65, false, 0)
  assert.ok(!up.paint(point(90, 90)))
  assert.ok(up.paint(hub))
  const crest = d.height[center]
  assert.ok(!up.paint(hub))
  up.paint(point(72, 64))
  up.paint(hub)
  assert.equal(d.height[center], crest)
  assert.ok(crest > d.height[center + STRIDE] && d.height[center + STRIDE] > 0.42)
  new Stroke(d, 'smooth', 2, false, 0).paint(hub)
  assert.ok(d.height[center] < crest)
  for (let i = 0; i < 15; i++) new Stroke(d, 'hill', 1.65, true, 0).paint(hub)
  assert.equal(d.height[center], -2)
  for (let i = 0; i < 15; i++) new Stroke(d, 'hill', 1.65, false, 0).paint(hub)
  assert.equal(d.height[center], 6)
  validate(JSON.stringify(d))
})

test('a soft bank encloses a deep channel, a ford permits walking, and grass restores land', () => {
  const d = channel(),
    w = newWorld()
  sync(w, d)
  const from = point(57, 64),
    to = point(71, 64)
  assert.ok(d.height[center] < -0.9)
  assert.ok(d.height[center + 2] > d.height[center] && d.height[center + 2] < 0.42)
  assert.equal(walkGrid(w, d).route(from, to, 0), null)
  draw(d, 'ford', from, to, 1, 0.65)
  sync(w, d)
  assert.ok(d.height[center] < 0 && d.height[center] > -0.38)
  assert.ok(walkGrid(w, d).route(from, to, 0))
  draw(d, 'grass', from, to)
  assert.ok(d.height[center] > 0.12)
  assert.equal(d.surface[center], 4)
})

test('a road joins dry banks with one walkable bridge without changing water depth', () => {
  for (const single of [true, false]) {
    const d = channel(),
      w = newWorld()
    const before = [...d.height]
    const from = point(56, 64),
      to = point(72, 64)
    const stroke = single ? new Stroke(d, 'road', 1.65, false, 0) : draw(d, 'road', from, to)
    if (single) assert.ok(stroke.paint(hub))
    assert.match(stroke.message, /桥/)
    const b = d.items[0]
    assert.equal(b.kind, 'bridge')
    assert.ok(onSpan(hub, b))
    assert.deepEqual(d.height, before)
    sync(w, d)
    for (const s of [-1, 1]) {
      const x = b.x + (s * Math.cos(b.angle) * b.size) / 2,
        y = b.y + (s * Math.sin(b.angle) * b.size) / 2
      assert.ok(elevation(w, x, y) > 0.12)
    }
    assert.ok(walkGrid(w, d).route(from, to, 0))
    draw(d, 'road', to, from, 100)
    assert.equal(d.items.length, 1)
    draw(d, 'erase', point(b.x + 2, 54), point(b.x + 2, 74), 1, 0.65)
    assert.equal(d.items.length, 0)
  }
})

test('a lake without reachable banks refuses a bridge and keeps the draft valid', () => {
  const d = blank()
  d.height.fill(-1)
  const road = new Stroke(d, 'road', 1.65, false, 0)
  assert.ok(!road.paint(hub))
  assert.match(road.message, /河面/)
  assert.equal(d.items.length, 0)
  validate(JSON.stringify(d))
})

test('a small brush places one tree, larger brushes scatter, roads clear natural obstacles', () => {
  const d = blank()
  new Stroke(d, 'forest', 0.65, false, 0).paint(hub)
  assert.equal(d.items.length, 1)
  new Stroke(d, 'forest', 0.65, true, 0).paint(hub)
  assert.equal(d.items.length, 0)
  new Stroke(d, 'forest', 1.65, false, 0).paint(hub)
  assert.ok(d.items.filter((o) => o.kind === 'tree').length > 1)
  new Stroke(d, 'rock', 1.65, false, 0).paint(point(70, 64))
  assert.ok(d.items.some((o) => o.kind === 'stone'))
  draw(d, 'road', point(60, 64), point(74, 64))
  assert.equal(d.items.length, 0)
  assert.equal(d.surface[center], 0)
  new Stroke(d, 'road', 1.65, true, 0).paint(hub)
  assert.equal(d.surface[center], 4)
})

test('a building levels its pad once, keeps the requested angle, and avoids occupied or flooded sites', () => {
  const d = blank()
  new Stroke(d, 'hill', 1.65, false, 0).paint(hub)
  const house = new Stroke(d, 'house', 1.65, false, 0.77)
  assert.ok(house.paint(hub))
  assert.ok(!house.paint(point(71, 65)))
  assert.equal(d.items.length, 1)
  assert.equal(d.items[0].angle, 0.77)
  assert.equal(d.height[center], d.height[center + 1])
  const shrine = new Stroke(d, 'relic', 1.65, false, 1.23)
  assert.ok(!shrine.paint(point(65, 64)))
  assert.match(shrine.message, /建筑/)
  assert.ok(!new Stroke(channel(), 'relic', 1, false, 0).paint(hub))
  const before = [...d.height]
  new Stroke(d, 'erase', 1, false, 0).paint(hub)
  assert.equal(d.items.length, 0)
  assert.deepEqual(d.height, before)
})

test('brush limits prevent an invalid save and report what to remove', () => {
  const d = blank()
  for (let i = 0; i < 72; i++) d.items.push({ kind: 'lodge', x: 42, y: 44, size: 1, angle: 0 })
  const building = new Stroke(d, 'relic', 1.65, false, 0)
  assert.ok(!building.paint(hub))
  assert.match(building.message, /72/)
  while (d.items.length < 3399) d.items.push({ kind: 'tree', x: 42, y: 42, size: 1, angle: 0 })
  const forest = new Stroke(d, 'forest', 4, false, 0)
  assert.ok(forest.paint(hub))
  assert.equal(d.items.length, 3400)
  assert.match(forest.message, /3400/)
  validate(JSON.stringify(d))
})
