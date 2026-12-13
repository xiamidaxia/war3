import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { Skies } from '../src/vale/light'
import { Water } from '../src/vale/water'
import { newWorld, riverVale, sync } from '../src/vale/world'

type Stream = T.Mesh<T.BufferGeometry, T.MeshLambertMaterial>

test('editing a bank reuses buffers, follows the ground diagonal and hides dry triangles', () => {
  const w = { ...newWorld(), cols: 2, rows: 1, height: Float32Array.of(0, 1, 1, 1, 1, 1) }
  const scene = new T.Scene(),
    water = new Water(scene, w)
  const mesh = scene.children[0] as Stream
  const geometry = mesh.geometry,
    index = geometry.index!,
    depth = geometry.attributes.currentData
  const faces = () => Array.from(index.array.slice(0, geometry.drawRange.count))
  assert.equal(mesh.visible, false)
  assert.deepEqual(faces(), [])
  w.height[0] = -0.25
  water.rebuild()
  assert.equal(mesh.visible, true)
  assert.deepEqual(faces(), [0, 1, 3])
  assert.equal(depth.getZ(0), 0.25)
  assert.equal(depth.getZ(1), -1)
  w.height = Float32Array.of(1, -1, 1, 1, 1, 1)
  water.rebuild()
  assert.deepEqual(faces(), [0, 1, 3, 3, 1, 4, 1, 2, 4])
  assert.equal(geometry.attributes.currentData, depth)
  assert.equal(geometry.index, index)
  w.height.fill(0.4)
  water.rebuild()
  assert.equal(mesh.visible, false)
  assert.deepEqual(faces(), [])
  water.dispose()
  assert.equal(scene.children.length, 0)
})

test('the valley stream tracks the river bed, uses scene lighting, and animates without new buffers', () => {
  const w = newWorld()
  sync(w, riverVale())
  const scene = new T.Scene(),
    sky = new Skies(scene),
    water = new Water(scene, w, sky)
  const mesh = scene.getObjectByName('stream') as Stream
  const { geometry, material } = mesh
  assert.equal(mesh.receiveShadow, true)
  assert.equal(material.transparent, true)
  assert.equal(material.depthWrite, false)
  assert.ok(geometry.drawRange.count > 0 && geometry.drawRange.count < 6 * w.rows * w.cols)
  const field = geometry.attributes.currentData
  assert.ok(field instanceof T.BufferAttribute)
  for (let i = 0; i < w.height.length; i++) {
    assert.equal(geometry.attributes.position.getZ(i), 0)
    assert.equal(field.getZ(i), -w.height[i])
    assert.ok(Math.hypot(field.getX(i), field.getY(i)) <= 1)
    assert.ok(field.getW(i) >= 0)
  }
  const shader = { ...T.ShaderLib.lambert, uniforms: {} } as Parameters<T.Material['onBeforeCompile']>[0]
  material.onBeforeCompile(shader, {} as T.WebGLRenderer)
  assert.ok(shader.fragmentShader.includes('#include <lights_fragment_begin>'))
  assert.ok(shader.uniforms.cloudClock)
  const phase = shader.uniforms.streamTime,
    tile = shader.uniforms.streamTile.value
  assert.ok(tile instanceof T.DataTexture)
  const version = field.version
  water.update(1.25)
  assert.equal(phase.value, 1.25)
  water.update(2.5)
  assert.equal(phase.value, 2.5)
  assert.equal(field.version, version)
  let disposed = 0
  for (const resource of [geometry, material, tile])
    resource.addEventListener('dispose', () => disposed++)
  water.dispose()
  assert.equal(disposed, 3)
})
