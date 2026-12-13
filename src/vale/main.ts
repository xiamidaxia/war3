import './workshop.css'
import { clamp, dist, type Point } from '../data'
import { type Grid, cell, center } from '../path'
import { Stage } from './stage'
import { byId, button, icon, palette, panel, info } from './panel'
import { MapFile, showcase } from './document'
import { Stroke } from './brush'
import {
  inside,
  stampActor,
  type Actor,
  blank,
  validate,
  walkGrid,
  type Tool,
  type Draft,
} from './world'

panel()
const canvas = byId('game') as HTMLCanvasElement,
  overlay = byId('signals') as HTMLCanvasElement
const ctx = overlay.getContext('2d')!
const file = new MapFile(),
  stage = new Stage(canvas, file.draft)
const input = byId('radius') as HTMLInputElement
const dialog = byId('renameBox') as HTMLDialogElement
const nameInput = byId('name') as HTMLInputElement
const upload = byId('upload') as HTMLInputElement
const menus = [
  ['file', 'files'],
  ['help', 'guide'],
]
const keys = new Set<string>()
type Mode = 'paint' | 'route' | 'people'
let casting = false,
  removeActor = false,
  team: 0 | 1 = 1,
  role: Actor['kind'] = 'warden',
  actorAngle = 0
let tool: Tool = 'forest',
  phase = 0,
  count = 36,
  angle = -Math.PI / 8,
  mode: Mode = 'paint'
let grid: Grid | undefined,
  from: Point | undefined,
  to: Point | undefined,
  path: Point[] | null = null
let crowdPoint: Point = { ...stage.focus }
let cursor: Point | undefined,
  pan: Point | undefined,
  pointer: number | undefined,
  stroke: Stroke | undefined,
  last: Point | undefined
let pressZ = 0.45,
  changed = false,
  toastTimer = 0,
  lastFrame = 0
const size = () => Number(input.value)
const active = (el: HTMLElement, on: boolean) => {
  el.classList.toggle('active', on)
  el.setAttribute('aria-pressed', String(on))
}
const click = (id: string, callback: () => void) =>
  (button(id).onclick = () => {
    closeMenus()
    callback()
  })
