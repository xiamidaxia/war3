import * as T from 'three'
import { clamp } from './data'
import type { Art } from './art'
import type { Atmosphere } from './atmosphere'

// Intersect the ground with the local water surface, using each corner's signed depth.
export function water(scene: T.Object3D, art: Art, air: Atmosphere) {
  const w = art.world,
    stride = w.cols + 1
  const frames = w.waterFrames.map((key) => art.texture(key))
  const pos: number[] = [],
    uv: number[] = [],
    depths: number[] = [],
    colors: number[] = []
  const coast: number[] = [],
    coords: number[] = [],
    seeds: number[] = []
  const shore = art.model('Shoreline')
  const emitter = shore.particleEmitters2[0]
  const foam = art.texture(shore.textures[emitter.textureId].path)
  function bank(a: T.Vector3, b: T.Vector3, c: T.Vector3, z: number) {
    const cut: T.Vector3[] = []
    const line = -0.075
    for (const [p, q] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      if (p.z < line === q.z < line) continue
      cut.push(p.clone().lerp(q, (line - p.z) / (q.z - p.z)))
    }
    if (cut.length !== 2) return
    const [p, q] = cut,
      d = q.clone().sub(p)
    if (d.length() < 0.01) return
    const outward = new T.Vector3(-d.y, d.x, 0).normalize()
    const dry = [a, b, c].find((v) => v.z > line) || a
    if (outward.dot(dry.clone().sub(p)) > 0) outward.negate()
    const mid = p.clone().lerp(q, 0.5)
    const phase = mid.x * 1.1 + mid.y * 0.77
    const span = Math.max(0.22, d.length()) * 0.76
    d.normalize()
    for (const [u, v] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [1, 1],
      [0, 1],
      [0, 0],
    ]) {
      const pt = mid
        .clone()
        .addScaledVector(d, (u * 2 - 1) * span)
        .addScaledVector(outward, (v - 0.34) * 0.88)
      coast.push(pt.x, pt.y, z + 0.018)
      coords.push(u, v)
      seeds.push(phase)
    }
  }
  for (let y = 0; y < w.rows; y++)
    for (let x = 0; x < w.cols; x++) {
      const i = y * stride + x,
        ids = [i, i + 1, i + stride, i + stride + 1]
      if (!ids.some((k) => w.wet[k]) || ids.every((k) => w.height[k] > w.waterHeights[k])) continue
      const points = ids.map(
        (k, n) => new T.Vector3(x + (n % 2), y + (n >> 1), w.height[k] - w.waterHeights[k]),
      )
      for (const n of [0, 1, 2, 2, 1, 3]) {
        const p = points[n],
          depth = -p.z * 128
        if (air.scenery) depths.push(-p.z)
        pos.push(p.x, p.y, w.waterHeights[ids[n]])
        uv.push(p.x / 2, p.y / 2)
        const idx = depth <= 64 ? 0 : 2,
          ratio = clamp(idx ? (depth - 64) / 8 : (depth - 10) / 54, 0, 1)
        const [r, g, b, a] = w.waterColors[idx].map((lo, j) =>
          T.MathUtils.lerp(lo, w.waterColors[idx + 1][j], ratio),
        )
        const color = new T.Color(r, g, b).convertSRGBToLinear()
        colors.push(color.r, color.g, color.b, a)
      }
      const z = ids.reduce((sum, k) => sum + w.waterHeights[k], 0) / 4
      bank(points[0], points[1], points[2], z)
      bank(points[2], points[1], points[3], z)
    }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  if (air.scenery) g.setAttribute('depthBelow', new T.Float32BufferAttribute(depths, 1))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 4))
  const mat = new T.MeshBasicMaterial({
    map: frames[0],
    transparent: true,
    vertexColors: true,
    depthWrite: false,
  })
  air.apply(mat, 'water')
  const sea = new T.Mesh(g, mat)
  sea.renderOrder = 2
  scene.add(sea)
  const fg = new T.BufferGeometry()
  fg.setAttribute('position', new T.Float32BufferAttribute(coast, 3))
  fg.setAttribute('uv', new T.Float32BufferAttribute(coords, 2))
  fg.setAttribute('wavePhase', new T.Float32BufferAttribute(seeds, 1))
  const fm = new T.MeshBasicMaterial({
    map: foam,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
  })
  fm.forceSinglePass = true
  air.apply(fm, 'foam')
  const base = fm.onBeforeCompile,
    clock = { value: 0 }
  fm.onBeforeCompile = (shader, r) => {
    base(shader, r)
    shader.uniforms.waveTime = clock
    shader.vertexShader =
      'attribute float wavePhase; varying float phase;\n' +
      shader.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\nphase=wavePhase;')
    shader.fragmentShader =
      'uniform float waveTime; varying float phase;\n' +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
      float crest=sin(waveTime+phase);
      vec2 coord=vMapUv+vec2(0.,.09*crest);
      vec4 particle=texture2D(map,coord);
      diffuseColor.rgb=mix(particle.rgb,vec3(.32,.73,1.),.52);
      diffuseColor.a*=particle.a*(.44+.31*crest)*smoothstep(.0,.12,min(coord.y,1.-coord.y));
    `,
      )
  }
  const waves = new T.Mesh(fg, fm)
  waves.renderOrder = 3
  scene.add(waves)
  return (time: number) => {
    clock.value = (time * Math.PI * 2) / emitter.lifeSpan
    mat.map = frames[Math.floor(time * w.waterRate) % frames.length]
  }
}
