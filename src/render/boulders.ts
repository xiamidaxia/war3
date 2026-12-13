import * as T from 'three'
import type { Atmosphere } from '../atmosphere'
import type { Prop, World } from '../data'
import { weather } from './weathering'

export const boulderPalette = {
  shale: [0x28252b, 0x635d58, 0x979084, 0xc0ac8a],
  slate: [0x232534, 0x525666, 0x848797, 0xb0b8c1],
  moss: [0x263728, 0x50602a, 0x7e8e43, 0x9eae5a],
  snow: [0x71849c, 0xa7c6d5, 0xe0eaf3, 0xfffdef],
}

type Point = T.Vector3
const mix = (a: Point, b: Point, t: number) => a.clone().lerp(b, t)

// Build a single stone and its spalls in local coordinates. Sharing the same
// inclined plane across slabs gives each cluster a distinct direction.
function outcrop(variant: number, frozen: boolean) {
  const positions: number[] = [],
    colors: number[] = []
  const stops = (hex: number[]) => hex.map((c) => new T.Color(c))
  const [root, face, crown, rim] = stops(variant % 2 ? boulderPalette.shale : boulderPalette.slate)
  const [shade, green, light, tip] = stops(frozen ? boulderPalette.snow : boulderPalette.moss)
  let seed = 3227 + variant * 12317
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const incline = 0.19 + random() * 0.29
  function triangle(a: Point, b: Point, c: Point, x: T.Color, y = x, z = x) {
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z)
    colors.push(x.r, x.g, x.b, y.r, y.g, y.b, z.r, z.g, z.b)
  }
  function slab(
    x: number,
    y: number,
    rx: number,
    ry: number,
    height: number,
    sides: number,
    growth = false,
  ) {
    const origin = new T.Vector3(x - rx * 0.19, y, height)
    const start = random()
    const profile = Array.from({ length: sides }, (_, i) => {
      const angle = start + ((i + random() * 0.32) * 2 * Math.PI) / sides
      const dx = rx * Math.cos(angle) * (0.79 + random() * 0.3)
      const dy = ry * Math.sin(angle) * (0.84 + random() * 0.23)
      const point = (r: number, z: number) =>
        new T.Vector3(
          x + r * dx - z * rx * 0.19,
          y + r * dy,
          z * (height - dx * incline + dy * 0.11) * (0.91 + random() * 0.14),
        )
      const base = point(1.08, -0.32)
      base.z = Math.min(-0.081, base.z)
      const edge = point(0.93 + random() * 0.15, 0.28 + random() * 0.19)
      const shoulder = point(0.75 + random() * 0.2, 0.77 + random() * 0.14)
      const cap = point(0.54 + random() * 0.19, 0.953)
      const moss = frozen ? 1 : Math.max(0, Math.sin(angle - start + 1.8 * variant) + random() * 0.58)
      return { base, edge, shoulder, cap, moss }
    })
    for (let i = 0; i < sides; i++) {
      const a = profile[i],
        b = profile[(i + 1) % sides]
      const flank = face.clone().multiplyScalar(0.78 + random() * 0.5)
      const top = crown.clone().multiplyScalar(0.82 + random() * 0.33)
      if (height < 0.15) {
        triangle(a.base, b.base, b.shoulder, root, root, flank)
        triangle(a.base, b.shoulder, a.shoulder, root, flank, flank)
        triangle(a.shoulder, b.shoulder, origin, flank, top, rim)
        continue
      }
      triangle(a.base, b.base, b.edge, root, root, flank)
      triangle(a.base, b.edge, a.edge, root, flank, flank)
      // A narrow weathered stratum runs across the exposed faces.
      const seam = flank.clone().lerp(root, 0.6)
      const u = mix(a.edge, a.shoulder, 0.101),
        v = mix(b.edge, b.shoulder, 0.101)
      triangle(a.edge, b.edge, v, seam)
      triangle(a.edge, v, u, seam)
      if (height > 0.3 && (i + variant) % 3 === 1) {
        const left = mix(u, v, 0.53),
          right = mix(u, v, 0.579)
        triangle(u, left, b.shoulder, flank, flank, top)
        triangle(left, right, b.shoulder, root)
        triangle(right, v, b.shoulder, crown, flank, top)
      } else triangle(u, v, b.shoulder, flank, flank, top)
      const lush = growth && a.moss + b.moss > 0.56
      const crest = lush ? light : rim
      if (lush) {
        // The boundary follows the broken edge of the stone, with little
        // tongues of moss hanging down the occasional shaded face.
        const mid = mix(a.shoulder, b.shoulder, 0.38 + 0.24 * random())
        const end = mix(mid, u, 0.12 + random() * 0.5)
        triangle(u, b.shoulder, mid, flank, top, top)
        triangle(u, end, a.shoulder, flank, top, top)
        triangle(a.shoulder, mid, a.cap, shade, green, crest)
        triangle(mid, b.shoulder, b.cap, green, shade, light)
        triangle(a.cap, mid, b.cap, light, green, tip)
        triangle(a.shoulder, end, mid, green, shade, green)
      } else {
        triangle(u, b.shoulder, a.shoulder, flank, top, top)
        triangle(a.shoulder, b.shoulder, b.cap, top, top, crest)
        triangle(a.shoulder, b.cap, a.cap, top, crest, top)
      }
      // Offset the crown and break its outer edge into chips and islands of
      // lichen. A lighter inner lip makes the fracture readable at a distance.
      const wedge = mix(mix(a.cap, b.cap, 0.48), origin, 0.25 + 0.21 * Math.sin(variant * 4 + i * 5))
      wedge.z += height * (0.02 + 0.04 * Math.sin(i * 18.06))
      const granite = top.clone().multiplyScalar(0.79)
      triangle(a.cap, b.cap, wedge, crest, lush ? tip : top, lush ? light : rim)
      triangle(a.cap, wedge, origin, top, lush ? green : granite, lush ? light : crown)
      triangle(wedge, b.cap, origin, lush ? green : top, lush ? light : granite, lush ? light : crown)
    }
  }
  slab(-0.068, 0.058, 0.386, 0.342, 0.61 + random() * 0.073, 8, true)
  slab(0.26, -0.09, 0.258, 0.253, 0.31 + random() * 0.13, 7, variant !== 1)
  slab(-0.211, -0.244, 0.191, 0.156, 0.19 + random() * 0.11, 6, frozen)
  for (let i = 0; i < 5; i++) {
    const a = Math.PI * 1.19 + i * 0.716 + random() * 0.28
    const r = 0.403 + random() * 0.08
    const s = 0.048 + random() * 0.067
    slab(r * Math.cos(a), r * Math.sin(a), s, s * 0.77, s * 1.07, 5)
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  // Preserve creases, but round the transition across broad adjacent faces.
  const normals = geometry.attributes.normal
  const groups = new Map<string, number[]>()
  for (let i = 0; i < normals.count; i++) {
    const key = positions.slice(i * 3, i * 3 + 3).join(',')
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(i)
  }
  for (const indices of groups.values()) {
    const samples = indices.map((i) => new T.Vector3().fromBufferAttribute(normals, i))
    indices.forEach((i, j) => {
      const n = samples[j],
        avg = n.clone()
      for (const neighbour of samples) if (n.dot(neighbour) > 0.38) avg.add(neighbour)
      const soft = n.clone().lerp(avg.normalize(), 0.68).normalize()
      normals.setXYZ(i, soft.x, soft.y, soft.z)
    })
  }
  return geometry
}

