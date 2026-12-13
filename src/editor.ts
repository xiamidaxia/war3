import * as T from 'three'
import { Actor } from './art'
import type { Spawn } from './combat'
import { stage, button, el, show, xy } from './controls'
import { clamp, dist, elevation, names, type Point, type World } from './data'
import {
  DRAFT,
  SAVE,
  blank,
  decode,
  heights,
  models,
  tiles,
  miniature,
  prepare,
  syncGround,
  updateCliffs,
  trees,
  Workshop,
  passable,
  inside,
  invalidSpawn,
  type Brush,
  type Draft,
} from './scene'
import './editor.css'

const root = { x: 65.8, y: 63.7 }
const controls: Record<string, string> = {
  raise: '连点叠高，拖动绘制山脊',
  lower: '连点下挖，低于水面会积水',
  level: '按下取样，拖动延展平面',
  smooth: '反复涂抹，让陡坡变缓',
  plateau: '按起点高度升起一级平台',
  land: '填回标准陆地',
  ford: '挖出可步行的浅水',
  lake: '挖出不可通行的深水',
  noise: '随机改变地形细节',
  sink: '按起点高度降低一级平台',
  ramp: '从高台向平地拖动，松开生成坡道',
  tree: '拖动种林，半径 1 可种单树',
  paint: '拖动涂绘地表',
  unit: '点击放置，按 R 旋转朝向',
  select: '拖动单位，R 旋转，Delete 删除',
  erase: '擦除笔刷内的树木和单位',
}
export function startEditor(w: World, canvas: HTMLCanvasElement) {
  let d = blank(true),
    error = ''
  try {
    const raw = localStorage.getItem(DRAFT)
    if (raw) d = decode(raw)
  } catch {
    error = '未能读取草稿，已打开示例'
  }
  const edit = new Workshop(d)
  prepare(w)
  syncGround(w, d)
  updateCliffs(w)
  const { v, c, center, pan, ring, map, run, toast, image } = stage(
    w,
    canvas,
    'editor',
    `
    <header class="strip left-side plate"><strong>场景工坊</strong><i></i>
      <button id="newScene">新建</button><button id="example">示例</button><button id="saveScene">保存</button><button id="loadScene">读取</button>
      <i></i><button id="import">导入</button><button id="export">导出</button><input id="file" type="file" accept=".json" hidden></header>
    <nav class="strip right-side plate">
      <button id="undo" title="⌘ Z">撤销</button><button id="redo" title="⇧ ⌘ Z">重做</button><i></i>
      <button id="daylight">白天</button><button id="play" class="active">▶ 试运行 F5</button><button id="back">查看地图</button></nav>
    <section class="plate palette">
      <div class="panel-title">地形高度 <small id="readout"></small></div>
      <div class="tilegrid" id="heights"></div>
      <div class="panel-title">地表纹理</div>
      <div class="tilegrid" id="textures"></div>
      <div class="panel-title">场景物件 <small id="totals"></small></div>
      <div class="tilegrid" id="objects"></div>
      <div class="tilegrid" id="army"></div>
      <div id="sides"><button id="blueTeam">蓝方</button><button id="redTeam">红方</button><button id="rotate">旋转 R</button></div>
      <label for="size">笔刷半径 <input type="range" min="1" max="7" value="2" id="size"><output id="radius"></output></label>
      <div id="views"><button id="grid">网格 G</button><button id="blocked">通行 P</button><button id="origin">居中</button></div>
      <div id="tip"></div>
    </section>
    <div class="plate" id="editorNote"><span id="action"></span><i></i><span id="coords">移动鼠标查看坐标和高度</span></div>
    <div id="navHelp">右键拖动画面　滚轮缩放　[ ] 调整笔刷</div>
  `,
  )
  document.title = '场景工坊'
  v.distance = 23
  const cameraKey = 'isleworks:editor-camera'
  const saved = sessionStorage.getItem(cameraKey)
  if (saved) {
    const camera = JSON.parse(saved)
    v.distance = clamp(camera.distance, 7, 85)
    center(camera.focus)
    sessionStorage.removeItem(cameraKey)
  } else center(root)
  let selected: Spawn | undefined, last: Point | undefined, mouse: Point | undefined
  let rampStart: Point | undefined
  let strokes = false,
    refresh = true,
    refreshLand = false,
    grid = false,
    blocked = false
  let base = miniature(w),
    lastBake = -1
  const slider = el('size') as HTMLInputElement
  const brushButtons = new Map<HTMLButtonElement, () => boolean>()
  function option(parent: string, id: string, label: string, on: () => boolean, action: () => void) {
    const b = document.createElement('button')
    b.id = id
    b.innerText = label
    b.title = controls[id] ?? label
    b.onclick = () => {
      selected = undefined
      action()
      ui()
    }
    el(parent).append(b)
    brushButtons.set(b, on)
    return b
  }
  for (const [tool, name] of Object.entries(heights))
    option(
      'heights',
      tool,
      name,
      () => edit.tool === tool,
      () => (edit.tool = tool as Brush),
    )
  const shape = document.createElement('button')
  shape.id = 'shape'
  shape.textContent = '○ 圆笔'
  shape.onclick = () => {
    edit.square = !edit.square
    shape.textContent = edit.square ? '□ 方笔' : '○ 圆笔'
  }
  el('heights').append(shape)
  tiles.forEach((name, i) => {
    const b = option(
      'textures',
      'tile' + i,
      name,
      () => edit.tool === 'paint' && edit.type === i,
      () => {
        edit.tool = 'paint'
        edit.type = i
      },
    )
    const icon = document.createElement('canvas'),
      sheet = v.art.canvas(w.terrain[i]),
      n = sheet.height / 4
    icon.width = icon.height = 48
    icon.getContext('2d')!.drawImage(sheet, sheet.width - n, 3 * n, n, n, 0, 0, 48, 48)
    b.prepend(icon)
  })
  for (const [tool, label] of [
    ['tree', '树木'],
    ['select', '选择 / 移动'],
    ['erase', '橡皮擦'],
  ])
    option(
      'objects',
      tool,
      label,
      () => edit.tool === tool,
      () => {
        edit.tool = tool as Brush
        if (tool === 'tree' && edit.radius === 2) resize(1)
      },
    )
  models.forEach((id) => {
    const b = option(
      'army',
      'place-' + id,
      ({ ogru: '步兵', ohun: '猎头者', oshm: '萨满', hfoo: '人族' } as Record<string, string>)[id],
      () => edit.tool === 'unit' && edit.model === id,
      () => {
        edit.tool = 'unit'
        edit.model = id
      },
    )
    const icon = new Image()
    icon.src = image(id)
    b.prepend(icon)
    b.title = names[id] + (id === 'oshm' ? ' · 首位蓝方萨满为英雄' : '')
  })
  function resize(r: number) {
    edit.radius = clamp(r, 1, 7)
    slider.value = String(edit.radius)
    show('radius', edit.radius)
  }
  resize(edit.radius)
  slider.oninput = () => resize(+slider.value)
  function ui() {
    for (const [b, active] of brushButtons) b.classList.toggle('active', active())
    el('blueTeam').classList.toggle('active', edit.team === 1)
    el('redTeam').classList.toggle('active', edit.team === 0)
    el('grid').classList.toggle('active', grid)
    el('blocked').classList.toggle('active', blocked)
    for (const [key, disable] of [
      ['undo', !edit.undo.length],
      ['redo', !edit.redo.length],
      ['loadScene', !localStorage.getItem(SAVE)],
    ] as const)
      (el(key) as HTMLButtonElement).disabled = disable
    show('totals', edit.data.trees.length + ' 树　' + edit.data.units.length + ' 人')
    const name =
      edit.tool === 'paint'
        ? tiles[edit.type]
        : edit.tool === 'unit'
          ? names[edit.model]
          : { tree: '树木', select: '选取', erase: '橡皮擦', ...heights }[edit.tool]
    show('action', selected ? names[selected.id] : name)
    show('tip', controls[edit.tool] + (blocked ? '　红色区域无法通行' : ''))
  }
  const store = (key = DRAFT) => {
    try {
      localStorage.setItem(key, JSON.stringify(edit.data))
      return true
    } catch {
      toast('本机存储空间不足，请导出场景')
      return false
    }
  }
  function changed(ground = false) {
    refresh = true
    if (ground) {
      syncGround(w, edit.data)
      refreshLand = true
    }
  }
  function apply(fn: () => void, land = false) {
    edit.start(root)
    fn()
    if (edit.end()) {
      changed(land)
      store()
    }
    ui()
  }
  function open(scene: Draft) {
    selected = undefined
    apply(() => (edit.data = scene), true)
    v.distance = 23
    center(root)
  }
  function restore(redo = false) {
    if (!strokes && edit.restore(redo)) {
      selected = undefined
      changed(true)
      store()
      ui()
    }
  }
  button('undo', () => restore())
  button('redo', () => restore(true))
  button('newScene', () => {
    open(blank())
    grid = true
    ui()
    toast('空白场景 · 撤销可恢复上一张')
  })
  button('example', () => open(blank(true)))
  button('saveScene', () => {
    if (store(SAVE)) toast('已保存到本机存档')
    ui()
  })
  button('loadScene', () => {
    try {
      open(decode(localStorage.getItem(SAVE) ?? ''))
      toast('已读取本机存档')
    } catch {
      toast('存档读取失败')
    }
  })
  const file = el('file') as HTMLInputElement
  button('import', () => file.click())
  file.onchange = async () => {
    const f = file.files?.[0]
    if (!f) return
    try {
      if (f.size > 1500000) throw Error()
      open(decode(await f.text()))
      toast('已导入场景')
    } catch {
      toast('无法读取，请选择工坊导出的 JSON 场景')
    }
    file.value = ''
  }
  button('export', async () => {
    try {
      if (await window.island.exportScene(JSON.stringify(edit.data))) toast('已导出场景')
    } catch {
      toast('导出失败，请检查文件名与写入权限')
    }
  })
  function team(n: number) {
    edit.team = n
    edit.angle = n ? 0 : Math.PI
    if (selected) apply(() => (selected!.team = n))
    ui()
  }
  button('redTeam', () => team(0))
  button('blueTeam', () => team(1))
  button('rotate', () => {
    edit.angle = (edit.angle + Math.PI / 4) % (Math.PI * 2)
    if (selected) apply(() => (selected!.angle = edit.angle))
    show('rotate', Math.round((edit.angle * 180) / Math.PI) + '° R')
  })
  button('origin', () => {
    v.distance = 23
    center(root)
  })
  button('daylight', () => {
    v.air.night = !v.air.night
    show('daylight', v.air.night ? '夜晚' : '白天')
  })
  button('grid', () => {
    grid = !grid
    ui()
  })
  button('blocked', () => {
    blocked = !blocked
    ui()
  })
  button('back', () => window.island.openMode('map'))
  button('play', () => {
    if (!edit.data.units.some((u) => u.team)) return toast('请先放置一个蓝方单位')
    const invalid = invalidSpawn(w, edit.data)
    if (invalid) {
      center(invalid)
      selected = invalid
      edit.tool = 'select'
      edit.team = invalid.team
      edit.angle = invalid.angle
      ui()
      return toast('该单位没有足够的通行空间，请移至空地后再试')
    }
    if (store()) {
      sessionStorage.setItem(cameraKey, JSON.stringify({ distance: v.distance, focus: v.focus }))
      window.island.openMode('preview')
    }
  })
  function pick(p: Point) {
    return edit.data.units
      .map((u) => ({ u, d: dist(v.screen(u, 0.42), p) }))
      .sort((a, b) => a.d - b.d)
      .find((x) => x.d < Math.max(15, (innerHeight * 0.68) / v.distance))?.u
  }
  function brush(p: Point) {
    if (!inside(p)) return
    if (edit.tool === 'select') {
      if (selected && edit.placeable(w, p, selected)) {
        selected.x = p.x
        selected.y = p.y
        changed()
      }
    } else if (edit.tool === 'unit') {
      if (!last) {
        if (edit.stroke(w, p)) changed()
        else toast(edit.data.units.length >= 64 ? '已达到 64 人上限' : '这里无法放置单位')
      }
    } else {
      const a = last ?? p,
        n = Math.max(1, Math.ceil(dist(p, a) * 2))
      for (let i = 1; i <= n; i++)
        if (edit.stroke(w, { x: a.x + ((p.x - a.x) * i) / n, y: a.y + ((p.y - a.y) * i) / n }))
          changed(edit.tool !== 'tree' && edit.tool !== 'erase')
    }
    last = p
  }
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId)
    if (e.button !== 0) return
    const p = v.ground(xy(e))
    if (!inside(p)) return toast('超出可编辑区域')
    strokes = true
    edit.start(p)
    last = undefined
    if (edit.tool === 'ramp') {
      rampStart = p
      last = p
    } else if (edit.tool === 'select') {
      selected = pick(xy(e))
      if (selected) {
        edit.team = selected.team
        edit.angle = selected.angle
      }
      ui()
    } else brush(p)
  }
  canvas.onpointermove = (e) => {
    mouse = xy(e)
    if (e.buttons & 6) pan(e)
    else if (strokes && rampStart) last = v.ground(mouse)
    else if (strokes && e.buttons & 1) brush(v.ground(mouse))
  }
  function finish() {
    if (!strokes) return
    if (rampStart && last) {
      if (edit.ramp(rampStart, last)) changed(true)
      else toast('请在两处不同高度之间拖动')
      rampStart = undefined
    }
    strokes = false
    last = undefined
    if (edit.end()) store()
    ui()
  }
  canvas.onpointerup = finish
  canvas.onpointercancel = finish
  canvas.onlostpointercapture = finish
  canvas.onpointerleave = () => (mouse = undefined)
  window.onkeydown = (e) => {
    const key = e.key.toLowerCase()
    if (e.ctrlKey || e.metaKey) {
      if (key === 's') {
        e.preventDefault()
        el('saveScene').click()
      }
      if (key === 'z' || key === 'y') {
        e.preventDefault()
        restore(e.shiftKey || key === 'y')
      }
      return
    }
    if (key === 'escape') el('select').click()
    if (key === '[' || key === ']') resize(edit.radius + (key === '[' ? -1 : 1))
    if ((key === 'delete' || key === 'backspace') && selected)
      apply(() => {
        edit.data.units = edit.data.units.filter((u) => u !== selected)
        selected = undefined
      })
    const id: Record<string, string> = {
      f5: 'play',
      g: 'grid',
      p: 'blocked',
      r: 'rotate',
      ' ': 'origin',
    }
    if (id[key]) {
      e.preventDefault()
      el(id[key]).click()
    }
  }
  // Share one pose and one draw call per model layer across all matching props.
  const batches = new Map<string, T.InstancedMesh[]>()
  function syncObjects() {
    w.objects = trees(w, edit.data)
    for (const meshes of batches.values()) for (const m of meshes) m.count = 0
    function add(key: string, p: Point, angle: number, scale: number, team?: number) {
      const id = key + '/' + team
      let meshes = batches.get(id)
      if (!meshes) {
        meshes = []
        const a = new Actor(
          v.art,
          key,
          'team' + (team ?? 1),
          team === undefined ? w.specs.LTlt.treeTexture : undefined,
        )
        for (const child of a.group.children)
          if (child instanceof T.Mesh && child.visible) {
            v.air.apply(child.material, 'object')
            const m = new T.InstancedMesh(child.geometry, child.material, team === undefined ? 4096 : 64)
            m.castShadow = m.receiveShadow = true
            m.count = 0
            meshes.push(m)
            v.scene.add(m)
          }
        batches.set(id, meshes)
      }
      const matrix = new T.Matrix4()
        .makeRotationZ(angle)
        .scale(new T.Vector3().setScalar(scale / 128))
        .setPosition(v.vec(p))
      for (const m of meshes) m.setMatrixAt(m.count++, matrix)
    }
    for (const o of w.objects) add(o.key, o, o.angle, o.scale)
    for (const u of edit.data.units) add(u.id, u, u.angle, w.specs[u.id].scale, u.team)
    for (const meshes of batches.values())
      for (const m of meshes) {
        m.visible = !!m.count
        m.instanceMatrix.needsUpdate = true
        if (m.count) m.computeBoundingSphere()
      }
    v.air.shadows(new Set(), [])
    base = miniature(w)
  }
  function overlay() {
    if (!grid && !blocked) return
    const range = Math.min(52, Math.ceil(v.distance))
    const a = Math.max(12, Math.floor(v.focus.x) - range),
      b = Math.min(116, Math.floor(v.focus.x) + range)
    const l = Math.max(11, Math.floor(v.focus.y) - range),
      h = Math.min(115, Math.floor(v.focus.y) + range)
    c.strokeStyle = '#eaf9cc55'
    c.lineWidth = 0.7
    c.fillStyle = '#ff401d61'
    for (let y = l; y < h; y++)
      for (let x = a; x < b; x++) {
        const wall = blocked && !passable(w, { x: x + 0.5, y: y + 0.5 })
        if (!grid && !wall) continue
        c.beginPath()
        for (const [i, j] of [
          [x, y],
          [x + 1, y],
          [x + 1, y + 1],
          [x, y + 1],
        ]) {
          const p = v.screen({ x: i, y: j }, Math.max(0, w.waterLevel - elevation(w, i, j)))
          c.lineTo(p.x, p.y)
        }
        c.closePath()
        if (grid) c.stroke()
        if (wall) c.fill()
      }
    if (blocked)
      for (const t of w.objects)
        if (dist(t, v.focus) < v.distance) ring(t, 0.54, '#ff7145bb', '#ff511b66')
  }
  let ghost: Actor | undefined,
    ghostId = ''
  function preview() {
    if (ghost) ghost.group.visible = false
    if (!mouse) return
    const p = v.ground(mouse),
      z = elevation(w, p.x, p.y) - w.waterLevel
    show('coords', inside(p) ? `X ${p.x.toFixed(1)}　Y ${p.y.toFixed(1)}　Z ${z.toFixed(2)}` : '边界外')
    show('readout', z < -0.5 ? '深水' : z < 0 ? '浅水' : z > 1.6 ? '高地' : '陆地')
    if (!inside(p) || edit.tool === 'select') return
    const unit = edit.tool === 'unit',
      tree = edit.tool === 'tree'
    const ok = !unit || edit.placeable(w, p)
    const color = !ok || edit.tool === 'erase' ? '#ff8154' : unit && edit.team ? '#78deff' : '#ffdf76'
    const radius = unit ? 0.55 : tree && edit.radius === 1 ? 0.5 : edit.radius
    if (rampStart) {
      const a = v.screen(rampStart),
        b = v.screen(p)
      c.beginPath()
      c.moveTo(a.x, a.y)
      c.lineTo(b.x, b.y)
      c.strokeStyle = color
      c.lineWidth = 3
      c.stroke()
      ring(rampStart, radius, color)
    }
    if (edit.square && !unit && !tree) {
      c.beginPath()
      for (const [x, y] of [
        [-1, 1],
        [1, 1],
        [1, -1],
        [-1, -1],
      ]) {
        const q = v.screen({ x: p.x + radius * x, y: p.y + radius * y })
        c.lineTo(q.x, q.y)
      }
      c.closePath()
      c.strokeStyle = color
      c.lineWidth = 1.5
      c.stroke()
      c.fillStyle = color + '22'
      c.fill()
    } else ring(p, radius, color, color + '22')
    if (!unit && !tree) return
    const id = unit ? edit.model : 'LTlt5',
      key = id + edit.team
    if (!ghost || key !== ghostId) {
      ghost?.dispose()
      ghostId = key
      ghost = new Actor(v.art, id, 'team' + edit.team, tree ? w.specs.LTlt.treeTexture : undefined)
      for (const child of ghost.group.children)
        if (child instanceof T.Mesh) {
          child.material.transparent = true
          child.material.opacity = 0.62
          child.castShadow = false
        }
      v.scene.add(ghost.group)
    }
    ghost.group.visible = true
    ghost.group.position.copy(v.vec(p))
    ghost.group.rotation.z = unit ? edit.angle : 1.5 * Math.PI
  }
  ui()
  if (error) toast(error)
  run((dt) => {
    v.game.time += dt
    if (refresh && (!strokes || v.game.time - lastBake > 0.09)) {
      if (refreshLand) {
        updateCliffs(w)
        v.rebuildGround()
      }
      syncObjects()
      refresh = false
      refreshLand = false
      lastBake = v.game.time
    }
    overlay()
    preview()
    for (const u of edit.data.units) {
      if (dist(u, v.focus) > v.distance * 1.4) continue
      ring(u, 0.45, u === selected ? '#ffec82' : u.team ? '#76c3ff' : '#ff6350')
    }
    v.draw([])
    map(base, edit.data.units)
  })
}
