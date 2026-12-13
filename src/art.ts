import * as T from 'three'
import Model from 'mdx-m3-viewer/dist/cjs/parsers/mdlx/model'
import { BlpImage } from 'mdx-m3-viewer/dist/cjs/parsers/blp/image'
import type { Animation } from 'mdx-m3-viewer/dist/cjs/parsers/mdlx/animations'
import type { World } from './data'

export class Art {
  canvases = new Map<string, HTMLCanvasElement>()
  maps = new Map<string, T.Texture>()
  models = new Map<string, Model>()
  constructor(public world: World) {}
  canvas(key: string) {
    if (!this.canvases.has(key)) {
      const blp = new BlpImage()
      blp.load(this.world.textures[key])
      const c = document.createElement('canvas')
      c.width = blp.width
      c.height = blp.height
      c.getContext('2d')!.putImageData(blp.getMipmap(0), 0, 0)
      this.canvases.set(key, c)
    }
    return this.canvases.get(key)!
  }
  texture(key: string) {
    if (!this.maps.has(key)) {
      const tex = new T.CanvasTexture(this.canvas(key))
      tex.colorSpace = T.SRGBColorSpace
      tex.flipY = false
      tex.wrapS = tex.wrapT = T.RepeatWrapping
      tex.anisotropy = 4
      this.maps.set(key, tex)
    }
    return this.maps.get(key)!
  }
  model(key: string) {
    if (!this.models.has(key)) {
      const m = new Model()
      m.load(this.world.models[key])
      this.models.set(key, m)
    }
    return this.models.get(key)!
  }
  material(m: Model, i: number, team: string, treeTexture?: string) {
    const layers = m.materials[i].layers
    const last = layers.at(-1)!,
      t = m.textures[last.textureId]
    let key =
      treeTexture && (t.replaceableId === 31 || t.replaceableId === 32)
        ? treeTexture
        : t.replaceableId === 1
          ? team
          : t.replaceableId === 2
            ? 'glow'
            : t.path
    if (!this.world.textures[key] || last.filterMode > 2 || key === 'glow' || /ubersplat/i.test(key))
      return
    // Combine the team colour layer with the diffuse texture's cutout.
    if (layers.length > 1 && m.textures[layers[0].textureId].replaceableId === 1) {
      const combined = key + '@' + team
      if (!this.canvases.has(combined)) {
        const original = this.canvas(key),
          c = document.createElement('canvas')
        c.width = original.width
        c.height = original.height
        const ctx = c.getContext('2d')!
        ctx.drawImage(this.canvas(team), 0, 0, c.width, c.height)
        ctx.drawImage(original, 0, 0)
        this.canvases.set(combined, c)
      }
      key = combined
    }
    return new T.MeshLambertMaterial({
      map: this.texture(key),
      alphaTest: last.filterMode === 1 ? 0.55 : last.filterMode === 2 ? 0.25 : 0,
      side: T.DoubleSide,
    })
  }
}

function sample(track: Animation, start: number, end: number, t: number) {
  const { frames, values } = track
  let lo = 0,
    hi = frames.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (frames[mid] <= t) lo = mid + 1
    else hi = mid
  }
  let i = lo - 1
  if (i < 0 || frames[i] < start) i++
  if (i >= frames.length || frames[i] < start || frames[i] > end) return
  const a = values[i],
    b = values[i + 1]
  if (!track.interpolationType || !b || frames[i + 1] > end || t <= frames[i]) return a
  const k = (t - frames[i]) / (frames[i + 1] - frames[i])
  if (a.length === 4)
    return new T.Quaternion().fromArray(a).slerp(new T.Quaternion().fromArray(b), k).toArray()
  return Array.from(a, (v, j) => v + (b[j] - v) * k)
}

