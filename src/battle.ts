import * as T from 'three'
import { Actor } from './art'
import { Combat, step, type Unit, type Order } from './combat'
import { button, el, show, stage, xy } from './controls'
import { type Key, type Point, type World, clamp, dist, names } from './data'
import { mean, pos } from './squad'
import { readDraft, miniature } from './scene'
import './battle.css'

const states: Record<Order, string> = {
  idle: '警戒',
  hold: '驻守',
  move: '移动',
  attackMove: '攻击移动',
  focus: '集火',
  cast: '施法',
  return: '归队',
}
const actions = [
  ['a', 'Attack', '攻击', '点击地面沿途接敌，点击敌人集中攻击'],
  ['s', 'Stop', '停止', '取消当前命令，恢复警戒'],
  ['h', 'HoldPosition', '驻守', '原地攻击射程内的敌人'],
  ['q', 'AOcl', '闪电链', '选择敌方目标'],
  ['w', 'AOhw', '治疗波', '选择友方目标，也可选择自己'],
  ['e', 'AOws', '战争践踏', '立即震晕身边的敌人'],
]
export function startBattle(w: World, canvas: HTMLCanvasElement, preview: boolean) {
  const custom = preview ? readDraft(w) : undefined
  w.units = w.units.filter((o) => o.player !== 12)
  document.title = preview ? '工坊 · 试运行' : '兽族 · 西岸遭遇战'
  const sim = new Combat(w, custom?.units)
  const { v, c, center, image, map, mapPoint, radar, pan, ring, toast, run } = stage(
    w,
    canvas,
    'battle',
    `
    <header class="strip left-side plate"><strong>${custom ? '场景试运行' : '西岸遭遇战'}</strong><i></i>
      <span class="blue" id="blue"></span><span class="red" id="red"></span><i></i><time id="time"></time></header>
    <nav class="strip right-side plate"><button id="paths">路径 P</button><button id="mist">迷雾 F</button><i></i>
    <button id="freeze">暂停</button><button id="restart">重开</button><button id="back">${custom ? '返回编辑' : '查看地图'}</button></nav>
    <div id="pips"></div>
    <div class="command-hint" id="commandHint"></div>
    <section id="troops" class="plate"><button id="portraitBtn"></button><div><div id="summary"></div><div id="squad"></div></div></section>
    <section id="ordersBox" class="plate"></section>
    <aside id="abilityTip" class="plate" hidden></aside>
    <div id="result" class="plate" hidden></div>
  `,
  )
  v.distance = clamp(24 / Math.max(1, innerWidth / innerHeight), 14.8, 20)
  const squad = sim.alive(1)
  const middle = mean(squad)
  center(
    custom
      ? squad.some((u) => dist(u, middle) < 4)
        ? middle
        : (sim.hero ?? squad[0])
      : { x: 37, y: 71.75 },
  )
  const base = preview ? miniature(w) : v.art.canvas('minimap')
  let selected = squad,
    aim = '',
    paused = false,
    debug = false,
    accumulator = 0
  let cursor = { x: -300, y: -300 },
    drag: Point | undefined,
    marker: { at: number; p: Point; color: string } | undefined
  const groups = new Map<string, Unit[]>()
  const figures = sim.units.map((u, i) => {
    const actor = new Actor(v.art, u.id, 'team' + u.team)
    actor.group.scale.multiplyScalar(w.specs[u.id].scale * (u.hero ? 1.22 : 1))
    const circle = (size: number, tex: string, color: number) =>
      new T.Mesh(
        new T.PlaneGeometry(size, size, 8, 8),
        new T.MeshBasicMaterial({
          map: v.art.texture(tex),
          color,
          transparent: true,
          depthWrite: false,
        }),
      )
    const halo = circle(u.hero ? 1.18 : 0.96, 'Small', u.hero ? 0xffd65b : 0x32ff22)
    const shadow = circle(0.94, 'shadow', 0x666666)
    shadow.material.opacity = 0.58
    shadow.renderOrder = 3
    halo.renderOrder = 4
    v.scene.add(actor.group, halo, shadow)
    const bar = document.createElement('div')
    bar.className = 'pip ' + (u.hero ? 'champion' : u.team ? 'ally' : 'enemy')
    bar.dataset.index = String(i)
    bar.dataset.model = u.id
    bar.innerHTML = '<b></b>' + (u.hero ? '<em></em>' : '')
    el('pips').append(bar)
    return { actor, halo, shadow, u, bar, i }
  })
  const visible = (u: Unit) => !!u.team || v.air.mode === 'clear' || v.air.vision.sees(u)
  sim.inSight = visible
  function pick(p: Point) {
    let best: Unit | undefined,
      min = Infinity
    const r = clamp((innerHeight * 0.53) / v.distance, 15, 65)
    for (const u of sim.alive()) {
      if (!visible(u)) continue
      const q = v.screen(u, 0.48)
      const d = Math.hypot(p.x - q.x, (p.y - q.y) * 0.73)
      if (d < r && d < min) {
        best = u
        min = d
      }
    }
    return best
  }
  function select(list: Unit[], add = false) {
    list = list.filter((u) => u.hp && u.team)
    selected = add
      ? [...selected.filter((u) => !list.includes(u)), ...list.filter((u) => !selected.includes(u))]
      : list
    aim = ''
  }
  function locate() {
    const list = selected.length ? selected : sim.alive(1)
    if (list.length) center(mean(list))
  }
  function togglePause() {
    paused = !paused
    show('freeze', paused ? '继续' : '暂停')
    el('freeze').classList.toggle('active', paused)
  }
  button('freeze', togglePause)
  button('restart', () => location.reload())
  button('back', () => window.island.openMode(custom ? 'editor' : 'map'))
  button('portraitBtn', locate)
  button('paths', () => el('paths').classList.toggle('active', (debug = !debug)))
  button('mist', () => {
    v.air.mode = v.air.mode === 'clear' ? 'explored' : 'clear'
    el('mist').classList.toggle('active', v.air.mode !== 'clear')
  })
  function command(key: string) {
    if (!selected.length) return toast('请先选中单位')
    if (key === 'h' || key === 's') {
      sim.stop(selected, key === 'h')
      aim = ''
      return
    }
    if (key === 'a') {
      aim = key
      return
    }
    const hero = sim.hero
    if (!hero || !selected.includes(hero)) return toast('按 F1 选中英雄')
    const error = sim.available(hero, key as Key)
    if (error) return toast(error)
    if (key === 'e') {
      sim.cast(hero, key)
      aim = ''
    } else aim = key
  }
  const buttons = actions.map(([key, icon, name, hint]) => {
    const b = document.createElement('button')
    b.id = 'cmd-' + key
    b.innerHTML = `<img src="${image(icon)}"><kbd>${key.toUpperCase()}</kbd><b></b><span>${name}</span>`
    b.onclick = () => command(key)
    const s = w.spells[key as Key]
    b.onmouseenter = () => {
      const tip = el('abilityTip')
      tip.hidden = false
      tip.innerHTML =
        `<strong>${name}　${key.toUpperCase()}</strong><br>${hint}` +
        (s
          ? `<br>${s.power} ${key === 'w' ? '治疗' : '伤害'} · ${s.stun ? s.stun + ' 秒眩晕' : '最多 ' + s.count + ' 个目标'}<br><span>${s.cost} 魔法　${s.cooldown} 秒冷却</span>`
          : '')
    }
    b.onmouseleave = () => (el('abilityTip').hidden = true)
    el('ordersBox').append(b)
    return b
  })
  function order(p: Point, u?: Unit) {
    if (!selected.length) return
    let color = '#9bff58'
    if (aim === 'q' || aim === 'w') {
      const hero = sim.hero
      if (!hero) return
      const error = sim.cast(hero, aim, u)
      if (error) return toast(error)
      color = aim === 'q' ? '#7fddff' : '#96ff9c'
    } else if (u && !u.team) {
      if (!sim.focus(selected, u)) return toast('当前部队无法接近目标')
      color = '#ff7050'
    } else {
      if (!sim.move(selected, p, aim === 'a')) return toast('目标附近没有可达的队形落点')
      if (aim) color = '#ff984a'
    }
    marker = { at: sim.clock, p: pos(u && !u.team ? u : p), color }
    aim = ''
  }
  radar.oncontextmenu = (e) => {
    e.preventDefault()
    order(mapPoint(e))
  }
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId)
    cursor = xy(e)
    if (e.button === 2) {
      if (aim) aim = ''
      else order(v.ground(cursor), pick(cursor))
    } else if (!e.button) {
      if (aim) order(v.ground(cursor), pick(cursor))
      else drag = cursor
    }
  }
  canvas.onpointermove = (e) => {
    cursor = xy(e)
    if (e.buttons === 4) pan(e)
  }
  canvas.onpointercancel = () => (drag = undefined)
  canvas.onpointerup = (e) => {
    if (!drag || e.button) return
    const p = xy(e),
      start = drag
    drag = undefined
    if (dist(start, p) < 6) {
      const u = pick(p)
      if (u?.team) select([u], e.shiftKey)
      else if (!u && !e.shiftKey) select([])
    } else {
      const list = sim.alive(1).filter((u) => {
        const q = v.screen(u, 0.4)
        return (q.x - p.x) * (q.x - start.x) <= 0 && (q.y - p.y) * (q.y - start.y) <= 0
      })
      select(list, e.shiftKey)
    }
  }
  canvas.ondblclick = (e) => {
    const u = pick(xy(e))
    if (u?.team) select(sim.alive(1).filter((o) => o.id === u.id && dist(o, v.focus) < v.distance))
  }
  window.onkeydown = (e) => {
    const k = e.key.toLowerCase()
    if (e.repeat) return
    if (/^[0-9]$/.test(k)) {
      e.preventDefault()
      if (e.metaKey || e.ctrlKey) {
        groups.set(k, [...selected])
        toast('编队 ' + k + '　·　' + selected.length + ' 人')
      } else if (groups.has(k)) select(groups.get(k)!)
      return
    }
    if (e.metaKey || e.ctrlKey) return
    if (k === 'escape') {
      aim = ''
      drag = undefined
    }
    if (k === 'f1' && sim.hero) {
      select([sim.hero])
      locate()
    }
    if (k === 'f2') select(sim.alive(1))
    if (k === ' ') {
      e.preventDefault()
      locate()
    }
    if (k === 'p') el('paths').click()
    if (k === 'f') el('mist').click()
    if (k === 'f10') togglePause()
    if (actions.some((a) => a[0] === k)) command(k)
  }
  let signature = '-'
  function hud() {
    selected = selected.filter((u) => u.hp)
    if (!selected.length) aim = ''
    const hero = selected.find((u) => u.hero),
      lead = hero ?? selected[0]
    const ids = selected.map((u) => sim.units.indexOf(u)).join()
    if (ids !== signature) {
      signature = ids
      el('squad').replaceChildren()
      el('portraitBtn').innerHTML = lead ? `<img src="${image(lead.id)}">` : ''
      for (const u of selected) {
        const b = document.createElement('button')
        b.innerHTML = `<img src="${image(u.id)}"><i></i>`
        b.title = (u.hero ? '英雄 · ' : '') + names[u.id]
        b.classList.toggle('hero', u.hero)
        b.onclick = (e) => select([u], e.shiftKey)
        el('squad').append(b)
      }
    }
    const count = selected.length
    const current =
      lead?.pose === 'Attack'
        ? '攻击'
        : lead?.pose === 'Spell'
          ? '施法'
          : lead?.chasing
            ? '追击'
            : lead && states[lead.order]
    show(
      'summary',
      lead
        ? (count > 1 ? '已选 ' + count + ' 人' : names[lead.id]) +
            '　' +
            current +
            '　' +
            lead.hp +
            ' / ' +
            lead.max +
            (hero ? '　魔法 ' + Math.floor(hero.mana) : '')
        : '拖框选择部队',
    )
    selected.forEach((u, i) => {
      const card = el('squad').children[i] as HTMLElement
      card.style.setProperty('--hp', (u.hp / u.max) * 100 + '%')
      card.dataset.order = u.order
    })
    buttons.forEach((b, i) => {
      const k = actions[i][0] as Key
      const left = hero ? hero.skills[k] - sim.clock : 0
      b.classList.toggle('active', aim === k)
      b.classList.toggle('dim', !lead || (i >= 3 && (!hero || !!sim.available(hero, k))))
      b.querySelector('b')!.textContent = left > 0 ? String(Math.ceil(left)) : ''
    })
    show('blue', '我方 ' + sim.alive(1).length)
    show('red', '敌方 ' + sim.alive(0).length)
    show('time', new Date(sim.clock * 1000).toISOString().slice(14, 19))
    const guide = paused
      ? '已暂停 · F10 继续'
      : aim
        ? (aim === 'a'
            ? '攻击移动 · 选择地点或敌人'
            : aim === 'w'
              ? '治疗波 · 选择友军'
              : '闪电链 · 选择敌人') + '　Esc 取消'
        : debug
          ? '虚线为行进路线 · 圆圈为碰撞半径'
          : sim.clock < 16
            ? '拖框选择　右键移动或集火　A 攻击移动　F1 英雄　F2 全队'
            : ''
    el('commandHint').hidden = !guide
    show('commandHint', guide)
    if (sim.winner !== undefined && el('result').hidden) {
      el('result').hidden = false
      el('result').innerHTML =
        `<strong>${sim.winner ? '战斗胜利' : '全队战败'}</strong><button class="sub-btn">再来一局</button>`
      el('result').querySelector('button')!.onclick = () => location.reload()
    }
  }
  function effects() {
    const now = sim.clock
    c.save()
    for (const e of sim.events) {
      if (!visible(e.to)) continue
      const f = (now - e.start) / e.duration,
        p = v.screen(e.from, 0.65),
        q = v.screen(e.to, 0.5)
      c.globalAlpha = clamp(1 - f * f, 0, 1)
      if (e.kind === 'hit' || e.kind === 'heal') {
        c.fillStyle = e.kind === 'heal' ? '#9aff82' : e.to.team ? '#ff9573' : '#fff3b5'
        c.font = 'bold 16px Georgia'
        c.textAlign = 'center'
        const t = (e.kind === 'heal' ? '+' : '−') + e.value
        c.lineWidth = 3
        c.strokeStyle = '#0009'
        c.strokeText(t, q.x, q.y - 36 - f * 54)
        c.fillText(t, q.x, q.y - 36 - f * 54)
      } else if (e.kind === 'e') ring(e.from, 0.2 + e.value * f, '#ffd46c', '#ff9e353b')
      else if (e.kind === 'missile') {
        const x = p.x + (q.x - p.x) * f,
          y = p.y + (q.y - p.y) * f - 26 * Math.sin(f * Math.PI)
        c.beginPath()
        c.moveTo(x, y)
        c.lineTo(x + (p.x - q.x) * 0.09, y + (p.y - q.y) * 0.09)
        c.lineWidth = 3
        c.strokeStyle = '#ffdb88'
        c.stroke()
      } else {
        c.beginPath()
        c.moveTo(p.x, p.y)
        for (let j = 1; j < 16; j++)
          c.lineTo(
            p.x + ((q.x - p.x) * j) / 16,
            p.y + ((q.y - p.y) * j) / 16 + Math.sin(j * 17 + now * 50) * 7,
          )
        c.lineTo(q.x, q.y)
        c.lineWidth = 6
        c.strokeStyle = e.kind === 'w' ? '#32ff85aa' : '#54acffaa'
        c.stroke()
        c.lineWidth = 2
        c.strokeStyle = 'white'
        c.stroke()
      }
    }
    c.restore()
    if (marker && now - marker.at < 0.65) ring(marker.p, 0.65 - (now - marker.at) * 0.7, marker.color)
    if (aim && sim.hero && (aim === 'q' || aim === 'w'))
      ring(sim.hero, w.spells[aim].range, '#a2caff99', '#66b9ff10')
    if (drag && dist(drag, cursor) > 5) {
      c.fillStyle = '#73ff5022'
      c.strokeStyle = '#9bf378'
      c.lineWidth = 1.2
      c.beginPath()
      c.rect(drag.x, drag.y, cursor.x - drag.x, cursor.y - drag.y)
      c.fill()
      c.stroke()
    }
  }
  run((dt) => {
    if (!paused) accumulator += dt
    while (accumulator >= step) {
      sim.tick()
      accumulator -= step
    }
    v.game.time = sim.clock
    v.air.observers = sim.alive(1)
    v.air.update(v.focus, false, false, v.distance)
    const hover = pick(cursor)
    canvas.style.cursor = aim ? 'crosshair' : hover ? 'pointer' : 'default'
    for (const { u, actor, bar, shadow, halo, i } of figures) {
      const t = sim.clock - u.since
      actor.group.visible = visible(u) && (u.hp > 0 || t < 3)
      bar.hidden = !(shadow.visible = actor.group.visible && u.hp > 0)
      halo.visible = shadow.visible && (selected.includes(u) || hover === u)
      if (!actor.group.visible) continue
      actor.group.position.copy(v.vec(u))
      actor.group.rotation.z = u.angle
      actor.pose(
        u.pose,
        u.pose === 'Stand' || u.pose === 'Walk' ? t + i * 0.13 : t,
        u.hp ? undefined : Math.min(0.999, t / 1.6),
      )
      if (!u.hp) continue
      v.drape(shadow, u)
      if (halo.visible) {
        halo.material.color.setHex(!u.team ? 0xff4420 : u.hero ? 0xffd65b : 0x32ff22)
        v.drape(halo, u)
      }
      const p = v.screen(u, u.hero ? 1.55 : 1.21)
      bar.style.transform = `translate(${Math.round(p.x)}px,${Math.round(p.y)}px) translateX(-50%)`
      bar.style.setProperty('--life', (u.hp / u.max) * 100 + '%')
      bar.style.setProperty('--mana', (u.mana / u.pool) * 100 + '%')
      bar.classList.toggle('stun', u.stun > sim.clock)
      if (debug) {
        ring(u, u.radius, u.team ? '#a3ff84' : '#fc784c')
        if (u.team && u.path.length) {
          c.setLineDash([5, 4])
          c.beginPath()
          for (const q of [u, ...u.path]) {
            const a = v.screen(q, 0.08)
            c.lineTo(a.x, a.y)
          }
          c.strokeStyle = '#ffec9d'
          c.stroke()
          c.setLineDash([])
          ring(u.path.at(-1)!, 0.14, '#ffe28e')
        }
      }
    }
    v.draw([])
    effects()
    hud()
    map(base, sim.alive().filter(visible), v.air.mode !== 'clear')
  })
}
