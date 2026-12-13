import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import type { Prop, World } from '../src/data'
import { Meadow } from '../src/render/meadow'
import { Beacon } from '../src/render/beacon'
import { addBoulders } from '../src/render/boulders'
import { makeBridge } from '../src/render/bridge'

const air = {
  apply(material: T.Material, kind: string) {
    assert.equal(kind, 'object')
    material.onBeforeCompile = (shader) => (shader.uniforms.airEnabled = { value: true })
  },
}
function world() {
  const cols = 56,
    rows = 40
  const n = (cols + 1) * (rows + 1)
  const fields: Partial<World> = {
    cols,
    rows,
    terrain: ['Ldrt', 'Ldro', 'Ldrg', 'Lrok', 'Lgrs', 'Lgrd'],
    tile: new Uint8Array(n).fill(4),
    height: new Float32Array(n).fill(0.25),
    waterHeights: new Float32Array(n),
    wet: new Uint8Array(n).fill(1),
    objects: [],
    cliffs: [],
    specs: {},
  }
  return fields as World
}
const prop = (id: string, x: number, y: number): Prop => ({
  id,
  x,
  y,
  z: 0.25,
  angle: Math.PI / 2,
  scale: 1,
  key: id,
})
const focus = { x: 15, y: 12 }

test('meadow batches follow camera pages, maintain their seed and respect density and fog', () => {
  const scene = new T.Scene(),
    w = world()
  w.objects = [prop('LTlt', 14, 12), prop('ZPsh', 14, 14), prop('ZPfw', 13, 13)]
  const meadow = new Meadow(scene, air, w)
  meadow.update(focus, 7, 1, 12)
  const group = scene.getObjectByName('Meadow')!
  const grass = scene.getObjectByName('Meadow/grass') as T.InstancedMesh
  const snapshot = () => grass.instanceMatrix.array.slice(0, grass.count * 16)
  const start = snapshot()
  assert.ok(group.visible && group.children.length <= 5 && grass.count > 30)
  assert.ok(scene.getObjectByName('Meadow/flowers')?.visible)
  assert.ok(scene.getObjectByName('Meadow/fern')?.visible)
  for (let i = 0; i < grass.count; i++) {
    assert.ok(Math.abs(start[i * 16 + 12] - focus.x) < 13)
    assert.equal(start[i * 16 + 14], 0.25)
  }
  const shader = { ...T.ShaderLib.lambert, uniforms: {} } as Parameters<T.Material['onBeforeCompile']>[0]
  ;(grass.material as T.Material).onBeforeCompile(shader, {} as T.WebGLRenderer)
  assert.ok(shader.uniforms.airEnabled.value)
  assert.equal(shader.uniforms.meadowTime.value, 12)
  meadow.update(focus, 7, 0.25, 13)
  assert.equal(shader.uniforms.meadowDensity.value, 0.25)
  assert.ok(grass.count * 16 < start.length)
  meadow.update({ x: 41, y: 30 }, 7, 1, 15)
  assert.notDeepEqual(snapshot(), start)
  meadow.update(focus, 7, 1, 17)
  assert.deepEqual(snapshot(), start)
  meadow.rebuild()
  meadow.update(focus, 7, 1, 18)
  assert.deepEqual(snapshot(), start)
  w.height[focus.x + focus.y * (w.cols + 1)] += 0.3
  meadow.rebuild(focus, 1)
  meadow.update(focus, 7, 1, 18)
  const edited = snapshot()
  assert.notDeepEqual(edited, start)
  meadow.rebuild()
  meadow.update(focus, 7, 1, 18)
  assert.deepEqual(snapshot(), edited)
  meadow.update(focus, 7, 0, 19)
  assert.ok(!group.visible)
  meadow.update(focus, 36, 1, 20)
  assert.ok(group.visible && !grass.visible)
  const fern = scene.getObjectByName('Meadow/fern') as T.InstancedMesh
  assert.equal(fern.count, 1)
  assert.equal(fern.geometry.getAttribute('meadowPlaced').getX(0), 1)
  w.objects.length = 0
  meadow.rebuild()
  meadow.update(focus, 36, 1, 21)
  assert.ok(!group.visible)
  meadow.dispose()
  assert.equal(scene.children.length, 0)
})

test('banks grow rushes at water height, roads and deep water stay clear after edits', () => {
  const scene = new T.Scene(),
    w = world()
  const meadow = new Meadow(scene, air, w)
  const refresh = () => {
    meadow.rebuild()
    meadow.update(focus, 7, 1, 0)
  }
  w.tile.fill(0)
  refresh()
  assert.equal(scene.getObjectByName('Meadow/grass'), undefined)
  w.height.fill(-0.06)
  refresh()
  const rushes = scene.getObjectByName('Meadow/rushes') as T.InstancedMesh
  assert.ok(rushes.count > 0)
  for (let i = 0; i < rushes.count; i++) assert.equal(rushes.instanceMatrix.array[16 * i + 14], 0)
  w.height.fill(-0.5)
  refresh()
  assert.equal(rushes.count, 0)
  assert.ok(!rushes.visible)
  meadow.dispose()
})

