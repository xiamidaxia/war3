import * as T from 'three'
import { lawns } from './scenery/meadow'
import { water } from './water'
import type { Atmosphere } from './atmosphere'
import type { Art } from './art'

// Draw one complete tile, then alpha masks for higher-priority terrain types.
export function terrain(scene: T.Object3D, art: Art, air: Atmosphere) {
  const w = art.world,
    stride = w.cols + 1
  const walls = new Set(w.cliffs.map((c) => c.y * stride + c.x))
  const surfaces = new Map<string, typeof w.cliffs>()
  for (const c of w.cliffs) {
    if (!surfaces.has(c.surface)) surfaces.set(c.surface, [])
    surfaces.get(c.surface)!.push(c)
  }
  for (const [surface, group] of surfaces) {
    const xyz: number[] = [],
      uv: number[] = [],
      normal: number[] = []
    for (const { x, y, key, base, rise } of group) {
      const i = y * stride + x,
        h = w.ground
      for (const geo of art.model(key).geosets)
        for (const v of geo.faces) {
          const a = 3 * v,
            b = 2 * v,
            tx = 1 + geo.vertices[a] / 128,
            ty = geo.vertices[a + 1] / 128
          const south = h[i] * (1 - tx) + h[i + 1] * tx,
            north = h[i + stride] * (1 - tx) + h[i + stride + 1] * tx
          const delta = geo.vertices[a + 2] / 128
          // At the end of a cliff, match the neighbouring slope's straight
          // edge instead of leaving a gap under the curved wall profile.
          const joinsSlope =
            rise &&
            ((tx < 0.0001 && !walls.has(i - 1)) ||
              (tx > 0.9999 && !walls.has(i + 1)) ||
              (ty < 0.0001 && !walls.has(i - stride)) ||
              (ty > 0.9999 && !walls.has(i + stride)))
          const surfaceHeight = south * (1 - ty) + north * ty
          const z = rise
            ? joinsSlope
              ? surfaceHeight
              : base + delta * rise
            : base + delta + surfaceHeight
          xyz.push(x + tx, y + ty, z)
          normal.push(geo.normals[a], geo.normals[a + 1], geo.normals[a + 2])
          uv.push(geo.uvSets[0][b], geo.uvSets[0][b + 1])
        }
    }
    const wall = new T.BufferGeometry()
    wall.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
    wall.setAttribute('normal', new T.Float32BufferAttribute(normal, 3))
    wall.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    const cliff = new T.Mesh(
      wall,
      new T.MeshLambertMaterial({ map: art.texture(surface), side: T.DoubleSide }),
    )
    air.apply(cliff.material, 'land')
    cliff.castShadow = cliff.receiveShadow = true
    scene.add(cliff)
  }
  const batches = Array.from({ length: w.terrain.length * 2 }, () => ({
    pos: [] as number[],
    uv: [] as number[],
    n: [] as number[],
  }))
  const tiles = w.terrain.map((id) => art.texture(id))

  const normals = Array.from(w.height, (_, i) =>
    new T.Vector3(
      w.height[i - 1] - w.height[i + 1] || 0,
      w.height[i - stride] - w.height[i + stride] || 0,
      2,
    ).normalize(),
  )
  for (let y = 0; y < w.rows; y++)
    for (let x = 0; x < w.cols; x++) {
      const i = y * stride + x,
        indices = [i, i + 1, i + stride, i + stride + 1]
      if (walls.has(i)) continue
      const heights = w.workshop && indices.map((k) => w.height[k])
      const steep = heights && Math.max(...heights) - Math.min(...heights) >= 0.9999
      const types = steep ? [3, 3, 3, 3] : indices.map((k) => w.tile[k])
      const stack = [...new Set(types)].sort((a, b) => a - b)
      stack.forEach((id, layer) => {
        const batch = batches[id + (layer ? tiles.length : 0)],
          v = w.variation[i]
        const cols = art.canvas(w.terrain[id]).width > art.canvas(w.terrain[id]).height ? 8 : 4
        let tile = cols === 8 ? (v < 16 ? 16 + v : v === 16 ? 15 : 0) : v === 0 ? 0 : 15
        if (layer) tile = types.reduce((bits, type, j) => bits | (type === id ? [2, 1, 8, 4][j] : 0), 0)
        const tx = (tile % 4) + (tile >= 16 ? 4 : 0),
          ty = (tile % 16) >> 2
        for (const k of [0, 1, 2, 2, 1, 3]) {
          const u = k % 2,
            d = k >> 1,
            a = indices[k]
          batch.pos.push(x + u, y + d, w.height[a])
          batch.n.push(...normals[a].toArray())
          batch.uv.push((tx + 0.012 + u * 0.976) / cols, (ty + 0.988 - d * 0.976) / 4)
        }
      })
    }
  batches.forEach((b, i) => {
    if (!b.pos.length) return
    const g = new T.BufferGeometry(),
      overlay = i >= tiles.length
    g.setAttribute('position', new T.Float32BufferAttribute(b.pos, 3))
    g.setAttribute('normal', new T.Float32BufferAttribute(b.n, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(b.uv, 2))
    const mat = new T.MeshLambertMaterial({
      map: tiles[i % tiles.length],
      transparent: overlay,
      depthWrite: !overlay,
    })
    // Break up the masks of natural tiles, keeping laid paving and masonry straight.
    const tile = w.terrain[i % tiles.length]
    if (air.scenery?.grass && lawns.has(tile)) air.apply(mat, 'lawn', tile)
    else air.apply(mat, air.scenery && /^[LV]dr[tro]$/.test(tile) ? 'soil' : 'land')
    const mesh = new T.Mesh(g, mat)
    mesh.receiveShadow = true
    mesh.renderOrder = i - 20
    scene.add(mesh)
  })
  return water(scene, art, air)
}
