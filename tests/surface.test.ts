import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { createGround, groundGrid, surfaceLibrary } from '../src/render/surface'
import { makePattern, noiseField, textureSize } from '../src/render/surface-patterns'

// These tests exercise only procedural resources. No installed map is required.
const ground = {
  cols: 2,
  rows: 1,
  terrain: ['dune', 'sage', 'shadow', 'granite'],
  height: Float32Array.of(-1, 0, 2, 1, 3, 4),
  tile: Uint8Array.of(0, 1, 2, 3, 2, 1),
  wet: Uint8Array.of(1, 1, 0, 0, 0, 0),
  waterHeights: new Float32Array(6),
}

test('terrain shares vertices and uses the movement grid diagonal on a rectangular map', () => {
  const { geometry, codes } = groundGrid(ground)
  assert.equal(geometry.attributes.position.count, 6)
  assert.deepEqual(Array.from(geometry.index!.array), [0, 1, 3, 3, 1, 4, 1, 2, 4, 4, 2, 5])
  assert.deepEqual(Array.from(codes), [0, 1, 3, 2, 1, 2, 2, 1])
  assert.deepEqual(
    Array.from(geometry.attributes.shoreData.array),
    [1, 1, 0, 1, -2, 0, -1, 0, -3, 0, -4, 0],
  )
  for (let i = 0; i < 6; i++) assert.ok(geometry.attributes.normal.getZ(i) > 0)
  geometry.dispose()
})

test('an independent palette shares brush layers, keeps the atmosphere adapter and disposes all textures', () => {
  const scene = new T.Scene(),
    s = surfaceLibrary
  const edited = structuredClone(ground)
  const refresh = createGround(
    scene,
    edited,
    {
      apply(mat, kind) {
        assert.equal(kind, 'land')
        mat.onBeforeCompile = (shader) => (shader.uniforms.airEnabled = { value: true })
      },
    },
    { dune: s.earth, sage: s.meadow, shadow: s.moss, granite: s.rock },
  )
  assert.equal(scene.children.length, 1)
  const mesh = scene.children[0] as T.Mesh<T.BufferGeometry, T.MeshLambertMaterial>
  assert.equal(mesh.receiveShadow, true)
  assert.equal(mesh.material.map, null)
  const shader = { ...T.ShaderLib.lambert, uniforms: {} } as Parameters<T.Material['onBeforeCompile']>[0]
  mesh.material.onBeforeCompile(shader, {} as T.WebGLRenderer)
  const u = shader.uniforms
  assert.ok(u.airEnabled.value)
  assert.equal(u.groundBrush.value.image.depth, 3)
  assert.deepEqual(u.groundPattern.value, [0, 1, 1, 2])
  assert.equal(u.groundBrush.value.image.width, textureSize)
  const texture = u.groundCodes.value as T.DataTexture
  const { position, normal, shoreData } = mesh.geometry.attributes
  assert.ok(position instanceof T.BufferAttribute)
  assert.ok(normal instanceof T.BufferAttribute)
  assert.ok(shoreData instanceof T.BufferAttribute)
  assert.ok(texture.image.data instanceof Uint8Array)
  const versions = [position.version, normal.version, shoreData.version, texture.version]
  // Painting one shared vertex updates both cells, leaving the height buffers alone.
  edited.tile[1] = 3
  refresh()
  assert.deepEqual(Array.from(texture.image.data), [0, 3, 3, 2, 3, 2, 2, 1])
  assert.deepEqual([position.version, normal.version, shoreData.version], versions.slice(0, 3))
  assert.equal(texture.version, versions[3] + 1)
  // Raising and flooding can replace buffers, as undo does. Geometry is reused.
  edited.height = Float32Array.of(-1, 0, 2, 1, 12, 4)
  edited.wet[4] = 1
  edited.waterHeights[4] = 13
  refresh()
  assert.equal(position.getZ(4), 12)
  assert.equal(shoreData.getX(4), 1)
  assert.equal(shoreData.getY(4), 1)
  assert.equal(normal.version, versions[1] + 1)
  assert.equal(mesh.geometry.boundingBox!.max.z, 12)
  assert.ok(mesh.geometry.boundingSphere!.containsPoint(new T.Vector3(1, 1, 12)))
  assert.equal(texture.version, versions[3] + 1)
  assert.equal(mesh.geometry.attributes.normal, normal)
  let released = 0
  for (const tex of [u.groundBrush.value, u.groundNoise.value, u.groundCodes.value])
    tex.addEventListener('dispose', () => released++)
  mesh.material.dispose()
  mesh.geometry.dispose()
  assert.equal(released, 3)
})

test('brush fields are repeatable and micro normals do not tilt the whole ground plane', () => {
  const noise = noiseField()
  assert.deepEqual(noise, noiseField())
  for (const kind of ['earth', 'slate', 'sward', 'cobbles', 'snow'] as const) {
    const tex = makePattern(kind, noise)
    assert.equal(tex.length, textureSize ** 2 * 4)
    let x = 0,
      y = 0
    for (let i = 0; i < tex.length; i += 4) {
      x += tex[i + 2] - 127.5
      y += tex[i + 3] - 127.5
    }
    assert.ok(Math.abs(x) < textureSize ** 2 * 0.1 && Math.abs(y) < textureSize ** 2 * 0.1, kind)
  }
})
