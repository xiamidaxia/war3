import './style.css'
import { minimap } from './minimap'
import { setupMapMenu, setupVisuals } from './mapMenu'
import * as T from 'three'
import { Actor } from './art'
import { clamp, dist, names, type Point } from './data'
import { Game, isHall, taskName, type Site, type Building, type Unit } from './game'
import { Scenery } from './scenery/lighting'
import { View } from './view'

const el = (id: string) => document.getElementById(id)!
const canvas = (id: string) => el(id) as HTMLCanvasElement
const world = canvas('world'),
  mini = canvas('mini')
const xy = (e: MouseEvent) => ({ x: e.clientX, y: e.clientY })
const labels: Record<string, string> = {
  Move: '移动',
  Stop: '停止',
  GatherGold: '采集',
  Repair: '继续建造',
  HumanBuild: '建造',
  Cancel: '取消',
  ReturnGoods: '交付资源',
  RallyPoint: '设置集结点',
}
const hints: Record<string, string> = {
  hhou: '完工后增加 6 人口。',
  htow: '训练农民，接收黄金与木材。',
  hbar: '训练步兵。',
  hlum: '接收农民送回的木材。',
  hwtw: '建造一座哨塔，当前仅供展示。',
  hbla: '满足车间的建造条件。',
  halt: '满足城堡的升级条件。',
  hgra: '需要主城和伐木场。',
  harm: '需要主城和铁匠铺。',
  hars: '需要主城。',
  hvlt: '可建造，暂未开放商店。',
  hpea: '采集资源，建造人族建筑。',
  hfoo: '可选中和移动，暂未开放战斗。',
  hkee: '升级城镇大厅，解锁进阶建筑。',
  hcas: '将主城升级为城堡。',
  HumanBuild: '打开人族建筑列表。',
  GatherGold: '选择树木或金矿。',
  Repair: '选择未完工的建筑。',
}
const shortcuts: Record<string, string> = {
  htow: 'H',
  hhou: 'F',
  hbar: 'B',
  hbla: 'S',
  hlum: 'L',
  halt: 'A',
  hwtw: 'T',
  hvlt: 'V',
  harm: 'W',
  hars: 'R',
  hgra: 'G',
}
const at = (element: HTMLElement, p: Point) => {
  element.style.left = p.x + 'px'
  element.style.top = p.y + 'px'
}
const setText = (e: Element, t: string | number) => {
  if (e.textContent !== String(t)) e.textContent = String(t)
}
type Selection = Building | Site | Unit
type Action = { id: string; slot: number; key: string; run: () => void }

