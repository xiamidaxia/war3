import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { Crowd } from '../src/vale/crowd'
import {
  blank,
  newWorld,
  hub,
  validate,
  sync,
  floorAt,
  stampActor,
  type Actor,
  STRIDE,
  END,
} from '../src/vale/world'

const unit: Actor = { ...hub, team: 0, kind: 'warden', angle: 1.5 }

test('actor data round-trips in old and new drafts and rejects invalid placements on import', () => {
  const original = blank()
  assert.deepEqual(validate(JSON.stringify(original)), original)
  const read = (actors: unknown) => validate(JSON.stringify({ ...original, actors }))
  const actors = Array.from({ length: 96 }, (_, i) => ({
    ...unit,
    x: 43 + (i % 12),
    y: 44 + Math.floor(i / 12),
  }))
  assert.deepEqual(read(actors).actors, actors)
  for (const invalid of [
    null,
    {},
    [...actors, unit],
    [null],
    [{ ...unit, x: END }],
    [{ ...unit, y: '64' }],
    [{ ...unit, team: 2 }],
    [{ ...unit, kind: 'horse' }],
    [{ ...unit, angle: Infinity }],
  ]) {
    assert.throws(() => read(invalid))
  }
  const w = newWorld(),
    d = read(actors)
  sync(w, d)
  assert.match(stampActor(w, d, unit, false), /96/)
  assert.equal(d.actors?.length, 96)
})

test('stamping rejects overlapping scenery, cliffs and deep water, but accepts fords and rotated decks', () => {
  const w = newWorld(),
    d = blank()
  sync(w, d)
  for (const kind of ['tree', 'stone', 'lodge', 'shrine'] as const) {
    d.items = [{ ...hub, kind, angle: 0, size: 1 }]
    assert.match(stampActor(w, d, unit, false), /岩石/)
  }
  d.items = []
  assert.match(stampActor(w, d, { ...unit, y: NaN }, false), /地图/)
  d.height[64 * STRIDE + 65] = 4
  sync(w, d)
  assert.match(stampActor(w, d, unit, false), /陡/)
  d.height.fill(-1)
  sync(w, d)
  assert.match(stampActor(w, d, unit, false), /深/)
  assert.equal(d.actors, undefined)
  d.items.push({ ...hub, kind: 'bridge', angle: Math.PI / 2, size: 6 })
  assert.equal(stampActor(w, d, { ...unit, y: 65.5 }, false), '')
  d.height.fill(-0.21)
  sync(w, d)
  assert.equal(stampActor(w, d, { ...unit, x: 61 }, false), '')
})

test('the eraser removes only the nearest actor, independently of kind and team', () => {
  const w = newWorld(),
    d = blank()
  sync(w, d)
  const target: Actor = { ...unit, team: 1, kind: 'sentinel', x: 65 }
  assert.equal(stampActor(w, d, unit, false), '')
  assert.ok(stampActor(w, d, { ...unit, x: 64.3 }, false))
  assert.equal(stampActor(w, d, target, false), '')
  target.x = 68
  assert.ok(stampActor(w, d, target, true))
  assert.equal(stampActor(w, d, { ...unit, x: 64.6 }, true), '')
  assert.deepEqual(d.actors, [unit])
})

test('saved actors stay separate from the scale preview and follow edits without model or ring churn', () => {
  const scene = new T.Scene(),
    saved = new Crowd(scene),
    preview = new Crowd(scene)
  const d = blank(),
    w = newWorld()
  d.actors = [unit, { ...unit, kind: 'ranger', team: 1, x: 67 }]
  sync(w, d)
  saved.restore(w, d)
  const group = scene.children[0]
  const [warden, ranger, circles] = group.children
  assert.equal(warden.userData.kind, 'warden')
  assert.equal(ranger.userData.team, 1)
  assert.equal(warden.rotation.z, unit.angle)
  const oldZ = warden.position.z
  const ring = (circles as T.Mesh).geometry.attributes.position
  const oldRing = ring.getZ(0)
  saved.setVisible(false)
  const before = JSON.stringify(d)
  preview.place(w, d, hub, 12)
  assert.equal(group.visible, false)
  assert.equal(saved.size, 2)
  assert.equal(preview.size, 12)
  preview.clear()
  assert.equal(JSON.stringify(d), before)
  saved.setVisible(true)
  assert.equal(group.visible, true)
  d.height.fill(1.75)
  sync(w, d)
  saved.restore(w, structuredClone(d))
  assert.ok(warden.position.z > oldZ)
  assert.ok(ring.getZ(0) > oldRing)
  assert.equal(group.children[0], warden)
  assert.equal(group.children[2], circles)
  d.height.fill(-1)
  d.items = [{ ...hub, kind: 'bridge', size: 5, angle: 0 }]
  sync(w, d)
  saved.restore(w, d)
  assert.equal(warden.position.z, floorAt(w, unit, d.items) + 0.012)
  assert.equal(stampActor(w, d, unit, true), '')
  saved.restore(w, d)
  assert.equal(saved.size, 1)
  assert.equal(group.children[0], ranger)
  assert.equal(warden.parent, null)
  saved.restore(w, blank())
  assert.equal(scene.children.length, 0)
})
