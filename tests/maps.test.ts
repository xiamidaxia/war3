import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { type MapEntry, type World, dist, elevation } from '../src/data'
import { Game } from '../src/game'
import { minimap } from '../src/minimap'
import { cell, center } from '../src/path'
import { Visibility, blur } from '../src/visibility'

const require = createRequire(import.meta.url)
const { findMap, installedMaps } = require('../electron/maps.cjs')
const { loadWorld } = require('../electron/data.cjs')

test('Lost Temple aliases refer to the classic map, and only catalog entries can be opened', () => {
  for (const name of ['LT', 'losttemp', 'Lost Temple']) assert.equal(findMap(name).id, 'lt')
  assert.notEqual(findMap('lt').file, findMap('lt-tft').file)
  assert.throws(() => loadWorld(false, '../Maps/(4)LostTemple.w3m'), /未知/)
})

test('rectangular fog smoothing preserves row and column boundaries', () => {
  const input = new Uint8Array(5 * 3)
  input[4] = 255
  assert.deepEqual([...blur(input, 5, 1)], [0, 0, 0, 57, 113, 0, 0, 0, 28, 57, 0, 0, 0, 0, 0])
})

for (const map of installedMaps() as MapEntry[]) {
  test(map.id + ' loads terrain, minimap, spawns, line of sight and accessible resources', () => {
    const w: World = loadWorld(false, map.id)
    assert.equal(w.mapId, map.id)
    assert.equal(w.starts.length, map.players)
    assert.equal(w.height.length, (w.cols + 1) * (w.rows + 1))
    assert.equal(w.waterHeights.length, w.height.length)
    assert.equal(w.grid.length, w.cols * w.rows * 16)
    assert.equal(w.shadow.length, w.grid.length)
    assert.ok(w.tile.every((i) => !!w.textures[w.terrain[i]]))
    assert.ok(w.cliffs.every((c) => w.models[c.key] && w.textures[c.surface]))
    assert.ok(w.units.some((o) => o.player === 12))
    assert.ok(w.objects.every((o) => w.models[o.key]))
    if (map.id === 'lt' || map.id === 'lt-tft') {
      assert.equal(w.cols, 160)
      assert.equal(w.rows, 160)
      assert.equal(w.units.filter((o) => o.id === 'ngol').length, 12)
      assert.ok(w.units.some((o) => o.id === 'nfoh'))
      assert.equal(w.terrain.includes('Isnw'), map.id === 'lt-tft')
    }
    const sight = new Visibility(w)
    const mini = minimap(w, 420)
    const game = new Game(w)
    for (const start of w.starts) {
      const index = cell(start, game.grid.width)
      assert.ok(dist(start, center(index, game.grid.width)) < 0.18)
      assert.ok(dist(start, mini.unproject(mini.project(start))) < 1e-6)
      assert.ok(Number.isFinite(elevation(w, start.x, start.y)))
      sight.update('exploring', [start], 8)
      assert.ok(sight.sees(start))
      assert.ok(w.starts.every((s) => s === start || !sight.sees(s)))
    }
    const nearest = [...game.sources].sort((a, b) => dist(a, game.home) - dist(b, game.home))
    const mine = nearest.find((o) => o.id === 'ngol')!
    const tree = nearest.find((o) => o.spec.treeTexture)!
    assert.ok(w.textures[tree.spec.treeTexture!])
    game.harvest(game.units[0], mine)
    game.harvest(game.units[4], tree)
    for (let i = 0; i < 1200; i++) game.tick(1 / 30)
    assert.ok(game.gold > 1200 && game.wood > 600)
  })
}
