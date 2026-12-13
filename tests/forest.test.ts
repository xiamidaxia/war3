import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import type { World } from '../src/data'
import { Forest } from '../src/render/forest'
import { makeLodge } from '../src/render/lodge'
import { Trooper } from '../src/render/company'

test('forest batches cull, remove and rebuild without reshuffling tree transforms', () => {
  const prop = (id: string, x: number) => ({ id, x, y: 0, z: 0.125, scale: 1, angle: 0.45 })
  const world = {
    specs: { tree: { treeTexture: 'oak' }, snow: { treeTexture: 'winter' }, rock: {} },
    objects: [prop('tree', 1), prop('rock', 2), prop('snow', 3), prop('tree', 45)],
  } as unknown as World
  const scene = new T.Scene()
  const forest = new Forest(scene, { apply() {} }, world)
  const group = scene.children[0]
  const batches = group.children as T.InstancedMesh[]
  const view = (distance: number) => {
    forest.update({ x: 0, y: 0 }, distance, true, 1)
    const transforms = new Map<number, number[]>()
    for (const m of batches)
      for (let i = 0; i < m.count; i++) {
        const mat = new T.Matrix4()
        m.getMatrixAt(i, mat)
        transforms.set(mat.elements[12], mat.elements)
      }
    return transforms
  }
  const near = view(10)
  assert.equal(near.size, 2)
  assert.ok(near.has(1) && near.has(3))
  const detail = batches.map((m) => m.geometry.index!.count)
  const far = view(80)
  assert.equal(far.size, 3)
  assert.deepEqual(far.get(1), near.get(1))
  assert.ok(batches.every((m, i) => m.geometry.index!.count < detail[i] * 0.5))
  forest.remove(world.objects[0])
  assert.ok(!view(10).has(1))
  world.objects.reverse()
  forest.rebuild()
  assert.deepEqual(view(10), near)
  forest.update({ x: 0, y: 0 }, 10, false, 2)
  assert.equal(group.visible, false)
  forest.dispose()
  assert.equal(scene.children.length, 0)
})

test('lodge clones share two complete batches, including a separate pane material', () => {
  const lodge = makeLodge(),
    copy = lodge.clone()
  assert.equal(lodge.children.length, 2)
  const bounds = new T.Box3().setFromObject(lodge)
  assert.ok(bounds.min.z < 0 && bounds.max.z > 1.5 && bounds.max.x - bounds.min.x < 2.4)
  lodge.children.forEach((child, i) => {
    const mesh = child as T.Mesh
    assert.equal((copy.children[i] as T.Mesh).geometry, mesh.geometry)
    for (const attr of Object.values(mesh.geometry.attributes))
      assert.ok(attr.array.every(Number.isFinite))
    assert.equal(mesh.castShadow, i === 0)
  })
})

test('miniatures share geometry, move independently and return to their standing poses', () => {
  for (const kind of ['warden', 'sentinel', 'ranger'] as const) {
    const a = new Trooper(kind, 1),
      b = new Trooper(kind, 1)
    const mesh = (unit: Trooper) => unit.group.children[0] as T.SkinnedMesh
    const extent = (unit: Trooper) => {
      unit.group.updateMatrixWorld(true)
      return new T.Box3().setFromObject(unit.group, true)
    }
    assert.equal(mesh(a).geometry, mesh(b).geometry)
    assert.notEqual(mesh(a).skeleton, mesh(b).skeleton)
    const standing = extent(a)
    assert.ok(Math.abs(standing.min.z) < 0.01)
    assert.ok(Math.abs(standing.max.z - (kind === 'warden' ? 1.35 : 1.05)) < 0.06)
    a.pose('Walk', 0.11)
    assert.ok(!extent(a).equals(standing))
    assert.ok(extent(b).equals(standing))
    a.pose('Stand', 0)
    assert.ok(extent(a).equals(standing))
    a.dispose()
    b.dispose()
  }
})
