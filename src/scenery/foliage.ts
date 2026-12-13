import * as T from 'three'
import { elevation, type World } from '../data'
import type { Atmosphere } from '../atmosphere'

type Habit = 'meadow' | 'flowers' | 'rushes'
type Plant = {
  x: number
  y: number
  z: number
  width: number
  height: number
  angle: number
  habit: Habit
}

// Root positions are fixed in map coordinates. Sample the same diagonal used by
// the ground mesh and keep the taller silhouettes off roads, cliffs and fords.
export function scatter(w: World, place: (plant: Plant) => void) {
  const grasses = w.terrain.map((id) => +/^[LV]gr[sdt]$/.test(id))
  if (!grasses.some(Boolean)) return
  const stride = w.cols + 1
  const cliffs = new Set(w.cliffs.map(({ x, y }) => x + y * stride))
  let seed = 2145
  const random = () => {
    seed = Math.imul(seed, 1664525) + 1013904223
    return (seed >>> 0) / 4294967296
  }
  for (let j = 0; j < w.rows; j++)
    for (let i = 0; i < w.cols; i++) {
      const k = i + j * stride
      if (cliffs.has(k)) continue
      const ids = [k, k + 1, k + stride, k + stride + 1]
      const cover = ids.map((index) => grasses[w.tile[index]])
      const wet = ids.some((index) => w.wet[index])
      if (!cover.some(Boolean)) continue
      const patch = random()
      const count = 2 + Math.floor(patch * patch * 13)
      const blooms = random() < 0.14
      for (let n = 0; n < count; n++) {
        const u = random(),
          v = random(),
          x = i + u,
          y = j + v
        const sample = (a: number, b: number, c: number, d: number) =>
          u + v <= 1 ? (1 - u - v) * a + u * b + v * c : (1 - v) * b + (1 - u) * c + (u + v - 1) * d
        if (sample(cover[0], cover[1], cover[2], cover[3]) < 0.47) continue
        const z = elevation(w, x, y)
        const h = w.waterHeights
        const depth = wet ? sample(h[k], h[k + 1], h[k + stride], h[k + stride + 1]) - z : -1
        if (depth > 0.048) continue
        const bank = depth > -0.11
        const habit = bank ? 'rushes' : blooms && random() < 0.32 ? 'flowers' : 'meadow'
        const scale = 0.54 + random() * 0.62
        place({
          x,
          y,
          z,
          habit,
          angle: random() * Math.PI * 2,
          width: (bank ? 0.34 : 0.24) * scale,
          height: (bank ? 0.53 : habit === 'flowers' ? 0.24 : 0.105 + patch * 0.105) * scale,
        })
      }
    }
}

// Bent, tapering blades share one mesh per species. Base and tip colours also
// provide a little self-shading where blades meet, without extra shadow passes.
function tuft(habit: Habit) {
  const points: number[] = [],
    colors: number[] = [],
    indices: number[] = []
  const vertex = (x: number, y: number, z: number, color: number) => {
    points.push(x, y, z)
    colors.push(...new T.Color(color).toArray())
    return points.length / 3 - 1
  }
  const bank = habit === 'rushes'
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4,
      dx = Math.cos(a),
      dy = Math.sin(a)
    const r = 0.11 + (0.34 * (i % 4)) / 3
    const h = 1.13 - r * 1.2 + 0.12 * Math.sin(4 * i)
    const width = bank ? 0.047 : 0.076
    const blade = (d: number, w: number, z: number, color: number) =>
      vertex(dx * d - dy * w, dy * d + dx * w, z, color)
    const base = blade(r, -width, -0.13, 0x365e2b)
    blade(r, width, -0.13, 0x3b682e)
    blade(r * 1.28, -width * 0.62, h * 0.62, bank ? 0x859548 : 0x669330)
    blade(r * 1.28, width * 0.62, h * 0.62, bank ? 0x648343 : 0x6d9936)
    blade(r * 1.76 + 0.11, 0, h, i % 3 ? 0xb8c95d : 0x80b03e)
    indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3, base + 2, base + 3, base + 4)
  }
  if (habit === 'flowers')
    for (let i = 0; i < 3; i++) {
      const x = Math.cos(i * 2.4) * 0.37,
        y = Math.sin(i * 2.4) * 0.37,
        h = 0.82 + i * 0.14
      const stem = vertex(x - 0.028, y, 0.1, 0x345515)
      vertex(x + 0.028, y, 0.1, 0x345515)
      const top = vertex(x + 0.08, y, h, 0xffb224)
      indices.push(stem, stem + 1, top)
      for (let j = 0; j < 5; j++) {
        const petal = (a: number) =>
          vertex(
            x + 0.08 + 0.18 * Math.cos(a),
            y + 0.18 * Math.sin(a),
            h + 0.063,
            i ? 0xfff5de : 0xffc936,
          )
        indices.push(top, petal(j * 1.257), petal(j * 1.257 + 0.94))
      }
    }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}