// Legacy MDX vertices refer to a group of equally weighted bone indices.
export class Actor {
  group = new T.Group()
  model: Model
  private parts: {
    index: number
    mesh: T.Mesh<T.BufferGeometry, T.MeshLambertMaterial>
    groups: number[][]
  }[] = []
  constructor(
    public art: Art,
    key: string,
    team = 'team',
    treeTexture?: string,
  ) {
    const m = (this.model = art.model(key))
    m.geosets.forEach((g, index) => {
      const material = art.material(m, g.materialId, team, treeTexture)
      if (!material || !g.uvSets[0]) return
      const geo = new T.BufferGeometry()
      geo.setAttribute('position', new T.BufferAttribute(g.vertices.slice(), 3))
      geo.setAttribute('normal', new T.BufferAttribute(g.normals.slice(), 3))
      geo.setAttribute('uv', new T.BufferAttribute(g.uvSets[0], 2))
      geo.setIndex(new T.BufferAttribute(g.faces, 1))
      let offset = 0
      const groups = Array.from(g.matrixGroups, (n) => {
        const ids = Array.from(g.matrixIndices.slice(offset, offset + n))
        offset += n
        return ids
      })
      const mesh = new T.Mesh(geo, material)
      mesh.castShadow = true
      mesh.receiveShadow = true
      this.group.add(mesh)
      this.parts.push({ index, mesh, groups })
    })
    this.group.scale.setScalar(1 / 128)
    this.pose('Stand', 0)
  }
  pose(sequence: string, time: number, fraction?: number) {
    const m = this.model
    const seq =
      m.sequences.find((s) => s.name.trim().toLowerCase() === sequence.toLowerCase()) ||
      m.sequences.find((s) => s.name.toLowerCase().startsWith(sequence.toLowerCase())) ||
      m.sequences[0]
    const [start, end] = seq?.interval || [0, 0]
    const t =
      start +
      (fraction === undefined ? (time * 1000) % Math.max(1, end - start) : fraction * (end - start))
    const get = (a: Animation) => {
      const n = m.globalSequences[a.globalSequenceId]
      return n ? sample(a, 0, n, (time * 1000) % n) : sample(a, start, end, t)
    }
    const matrices: T.Matrix4[] = []
    const nodes = [...m.bones, ...m.helpers]
    const bone = (id: number): T.Matrix4 => {
      if (matrices[id]) return matrices[id]
      const n = nodes.find((n) => n.objectId === id)
      const out = (matrices[id] = new T.Matrix4())
      if (!n) return out
      const pivot = new T.Vector3().fromArray(m.pivotPoints[id] || [0, 0, 0])
      const pos = pivot.clone(),
        q = new T.Quaternion(),
        scale = new T.Vector3(1, 1, 1)
      for (const a of n.animations) {
        const v = get(a)
        if (!v) continue
        if (a.name === 'KGTR') pos.add(new T.Vector3().fromArray(v))
        if (a.name === 'KGRT') q.fromArray(v)
        if (a.name === 'KGSC') scale.fromArray(v)
      }
      out.compose(pos, q, scale).multiply(new T.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z))
      if (n.parentId >= 0) out.premultiply(bone(n.parentId))
      return out
    }
    const v = new T.Vector3(),
      tmp = new T.Vector3(),
      norm = new T.Vector3()
    for (const { index, mesh, groups } of this.parts) {
      const g = m.geosets[index],
        ga = m.geosetAnimations.find((a) => a.geosetId === index)
      const track = ga?.animations.find((a) => a.name === 'KGAO')
      mesh.visible = (track ? (get(track)?.[0] ?? ga!.alpha) : (ga?.alpha ?? 1)) > 0.4
      if (!mesh.visible) continue
      const p = mesh.geometry.attributes.position,
        ns = mesh.geometry.attributes.normal
      const transforms = groups.map((ids) => ids.map(bone))
      for (let j = 0; j < p.count; j++) {
        const bones = transforms[g.vertexGroups[j]]
        if (!bones?.length) continue
        v.set(0, 0, 0)
        norm.set(0, 0, 0)
        for (const b of bones) {
          v.add(tmp.fromArray(g.vertices, j * 3).applyMatrix4(b))
          norm.add(tmp.fromArray(g.normals, j * 3).transformDirection(b))
        }
        v.multiplyScalar(1 / bones.length)
        norm.normalize()
        p.setXYZ(j, v.x, v.y, v.z)
        ns.setXYZ(j, norm.x, norm.y, norm.z)
      }
      p.needsUpdate = ns.needsUpdate = true
      mesh.geometry.computeBoundingSphere()
    }
  }
  dispose() {
    this.group.removeFromParent()
    for (const { mesh } of this.parts) {
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
  }
}
