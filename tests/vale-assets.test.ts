import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as T from 'three'
import { Beacon } from '../src/render/beacon'
import { makeLodge } from '../src/render/lodge'
import { makeBridge } from '../src/render/bridge'
import { addBoulders } from '../src/render/boulders'
import { newWorld } from '../src/vale/world'

type Solid = T.Mesh<T.BufferGeometry, T.MeshPhongMaterial>
const disposeGroup = (group: T.Group) => {
  for (const m of group.children as T.Mesh<T.BufferGeometry, T.Material>[]) {
    m.geometry.dispose()
    m.material.dispose()
  }
}

test('the inn silhouette fits its pad and keeps blue tiles, warm glass and the pennant visible', () => {
  const lodge = makeLodge()
  const bounds = new T.Box3().setFromObject(lodge, true)
  assert.ok(bounds.max.z > 2.5 && bounds.max.z < 2.73)
  assert.ok(bounds.max.x - bounds.min.x < 2.4)
  const roof = lodge.children[0] as Solid,
    glass = lodge.children[1] as T.Mesh
  const { position, color } = roof.geometry.attributes
  let tiles = 0,
    flag = 0
  for (let i = 0; i < position.count; i++) {
    if (color.getZ(i) > 2 * color.getX(i) && position.getZ(i) > 0.9) tiles++
    if (position.getZ(i) > 2.37 && position.getX(i) > 0.81) flag++
  }
  assert.ok(tiles > 900 && flag > 10)
  assert.ok((glass.material as T.MeshBasicMaterial).isMeshBasicMaterial)
  const pane = glass.geometry.attributes.color
  assert.ok(pane.getX(0) > pane.getZ(0))
  assert.equal((lodge.clone().children[0] as Solid).material, roof.material)
  disposeGroup(lodge)
})

test('moonlit relic and the rocks share a granitic finish until the last material is disposed', () => {
  const scene = new T.Scene(),
    w = newWorld(),
    shrine = new Beacon()
  w.objects = [{ x: 48, y: 62, id: 'LRrk', key: 'LRrk', scale: 1, z: 0, angle: 0.4 }]
  const rocks = addBoulders(scene, w, { apply() {} })
  const stone = scene.children[0] as Solid
  const moon = shrine.group.getObjectByName('Beacon/moonstone') as T.Mesh
  const arc = shrine.group.getObjectByName('Beacon/crescents') as Solid
  assert.ok(stone.material.map && stone.material.map === arc.material.map)
  const c = moon.geometry.attributes.color
  let teal = 0
  for (let i = 0; i < c.count; i++) if (c.getZ(i) > c.getX(i) * 1.4) teal++
  assert.ok(teal > c.count / 2)
  let freed = 0
  arc.material.map!.addEventListener('dispose', () => freed++)
  shrine.dispose()
  assert.equal(freed, 0)
  rocks.dispose()
  assert.equal(freed, 1)
})

test('procedural sheets wrap without per-instance copies and use a finite object-space UV for every vertex', () => {
  const a = makeBridge(5.55),
    b = makeBridge(7.75),
    house = makeLodge()
  const [bridge, other, roof] = [a, b, house].map((g) => g.children[0] as Solid)
  assert.equal(bridge.material.map, other.material.map)
  assert.notEqual(bridge.material.map, roof.material.map)
  for (const { material, geometry } of [bridge, other, roof]) {
    const texture = material.map as T.DataTexture
    assert.ok(texture.isDataTexture && texture.generateMipmaps)
    assert.equal(texture.wrapS, T.RepeatWrapping)
    assert.equal(material.bumpMap, texture)
    assert.ok(material.bumpScale > 0)
    assert.equal(geometry.attributes.uv.count, geometry.attributes.position.count)
    assert.ok(geometry.attributes.uv.array.every(Number.isFinite))
  }
  for (const g of [a, b, house]) disposeGroup(g)
})
