import * as T from 'three'
import type { Atmosphere } from '../atmosphere'
import type { Point, World } from '../data'
import { forestAtlas, randomSource } from './forest-atlas'
import { treeModel, type Species } from './forest-model'

type Tree = Point & { matrix: T.Matrix4; color: T.Color; removed: boolean }
type Batch = { mesh: T.InstancedMesh; trees: Tree[]; near: T.BufferGeometry; far?: T.BufferGeometry }

function speciesOf(texture: string, variant: number): Species {
  if (/snow|winter|ice/i.test(texture)) return variant < 0.47 ? 'spruce' : 'fir'
  if (/fall/i.test(texture)) return 'autumn'
  if (/ruins/i.test(texture)) return 'evergreen'
  return variant < 0.27 ? 'evergreen' : variant < 0.48 ? 'cedar' : variant < 0.76 ? 'grove' : 'oak'
}

// Narrow the overhang where a crown would otherwise hide the road behind it
// from the low southern camera. Keep the trunk exactly at its authored point.
function verge(world: World, p: Point) {
  if (world.mapId !== 'vale') return false
  const x = Math.round(p.x),
    y = Math.round(p.y)
  for (let j = 0; j <= 2; j++) {
    for (let i = -1; i <= 1; i++) {
      if (world.tile[(y + j) * (world.cols + 1) + x + i] === 0) return true
    }
  }
  return false
}

