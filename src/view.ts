import * as T from 'three'
import { forest } from './scenery/forest'
import { foliage } from './scenery/foliage'
import type { Scenery } from './scenery/lighting'
import { Atmosphere } from './atmosphere'
import { Actor, Art } from './art'
import { fireEffects } from './particles'
import { terrain } from './terrain'
import { Game, type Building, type Unit, type Site } from './game'
import { type Point, clamp, elevation, dist } from './data'
import { snap } from './path'

type Target = Unit | Building | Site
export class View {
  scene = new T.Scene()
  private originalTrees = new T.Group()
  private trees?: T.Group
  private plants?: ReturnType<typeof foliage>
  private floor = new T.Group()
  renderer: T.WebGLRenderer
  camera = new T.PerspectiveCamera(39, 1, 0.2, 180)
  private sky = new T.HemisphereLight(0xfffaff, 0xada8cd, 1.94)
  sun = new T.DirectionalLight(0xfff7dc, 1.95)
  art: Art
  air: Atmosphere
  overview = false
  private natives: {
    point: Point
    meshes: T.InstancedMesh[]
    index: number
    matrix: T.Matrix4
    shadow?: T.Mesh
  }[] = []
  private animated: { actor: Actor; points: Point[] }[] = []
  readonly initialFocus: Point
  focus: Point
  distance = 15
  private fires: (time: number) => void
  private sea: (time: number) => void
  private actors = new Map<Building | Unit, Actor>()
  private landscape = new Map<string, { meshes: T.InstancedMesh[]; index: number }>()
  private circles: T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>[] = []
  private preview?: { id: string; actor: Actor; plane: T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial> }
  private bases = new Map<Building | Unit | Site, T.Mesh<T.PlaneGeometry, T.MeshLambertMaterial>>()
  private removed = new Set<string>()
  private shadowKey = ''
  private animTime = -1
  constructor(
    public game: Game,
    public canvas: HTMLCanvasElement,
    public practice: boolean,
    scenery?: Scenery,
  ) {
    const { scene, sun, camera } = this,
      w = game.w
    const { left, right, bottom, top } = w.bounds
    this.initialFocus =
      w.mapId === 'tr' ? { x: 37.15, y: 71.2 } : { x: (left + right) / 2, y: (bottom + top) / 2 }
    this.art = new Art(w)
    this.air = new Atmosphere(this.art, scenery)
    this.focus = { x: game.home.x + 1, y: game.home.y - 0.7 }
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false })
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = T.PCFShadowMap
    camera.up.set(0, 0, 1)
    scene.background = new T.Color(0x090e14)
    this.sky.position.set(0, 0, 10)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, near: 0.5, far: 70 })
    sun.shadow.camera.updateProjectionMatrix()
    sun.shadow.normalBias = 0.014
    sun.shadow.bias = -0.0003
    sun.shadow.radius = 2
    scene.add(this.sky, sun, sun.target)
    this.fires = fireEffects(scene, this.art, this.air)
    scene.add(this.floor)
    this.sea = terrain(this.floor, this.art, this.air)
    if (scenery) scene.add(this.originalTrees)
    const objects = [
      ...w.objects,
      ...w.units
        .filter((o) => !practice || o.id === 'ngol' || dist(o, game.home) > 7)
        .map((o) => ({ ...o, key: w.specs[o.id].key, scale: o.scale * w.specs[o.id].scale })),
    ]
    const batches = new Map<string, typeof objects>()
    for (const o of objects) {
      if (!batches.has(o.key)) batches.set(o.key, [])
      batches.get(o.key)!.push(o)
    }
    for (const [key, list] of batches) {
      const first = list[0],
        unit = 'player' in first
      const creep = unit && first.player === 12
      const actor = new Actor(
          this.art,
          key,
          unit ? 'team' + first.player : 'team',
          w.specs[first.id].treeTexture,
        ),
        meshes: T.InstancedMesh[] = []
      if (creep) this.animated.push({ actor, points: list })
      for (const child of actor.group.children) {
        if (!(child instanceof T.Mesh) || !child.visible) continue
        const mesh = new T.InstancedMesh(child.geometry, child.material, list.length)
        this.air.apply(child.material, 'object')
        if (unit)
          child.material.color.setRGB(
            ...(w.specs[first.id].tint.map((t) => t / 255) as [number, number, number]),
            T.SRGBColorSpace,
          )
        mesh.frustumCulled = !creep
        mesh.castShadow = mesh.receiveShadow = true
        meshes.push(mesh)
        if (scenery && w.specs[first.id].treeTexture) this.originalTrees.add(mesh)
        else scene.add(mesh)
      }
      list.forEach((o, i) => {
        const transform = new T.Matrix4()
          .makeRotationZ(o.angle)
          .scale(new T.Vector3().setScalar(o.scale / 128))
        transform.setPosition(o.x, o.y, o.z)
        if (unit && o.id !== 'ngol') {
          const shadow = this.addBase({ ...o, amount: 0, spec: w.specs[o.id] })
          if (creep) this.natives.push({ point: o, meshes, index: i, matrix: transform, shadow })
        }
        for (const mesh of meshes) mesh.setMatrixAt(i, transform)
        if (w.specs[o.id].treeTexture || o.id === 'ngol')
          this.landscape.set(o.x + ',' + o.y, { meshes, index: i })
      })
    }
    for (const s of game.sources) if (s.id === 'ngol') this.addBase(s)
    game.depleted = (s) => {
      this.removed.add(s.x + ',' + s.y)
      this.shadowKey = ''
      this.clearBase(s)
      const entry = this.landscape.get(s.x + ',' + s.y)
      if (entry)
        for (const mesh of entry.meshes) {
          mesh.setMatrixAt(entry.index, new T.Matrix4().makeScale(0, 0, 0))
          mesh.instanceMatrix.needsUpdate = true
        }
    }
    if (!practice) {
      this.air.night = w.mapId === 'tr'
      this.resetCamera()
    }
    this.resize()
    window.addEventListener('resize', () => this.resize())
  }
  rebuildGround() {
    for (const mesh of this.floor.children)
      if (mesh instanceof T.Mesh) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
    this.floor.clear()
    this.sea = terrain(this.floor, this.art, this.air)
    this.positionCamera()
  }
  resize() {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.65))
    this.renderer.setSize(innerWidth, innerHeight, false)
    this.camera.aspect = innerWidth / innerHeight
    this.camera.updateProjectionMatrix()
    this.positionCamera()
  }
  vec(p: Point, z = 0) {
    return new T.Vector3(p.x, p.y, elevation(this.game.w, p.x, p.y) + z)
  }
  resetCamera() {
    this.overview = false
    this.focus = { ...this.initialFocus }
    this.distance = 18.8
    this.air.anchor = undefined
    this.positionCamera()
  }
  positionCamera() {
    const { focus, camera, sun, distance } = this
    const w = this.game.w
    focus.x = clamp(focus.x, w.bounds.left, w.bounds.right)
    focus.y = clamp(focus.y, w.bounds.bottom, w.bounds.top)
    const target = this.vec(focus)
    target.z = elevation(w, focus.x, focus.y, true)
    const angle = ((360 - this.game.w.camera.AOA[0]) * Math.PI) / 180
    if (this.overview) {
      camera.fov = 46
      camera.up.set(0, 1, 0)
      target.set(w.cols / 2, w.rows / 2, 2)
      const span = Math.max(w.rows, w.cols / camera.aspect)
      const altitude = (span * 0.56) / Math.tan(T.MathUtils.degToRad(camera.fov / 2)) + 10
      camera.far = altitude + span
      camera.position.set(target.x, target.y, altitude)
    } else {
      camera.far = 180
      camera.fov = 39
      camera.up.set(0, 0, 1)
      const dir = this.practice
        ? new T.Vector3(0, -0.63, 0.777)
        : new T.Vector3(0, -Math.cos(angle), Math.sin(angle))
      camera.position.copy(target).add(dir.multiplyScalar(distance))
    }
    this.renderer.shadowMap.enabled = !this.overview
    camera.updateProjectionMatrix()
    camera.lookAt(target)
    camera.updateMatrixWorld()
    sun.target.position.copy(target)
    if (!this.air.scenery) sun.position.set(-15, 7, 22).add(target)
  }
  home() {
    this.focus = { x: this.game.home.x + 1, y: this.game.home.y - 0.7 }
    this.distance = 15
    this.positionCamera()
  }
  screen(p: Point, z = 0) {
    const v = this.vec(p, z).project(this.camera)
    return { x: ((1 + v.x) * innerWidth) / 2, y: ((1 - v.y) * innerHeight) / 2 }
  }
  ground(p: Point) {
    const ray = new T.Raycaster()
    ray.setFromCamera(
      new T.Vector2((p.x / innerWidth) * 2 - 1, 1 - (p.y / innerHeight) * 2),
      this.camera,
    )
    const r = ray.ray,
      w = this.game.w
    const diff = (d: number) => {
      const pos = r.at(d, new T.Vector3())
      return pos.z - elevation(w, pos.x, pos.y, true)
    }
    let lo = 0,
      hi = this.overview ? this.camera.far : this.distance * 2
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2
      if (diff(mid) > 0) lo = mid
      else hi = mid
    }
    const { x, y } = r.at(hi, new T.Vector3())
    return { x, y }
  }
  pick(p: Point): Target | undefined {
    const ground = this.ground(p),
      scale = innerHeight / this.distance
    const near = this.game.units.filter(
      (u) => dist(p, this.screen(u, 0.34)) < Math.max(15, scale * 0.51),
    )
    if (near.length)
      return near.sort((a, b) => dist(p, this.screen(a, 0.34)) - dist(p, this.screen(b, 0.34)))[0]
    for (const b of this.game.buildings) {
      const r = b.spec.size / 8
      if (dist(ground, b) < r || dist(this.screen(b, r * 0.72), p) < scale * r * 1.21) return b
    }
    let best: Site | undefined,
      score = Infinity
    for (const s of this.game.sources) {
      if (!s.amount || dist(ground, s) > 5) continue
      const tree = s.spec.treeTexture
      const value = Math.min(dist(p, this.screen(s, tree ? 1.25 : 0.5)), dist(ground, s) * scale * 1.1)
      if (value < score && value < scale * (tree ? 1 : 1.9)) {
        best = s
        score = value
      }
    }
    return best
  }
  ghost(id: string, p: Point) {
    if (this.preview && id !== this.preview.id) {
      const { actor, plane } = this.preview
      actor.dispose()
      plane.removeFromParent()
      plane.geometry.dispose()
      plane.material.dispose()
      this.preview = undefined
    }
    if (!id) return
    const spec = this.game.w.specs[id],
      where = snap(this.ground(p), spec)
    if (!this.preview) {
      const actor = new Actor(this.art, spec.key)
      actor.group.rotation.z = -Math.PI / 2
      actor.group.traverse((mesh) => {
        if (mesh instanceof T.Mesh) {
          mesh.material.transparent = true
          mesh.material.opacity = 0.76
          mesh.castShadow = false
        }
      })
      const plane = new T.Mesh(
        new T.PlaneGeometry(spec.size / 4, spec.size / 4, spec.size, spec.size),
        new T.MeshBasicMaterial({ transparent: true, opacity: 0.35, depthWrite: false }),
      )
      this.scene.add(actor.group, plane)
      this.preview = { id, actor, plane }
    }
    const { actor, plane } = this.preview
    const reason = this.game.check(id, where)
    actor.group.position.copy(this.vec(where))
    const color = reason ? 0xff3526 : 0x70ff67
    actor.group.children.forEach((m) => {
      if (m instanceof T.Mesh) m.material.color.setHex(color)
    })
    plane.material.color.setHex(color)
    this.drape(plane, where)
    return reason
  }
  drape(mesh: T.Mesh<T.PlaneGeometry>, p: Point) {
    const a = mesh.geometry.attributes.position
    mesh.position.set(p.x, p.y, 0)
    for (let i = 0; i < a.count; i++)
      a.setZ(i, elevation(this.game.w, p.x + a.getX(i), p.y + a.getY(i), true) + 0.035)
    a.needsUpdate = true
  }
  private clearBase(p: Target) {
    const m = this.bases.get(p)
    if (m) {
      m.removeFromParent()
      m.material.dispose()
      m.geometry.dispose()
      this.bases.delete(p)
    }
  }
  private addBase(p: Target) {
    const id = p.spec.baseTexture || 'shadow'
    if (!this.game.w.textures[id]) return
    const size = p.spec.baseWidth || p.spec.shadowWidth || 0.85
    const m = new T.Mesh(
      new T.PlaneGeometry(size, size, 16, 16),
      new T.MeshLambertMaterial({
        transparent: true,
        depthWrite: false,
        map: this.art.texture(id),
        opacity: id === 'shadow' ? 0.61 : 1,
      }),
    )
    m.receiveShadow = true
    m.renderOrder = id === 'shadow' ? 3 : 1
    this.air.apply(m.material, 'object')
    this.scene.add(m)
    this.bases.set(p, m)
    this.drape(m, p)
    return m
  }
  draw(selection: Target[]) {
    const { scene, game, actors } = this
    const time = game.time,
      animate = time - this.animTime >= 1 / 30
    if (animate) this.animTime = time
    const stamp =
      'shd' + (this.practice ? game.buildings.map((b) => b.id + ',' + b.x + ',' + b.y).join('/') : '')
    if (stamp !== this.shadowKey) {
      this.air.shadows(this.removed, this.practice ? game.buildings : [])
      this.shadowKey = stamp
    }
    const detail = this.air.scenery
    if (detail) {
      detail.update(time, this.air.night, this.overview, this.distance)
      detail.illuminate(this.sun, this.sky, this.air.night)
      if (detail.enabled && !this.trees && detail.branches) {
        this.trees = forest(game.w, this.air, detail.branches)
        scene.add(this.trees)
      }
      if (this.trees) {
        this.originalTrees.visible = !detail.enabled
        this.trees.visible = detail.enabled
      }
      const showPlants = detail.enabled && detail.uniforms.nearDetail.value > 0
      if (showPlants && !this.plants) {
        this.plants = foliage(game.w, this.air)
        scene.add(this.plants.group)
      }
      if (this.plants) {
        this.plants.group.visible = showPlants
        this.plants.glow.visible = this.air.night
      }
    }
    this.sea(time)
    if (this.air.update(this.focus, this.overview, this.practice, this.distance)) {
      const hidden = new T.Matrix4().makeScale(0, 0, 0)
      for (const n of this.natives) {
        const visible = this.air.vision.sees(n.point)
        if (n.shadow) n.shadow.visible = visible
        for (const mesh of n.meshes) {
          mesh.setMatrixAt(n.index, visible ? n.matrix : hidden)
          mesh.instanceMatrix.needsUpdate = true
        }
      }
    }
    if (animate) this.fires(time)
    if (animate && !this.overview) {
      for (const { actor, points } of this.animated)
        if (points.some((p) => dist(p, this.focus) < this.distance * 1.25 && this.air.vision.sees(p)))
          actor.pose('Stand', time)
    }
    if (!this.practice) {
      this.renderer.render(scene, this.camera)
      return
    }
    for (const [obj, a] of actors)
      if ('progress' in obj && !game.buildings.includes(obj)) {
        a.dispose()
        this.clearBase(obj)
        actors.delete(obj)
      }
    for (const obj of [...game.units, ...game.buildings]) {
      let a = actors.get(obj)
      const fresh = !a
      if (!a) {
        a = new Actor(this.art, obj.spec.key)
        scene.add(a.group)
        actors.set(obj, a)
        this.addBase(obj)
      }
      a.group.position.copy(this.vec(obj))
      if ('progress' in obj) {
        a.group.rotation.z = -Math.PI / 2
        const up = obj.id === 'hkee' ? ' Upgrade First' : obj.id === 'hcas' ? ' Upgrade Second' : ''
        const seq = obj.progress < 1 ? 'Birth' : (obj.queue.length ? 'Stand Work' : 'Stand') + up
        const state = seq + ':' + Math.floor(obj.progress * 120)
        if (fresh || a.group.userData.state !== state || (animate && obj.queue.length)) {
          a.pose(seq, time, obj.progress < 1 ? Math.max(0.06, obj.progress) : undefined)
          a.group.userData.state = state
        }
      } else {
        a.group.rotation.z = obj.angle
        if (obj.path.length) this.drape(this.bases.get(obj)!, obj)
        if (animate || fresh) {
          const task = obj.path.length
            ? 'Walk'
            : obj.task === 'build'
              ? 'Stand Work'
              : obj.task === 'harvest'
                ? 'Attack'
                : 'Stand'
          a.pose(
            task + (obj.load ? (obj.cargo === 'gold' ? ' Gold' : ' Lumber') : ''),
            time + game.units.indexOf(obj) * 0.18,
          )
        }
      }
    }
    this.circles.forEach((c) => (c.visible = false))
    selection.forEach((o, i) => {
      let ring = this.circles[i]
      const size = 'amount' in o ? (o.id === 'ngol' ? 3.7 : 1.45) : o.spec.selection * 0.83
      const tex = this.art.texture(size > 3 ? 'Large' : size > 1.3 ? 'Med' : 'Small')
      if (!ring || ring.geometry.parameters.width !== size) {
        if (ring) {
          ring.geometry.dispose()
          ring.material.dispose()
          ring.removeFromParent()
        }
        ring = new T.Mesh(
          new T.PlaneGeometry(size, size, 14, 14),
          new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
        )
        ring.renderOrder = 3
        this.circles[i] = ring
        scene.add(ring)
      }
      ring.material.color.setHex('amount' in o ? 0xffdf46 : 0x22ff19)
      ring.visible = true
      this.drape(ring, o)
    })
    this.renderer.render(scene, this.camera)
  }
}
