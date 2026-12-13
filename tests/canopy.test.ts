import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { Forest } from '../src/render/forest'
import { forestPalette, treeModel, type Species } from '../src/render/forest-model'
import { blank, hub, newWorld, sync } from '../src/vale/world'

test('canopy levels retain tree heights, finite unit normals and a stationary trunk', () => {
  for (const kind of Object.keys(forestPalette) as Species[]) {
    const near = treeModel(kind)
    const far = treeModel(kind, true)
    for (const geometry of [near, far]) {
      const { normal, leafFlex, position, uv } = geometry.attributes
      assert.ok(position.array.every(Number.isFinite))
      assert.ok(uv.array.every((u) => u >= 0 && u <= 1))
      assert.ok(leafFlex.array.some((value) => value > 0.9))
      const vector = new T.Vector3()
      for (let i = 0; i < position.count; i++) {
        assert.ok(Math.abs(vector.fromBufferAttribute(normal, i).length() - 1) < 0.001)
        if (uv.getX(i) < 0.5 && uv.getY(i) < 0.5) assert.equal(leafFlex.getX(i), 0)
      }
      geometry.computeBoundingBox()
    }
    assert.ok(Math.abs(near.boundingBox!.max.z - far.boundingBox!.max.z) < 0.08)
    assert.ok(far.index!.count < near.index!.count * 0.4)
    near.dispose()
    far.dispose()
  }
})

test('ordinary woodland mixes four silhouettes and trims road overhang without moving roots', () => {
  const w = newWorld(),
    d = blank(),
    s = new T.Scene()
  for (let x = 58; x < 70; x++)
    for (let y = 58; y < 70; y++) d.items.push({ x, y, kind: 'tree', size: 1, angle: 0 })
  sync(w, d)
  const forest = new Forest(s, { apply() {} }, w)
  const scan = () => {
    forest.update(hub, 20, true, 0)
    const transforms = new Map<string, T.Matrix4>()
    const kinds = new Set<string>()
    for (const batch of s.children[0].children as T.InstancedMesh[]) {
      for (let i = 0; i < batch.count; i++) {
        const m = new T.Matrix4()
        batch.getMatrixAt(i, m)
        transforms.set(m.elements.slice(12, 15).join(','), m)
        kinds.add(batch.name)
      }
    }
    assert.equal(kinds.size, 4)
    return transforms
  }
  const before = scan()
  w.tile.fill(0)
  forest.rebuild()
  const after = scan()
  assert.equal(before.size, d.items.length)
  for (const [key, m] of before) {
    const trimmed = after.get(key)!
    assert.ok(trimmed.getMaxScaleOnAxis() < m.getMaxScaleOnAxis())
  }
  forest.dispose()
})