/** At most four instanced draws. Edits update the instance buffers in place. */
export function addBoulders(scene: T.Scene, world: World, air: Pick<Atmosphere, 'apply'>) {
  const batches: Prop[][] = [[], [], [], []]
  const meshes: T.InstancedMesh[] = []
  const frozen = world.terrain.some((id) => id === 'Isnw' || id === 'Wsnw')
  const material = new T.MeshPhongMaterial({
    vertexColors: true,
    side: T.DoubleSide,
    specular: 0x181a20,
    shininess: 9,
  })
  air.apply(material, 'object')
  const transform = new T.Matrix4(),
    scale = new T.Vector3(),
    tint = new T.Color()
  let disposed = false
  function rebuild() {
    if (disposed) return
    for (const p of world.objects) {
      if (p.id !== 'LRrk') continue
      const seed =
        Math.imul(Math.round(p.x * 137), 0x7feb352d) ^ Math.imul(Math.round(p.y * 181), 0x85ebca77)
      batches[seed >>> 30].push(p)
    }
    for (const [variant, batch] of batches.entries()) {
      let mesh = meshes[variant]
      if (!batch.length && !mesh) continue
      if (!mesh || mesh.instanceMatrix.count < batch.length) {
        const model = mesh?.geometry ?? outcrop(variant, frozen)
        if (!mesh) weather(model, material, 'granite')
        mesh?.removeFromParent()
        mesh?.dispose()
        const capacity = T.MathUtils.ceilPowerOfTwo(Math.max(16, batch.length))
        meshes[variant] = mesh = new T.InstancedMesh(model, material, capacity)
        mesh.name = 'Boulders/' + variant
        mesh.castShadow = mesh.receiveShadow = true
        mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
        mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(capacity * 3), 3)
        mesh.instanceColor.setUsage(T.DynamicDrawUsage)
        scene.add(mesh)
      }
      mesh.count = batch.length
      mesh.visible = mesh.count > 0
      mesh.boundingBox = mesh.boundingSphere = null
      if (!mesh.visible) continue
      for (let i = 0; i < batch.length; i++) {
        const p = batch[i]
        transform.makeRotationZ(p.angle).scale(scale.setScalar(p.scale)).setPosition(p.x, p.y, p.z)
        mesh.setMatrixAt(i, transform)
        const value = 0.91 + 0.12 * Math.sin(p.x * 12.64 - p.y * 7.491)
        mesh.setColorAt(i, tint.setRGB(value, value * 1.015, 0.67 + 0.33 * value))
      }
      for (const attribute of [mesh.instanceMatrix, mesh.instanceColor!]) {
        attribute.clearUpdateRanges()
        attribute.addUpdateRange(0, mesh.count * attribute.itemSize)
        attribute.needsUpdate = true
      }
      batch.length = 0
    }
  }
  function dispose() {
    if (disposed) return
    disposed = true
    for (const mesh of meshes) {
      if (!mesh) continue
      mesh.removeFromParent()
      mesh.dispose()
      mesh.geometry.dispose()
    }
    meshes.length = 0
    material.dispose()
  }
  rebuild()
  return { rebuild, dispose }
}