function closeMenus(open = '') {
  for (const [id, menu] of menus) {
    byId(menu).hidden = menu !== open
    button(id).setAttribute('aria-expanded', String(menu === open))
  }
}
function toast(message: string, delay = 1900) {
  clearTimeout(toastTimer)
  byId('toast').textContent = message
  byId('toast').hidden = false
  toastTimer = window.setTimeout(() => (byId('toast').hidden = true), delay)
}
function state() {
  byId('title').textContent = file.draft.title
  button('undo').disabled = !file.canUndo || mode !== 'paint'
  button('redo').disabled = !file.canRedo || mode !== 'paint'
  byId('saved').textContent = file.warning || '更改自动保存在本机'
  if (file.warning) toast(file.warning)
}
function load(d: Draft) {
  inspect('paint')
  file.commit(d)
  stage.refresh(file.draft)
  stage.home()
  state()
  if (!file.warning) toast('已打开「' + file.draft.title + '」')
}
function step(redo = false) {
  if (stroke || mode !== 'paint' || !file.step(redo)) return
  stage.refresh(file.draft)
  state()
}
function pickTool(id: Tool, notify = true) {
  if (mode !== 'paint') inspect('paint')
  casting = false
  active(byId('actors'), false)
  byId('casting').hidden = true
  byId('settings').hidden = false
  tool = id
  document
    .querySelectorAll<HTMLElement>('[data-tool]')
    .forEach((el) => active(el, el.dataset.tool === id))
  byId('rotateBox').hidden = !['house', 'relic'].includes(tool)
  if (notify) toast(info[tool], 1600)
}
function pickActor() {
  if (mode !== 'paint') inspect('paint')
  casting = true
  byId('settings').hidden = true
  byId('casting').hidden = false
  document.querySelectorAll<HTMLElement>('[data-tool]').forEach((el) => active(el, false))
  active(byId('actors'), true)
  toast('点按摆放，R 旋转，Shift 点按移除。角色随地图保存')
}
function brushSize(delta: number) {
  input.value = String(size() + delta)
}
function daylight() {
  phase = (phase + 1) % 3
  stage.lightAt(phase)
  const el = byId('day')
  el.innerHTML = icon((['sun', 'dusk', 'moon'] as const)[phase])
  el.dataset.phase = String(phase)
  toast(['晴昼', '黄昏', '月夜'][phase])
}
function mapView() {
  if (stage.tall) stage.home()
  else stage.overview()
  active(button('overview'), stage.tall)
}
function resize() {
  const ratio = Math.min(devicePixelRatio, 2)
  overlay.width = Math.round(innerWidth * ratio)
  overlay.height = Math.round(innerHeight * ratio)
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  stage.resize()
}
function routeReset() {
  from = to = undefined
  path = null
  byId('notice').textContent = '在地图上点选起点和终点'
}
function probe(p: Point) {
  if (!grid) return
  const q = center(cell(p))
  if (!inside(q) || grid.walk[cell(q)]) return toast('这里不可通行，请点选空地、木桥或浅滩')
  if (!from || to) {
    routeReset()
    from = q
    byId('notice').textContent = '起点已选，点击地图选择终点'
  } else {
    to = q
    path = grid.route(from, to)
    const length = path?.reduce((sum, q, i, all) => sum + dist(q, i ? all[i - 1] : from!), 0)
    byId('notice').textContent =
      length === undefined
        ? '两点无法连通，可尝试架桥、刷浅滩或修缓坡'
        : '道路连通　·　' + length.toFixed(1) + ' 格'
  }
}
function people(at: Point, fit = false) {
  crowdPoint = at
  stage.crowd.place(stage.world, file.draft, at, count)
  const actual = stage.crowd.size
  const notice = byId('notice')
  notice.textContent =
    actual === count
      ? '点击地图移动队列　·　' + actual + ' 人'
      : '空地有限，已放置 ' + actual + ' / ' + count + ' 人'
  document
    .querySelectorAll<HTMLElement>('[data-n]')
    .forEach((b) => active(b, Number(b.dataset.n) === count))
  if (fit && actual) {
    if (stage.tall) stage.home()
    stage.pan(at.x, at.y)
    const units = stage.crowd.positions()
    const rx = Math.max(...units.map((p) => Math.abs(p.x - at.x))) + 1.6
    const ry = Math.max(...units.map((p) => Math.abs(p.y - at.y))) + 1.2
    stage.target = clamp(Math.max((rx * 3.43) / stage.wide, ry * 3.43), 14.5, 51)
  }
}
function inspect(next: Mode) {
  if (stroke) return
  if (next !== 'people' && mode === 'people' && !stage.tall) stage.target = beforePreview
  if (next === 'people' && mode !== 'people') beforePreview = stage.tall ? 18.6 : stage.target
  mode = next
  stage.previewing = next === 'people'
  stage.actors.setVisible(!stage.previewing)
  stage.crowd.clear()
  stage.passability()
  grid = undefined
  byId('studio').hidden = mode !== 'paint'
  byId('inspection').hidden = mode === 'paint'
  byId('checks').hidden = mode !== 'route'
  byId('troops').hidden = mode !== 'people'
  active(byId('pass'), mode === 'route')
  active(byId('preview'), mode === 'people')
  byId('toast').hidden = true
  state()
  if (mode === 'route') {
    grid = walkGrid(stage.world, file.draft)
    stage.passability(grid)
    routeReset()
  }
  if (mode === 'people') people({ ...stage.focus }, true)
}
let beforePreview = stage.target
function toggleWalk() {
  stage.walking = !stage.walking
  byId('walk').innerHTML = stage.walking ? icon('pause') + '站立' : icon('play') + '步行'
}
function rotate() {
  if (casting) {
    actorAngle += Math.PI / 4
    return
  }
  if (byId('rotateBox').hidden) return
  angle += Math.PI / 4
  toast('已旋转 45°', 950)
}
function clean() {
  document.body.classList.toggle('clean')
  cursor = undefined
}
function wire() {
  for (const [id, menu] of menus) button(id).onclick = () => closeMenus(byId(menu).hidden ? menu : '')
  document.addEventListener('pointerdown', (e) => {
    if (!(e.target as Element).closest('.top')) closeMenus()
  })
  document
    .querySelectorAll<HTMLElement>('[data-tool]')
    .forEach((el) => (el.onclick = () => pickTool(el.dataset.tool as Tool)))
  document.querySelectorAll<HTMLElement>('[data-n]').forEach(
    (el) =>
      (el.onclick = () => {
        count = Number(el.dataset.n)
        people(crowdPoint, true)
      }),
  )
  click('actors', pickActor)
  click('turn', rotate)
  click('unstamp', () => {
    removeActor = !removeActor
    active(byId('unstamp'), removeActor)
  })
  for (const key of ['role', 'team']) {
    const choices = document.querySelectorAll<HTMLElement>('[data-' + key + ']')
    choices.forEach(
      (el) =>
        (el.onclick = () => {
          if (key === 'role') role = el.dataset.role as Actor['kind']
          else team = Number(el.dataset.team) as 0 | 1
          choices.forEach((b) => active(b, b === el))
          removeActor = false
          active(byId('unstamp'), false)
        }),
    )
  }
  click('rename', () => {
    nameInput.value = file.draft.title
    dialog.showModal()
    nameInput.select()
  })
  button('cancel').onclick = () => dialog.close('cancel')
  dialog.onclose = () => {
    const title = nameInput.value.trim()
    if (dialog.returnValue === 'ok' && title) {
      file.draft.title = title
      file.commit()
      state()
    }
  }
  click('blank', () => load(blank()))
  click('sample', () => load(showcase()))
  click('load', () => upload.click())
  upload.onchange = async () => {
    const source = upload.files?.[0]
    upload.value = ''
    if (!source) return
    try {
      if (source.size > 2e6) throw Error('size')
      load(validate(await source.text()))
    } catch {
      toast('未导入，请选择有效的星炬谷地图 JSON（2 MB 以内）')
    }
  }
  for (const id of ['export', 'save'])
    click(id, async () => {
      try {
        if (await file.export()) toast('地图已导出')
      } catch {
        toast('导出失败，请检查保存位置')
      }
    })
  if (window.island)
    click('legacy', async () => {
      if (!(await window.island.maps()).length) return toast('未找到旧版地图，请检查本机安装目录')
      window.island.openMode('map')
    })
  click('undo', () => step())
  click('redo', () => step(true))
  click('day', daylight)
  click('pass', () => inspect(mode === 'route' ? 'paint' : 'route'))
  click('preview', () => inspect(mode === 'people' ? 'paint' : 'people'))
  click('back', () => inspect('paint'))
  click('resetRoute', routeReset)
  click('walk', toggleWalk)
  click('overview', mapView)
  click('center', () => stage.home())
  click('zoomIn', () => stage.zoomIn(0.8))
  click('zoomOut', () => stage.zoomIn(1.25))
  click('smaller', () => brushSize(-0.35))
  click('larger', () => brushSize(0.35))
  click('rotate', rotate)
  click('clean', clean)
  click('detail', () => {
    stage.relief = !stage.relief
    byId('detail').innerHTML = icon(stage.relief ? 'check' : 'minus') + '地表细节'
  })
}
function begin(e: PointerEvent) {
  if (pointer !== undefined) return
  const p = stage.pick(e.clientX, e.clientY)
  const drag =
    e.button === 1 || e.button === 2 || keys.has(' ') || document.body.classList.contains('clean')
  if (!drag) {
    if (mode === 'route') return probe(p)
    if (!inside(p)) return toast('请在地图边界内操作')
    if (mode === 'people') return people(p, true)
    if (casting) {
      const error = stampActor(
        stage.world,
        file.draft,
        { ...p, kind: role, team, angle: actorAngle + (team ? 0 : Math.PI) },
        removeActor || e.shiftKey,
      )
      if (error) return toast(error)
      stage.actors.restore(stage.world, file.draft)
      file.commit()
      state()
      return
    }
  }
  pointer = e.pointerId
  canvas.setPointerCapture(pointer)
  if (drag) {
    pan = stage.pick(e.clientX, e.clientY, 0.45)
    canvas.classList.add('pan')
    return
  }
  pressZ = stage.z(p)
  stroke = new Stroke(file.draft, tool, size(), e.shiftKey, angle)
  paint(p)
}
function paint(p: Point) {
  if (!stroke) return
  if (stroke.paint(p)) {
    changed = true
    const edited = (last ? dist(p, last) : 0) + size() + (tool === 'road' ? 14 : 2.5)
    stage.refresh(file.draft, p, edited)
  }
  if (stroke.message) toast(stroke.message)
  last = p
}
function finish() {
  if (pointer !== undefined && canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer)
  if (changed) {
    file.commit()
    state()
  }
  stroke = pan = last = pointer = undefined
  changed = false
  canvas.classList.remove('pan')
}
function keydown(e: KeyboardEvent) {
  if (dialog.open || e.isComposing) return
  const k = e.key.toLowerCase()
  if (e.ctrlKey || e.metaKey) {
    if (k === 'z' || k === 'y') {
      e.preventDefault()
      step(k === 'y' || e.shiftKey)
    }
    if (k === 's') {
      e.preventDefault()
      button('save').click()
    }
    return
  }
  keys.add(k)
  if (['tab', ' '].includes(k)) e.preventDefault()
  if (pointer !== undefined) return
  if (k === '[' || k === ']') brushSize(k === '[' ? -0.2 : 0.2)
  if (e.repeat) return
  if (k === 'escape') {
    if (document.body.classList.contains('clean')) clean()
    else if (menus.some(([, id]) => !byId(id).hidden)) closeMenus()
    else inspect('paint')
  }
  if (k === 'tab') clean()
  if (k === 'p') button('pass').click()
  if (k === 'u') button('preview').click()
  if (k === 'm') mapView()
  if (k === 'r') rotate()
  if (k === '0') pickActor()
  if (k === 'l') daylight()
  if (/^[1-9]$/.test(k)) pickTool(palette[Number(k) - 1])
}
let usedSpace = false
function controls() {
  window.addEventListener('resize', resize)
  canvas.oncontextmenu = (e) => e.preventDefault()
  canvas.onpointerdown = (e) => {
    if (keys.has(' ')) usedSpace = true
    begin(e)
  }
  canvas.onpointermove = (e) => {
    if (pointer !== undefined && e.pointerId !== pointer) return
    cursor = { x: e.clientX, y: e.clientY }
    if (pan) {
      const b = stage.pick(e.clientX, e.clientY, 0.45)
      stage.pan(stage.focus.x + pan.x - b.x, stage.focus.y + pan.y - b.y)
    }
    if (stroke && e.buttons & 1) paint(stage.pick(e.clientX, e.clientY, pressZ))
  }
  canvas.onpointerleave = () => (cursor = undefined)
  canvas.onpointerup =
    canvas.onpointercancel =
    canvas.onlostpointercapture =
      (e) => {
        if (e.pointerId !== pointer) return
        // Pointer moves may be coalesced before the last frame of a fast stroke.
        if (e.type === 'pointerup' && stroke && last) {
          const end = stage.pick(e.clientX, e.clientY, pressZ)
          if (dist(end, last) > 0.01) paint(end)
        }
        finish()
      }
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      if (stroke) return
      if (e.shiftKey) brushSize(-Math.sign(e.deltaY) * 0.2)
      else
        stage.zoomIn(Math.exp(clamp(e.deltaY * 0.0017, -0.31, 0.31)), stage.pick(e.clientX, e.clientY))
    },
    { passive: false },
  )
  window.onkeydown = keydown
  window.onkeyup = (e) => {
    if (keys.has(' ') && e.key === ' ' && !usedSpace && !dialog.open && !stroke) stage.home()
    if (e.key === ' ') usedSpace = false
    keys.delete(e.key.toLowerCase())
  }
  window.onblur = () => {
    finish()
    keys.clear()
    cursor = undefined
    usedSpace = false
  }
}
function drawOverlay() {
  ctx.clearRect(0, 0, innerWidth, innerHeight)
  if (pan || document.body.classList.contains('clean')) return
  ctx.lineJoin = ctx.lineCap = 'round'
  if (mode === 'route') {
    if (!from) return
    if (path) {
      const points = [from, ...path]
      ctx.beginPath()
      for (const p of points) {
        const q = stage.project(p)
        ctx.lineTo(q.x, q.y)
      }
      ctx.strokeStyle = '#0e3629'
      ctx.lineWidth = 8
      ctx.stroke()
      ctx.strokeStyle = '#7bffbf'
      ctx.lineWidth = 4
      ctx.stroke()
    }
    for (const [p, text] of [
      [from, 'A'],
      [to, 'B'],
    ] as const)
      if (p) {
        const q = stage.project(p)
        ctx.beginPath()
        ctx.arc(q.x, q.y, 13, 0, Math.PI * 2)
        ctx.fillStyle = text === 'A' ? '#16654a' : '#944321'
        ctx.fill()
        ctx.strokeStyle = '#fffceb'
        ctx.lineWidth = 2
        ctx.stroke()
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillStyle = 'white'
        ctx.font = 'bold 15px sans-serif'
        ctx.fillText(text, q.x, q.y)
      }
    return
  }
  if (!cursor || mode !== 'paint') return
  const p = stroke && last ? last : stage.pick(cursor.x, cursor.y)
  if (!inside(p)) return
  const fixed = casting || tool === 'relic' || tool === 'house'
  const radius = casting ? 0.48 : fixed ? 1.18 * clamp(0.67 + 0.2 * size(), 0.8, 1.38) : size()
  ctx.beginPath()
  for (let i = 0; i <= 64; i++) {
    const a = (i * Math.PI) / 32
    const q = stage.project({ x: p.x + radius * Math.cos(a), y: p.y + radius * Math.sin(a) })
    ctx.lineTo(q.x, q.y)
  }
  ctx.closePath()
  ctx.fillStyle = tool === 'erase' ? '#ff55302e' : '#fff2a81c'
  ctx.fill()
  if (fixed) {
    const look = casting ? actorAngle + (team ? 0 : Math.PI) + Math.PI / 2 : angle
    const facing = stage.project({ x: p.x + radius * Math.sin(look), y: p.y - radius * Math.cos(look) })
    const base = stage.project(p)
    ctx.moveTo(base.x, base.y)
    ctx.lineTo(facing.x, facing.y)
  }
  ctx.lineWidth = 4
  ctx.strokeStyle = '#1c39296e'
  ctx.stroke()
  ctx.lineWidth = 1.8
  ctx.strokeStyle = casting ? (team ? '#35fff1' : '#ff6155') : tool === 'erase' ? '#ffb9a6' : '#fffbdf'
  ctx.stroke()
}
function loop(t: number) {
  const dt = clamp((t - lastFrame) / 1000, 0, 0.08)
  lastFrame = t
  const down = (k: string, other: string) => Number(keys.has(k) || keys.has(other))
  const x = down('d', 'arrowright') - down('a', 'arrowleft'),
    y = down('w', 'arrowup') - down('s', 'arrowdown')
  if ((x || y) && !pan && !stroke) {
    const step = dt * stage.distance * (keys.has('shift') ? 1.3 : 0.58)
    stage.pan(stage.focus.x + step * x, stage.focus.y + step * y)
  }
  stage.draw(t / 1000, dt)
  drawOverlay()
  const zoom = stage.zoom + '%'
  if (byId('zoom').textContent !== zoom) byId('zoom').textContent = zoom
  if (button('overview').classList.contains('active') !== stage.tall)
    active(button('overview'), stage.tall)
  button('zoomOut').disabled = stage.tall || stage.target >= 53
  button('zoomIn').disabled = stage.target <= 7
  document.getElementById('boot')?.remove()
  requestAnimationFrame(loop)
}
wire()
state()
pickTool(tool, false)
resize()
controls()
requestAnimationFrame(loop)
