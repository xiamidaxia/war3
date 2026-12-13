import * as T from 'three'
import type { Atmosphere } from '../atmosphere'
import type { Prop, World } from '../data'

// Scale the two meshes to each tileset's original silhouette. In particular,
// town trees are tall and narrow, often squeezed between walls and roads.
type Profile = { kind: 'oak' | 'fir'; width: number; height: number; autumn?: boolean }
const profiles: Record<string, Profile> = {
  LTlt: { kind: 'oak', width: 0.95, height: 1 },
  VTlt: { kind: 'oak', width: 1, height: 0.94 },
  WTst: { kind: 'fir', width: 0.95, height: 0.86 },
  WTtw: { kind: 'fir', width: 1.09, height: 1 },
  ITtw: { kind: 'fir', width: 1.14, height: 1 },
  YTct: { kind: 'oak', width: 0.56, height: 1.43 },
  JTct: { kind: 'oak', width: 0.56, height: 1.43 },
  YTft: { kind: 'oak', width: 0.56, height: 1.43, autumn: true },
  FTtw: { kind: 'oak', width: 1.09, height: 1.13, autumn: true },
  JTtw: { kind: 'oak', width: 1.09, height: 1.13 },
}
const profile = (id: string) => profiles[id] ?? profiles.LTlt

const leaves = {
  oak: new URL('./oak.png', import.meta.url).href,
  fir: new URL('./fir.png', import.meta.url).href,
}

export async function loadBranches(w: World) {
  const loader = new T.TextureLoader()
  const kinds = new Set(
    w.objects.filter((o) => w.specs[o.id].treeTexture).map((o) => profile(o.id).kind),
  )
  const textures = new Map<keyof typeof leaves, T.Texture>()
  await Promise.all(
    [...kinds].map(async (kind) => {
      const map = await loader.loadAsync(leaves[kind])
      map.colorSpace = T.SRGBColorSpace
      map.anisotropy = 4
      textures.set(kind, map)
    }),
  )
  return textures
}

// Geometry is in terrain cells, Z up. The flared foot starts below the ground
// so the trunk stays planted on grades. Each ring is [height, radius, lean].
function trunk(fir: boolean) {
  const xyz: number[] = [],
    rgb: number[] = [],
    indices: number[] = []
  function limb(angle: number, rings: number[][], sides: number) {
    const start = xyz.length / 3
    const dx = Math.cos(angle),
      dy = Math.sin(angle)
    rings.forEach(([z, r, d], j) => {
      for (let i = 0; i < sides; i++) {
        const a = (2 * Math.PI * i) / sides
        const radius = r * (1 + 0.13 * Math.sin(8 * a + j * 0.37))
        xyz.push(d * dx + Math.cos(a) * radius, d * dy + Math.sin(a) * radius, z)
        const value = (0.68 + 0.3 * Math.cos(5 * a)) * (j === 0 ? 0.48 : 1)
        rgb.push(0.26 * value, 0.118 * value, 0.049 * value)
        if (!j) continue
        const k = start + j * sides + i,
          next = start + j * sides + ((i + 1) % sides)
        indices.push(k - sides, next - sides, k, k, next - sides, next)
      }
    })
  }
  limb(
    0.8,
    [
      [-0.18, 0.24, 0],
      [0.12, 0.136, 0],
      [0.66, 0.104, 0.028],
      [1.24, 0.084, 0],
      [fir ? 2.26 : 1.85, 0.018, 0.03],
    ],
    10,
  )
  if (!fir)
    for (let i = 0; i < 4; i++) {
      const h = 0.54 + 0.091 * i
      limb(
        i * 2.4,
        [
          [h, 0.092, 0],
          [h + 0.3, 0.065, 0.245],
          [h + 0.61, 0.02, 0.38],
        ],
        5,
      )
    }
  const shape = new T.BufferGeometry()
  shape.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
  shape.setAttribute('color', new T.Float32BufferAttribute(rgb, 3))
  shape.setIndex(indices)
  shape.computeVertexNormals()
  return shape
}

