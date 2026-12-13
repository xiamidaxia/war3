import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { Crowd } from '../src/vale/crowd'
import { blank, floorAt, hub, inside, newWorld, onSpan, riverVale, sync } from '../src/vale/world'

const people = (scene: T.Scene) => scene.children[0].children.filter((g) => g instanceof T.Group)

test('preview keeps both sides distinct, leaves room for props and samples the bridge deck', () => {
  const d = riverVale(),
    w = newWorld(),
    scene = new T.Scene(),
    crowd = new Crowd(scene)
  sync(w, d)
  const original = JSON.stringify(d)
  const bridges = d.items.filter((o) => o.kind === 'bridge')
  const trees = d.items.filter((o) => o.kind === 'tree')
  for (const count of [12, 36, 72, 96]) {
    crowd.place(w, d, hub, count)
    assert.equal(crowd.size, count)
    assert.equal(scene.children.length, 1)
    const all = people(scene)
    assert.equal(all.length, count)
    assert.ok(crowd.positions().every((p, i) => p === all[i].position))
    assert.ok(all.some((a) => bridges.some((b) => onSpan(a.position, b))))
    for (const team of [0, 1]) {
      const members = all.filter((a) => a.userData.team === team)
      assert.equal(members.length, count / 2)
      assert.equal(members.filter((a) => a.userData.kind === 'warden').length, 1)
      assert.ok(members.every((a) => Math.sign(Math.cos(a.rotation.z)) === (team === 1 ? 1 : -1)))
    }
    for (const [i, a] of all.entries()) {
      const p = a.position
      assert.ok(inside(p))
      const floor = floorAt(w, p, bridges)
      assert.ok(floor > 0 && p.z >= floor && p.z < floor + 0.03)
      assert.ok(trees.every((o) => (p.x - o.x) ** 2 + (p.y - o.y) ** 2 > o.size ** 2))
      for (const b of all.slice(0, i))
        assert.ok(Math.hypot(p.x - b.position.x, p.y - b.position.y) > 0.93)
    }
  }
  assert.equal(JSON.stringify(d), original)
  crowd.clear()
  assert.equal(crowd.size, 0)
  assert.deepEqual(crowd.positions(), [])
  assert.equal(scene.children.length, 0)
})

test('walking animates in place, and clearing removes the animation and marker resources', () => {
  const d = blank(),
    w = newWorld(),
    scene = new T.Scene(),
    crowd = new Crowd(scene)
  sync(w, d)
  crowd.place(w, d, hub, 12)
  const group = people(scene)[0],
    position = group.position.clone()
  const mesh = group.children[0] as T.SkinnedMesh<T.BufferGeometry, T.MeshStandardMaterial>
  const circle = scene.children[0].children.find((o) => o instanceof T.Mesh) as T.Mesh<
    T.BufferGeometry,
    T.MeshBasicMaterial
  >
  const poses = () => mesh.skeleton.bones.map((b) => b.quaternion.toArray())
  let freed = 0
  for (const resource of [mesh.material, circle.geometry, circle.material])
    resource.addEventListener('dispose', () => freed++)
  const standing = poses()
  crowd.update(0, true)
  assert.notDeepEqual(poses(), standing)
  assert.ok(position.equals(group.position))
  crowd.update(0, false)
  assert.deepEqual(poses(), standing)
  crowd.clear()
  crowd.clear()
  assert.equal(freed, 3)
})

test('a flooded field has no valid positions until a bridge is available', () => {
  const d = blank(),
    w = newWorld(),
    scene = new T.Scene(),
    crowd = new Crowd(scene)
  d.height.fill(-1)
  sync(w, d)
  crowd.place(w, d, hub, 12)
  assert.equal(crowd.size, 0)
  const span = { kind: 'bridge' as const, ...hub, size: 6, angle: Math.PI / 2 }
  d.items.push(span)
  sync(w, d)
  crowd.place(w, d, hub, 12)
  assert.ok(crowd.size > 0 && crowd.size < 12)
  assert.ok(people(scene).every((a) => onSpan(a.position, span, -0.4)))
  crowd.clear()
})
