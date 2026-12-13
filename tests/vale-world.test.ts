import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cell } from '../src/path'
import { elevation } from '../src/data'
import { hub, newWorld, riverVale, sync, validate, walkGrid } from '../src/vale/world'

test('the corners and village approaches on both banks connect to the bridge', () => {
  const d = riverVale(),
    w = newWorld()
  sync(w, d)
  const g = walkGrid(w, d)
  const corners = [
    [44, 84],
    [84, 84],
    [44, 44],
    [84, 44],
  ]
  const villages = [
    [48, 80],
    [76, 80],
    [51, 48],
    [79, 49],
  ]
  for (const [x, y] of [...corners, ...villages]) {
    const p = { x, y }
    assert.equal(g.walk[cell(p)], 0)
    const route = g.route(p, hub, 0)
    assert.ok(route && route.length <= 128, `no direct approach from (${x}, ${y})`)
  }
  const heights = villages.map(([x, y]) => elevation(w, x, y))
  assert.ok(Math.max(...heights) - Math.min(...heights) > 1)
  assert.ok(d.items.length < 1900)
  assert.deepEqual(validate(JSON.stringify(d)), d)
})

test('the two fords allow local crossings even without the main bridge', () => {
  const d = riverVale(),
    w = newWorld()
  d.items = d.items.filter((o) => o.kind !== 'bridge')
  sync(w, d)
  const grid = walkGrid(w, d)
  assert.equal(grid.walk[cell(hub)], 1)
  for (const y of [54, 74]) {
    assert.ok(elevation(w, 64, y) < 0)
    assert.equal(grid.walk[cell({ x: 64, y })], 0)
    const route = grid.route({ x: 58, y }, { x: 70, y }, 0)
    assert.ok(route && route.every((p) => Math.abs(p.y - y) < 2.5))
  }
  for (const [x, y] of [
    [55, 80],
    [74, 47],
  ]) {
    assert.ok(elevation(w, x, y) < -0.5)
    assert.equal(grid.walk[cell({ x, y })], 1)
  }
})
