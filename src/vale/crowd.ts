import * as T from 'three'
import type { Point, World } from '../data'
import { Trooper } from '../render/company'
import {
  actorClearance,
  floorAt,
  local,
  onSpan,
  randomAt,
  type Actor,
  type Draft,
  type Item,
} from './world'

type Spot = Point & { z: number; along: number; across: number; rank: number }
type Preview = { unit: Trooper; phase: number }
const teamInk = [new T.Color(0xff554c), new T.Color(0x26ffe3)]

// Stagger rows along the direction of view. All positions come from the
// same lattice, so filling a hole never pushes a neighbour into another unit.
function formation(w: World, d: Draft, bridges: Item[], at: Point, total: number) {
  const span = bridges.find((b) => onSpan(at, b))
  const angle = span?.angle ?? 0
  const cs = Math.cos(angle),
    sn = Math.sin(angle)
  const offset = span ? local(at, span).y : 0
  const barriers = d.items.flatMap((o) => {
    const r = actorClearance[o.kind]
    if (!r || Math.abs(at.x - o.x) > 22 || Math.abs(at.y - o.y) > 22) return []
    return [{ x: o.x, y: o.y, r2: (r * o.size + 0.32) ** 2 }]
  })
  const slots: Spot[] = []
  const { left, right, top, bottom } = w.bounds
  for (let row = -9; row <= 9; row++) {
    for (const sign of [-1, 1])
      for (let file = 0; file < 12; file++) {
        const along = sign * (0.825 + file * 0.956 + Math.abs(row % 2) * 0.36)
        const across = row * 1.01 - offset
        const x = at.x + cs * along - sn * across
        const y = at.y + sn * along + cs * across
        if (x < left + 0.48 || x > right - 0.48 || y < bottom + 0.48 || y > top - 0.48) continue
        if (barriers.some((o) => (o.x - x) ** 2 + (o.y - y) ** 2 < o.r2)) continue
        const p = { x, y }
        // Leave room for a cloak and a marker between the bridge railings.
        if (bridges.some((b) => onSpan(p, b, 0.43) && !onSpan(p, b, -0.41))) continue
        const z = floorAt(w, p, bridges)
        if (z < 0.045) continue
        const ground = [
          floorAt(w, { x: x - 0.34, y }, bridges),
          floorAt(w, { x: x + 0.34, y }, bridges),
          floorAt(w, { x, y: y - 0.34 }, bridges),
          floorAt(w, { x, y: y + 0.34 }, bridges),
        ]
        const low = Math.min(...ground, z),
          high = Math.max(...ground, z)
        if (low < 0.01 || high - low > 0.24) continue
        // Prefer open ground nearest to the chosen centre. Weight screen
        // depth more to keep the preview compact in a landscape viewport.
        const rank = along ** 2 + (1.45 * across) ** 2 + (high - low) * 3
        slots.push({ x, y, z, along, across, rank })
      }
  }
  slots.sort((a, b) => a.rank - b.rank)
  const limit = Math.min(total, slots.length)
  // Balance the two sides first. At the map edge one side can be entirely
  // unavailable, so let the line between them shift across the open cells.
  const half = Math.floor(limit / 2)
  const west = slots.filter((p) => p.along < 0),
    east = slots.filter((p) => p.along > 0)
  const takeWest = Math.max(limit - east.length, Math.min(half, west.length))
  const selected = west.slice(0, takeWest).concat(east.slice(0, limit - takeWest))
  selected.sort((a, b) => a.along - b.along || a.across - b.across)
  return { angle, sides: [selected.slice(half), selected.slice(0, half)] }
}

// One transparent draw for every contact shadow and team ring. Sample the
// deck or ground under each band so the line follows slopes and bridge arches.
function badges(actors: Actor[]) {
  const vertices: number[] = [],
    colors: number[] = [],
    indices: number[] = []
  const dark = new T.Color(0x10131f)
  const steps = 32
  for (const team of [0, 1]) {
    const ink = teamInk[team]
    const sheen = ink.clone().lerp(new T.Color(0xffffff), 0.39)
    const bands: [number, T.Color, number][] = [
      [0, dark, 0.64],
      [0.42, dark, 0.48],
      [0.77, dark, 0.12],
      [0.84, dark, 0.62],
      [0.87, ink, 0.96],
      [0.937, ink, 1],
      [0.952, sheen, 0.96],
      [0.976, dark, 0.68],
      [1, dark, 0],
    ]
    for (const p of actors) {
      if (p.team !== team) continue
      const scale = p.kind === 'warden' ? 0.464 : 0.413
      const first = vertices.length / 3
      for (let k = 0; k < steps; k++) {
        const angle = (k * Math.PI * 2) / steps
        const dx = scale * Math.cos(angle),
          dy = scale * Math.sin(angle)
        for (const [j, [radius, tint, alpha]] of bands.entries()) {
          if (k > 0 && j === 0) continue
          const x = p.x + dx * radius,
            y = p.y + dy * radius
          vertices.push(x, y, 0)
          colors.push(tint.r, tint.g, tint.b, alpha)
        }
      }
      const stride = bands.length - 1
      for (let k = 0; k < steps; k++) {
        const a = first + 1 + k * stride,
          b = first + 1 + ((k + 1) % steps) * stride
        indices.push(first, a, b)
        for (let i = 0; i < stride - 1; i++)
          indices.push(a + i, a + i + 1, b + i, b + i, a + i + 1, b + i + 1)
      }
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 4))
  g.setIndex(indices)
  const mesh = new T.Mesh(
    g,
    new T.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  )
  mesh.name = 'Team circles'
  mesh.renderOrder = 2
  return mesh
}