export function foliage(w: World, air: Atmosphere) {
  const group = new T.Group()
  const clumps = new Map<string, Plant[]>()
  const lights: number[] = []
  scatter(w, (plant) => {
    if (plant.habit !== 'meadow' && plant.angle < 1.35) lights.push(plant.x, plant.y, plant.z)
    const key = [plant.habit, Math.floor(plant.x / 12), Math.floor(plant.y / 12)].join('/')
    if (!clumps.has(key)) clumps.set(key, [])
    clumps.get(key)!.push(plant)
  })
  const shapes = { meadow: tuft('meadow'), rushes: tuft('rushes'), flowers: tuft('flowers') }
  const mat = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })
  air.apply(mat, 'grass')
  const transform = new T.Matrix4(),
    scale = new T.Vector3()
  for (const list of clumps.values()) {
    const mesh = new T.InstancedMesh(shapes[list[0].habit], mat, list.length)
    list.forEach(({ x, y, z, angle, width, height }, i) => {
      transform
        .makeRotationZ(angle)
        .scale(scale.set(width, width, height))
        .setPosition(x, y, z)
      mesh.setMatrixAt(i, transform)
    })
    mesh.receiveShadow = true
    group.add(mesh)
  }
  const glow = fireflies(lights, air)
  group.add(glow)
  return { group, glow }
}

// A single draw for the little lights above the meadow. Sample the live
// sight mask at their moving positions so they never glow through black fog.
function fireflies(roots: number[], air: Atmosphere) {
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(roots, 3))
  const u = air.scenery!.uniforms
  const mat = new T.ShaderMaterial({
    uniforms: {
      sight: { value: air.sight },
      worldSize: { value: new T.Vector2(air.vision.width / 2, air.vision.height / 2) },
      time: u.breeze,
      detail: u.nearDetail,
      height: { value: 1 },
    },
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: `
      uniform float time, height, detail;
      uniform sampler2D sight;
      uniform vec2 worldSize;
      varying float glow;
      void main(){
        float phase=dot(position.xy,vec2(17.3,31.8));
        vec3 p=position+.26*vec3(sin(.81*time+phase),cos(.63*time+phase),1.5+.52*sin(1.41*time+phase));
        float seen=texture2D(sight,p.xy/worldSize).r;
        glow=detail*smoothstep(.62,1.,seen)*smoothstep(-.6,.94,sin(time*1.66+phase));
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
        gl_PointSize=clamp(.36*height/gl_Position.w,1.,66.);
      }`,
    fragmentShader: `
      varying float glow;
      void main(){
        vec2 p=gl_PointCoord-.5;
        float r=dot(p,p);
        float a=glow*(exp(-r*365.)+.27*exp(-r*23.));
        gl_FragColor=vec4(1.,.87,.32,a);
      }`,
  })
  const lights = new T.Points(g, mat)
  lights.renderOrder = 4
  lights.onBeforeRender = (renderer) => {
    mat.uniforms.height.value = renderer.domElement.height
  }
  return lights
}
