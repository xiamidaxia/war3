import * as T from 'three'
import { type Point, clamp, elevation } from '../data'
import { type Grid, cell } from '../path'
import { createGround } from '../render/surface'
import { Forest } from '../render/forest'
import { Meadow } from '../render/meadow'
import { addBoulders } from '../render/boulders'
import { makeLodge } from '../render/lodge'
import { makeBridge } from '../render/bridge'
import { Beacon } from '../render/beacon'
import { newWorld, sync, type Draft, type Item, hub, START, END, deck, floorAt } from './world'
import { Ambience } from './ambience'
import { Skies } from './light'
import { Water } from './water'
import { Crowd } from './crowd'

export class Stage {
  readonly world = newWorld()
  private scene = new T.Scene()
  private camera = new T.PerspectiveCamera(37, 1, 0.15, 480)
  private graphics: T.WebGLRenderer
  private light = new Skies(this.scene)
  private atmosphere = new Ambience(this.scene)
  private phase = 0
  private refreshGround: () => void
  private foliage: Forest
  private meadow: Meadow
  private water: Water
  private rock: ReturnType<typeof addBoulders>
  private cottage = makeLodge()
  private built = new Map<string, { group: T.Group; beacon?: Beacon }>()
  private bridges: Item[] = []
  private blocked?: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>
  crowd = new Crowd(this.scene)
  actors = new Crowd(this.scene)
  previewing = false
  walking = false
  focus = { ...hub }
  distance = 18
  target = 18
  tall = false
  relief = true
  private ray = new T.Raycaster()
  private point = new T.Vector3()
  constructor(canvas: HTMLCanvasElement, d: Draft) {
    this.graphics = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.graphics.shadowMap.enabled = true
    this.graphics.shadowMap.type = T.PCFShadowMap
    this.camera.up.set(0, 0, 1)
    const { world: w, scene: s, light: a } = this
    sync(w, d)
    a.shade(d)
    this.cottage.traverse((m) => {
      if (m instanceof T.Mesh) a.apply(m.material, 'object')
    })
    this.refreshGround = createGround(s, w, a)
    this.water = new Water(s, w, a)
    this.foliage = new Forest(s, a, w)
    this.meadow = new Meadow(s, a, w)
    this.rock = addBoulders(s, w, a)
    this.build(d)
    this.resize()
    this.home()
  }
  get zoom() {
    return Math.round(1860 / this.target)
  }
  get wide() {
    return this.camera.aspect
  }
  resize() {
    this.camera.aspect = innerWidth / innerHeight
    this.camera.updateProjectionMatrix()
    this.graphics.setPixelRatio(
      Math.min(1.7, devicePixelRatio, Math.max(1, Math.sqrt(3.2e6 / (innerWidth * innerHeight)))),
    )
    this.graphics.setSize(innerWidth, innerHeight, false)
    if (this.tall) this.overview()
    else this.cameraMove()
  }
  home() {
    this.tall = false
    this.focus = { ...hub }
    this.target = this.distance = Math.max(18.6, 26 / this.wide)
    this.cameraMove()
  }
  overview() {
    this.tall = true
    this.focus = { x: 64, y: 60.3 }
    this.target = this.distance = Math.max(
      102,
      79 / (1 - 220 / Math.max(500, innerHeight)),
      84 / this.wide,
    )
    this.cameraMove()
  }
  zoomIn(factor: number, p?: Point) {
    if (this.tall && factor < 1) {
      this.home()
      if (p) this.pan(p.x, p.y)
    } else if (!this.tall) {
      this.target = clamp(this.target * factor, 7, 53)
    }
  }
  pan(x: number, y: number) {
    if (this.tall) return
    this.focus = { x: clamp(x, START, END), y: clamp(y, START, END) }
    this.cameraMove()
  }
  private cameraMove() {
    const { x, y } = this.focus,
      tilt = ((this.tall ? 87 : 49) * Math.PI) / 180
    this.camera.position.set(
      x,
      y - this.distance * Math.cos(tilt),
      0.45 + this.distance * Math.sin(tilt),
    )
    this.camera.lookAt(x, y, 0.45)
    this.camera.updateMatrixWorld()
  }
  lightAt(index: number) {
    this.phase = index
    this.light.setLight(index)
  }
  z(p: Point) {
    return floorAt(this.world, p, this.bridges)
  }
  project(p: Point, z = this.z(p)) {
    const v = this.point.set(p.x, p.y, z).project(this.camera)
    return { x: ((1 + v.x) * innerWidth) / 2, y: ((1 - v.y) * innerHeight) / 2 }
  }
  pick(x: number, y: number, plane?: number) {
    this.ray.setFromCamera(
      new T.Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2),
      this.camera,
    )
    const { origin, direction: v } = this.ray.ray
    // March from the eye, then bisect the first crossing (including a raised bridge).
    let near = (origin.z - 7) / -v.z,
      far = origin.z / -v.z
    const at = (t: number) => ({ x: origin.x + v.x * t, y: origin.y + v.y * t })
    if (plane !== undefined) return at((origin.z - plane) / -v.z)
    const above = (t: number) => origin.z + v.z * t > this.z(at(t))
    for (let t = near; t < far; t += 0.5) {
      if (!above(t)) {
        far = t
        break
      }
      near = t
    }
    for (let k = 0; k < 12; k++) {
      const m = (near + far) * 0.5
      if (above(m)) near = m
      else far = m
    }
    return at(far)
  }
  private build(d: Draft) {
    this.actors.restore(this.world, d)
    this.atmosphere.rebuild(this.world, d)
    this.bridges = d.items.filter((o) => o.kind === 'bridge')
    const current = new Set<string>()
    for (const o of d.items) {
      if (!['lodge', 'shrine', 'bridge'].includes(o.kind)) continue
      const key = [o.kind, o.x, o.y, o.size, o.angle].join('/')
      current.add(key)
      let entry = this.built.get(key)
      if (!entry) {
        const beacon = o.kind === 'shrine' ? new Beacon() : undefined
        const group = beacon?.group ?? (o.kind === 'bridge' ? makeBridge(o.size) : this.cottage.clone())
        entry = { group, beacon }
        this.built.set(key, entry)
        this.scene.add(group)
      }
      const { group } = entry
      if (o.kind === 'bridge') {
        const { base, slope } = deck(this.world, o)
        group.position.set(o.x, o.y, base)
        group.rotation.set(0, -Math.atan(slope), o.angle, 'ZYX')
        group.scale.x = Math.hypot(1, slope)
      } else {
        group.position.set(o.x, o.y, elevation(this.world, o.x, o.y) - 0.025)
        group.rotation.z = o.angle
        group.scale.setScalar(o.size)
      }
    }
    for (const [key, { group, beacon }] of this.built)
      if (!current.has(key)) {
        this.built.delete(key)
        group.removeFromParent()
        beacon?.dispose()
        if (key.startsWith('bridge/'))
          group.traverse((m) => {
            if (m instanceof T.Mesh) {
              m.geometry.dispose()
              m.material.dispose()
            }
          })
      }
  }
  refresh(d: Draft, p?: Point, radius?: number) {
    sync(this.world, d)
    this.light.shade(d)
    this.refreshGround()
    this.water.rebuild()
    this.build(d)
    this.foliage.rebuild()
    this.meadow.rebuild(p, radius)
    this.rock.rebuild()
  }
  // Draw the same quarter-cell data used by the route probe over the terrain.
  passability(grid?: Grid) {
    if (this.blocked) {
      this.blocked.removeFromParent()
      this.blocked.geometry.dispose()
      this.blocked.material.dispose()
      this.blocked = undefined
    }
    if (!grid) return
    const coords: number[] = [],
      idx: number[] = []
    for (let y = START; y < END; y += 0.25)
      for (let x = START; x < END; x += 0.25) {
        if (!grid.walk[cell({ x, y })]) continue
        const i = coords.length / 3
        for (const dx of [0, 0.25])
          for (const dy of [0, 0.25])
            coords.push(x + dx, y + dy, this.z({ x: x + dx, y: y + dy }) + 0.036)
        idx.push(i, i + 2, i + 1, i + 1, i + 2, i + 3)
      }
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute(coords, 3))
    geometry.setIndex(idx)
    this.blocked = new T.Mesh(
      geometry,
      new T.MeshBasicMaterial({ color: 0xdf3451, transparent: true, opacity: 0.51, depthWrite: false }),
    )
    this.blocked.renderOrder = 4
    this.scene.add(this.blocked)
  }
  draw(time: number, dt: number) {
    this.distance = T.MathUtils.damp(this.distance, this.target, 13, dt)
    this.cameraMove()
    const { x, y } = this.focus,
      checking = this.crowd.size > 0 || !!this.blocked
    this.light.sight.update(
      this.camera,
      this.graphics,
      (this.previewing ? this.crowd : this.actors).positions(),
    )
    this.light.update(x, y, this.distance, this.wide, time, checking, this.tall)
    this.meadow.update(this.focus, this.distance, this.relief ? (checking ? 0.3 : 1) : 0.01, time)
    this.foliage.update(this.focus, this.distance, true, time)
    this.water.update(time)
    this.atmosphere.update(time, this.graphics.domElement.height, this.phase, checking)
    for (const { beacon } of this.built.values()) beacon?.update(time, 0.36)
    this.crowd.update(time, this.walking)
    this.actors.update(time, false)
    this.graphics.render(this.scene, this.camera)
  }
}