function anchorBadges(w: World, bridges: Item[], circles: ReturnType<typeof badges>, count: number) {
  const geometry = circles.geometry,
    position = geometry.getAttribute('position'),
    stride = position.count / count
  let changed = false
  // Each ring starts at its centre. Reject distant decks once per figure.
  for (let start = 0; start < position.count; start += stride) {
    const centre = { x: position.getX(start), y: position.getY(start) }
    const nearby = bridges.filter((b) => onSpan(centre, b, 0.47))
    for (let i = start; i < start + stride; i++) {
      const point = { x: position.getX(i), y: position.getY(i) }
      const z = Math.fround(Math.max(0.019, floorAt(w, point, nearby) + 0.022))
      if (z === position.getZ(i)) continue
      position.setZ(i, z)
      changed = true
    }
  }
  if (changed) {
    position.needsUpdate = true
    geometry.computeBoundingSphere()
  }
}

// A little bounce light keeps dark cloth legible in the shadow of trees.
// The softly coloured edge follows the actual skinned surface normal.
function finish(unit: Trooper, team: number) {
  const mesh = unit.group.children[0] as T.SkinnedMesh<T.BufferGeometry, T.MeshStandardMaterial>
  mesh.material.customProgramCacheKey = () => 'vale-preview-rim'
  mesh.material.onBeforeCompile = (shader) => {
    shader.uniforms.teamInk = { value: teamInk[team] }
    shader.fragmentShader =
      'uniform vec3 teamInk;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      float rim = 1. - abs(dot(normal,normalize(vViewPosition)));
      outgoingLight += .116 * diffuseColor.rgb + .17 * teamInk * rim * rim * rim;
      #include <opaque_fragment>
      `,
      )
  }
}

export class Crowd {
  private members: Preview[] = []
  private circles?: ReturnType<typeof badges>
  private group = new T.Group()
  constructor(private scene: T.Scene) {}
  get size() {
    return this.members.length
  }
  positions(): T.Vector3[] {
    return this.members.map(({ unit }) => unit.group.position)
  }
  setVisible(on: boolean) {
    this.group.visible = on
  }

  restore(w: World, d: Draft) {
    this.group.name = 'Map actors'
    const actors = d.actors ?? []
    if (!actors.length) return this.clear()
    this.display(
      w,
      d.items.filter((o) => o.kind === 'bridge'),
      actors,
    )
  }

  place(w: World, d: Draft, at: Point, count: number) {
    this.group.name = 'Scale preview'
    if (!Number.isFinite(count) || count < 1) return this.clear()
    const bridges = d.items.filter((o) => o.kind === 'bridge')
    const { angle, sides } = formation(w, d, bridges, at, Math.floor(count))
    const actors: Actor[] = []
    for (const team of [0, 1] as const) {
      const spots = sides[team]
      const direction = team === 1 ? 1 : -1
      // Put the antlered warden out front with the scouts in the rear ranks.
      spots.sort((a, b) => a.rank - b.rank)
      for (const [i, p] of spots.entries()) {
        const kind = i === 0 ? 'warden' : i >= spots.length * 0.62 ? 'ranger' : 'sentinel'
        const phase = randomAt(p.x, p.y) * 3.7
        actors.push({
          team,
          kind,
          x: p.x,
          y: p.y,
          angle: angle + Math.atan2(-0.18 - 0.055 * p.across, direction) + 0.03 * Math.sin(phase * 4),
        })
      }
    }
    this.display(w, bridges, actors)
  }

  // Diff by placement rather than object identity. Undo can supply a fresh
  // draft, and removing one actor must not restart the other idle animations.
  private display(w: World, bridges: Item[], actors: Actor[]) {
    if (!actors.length) return this.clear()
    const matches = ({ unit }: Preview, p: Actor) => {
      const { position, userData } = unit.group
      return (
        position.x === p.x && position.y === p.y && userData.kind === p.kind && userData.team === p.team
      )
    }
    if (
      !this.circles ||
      actors.length !== this.size ||
      actors.some((a, i) => !matches(this.members[i], a))
    ) {
      this.releaseBadges()
      const previous = this.members
      this.members = actors.map((a) => {
        const index = previous.findIndex((m) => matches(m, a))
        if (index >= 0) return previous.splice(index, 1)[0]
        const unit = new Trooper(a.kind, a.team),
          phase = randomAt(a.x, a.y) * 3.7
        finish(unit, a.team)
        unit.group.userData = { team: a.team, kind: a.kind }
        unit.pose('Stand', phase)
        return { unit, phase }
      })
      for (const { unit } of previous) unit.dispose()
      for (const { unit } of this.members) this.group.add(unit.group)
      this.circles = badges(actors)
      this.group.add(this.circles)
      if (!this.group.parent) this.scene.add(this.group)
    }
    for (const [i, a] of actors.entries()) {
      const group = this.members[i].unit.group
      group.position.set(a.x, a.y, floorAt(w, a, bridges) + 0.012)
      group.rotation.z = a.angle
    }
    anchorBadges(w, bridges, this.circles, this.size)
  }
  update(time: number, walking: boolean) {
    if (!this.group.visible) return
    const action = walking ? 'Walk' : 'Stand'
    for (const { unit, phase } of this.members) unit.pose(action, time + phase)
  }
  clear() {
    this.group.removeFromParent()
    for (const { unit } of this.members) unit.dispose()
    this.members.length = 0
    this.releaseBadges()
  }
  private releaseBadges() {
    if (this.circles) {
      this.circles.removeFromParent()
      this.circles.geometry.dispose()
      this.circles.material.dispose()
      this.circles = undefined
    }
  }
}