async function main() {
  el('valeReturn').onclick = () => window.island.openMode('vale')
  const query = new URLSearchParams(location.search)
  const currentMode = query.get('mode')
  const maps = await window.island.maps()
  const viewer = currentMode === 'map' || currentMode === 'practice'
  const entry = maps.find((m) => m.id === (viewer ? query.get('map') : 'tr'))
  if (entry) el('loading').textContent = '正在读取' + entry.title + '…'
  const w = await window.island.load()
  document.title = w.title + ' · ' + (currentMode === 'practice' ? '建造练习' : '地图查看器')
  if (currentMode === 'battle' || currentMode === 'preview')
    return (await import('./battle')).startBattle(w, world, currentMode === 'preview')
  if (currentMode === 'editor') return (await import('./editor')).startEditor(w, world)
  el('battle').onclick = () => window.island.openMode('battle')
  el('editor').onclick = () => window.island.openMode('editor')
  setupMapMenu(maps, w.mapId)
  el('homeMap').textContent = el('mapHeading').textContent = w.title
  if (w.mapId !== 'tr') {
    el('shore').textContent = '中央'
    el('shore').title = '返回地图中央（空格）'
    el('battle').title = '海龟岛 · 西岸遭遇战'
    el('editor').title = '编辑海龟岛场景'
  }
  const game = new Game(w)
  game.rate = 4
  const practice = currentMode === 'practice'
  document.body.className = practice ? 'practice' : 'viewer'
  const switchMode = () => window.island.openMode(practice ? 'map' : 'practice')
  el('build').onclick = el('atlasReturn').onclick = switchMode
  const scenery = practice ? undefined : await Scenery.load(w)
  const v = new View(game, world, practice, scenery),
    art = v.art
  const urls = new Map<string, string>()
  const image = (id: string) => {
    if (!urls.has(id)) urls.set(id, art.canvas(id).toDataURL())
    return urls.get(id)!
  }
  const css = (key: string, url: string) =>
    document.documentElement.style.setProperty('--' + key, 'url(' + url + ')')
  const crop = (
    key: string,
    c: HTMLCanvasElement,
    x: number,
    y: number,
    width: number,
    height: number,
  ) => {
    const out = document.createElement('canvas')
    out.width = width
    out.height = height
    out.getContext('2d')!.drawImage(c, x, y, width, height, 0, 0, width, height)
    css(key, out.toDataURL())
  }
  const sheet = document.createElement('canvas')
  sheet.width = 1600
  sheet.height = 512
  for (let i = 0; i < 4; i++)
    sheet.getContext('2d')!.drawImage(art.canvas('frame' + (i + 1)), i * 512, 0)
  crop('map', sheet, 0, 182, 306, 330)
  crop('orders', sheet, 1200, 192, 400, 320)
  css('back', image('minibg'))
  crop('pointer', art.canvas('cursor'), 0, 0, 32, 32)
  document.documentElement.style.setProperty('--hand', 'var(--pointer) 3 3, pointer')
  document
    .querySelectorAll<HTMLImageElement>('[data-art]')
    .forEach((img) => (img.src = image(img.dataset.art!)))

  const portrait = new Actor(art, 'portrait'),
    faceScene = new T.Scene(),
    cam = portrait.model.cameras[0]
  const camera = new T.PerspectiveCamera(37, 1, cam.nearClippingPlane, cam.farClippingPlane)
  camera.up.set(0, 0, 1)
  camera.position.fromArray(cam.position)
  camera.lookAt(new T.Vector3().fromArray(cam.targetPosition))
  portrait.group.scale.setScalar(1)
  const light = new T.DirectionalLight(0xfff0cf, 2.35)
  light.position.set(30, -20, 22)
  faceScene.add(portrait.group, new T.AmbientLight(0xffffff, 2.1), light)
  const faceRenderer = new T.WebGLRenderer({ canvas: canvas('face'), antialias: true })
  faceRenderer.setSize(224, 224, false)
  faceRenderer.setClearColor(0x213349)

  let selected: Selection[] = practice ? [game.units[2]] : [],
    catalog = practice,
    mode = '',
    plan = '',
    paused = false
  let mouse = { x: innerWidth / 2, y: innerHeight / 2 },
    drag: Point | undefined,
    pan: Point | undefined
  let actions: Action[] = [],
    lastKey = '',
    hover = '',
    lastTime = performance.now(),
    carry = 0,
    faceTime = -1
  const keys = new Set<string>(),
    groups = new Map<string, Unit[]>()
  const workers = () => selected.filter((s): s is Unit => 'task' in s)
  const building = () => (selected[0] && 'progress' in selected[0] ? selected[0] : undefined)
  const clear = () => {
    mode = ''
    plan = ''
    hover = ''
    el('tooltip').hidden = true
  }
  const choose = (list: Selection[], show = false) => {
    clear()
    selected = list
    catalog = show
    lastKey = ''
  }
  const center = (p: Point) => {
    v.overview = false
    v.focus = { x: p.x, y: p.y }
    v.positionCamera()
  }
  const idle = () => game.units.filter((u) => u.task === 'idle' && u.id === 'hpea')
  const nextIdle = () => {
    const pool = idle()
    if (!pool.length) {
      game.notice('没有空闲农民')
      return
    }
    const u = pool[(pool.indexOf(workers()[0]) + 1) % pool.length]
    choose([u])
    center(u)
  }
  function pause() {
    keys.clear()
    drag = pan = undefined
    el('drag').hidden = true
    paused = !paused
    el('pause').hidden = !paused
    el('tooltip').hidden = true
  }
  const jump = (p: Point) => {
    v.air.anchor = undefined
    center(p)
  }
  const overview = () => {
    v.overview = !v.overview
    v.positionCamera()
  }
  const fog = () => {
    v.air.mode = v.air.mode === 'clear' ? 'explored' : v.air.mode === 'explored' ? 'exploring' : 'clear'
    if (v.air.mode === 'exploring') v.air.vision.reset()
    if (v.overview) overview()
  }
  const day = () => {
    v.air.night = !v.air.night
  }
  el('shore').onclick = () => v.resetCamera()
  el('help').onclick = pause
  el('all').onclick = overview
  el('day').onclick = day
  el('fog').onclick = fog
  const quality = v.air.scenery && setupVisuals(v.air.scenery)
  w.starts.forEach((point, i) => {
    const button = document.createElement('button')
    button.textContent = String(i + 1)
    button.onclick = () => jump(point)
    el('locations').append(button)
  })
  el('home').onclick = () => v.home()
  el('idle').onclick = nextIdle
  el('menu').onclick = el('resume').onclick = pause
  el('portrait').onclick = () => {
    if (selected[0]) center(selected[0])
  }
  el('speed').onclick = () => {
    game.rate = game.rate === 8 ? 1 : game.rate * 2
  }
  let toast = 0
  game.notice = (msg, p) => {
    if (p) {
      const item = document.createElement('div')
      item.innerText = msg
      at(item, v.screen(p, 1))
      el('effects').append(item)
      item.animate(
        [
          { opacity: 1, translate: '0 0' },
          { opacity: 0, translate: '0 -55px' },
        ],
        { duration: 1400 },
      ).onfinish = () => item.remove()
    } else {
      setText(el('toast'), msg)
      el('toast').hidden = false
      clearTimeout(toast)
      toast = window.setTimeout(() => (el('toast').hidden = true), 1800)
    }
  }
  const signal = (p: Point) => {
    const item = document.createElement('div')
    item.style.cssText = 'width:54px;height:34px;background:var(--circle) center/100% 100%'
    at(item, v.screen(p))
    el('effects').append(item)
    item.animate(
      [
        { scale: 1.2, opacity: 1 },
        { scale: 0.25, opacity: 0 },
      ],
      { duration: 540 },
    ).onfinish = () => item.remove()
  }
  css('circle', image('Small'))
  function describe(id: string) {
    const a = actions.find((k) => k.id === id)
    const box = el('tooltip')
    if (!a) {
      box.hidden = true
      return
    }
    const b = building(),
      s = w.specs[id]
    let text = '<strong>' + (names[id] || labels[id]) + '　' + a.key + '</strong>'
    if (s) {
      const price = game.price(id, b),
        reason = game.problem(id, b)
      text +=
        '<span><img src="' +
        image('Gold') +
        '">' +
        price.gold +
        '　<img src="' +
        image('Lumber') +
        '">' +
        price.wood +
        '　' +
        s.seconds +
        ' 秒</span>'
      if (reason) text += '<em>' + reason + '</em>'
    }
    box.innerHTML = text + (hints[id] || '')
    box.hidden = false
  }
  function refresh() {
    const first = selected[0],
      b = building(),
      units = workers()
    const key = [
      first?.id,
      selected.length,
      b?.progress === 1,
      b?.queue.join(),
      catalog,
      !!plan,
      mode,
      units.some((u) => u.load),
      game.gold,
      game.wood,
      game.cap,
      game.used,
      game.buildings.filter((b) => b.progress === 1).length,
    ].join('/')
    if (lastKey === key) return
    lastKey = key
    actions = []
    const add = (
      slot: number,
      id: string,
      key: string,
      run = () => {
        mode = id
        plan = ''
        catalog = false
      },
    ) => actions.push({ slot, id, key, run })
    const cancel = (fn: () => void) => add(11, 'Cancel', 'Esc', fn)
    if (plan || mode) cancel(clear)
    else if (units.length) {
      const peasant = units.some((u) => u.id === 'hpea')
      if (catalog && peasant) {
        for (const id of w.buildList)
          add(w.specs[id].slot, id, shortcuts[id], () => {
            const reason = game.problem(id)
            if (reason) {
              game.notice(reason)
              return
            }
            plan = id
            mode = ''
            catalog = true
          })
        cancel(() => {
          catalog = false
        })
      } else {
        add(0, 'Move', 'M')
        add(1, 'Stop', 'S', () => units.forEach((u) => game.stop(u)))
        if (peasant) {
          add(2, 'GatherGold', 'G')
          add(3, 'Repair', 'R')
          if (units.some((u) => u.load))
            add(4, 'ReturnGoods', 'C', () => units.forEach((u) => game.deliver(u)))
          add(8, 'HumanBuild', 'B', () => {
            catalog = true
          })
        }
      }
    } else if (b) {
      if (b.progress < 1)
        cancel(() => {
          game.cancel(b)
          choose([])
        })
      else {
        if (isHall(b.id) || b.id === 'hbar') {
          const id = isHall(b.id) ? 'hpea' : 'hfoo'
          add(0, id, id === 'hpea' ? 'P' : 'F', () => game.enqueue(b, id))
          add(3, 'RallyPoint', 'R')
          if (b.id === 'htow' || b.id === 'hkee') {
            const upgrade = b.id === 'htow' ? 'hkee' : 'hcas'
            add(8, upgrade, 'U', () => game.enqueue(b, upgrade))
          }
        }
        if (b.queue.length) cancel(() => game.cancel(b))
      }
    }
    const buttons = el('buttons')
    buttons.replaceChildren()
    for (const a of actions) {
      const btn = document.createElement('button')
      btn.setAttribute('aria-label', names[a.id] || labels[a.id])
      btn.dataset.id = a.id
      btn.style.gridArea = Math.floor(a.slot / 4) + 1 + ' / ' + ((a.slot % 4) + 1)
      btn.style.setProperty('--icon', 'url(' + image(a.id) + ')')
      btn.innerHTML = '<kbd>' + a.key + '</kbd>'
      if (w.specs[a.id] && game.problem(a.id, b)) btn.className = 'locked'
      btn.onclick = () => {
        clear()
        a.run()
        refresh()
      }
      btn.onmouseenter = () => {
        hover = a.id
        describe(hover)
      }
      btn.onmouseleave = () => {
        hover = ''
        el('tooltip').hidden = true
      }
      buttons.append(btn)
    }
    describe(hover)
    el('detail').hidden = !first
    if (!first) return
    el('face').hidden = first.id !== 'hpea'
    const pic = el('static') as HTMLImageElement
    pic.hidden = !el('face').hidden
    if (!pic.hidden)
      pic.src = image(first.spec.treeTexture ? 'Lumber' : first.id === 'ngol' ? 'Goldmine' : first.id)
    setText(
      el('name'),
      (first.spec.treeTexture ? '树木' : names[first.id]) +
        (selected.length > 1 ? ' × ' + selected.length : ''),
    )
    const q = el('queue')
    q.replaceChildren()
    if (b)
      b.queue.forEach((id, i) => {
        const btn = document.createElement('button')
        btn.title = '取消' + names[id]
        btn.innerHTML = '<img src="' + image(id) + '">'
        btn.onclick = () => game.cancel(b, i)
        q.append(btn)
      })
  }
  function info() {
    const first = selected[0],
      b = building()
    if (!first) return
    let status = '',
      hint = '',
      bar = 1,
      label = first.spec.hp + ' / ' + first.spec.hp
    if ('amount' in first) {
      label = first.amount.toLocaleString() + (first.id === 'ngol' ? ' 黄金' : ' 木材')
      status = '中立资源'
      hint = '选择农民后，右键点击此处开始采集。'
    } else if ('task' in first) {
      status = first.path.length ? '移动中' : taskName[first.task]
      hint =
        first.id === 'hfoo'
          ? '右键移动　·　S 停止'
          : catalog
            ? '选择建筑后左键放置　·　Esc 返回'
            : 'B 建造　·　右键采集、移动或协助施工'
      if (first.load) status += '　' + first.load + (first.cargo === 'gold' ? ' 金' : ' 木')
    } else if (b) {
      if (b.progress < 1) {
        bar = b.progress
        label = Math.floor(bar * 100) + '%'
        const n = game.units.filter((u) => u.job === b && u.task === 'build').length
        status = n ? n + ' 名农民施工' : '已停工'
        hint = '右键派遣农民继续施工　·　Esc 取消工程'
      } else if (b.queue.length) {
        const id = b.queue[0]
        status = (isHall(id) ? '升级' : '训练') + names[id]
        bar = clamp(b.elapsed / w.specs[id].seconds, 0, 1)
        label = Math.floor(bar * 100) + '%'
      } else {
        status = '人族建筑'
        hint = isHall(b.id)
          ? 'P 训练农民　·　右键设置集结点'
          : b.id === 'hbar'
            ? 'F 训练步兵　·　右键设置集结点'
            : b.id === 'hhou' || b.id === 'hlum'
              ? hints[b.id]
              : '已完工　·　当前仅支持建造'
      }
    }
    setText(el('status'), status)
    setText(el('hint'), hint)
    el('hint').hidden = !hint
    setText(el('bar').lastElementChild!, label)
    ;(el('bar').firstElementChild as HTMLElement).style.width = bar * 100 + '%'
  }

  const ctx = mini.getContext('2d')!,
    mm = art.canvas('minimap')
  const radar = minimap(w, mini.width)
  const mp = radar.project
  const miniPoint = (e: MouseEvent) => {
    const r = mini.getBoundingClientRect()
    return radar.unproject({
      x: ((e.clientX - r.left) / r.width) * mini.width,
      y: ((e.clientY - r.top) / r.height) * mini.height,
    })
  }
  const bars = new Map<Building, HTMLElement>()
  function hud() {
    if (!practice) {
      setText(el('day'), v.air.night ? '夜晚' : '白天')
      setText(el('all'), v.overview ? '近景' : '全图')
      el('all').classList.toggle('on', v.overview)
      el('shore').classList.toggle('on', !v.overview && dist(v.focus, v.initialFocus) < 0.5)
      setText(
        el('fog'),
        v.overview || v.air.mode === 'clear'
          ? '无迷雾'
          : v.air.mode === 'explored'
            ? '战争迷雾'
            : '探索中',
      )
    } else {
      refresh()
      info()
      setText(el('gold'), game.gold.toLocaleString())
      setText(el('wood'), game.wood)
      setText(el('food'), game.used + ' / ' + game.cap)
      setText(el('idle').lastElementChild!, idle().length)
      setText(el('speed'), game.rate + '×')
      setText(document.querySelector('time')!, new Date(game.time * 1000).toISOString().slice(14, 19))
    }
    ctx.drawImage(mm, 0, 0, 420, 420)
    if (!practice) {
      radar.fog(ctx, v.air.mini)
      for (const [i, pos] of w.starts.entries()) {
        const p = mp(pos)
        ctx.fillStyle = ['#f63e39', '#408dff', '#0dffe9', '#c054ff', '#fff037', '#ff9328'][i]
        ctx.fillRect(p.x - 6, p.y - 6, 12, 12)
      }
    }
    for (const s of [
      ...game.sources.filter((o) => o.id === 'ngol' && o.amount),
      ...(practice ? game.buildings : []),
      ...(practice ? game.units : []),
    ]) {
      const p = mp(s),
        r = 'amount' in s ? 7 : 'task' in s ? 3 : 6
      ctx.fillStyle = 'amount' in s ? '#ffe045' : '#479bff'
      ctx.strokeStyle = '#131613'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }
    ctx.beginPath()
    for (const [x, y] of [
      [0, 0],
      [innerWidth, 0],
      [innerWidth, innerHeight],
      [0, innerHeight],
    ]) {
      const p = mp(v.ground({ x, y }))
      ctx.lineTo(p.x, p.y)
    }
    ctx.closePath()
    ctx.strokeStyle = 'white'
    ctx.lineWidth = 3
    ctx.stroke()
    if (!practice) return
    for (const b of game.buildings) {
      if (b.progress === 1) continue
      if (!bars.has(b)) {
        const node = document.createElement('div')
        node.className = 'progress'
        node.innerHTML = '<i></i>'
        el('effects').append(node)
        bars.set(b, node)
      }
      const node = bars.get(b)!
      at(node, v.screen(b, 1.8))
      ;(node.firstChild as HTMLElement).style.width = b.progress * 100 + '%'
    }
    for (const [b, node] of bars)
      if (b.progress === 1 || !game.buildings.includes(b)) {
        node.remove()
        bars.delete(b)
      }
  }
  function order(p: Point, target?: Selection) {
    const b = building(),
      list = workers()
    if (b && (isHall(b.id) || b.id === 'hbar') && b.progress === 1) {
      b.rally = p
      game.notice('已设置集结点', p)
    } else if (list.length) {
      if (target && 'amount' in target && mode !== 'Move' && list.some((u) => u.id === 'hpea')) {
        list.forEach((u) => game.harvest(u, target))
      } else if (target && 'progress' in target && target.progress < 1 && mode !== 'Move') {
        if (!game.assign(target, list)) game.notice('需要能到达工地的农民')
      } else if (mode === 'GatherGold' || mode === 'Repair') {
        game.notice('请选择有效目标')
        return
      } else if (target && 'progress' in target && isHall(target.id) && list.some((u) => u.load))
        list.forEach((u) => game.deliver(u))
      else game.move(list, p)
      signal(p)
    }
    clear()
  }
  function back() {
    if (paused) {
      pause()
      return
    }
    if (mode || plan) clear()
    else if (catalog) catalog = false
    else {
      const a = actions.find((a) => a.id === 'Cancel')
      if (a) a.run()
      else choose([])
    }
  }
  window.oncontextmenu = (e) => e.preventDefault()
  mini.onmousedown = (e) => {
    if (paused) return
    if (e.button === 0) center(miniPoint(e))
    if (e.button === 2 && practice) order(miniPoint(e))
  }
  mini.onmousemove = (e) => {
    if (e.buttons === 1 && !paused) center(miniPoint(e))
  }
  let press: Point | undefined
  world.onmousedown = (e) => {
    if (paused) return
    mouse = xy(e)
    if (!practice) {
      if (e.button === 2) {
        v.air.anchor = undefined
        game.notice('视野跟随镜头')
        return
      }
      press = mouse
      if (!v.overview) pan = mouse
      return
    }
    if (e.button === 1) {
      pan = mouse
      return
    }
    if (e.button === 2) {
      if (plan || mode) {
        clear()
        return
      }
      order(v.ground(mouse), v.pick(mouse))
      return
    }
    if (plan) {
      if (game.build(plan, v.ground(mouse), workers()) && !e.shiftKey) {
        clear()
        catalog = false
      }
      return
    }
    if (mode) {
      order(v.ground(mouse), v.pick(mouse))
      return
    }
    drag = mouse
  }
  window.onmousemove = (e) => {
    if (paused) return
    mouse = xy(e)
    if (pan) {
      const scale = v.distance / innerHeight
      v.focus.x -= (mouse.x - pan.x) * scale * 0.72
      v.focus.y += (mouse.y - pan.y) * scale * 0.91
      v.positionCamera()
      pan = mouse
    }
    if (drag && dist(drag, mouse) > 5) {
      const box = el('drag')
      box.hidden = false
      at(box, { x: Math.min(drag.x, mouse.x), y: Math.min(drag.y, mouse.y) })
      box.style.width = Math.abs(mouse.x - drag.x) + 'px'
      box.style.height = Math.abs(mouse.y - drag.y) + 'px'
    }
  }
  window.onmouseup = (e) => {
    if (!practice) {
      if (!paused && press && dist(press, xy(e)) < 4) {
        const point = v.ground(xy(e))
        if (v.overview) jump(point)
        else {
          v.air.anchor = point
          signal(point)
          game.notice('视野已固定，右键恢复跟随')
        }
      }
      press = pan = undefined
      return
    }
    if (e.button === 1) pan = undefined
    if (!drag || e.button !== 0 || paused) return
    const origin = drag
    drag = undefined
    el('drag').hidden = true
    if (dist(origin, xy(e)) > 5) {
      const group = game.units.filter((u) => {
        const p = v.screen(u, 0.34)
        return (p.x - origin.x) * (p.x - e.clientX) <= 0 && (p.y - origin.y) * (p.y - e.clientY) <= 0
      })
      if (group.length) choose([...new Set([...(e.shiftKey ? workers() : []), ...group])])
      return
    }
    const s = v.pick(xy(e))
    if (s && 'task' in s && e.shiftKey) {
      choose(workers().includes(s) ? workers().filter((u) => u !== s) : [...workers(), s])
    } else choose(s ? [s] : [])
  }
  world.ondblclick = (e) => {
    if (!practice) return
    const s = v.pick(xy(e))
    if (!s || !('task' in s)) return
    choose(
      game.units.filter((u) => {
        const p = v.screen(u)
        return u.id === s.id && p.x > 0 && p.y > 0 && p.x < innerWidth && p.y < innerHeight
      }),
    )
  }
  world.onwheel = (e) => {
    if (!paused && !v.overview) {
      v.distance = clamp(v.distance * Math.exp(clamp(e.deltaY * 0.001, -0.3, 0.3)), 7, 33)
      v.positionCamera()
    }
  }
  window.onkeydown = (e) => {
    if (el('mapList').matches(':popover-open')) return
    if (e.key === 'F10') {
      e.preventDefault()
      if (!e.repeat) pause()
      return
    }
    if (e.key === 'Escape') {
      if (paused) pause()
      else if (!practice) {
        if (v.overview) overview()
        v.air.anchor = undefined
        document.body.classList.remove('clean')
      } else if (!e.repeat) back()
      return
    }
    if (paused) return
    if (e.key.startsWith('Arrow')) {
      keys.add(e.key)
      e.preventDefault()
      return
    }
    if (e.repeat) return
    if (!practice) {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (e.code === 'Tab') {
        e.preventDefault()
        document.body.classList.toggle('clean')
      }
      if (e.code === 'Space') {
        e.preventDefault()
        v.resetCamera()
      }
      if (e.code === 'KeyD') day()
      if (e.code === 'KeyF') fog()
      if (e.code === 'KeyM') overview()
      if (e.code === 'KeyV') quality?.click()
      const start = w.starts[Number(e.key) - 1]
      if (start) jump(start)
      return
    }
    if (e.code === 'Space') {
      e.preventDefault()
      v.home()
      return
    }
    if (e.key === 'F1') {
      e.preventDefault()
      nextIdle()
      return
    }
    if (/^Digit[0-9]$/.test(e.code)) {
      e.preventDefault()
      if (e.ctrlKey || e.metaKey) groups.set(e.code, workers())
      else if (groups.get(e.code)?.length) choose(groups.get(e.code)!)
      return
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const k = e.key.toUpperCase()
    if (k === 'B' && workers().some((u) => u.id === 'hpea') && !plan && !mode && !catalog) {
      catalog = true
      refresh()
      return
    }
    const a = actions.find((a) => a.key === k)
    if (a) {
      clear()
      a.run()
      refresh()
    }
  }
  window.onkeyup = (e) => keys.delete(e.key)
  window.onblur = () => {
    keys.clear()
    drag = pan = undefined
    el('drag').hidden = true
  }
  world.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    if (!paused) pause()
  })
  function frame(now: number) {
    const dt = Math.min(0.15, (now - lastTime) / 1000)
    lastTime = now
    if (!paused) {
      carry += dt
      while (carry >= 1 / 30) {
        if (practice) game.tick(1 / 30)
        else game.time += 1 / 30
        carry -= 1 / 30
      }
      if (keys.size && !v.overview) {
        v.focus.x += (+keys.has('ArrowRight') - +keys.has('ArrowLeft')) * dt * v.distance * 0.72
        v.focus.y += (+keys.has('ArrowUp') - +keys.has('ArrowDown')) * dt * v.distance * 0.72
        v.positionCamera()
      }
      if (selected[0] && 'amount' in selected[0] && !selected[0].amount) choose([])
      const reason = v.ghost(plan, mouse)
      const guide = el('guide')
      guide.hidden = !plan && !mode
      if (!guide.hidden)
        setText(
          guide,
          plan
            ? names[plan] + '　' + (reason || '左键放置') + '　·　右键取消'
            : labels[mode] + '　·　请选择目标',
        )
      world.style.cursor = mode || plan ? 'crosshair' : ''
      v.draw(selected)
      hud()
      if (practice && !el('face').hidden && game.time - faceTime > 0.05) {
        faceTime = game.time
        portrait.pose('Portrait', game.time)
        faceRenderer.render(faceScene, camera)
      }
    }
    requestAnimationFrame(frame)
  }
  el('loading').remove()
  document.querySelector('main')!.hidden = false
  frame(performance.now())
}
main().catch(async (err) => {
  console.error(err.stack)
  const box = el('loading') || document.body.appendChild(document.createElement('div'))
  box.id = 'loading'
  box.innerText = '加载失败，请检查 Warcraft III (Legacy) 安装目录。\n' + String(err)
  const choices = await window.island.maps()
  for (const map of choices) {
    const btn = document.createElement('button')
    btn.textContent = map.title
    btn.onclick = () => window.island.openMode('map', map.id)
    box.append(btn)
  }
})