test('rock clusters keep object transforms and a bounded draw count in both seasons', () => {
  const w = world()
  w.objects = [prop('LTlt', 3, 4), ...Array.from({ length: 32 }, (_, i) => prop('LRrk', i, 2))]
  const render = () => {
    const scene = new T.Scene()
    const instances = addBoulders(scene, w, air)
    const rocks = scene.children as T.InstancedMesh[]
    assert.ok(rocks.length > 0 && rocks.length <= 4)
    const xs = new Set<number>()
    for (const rock of rocks) {
      assert.ok(rock.castShadow && rock.receiveShadow)
      assert.ok(rock.geometry.attributes.position.count < 1200)
      for (let i = 0; i < rock.count; i++) {
        const matrix = new T.Matrix4()
        rock.getMatrixAt(i, matrix)
        xs.add(matrix.elements[12])
        assert.equal(matrix.elements[13], 2)
        assert.equal(matrix.elements[14], 0.25)
        assert.equal(matrix.elements[1], 1)
      }
    }
    assert.equal(xs.size, 32)
    const colors = rocks[0].geometry.attributes.color.array
    instances.dispose()
    return colors
  }
  const colors = render()
  w.terrain.push('Wsnw')
  assert.notDeepEqual(render(), colors)
})

test('painting and erasing rocks reuses buffers, expands capacity and releases all GPU resources', () => {
  const scene = new T.Scene(),
    w = world()
  const rocks = addBoulders(scene, w, air)
  assert.equal(scene.children.length, 0)
  w.objects.push(prop('LRrk', 1, 2))
  rocks.rebuild()
  const a = scene.children[0] as T.InstancedMesh
  const buffer = a.instanceMatrix
  let disposed = 0
  a.addEventListener('dispose', () => disposed++)
  a.geometry.addEventListener('dispose', () => disposed++)
  ;(a.material as T.Material).addEventListener('dispose', () => disposed++)
  for (let i = 0; i < 50; i++) {
    w.objects[0].z = i
    rocks.rebuild()
    assert.equal(a.instanceMatrix, buffer)
    assert.equal(a.instanceMatrix.array[14], i)
  }
  w.objects = Array.from({ length: 50 }, () => prop('LRrk', 1, 2))
  rocks.rebuild()
  const b = scene.children[0] as T.InstancedMesh
  b.addEventListener('dispose', () => disposed++)
  assert.notEqual(b, a)
  assert.equal(a.geometry, b.geometry)
  assert.equal(b.count, 50)
  assert.equal(disposed, 1)
  w.objects.length = 0
  rocks.rebuild()
  assert.equal(b.count, 0)
  assert.equal(b.visible, false)
  rocks.dispose()
  assert.equal(scene.children.length, 0)
  assert.equal(disposed, 4)
})

test('altar remains within the island footprint as capture progress increases', () => {
  const beacon = new Beacon()
  const objects = beacon.group.children
  const glow = objects.find((m) => m instanceof T.Sprite) as T.Sprite
  const start = glow.material.opacity
  const meshes = objects.filter(
    (item) => item instanceof T.Mesh && !(item instanceof T.InstancedMesh),
  ) as T.Mesh[]
  for (const power of [0, 0.5, 1]) {
    beacon.update(0.85, power)
    const box = new T.Box3()
    for (const m of meshes) {
      box.expandByObject(m, true)
      assert.ok(m.geometry.attributes.position.array.every(Number.isFinite))
    }
    assert.ok(box.min.x >= -1.15 && box.max.x <= 1.15 && box.min.y >= -1.15 && box.max.y <= 1.15)
    assert.ok(box.max.z > 1.8 && box.max.z <= 2.15)
  }
  assert.ok(glow.material.opacity > start)
  const parent = new T.Scene()
  parent.add(beacon.group)
  let disposed = 0
  glow.material.map!.addEventListener('dispose', () => disposed++)
  beacon.dispose()
  assert.equal(disposed, 1)
  assert.equal(parent.children.length, 0)
})

test('bridge connects both endpoints, arches over the channel and batches the lanterns', () => {
  for (const length of [0.25, 2.25, 5.55, 14]) {
    const bridge = makeBridge(length)
    assert.equal(bridge.children.length, 2)
    const bounds = new T.Box3().setFromObject(bridge, true)
    assert.ok(
      Math.abs(bounds.min.x + length / 2) < 0.0001 && Math.abs(bounds.max.x - length / 2) < 0.0001,
    )
    const body = bridge.getObjectByName('Bridge/wood') as T.Mesh
    assert.ok(body.castShadow && body.receiveShadow)
    const deckHeight = (x: number, y = 0) => {
      const ray = new T.Raycaster(new T.Vector3(x, y, 2), new T.Vector3(0, 0, -1))
      return ray.intersectObject(body, false)[0].point.z
    }
    assert.ok(Math.abs(deckHeight(0) - 0.35) < 0.02)
    for (const s of [-1, 1]) {
      assert.ok(Math.abs(deckHeight(s * length * 0.4999)) < 0.003)
      assert.ok(Math.abs(deckHeight(0, s * 0.47) - 0.35) < 0.02)
    }
    for (const m of bridge.children as T.Mesh[]) {
      assert.ok(m.geometry.attributes.position.array.every(Number.isFinite))
      assert.ok(m.geometry.attributes.normal.array.every(Number.isFinite))
      m.geometry.dispose()
      ;(m.material as T.Material).dispose()
    }
  }
})
