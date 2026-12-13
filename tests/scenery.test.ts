import * as T from 'three'
import { forest } from '../src/scenery/forest'
import { lawns, loadMeadow } from '../src/scenery/meadow'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { elevation, type World } from '../src/data'
import { surroundings } from '../src/scenery/fields'
import { scatter } from '../src/scenery/foliage'
import { Scenery } from '../src/scenery/lighting'

function field(tile = 'Lgrs') {
  const cols = 5,
    rows = 3,
    n = (cols + 1) * (rows + 1)
  return {
    cols,
    rows,
    terrain: [tile],
    tile: new Uint8Array(n),
    height: new Float32Array(n),
    waterHeights: new Float32Array(n),
    wet: new Uint8Array(n),
    cliffs: [{ x: 0, y: 0 }],
    objects: [],
    specs: {},
  } as unknown as World
}

function roots(w: World) {
  const result: Parameters<Parameters<typeof scatter>[1]>[0][] = []
  scatter(w, (p) => result.push(p))
  return result
}

test('foliage is deterministic, follows relief and skips cliffs, paving, snow and deep water', () => {
  const w = field()
  w.height[8] = 0.65
  const sites = roots(w)
  assert.ok(sites.length)
  assert.deepEqual(roots(w), sites)
  assert.ok(sites.every((p) => p.x >= 1 || p.y >= 1))
  assert.ok(sites.every((p) => p.z === elevation(w, p.x, p.y)))
  for (const id of ['Isnw', 'Yrtl', 'Wsnw', 'Ldrt']) assert.deepEqual(roots(field(id)), [])
  w.height.fill(0)
  w.wet.fill(1)
  w.waterHeights.fill(0.01)
  const bank = roots(w)
  assert.ok(bank.length && bank.every((p) => p.habit === 'rushes'))
  w.waterHeights.fill(0.8)
  assert.deepEqual(roots(w), [])
})

test('contact shadows are clipped at a rectangular map edge and ignore mobile units', () => {
  const w = field()
  w.specs.LRrk = {} as World['specs'][string]
  w.objects.push({ id: 'LRrk', key: 'rock', x: 0, y: 0, z: 0, scale: 1, angle: 0 })
  w.units = [{ ...w.objects[0], player: 12, x: 4, y: 2, gold: 0 }]
  const { data, width, height } = surroundings(w).image
  assert.equal(width / height, w.cols / w.rows)
  assert.ok(data![0] > 0 && data![2] > 0)
  for (let y = 0; y < height; y++) assert.equal(data![4 * (y * width + width - 1)], 0)
  assert.equal(data![4 * (12 * width + 24)], 0)
  w.wet.fill(1)
  w.waterHeights.fill(0.3)
  assert.equal(surroundings(w).image.data![3], 255)
})

test('overview and far zoom suppress near detail independently of lighting and quality', () => {
  const scenery = new Scenery(field('Isnw'))
  const u = scenery.uniforms
  assert.equal(u.winter.value, true)
  scenery.update(5, true, false, 18)
  assert.equal(u.moon.value, 1)
  assert.equal(u.nearDetail.value, 1)
  scenery.update(6, true, false, 27)
  assert.ok(u.nearDetail.value > 0 && u.nearDetail.value < 1)
  scenery.update(7, true, false, 33)
  assert.equal(u.nearDetail.value, 0)
  scenery.enabled = false
  scenery.update(8, false, true, 10)
  assert.equal(u.nearDetail.value, 0)
  assert.equal(u.enhanced.value, false)
  assert.equal(u.moon.value, 0)
})

test('summer, village, city and snowy grass use distinct mixes without loading assets for stone', async () => {
  assert.deepEqual([...lawns.keys()].sort(), [
    'Ldrg',
    'Lgrd',
    'Lgrs',
    'Vgrs',
    'Vgrt',
    'Wgrs',
    'Wsng',
    'Yhdg',
  ])
  assert.equal(new Set([...lawns.values()].map((mix) => mix.join(','))).size, 8)
  assert.equal(await loadMeadow(['Isnw', 'Yrtl', 'Ldrt']), undefined)
})

test('each tree gets one stem and one matching crown at its original coordinates across block boundaries', () => {
  const w = field()
  const ids = ['LTlt', 'VTlt', 'WTst', 'WTtw', 'ITtw', 'YTct', 'JTct', 'YTft', 'FTtw', 'JTtw']
  for (const [i, id] of [...ids, 'LRrk'].entries()) {
    w.specs[id] = { treeTexture: i < ids.length ? 'tree' : undefined } as World['specs'][string]
    w.objects.push({ id, key: id, x: 13 + i, y: 1.5, z: 0.25 * i, scale: 1, angle: 0 })
  }
  const before = structuredClone(w.objects)
  const oak = new T.Texture(),
    fir = new T.Texture()
  const group = forest(
    w,
    { apply() {} },
    new Map([
      ['oak', oak],
      ['fir', fir],
    ]),
  )
  const stems = new Map<number, number[]>(),
    crowns = new Map<number, number[]>()
  for (const child of group.children) {
    assert.ok(child instanceof T.InstancedMesh)
    assert.ok(child.castShadow && child.receiveShadow)
    const map = child.material.map
    const batch = map ? crowns : stems
    for (let index = 0; index < child.count; index++) {
      const transform = new T.Matrix4()
      child.getMatrixAt(index, transform)
      const pos = new T.Vector3().setFromMatrixPosition(transform)
      const k = pos.x - 13
      assert.deepEqual(pos.toArray(), [13 + k, 1.5, 0.25 * k])
      assert.ok(!batch.has(k))
      batch.set(k, transform.elements)
      if (map) {
        assert.equal(map, [2, 3, 4].includes(k) ? fir : oak)
        const scale = new T.Vector3().setFromMatrixScale(transform)
        if ([5, 6, 7].includes(k)) assert.ok(scale.z > 2 * scale.x)
      }
    }
  }
  assert.deepEqual(
    [...crowns.keys()].sort(),
    ids.map((_, i) => i),
  )
  assert.deepEqual(crowns, stems)
  assert.deepEqual(w.objects, before)
})