// Run the identical deformation in the colour and shadow passes. Direction
// is world-space so randomly rotated instances still bend with the meadow.
function wind(material: T.MeshLambertMaterial | T.MeshDepthMaterial, clock: T.IUniform<number>) {
  const apply = material.onBeforeCompile
  const key = material.customProgramCacheKey()
  material.customProgramCacheKey = () => key + '-forest'
  material.onBeforeCompile = (shader, renderer) => {
    apply.call(material, shader, renderer)
    shader.uniforms.treeTime = clock
    shader.vertexShader =
      'uniform float treeTime; attribute float leafFlex; varying float vLeafFlex;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        vLeafFlex=leafFlex;
        vec2 rootXY=instanceMatrix[3].xy;
        float gust=sin(.73*treeTime - dot(rootXY,vec2(.22,.08)));
        float wave=sin(1.6*treeTime - dot(rootXY,vec2(.75,.23)));
        float flutter=sin(treeTime*3.8 + dot(position,vec3(5.,8.,3.)) + dot(rootXY,vec2(3.,2.)));
        float sway=.010*position.z*max(0.,position.z)*(.32+.46*wave+.22*gust);
        vec2 flow=(sway+.014*leafFlex*flutter)*vec2(1.,.35);
        vec2 axisX=instanceMatrix[0].xy,axisY=instanceMatrix[1].xy;
        transformed.x+=dot(flow,axisX)/max(.001,dot(axisX,axisX));
        transformed.y+=dot(flow,axisY)/max(.001,dot(axisY,axisY));
        transformed.z+=.011*leafFlex*flutter;
      `,
      )
    if (material instanceof T.MeshLambertMaterial) {
      shader.fragmentShader =
        'varying float vLeafFlex;\n' +
        shader.fragmentShader
          .replace(
            '#include <normal_fragment_begin>',
            `
          #include <normal_fragment_begin>
          if(vLeafFlex>0.) normal=normalize(vNormal);
        `,
          )
          .replace(
            '#include <opaque_fragment>',
            `
          // A warm, thin transmitted edge on leaves facing away from the eye.
          float rim=1.-abs(dot(normal,normalize(vViewPosition)));
          outgoingLight+=diffuseColor.rgb*vLeafFlex*(.066+rim*rim*.25)*vec3(1.16,1.05,.83);
          #include <opaque_fragment>
        `,
          )
    }
  }
}

export class Forest {
  private atlas = forestAtlas()
  private material = new T.MeshLambertMaterial({
    map: this.atlas,
    alphaTest: 0.38,
    vertexColors: true,
    side: T.DoubleSide,
  })
  private depth = new T.MeshDepthMaterial({
    map: this.atlas,
    alphaTest: 0.38,
    depthPacking: T.RGBADepthPacking,
    side: T.DoubleSide,
  })
  private clock = { value: 0 }
  private group = new T.Group()
  private batches = new Map<Species, Batch>()
  private lastWindow = ''
  private distant = false
  constructor(
    scene: T.Scene,
    air: Pick<Atmosphere, 'apply'>,
    private world: World,
  ) {
    air.apply(this.material, 'object')
    wind(this.material, this.clock)
    wind(this.depth, this.clock)
    this.group.name = 'Forest'
    this.group.visible = false
    scene.add(this.group)
    this.rebuild()
  }
  // Cache transforms once per edit. Preserve species and tint when editing
  // unrelated props, with no dependence on array ordering or render time.
  rebuild() {
    const lists = new Map<Species, Tree[]>()
    for (const o of this.world.objects) {
      const spec = this.world.specs[o.id]
      if (!spec?.treeTexture) continue
      const random = randomSource(
        Math.imul(Math.round(o.x * 128), 73856093) ^ Math.imul(Math.round(o.y * 128), 19349663),
      )
      // Pockets of related trees instead of a regular checkerboard.
      const drift = 0.09 * Math.sin(o.x * 0.56 + o.y * 0.37) + 0.082 * Math.cos(o.y * 0.82 - o.x * 0.26)
      const species = speciesOf(spec.treeTexture, random() + drift)
      const tall = (spec.occluder ?? 0) > 2.25
      const edge = verge(this.world, o)
      const width = o.scale * (tall ? 0.71 : edge ? 0.83 : 1) * (0.86 + random() * 0.25)
      const height = o.scale * (tall ? 1.27 : edge ? 0.936 : 1) * (0.91 + random() * 0.199)
      const matrix = new T.Matrix4()
        .makeRotationZ(o.angle + random() * Math.PI * 2)
        .scale(new T.Vector3(width, width, height))
        .setPosition(o.x, o.y, o.z)
      const tint = random(),
        v = 0.86 + 0.28 * random()
      const color = new T.Color(0.76 + 0.42 * tint, 1.015, 0.91 + 0.29 * (1 - tint)).multiplyScalar(v)
      if (!lists.has(species)) lists.set(species, [])
      lists.get(species)!.push({ x: o.x, y: o.y, matrix, color, removed: false })
    }
    for (const { mesh, trees } of this.batches.values()) {
      mesh.count = 0
      trees.length = 0
    }
    for (const [species, trees] of lists) {
      let batch = this.batches.get(species)
      if (!batch || batch.mesh.instanceMatrix.count < trees.length) {
        const geometry = batch?.near ?? treeModel(species)
        if (batch) {
          batch.mesh.removeFromParent()
          batch.mesh.dispose()
        }
        const capacity = T.MathUtils.ceilPowerOfTwo(Math.max(16, trees.length))
        const mesh = new T.InstancedMesh(geometry, this.material, capacity)
        mesh.name = 'Canopy ' + species
        mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(capacity * 3), 3)
        mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
        mesh.instanceColor.setUsage(T.DynamicDrawUsage)
        mesh.customDepthMaterial = this.depth
        mesh.castShadow = mesh.receiveShadow = true
        mesh.frustumCulled = false
        mesh.count = 0
        this.group.add(mesh)
        batch = { mesh, trees, near: geometry, far: batch?.far }
        this.batches.set(species, batch)
      }
      batch.trees = trees
    }
    this.lastWindow = ''
  }
  remove(p: Point) {
    for (const { trees } of this.batches.values())
      for (const t of trees) if (t.x === p.x && t.y === p.y) t.removed = true
    this.lastWindow = ''
  }
  update(focus: Point, distance: number, enabled: boolean, time: number) {
    this.group.visible = enabled
    if (!enabled) return
    this.clock.value = time
    // Expand the camera window for tall trees and off-screen shadow casters.
    // Move it in two-tile steps so a stationary camera only updates a uniform.
    const aspect = typeof window === 'undefined' ? 1.8 : window.innerWidth / window.innerHeight
    const x = Math.round(focus.x * 0.5) * 2,
      y = Math.round(focus.y * 0.5) * 2
    const dx = Math.ceil(distance * 0.55 * aspect) + 6,
      dy = Math.ceil(distance * 0.72) + 5
    // Hysteresis avoids flickering on slow camera changes near the threshold.
    this.distant = distance > (this.distant ? 46 : 52)
    const key = [x, y, dx, dy, this.distant].join('/')
    if (key === this.lastWindow) return
    this.lastWindow = key
    for (const [species, batch] of this.batches) {
      const { mesh, trees } = batch
      mesh.geometry = this.distant ? (batch.far ??= treeModel(species, true)) : batch.near
      mesh.count = 0
      for (const t of trees) {
        if (t.removed || Math.abs(t.x - x) > dx || Math.abs(t.y - y) > dy) continue
        mesh.setMatrixAt(mesh.count, t.matrix)
        mesh.setColorAt(mesh.count++, t.color)
      }
      mesh.visible = mesh.count > 0
      if (!mesh.visible) continue
      for (const attr of [mesh.instanceMatrix, mesh.instanceColor!]) {
        attr.clearUpdateRanges()
        attr.addUpdateRange(0, mesh.count * attr.itemSize)
        attr.needsUpdate = true
      }
    }
  }
  dispose() {
    this.group.removeFromParent()
    for (const { mesh, near, far } of this.batches.values()) {
      mesh.dispose()
      near.dispose()
      far?.dispose()
    }
    this.batches.clear()
    this.material.dispose()
    this.depth.dispose()
    this.atlas.dispose()
  }
}