// Count, height at the stem, reach, width and drop of each whorl.
// Each branch bends radially and across its width, independent of the camera.
function canopy(fir: boolean) {
  const tiers = fir
    ? [
        [8, 1.14, 0.86, 0.73, 0.62],
        [7, 1.47, 0.75, 0.71, 0.64],
        [7, 1.78, 0.59, 0.63, 0.6],
        [6, 2.05, 0.46, 0.54, 0.59],
        [5, 2.29, 0.32, 0.43, 0.55],
        [4, 2.51, 0.19, 0.29, 0.52],
      ]
    : [
        [7, 1.44, 0.81, 0.96, 0.63],
        [6, 1.78, 0.82, 0.98, 0.67],
        [5, 2.01, 0.74, 0.89, 0.58],
        [3, 2.14, 0.52, 0.76, 0.36],
      ]
  const xyz: number[] = [],
    uv: number[] = [],
    indices: number[] = []
  tiers.forEach(([count, top, reach, width, drop], layer) => {
    for (let i = 0; i < count; i++) {
      const a = layer * 2.4 + (2 * Math.PI * i) / count + 0.135 * Math.sin(i * 41 + layer * 13)
      const dx = Math.cos(a),
        dy = Math.sin(a)
      const length = reach * (1 + 0.109 * Math.sin(7 * a + layer))
      const base = top + (fir ? 0.057 : 0.095) * Math.cos(2.3 * a + layer)
      const start = xyz.length / 3
      for (let row = 0; row < 3; row++)
        for (let col = 0; col < 3; col++) {
          const v = row / 2,
            u = col - 1
          const radial = length * v - (fir ? 0.093 : 0.2) * (1 - v)
          const across = width * u * 0.5
          // Arch the broad leaves so the backs of the highest tufts
          // follow the crown instead of forming a flat ledge.
          const sag = fir ? drop * v ** 1.55 : drop * v * v + 0.145 * (1 - v) ** 3
          const z = base - sag - width * (fir ? 0.16 : 0.24) * u * u + across * 0.23 * Math.sin(a * 4)
          xyz.push(dx * radial - dy * across, dy * radial + dx * across, z)
          uv.push(col / 2, 1 - v)
          const k = start + row * 3 + col
          if (row < 2 && col < 2) indices.push(k, k + 3, k + 1, k + 1, k + 3, k + 4)
        }
    }
  })
  const shape = new T.BufferGeometry()
  shape.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
  shape.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  shape.setIndex(indices)
  shape.computeVertexNormals()
  return shape
}

export function forest(
  w: World,
  air: Pick<Atmosphere, 'apply'>,
  textures: Awaited<ReturnType<typeof loadBranches>>,
) {
  const group = new T.Group()
  const wood = new T.MeshLambertMaterial({ vertexColors: true })
  air.apply(wood, 'bark')
  for (const [kind, map] of textures) {
    const fir = kind === 'fir'
    const bark = trunk(fir),
      crown = canopy(fir)
    const leaf = new T.MeshLambertMaterial({ map, alphaTest: 0.36, side: T.DoubleSide })
    air.apply(leaf, 'tree')
    // Keep batches local so zooming in culls distant forests and their shadows.
    const blocks = new Map<string, Prop[]>()
    for (const o of w.objects) {
      if (!w.specs[o.id].treeTexture || profile(o.id).kind !== kind) continue
      const key = (o.x >> 4) + ',' + (o.y >> 4)
      if (!blocks.has(key)) blocks.set(key, [])
      blocks.get(key)!.push(o)
    }
    for (const trees of blocks.values()) {
      const stems = new T.InstancedMesh(bark, wood, trees.length)
      const crowns = new T.InstancedMesh(crown, leaf, trees.length)
      trees.forEach(({ id, x, y, z, angle, scale }, i) => {
        const { width, height, autumn } = profile(id)
        const seed = Math.sin(x * 73.12 + y * 43.45) * 155.4
        const t = seed - Math.floor(seed)
        const radius = scale * width
        const transform = new T.Matrix4()
          .makeRotationZ(angle + t * 2 * Math.PI)
          .scale(new T.Vector3(radius, radius, scale * height * (0.94 + 0.12 * t)))
          .setPosition(x, y, z)
        stems.setMatrixAt(i, transform)
        crowns.setMatrixAt(i, transform)
        const tint = autumn
          ? new T.Color(2.85, 0.25 + 0.47 * t, 0.27)
          : fir
            ? new T.Color(0.79, 0.88 + 0.19 * t, 1.15)
            : new T.Color(0.48 + 0.67 * t, 0.63 + 0.22 * t, 1.26 - 0.58 * t)
        crowns.setColorAt(i, tint)
      })
      for (const mesh of [stems, crowns]) {
        mesh.castShadow = mesh.receiveShadow = true
        group.add(mesh)
      }
    }
  }
  return group
}
