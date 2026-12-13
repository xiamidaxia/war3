import { type Point, clamp, type World } from './data'
import { Game } from './game'
import { View } from './view'
import './tools.css'

export const el = (id: string) => document.getElementById(id)!
export const xy = (e: MouseEvent) => ({ x: e.clientX, y: e.clientY })
export const button = (id: string, fn: () => void) => (el(id).onclick = fn)
export const show = (id: string, text: string | number) => {
  const e = el(id)
  if (e.textContent !== String(text)) e.textContent = String(text)
}
export const stage = (w: World, canvas: HTMLCanvasElement, mode: string, body: string) => {
  const v = new View(new Game(w), canvas, false)
  v.air.mode = 'clear'
  v.air.night = false
  const images = new Map<string, string>()
  function image(k: string) {
    if (!images.has(k)) images.set(k, v.art.canvas(k).toDataURL())
    return images.get(k)!
  }
  document.body.className = mode
  document.body.style.setProperty('--back', 'url(' + image('minibg') + ')')
  const main = document.querySelector('main')!
  main.innerHTML =
    '<canvas id="overlay"></canvas>' +
    body +
    '<aside id="message" hidden></aside><canvas id="radar" width="336" height="336"></canvas>'
  const layer = el('overlay') as HTMLCanvasElement,
    c = layer.getContext('2d')!
  function size() {
    const dpr = Math.min(devicePixelRatio, 2)
    layer.width = innerWidth * dpr
    layer.height = innerHeight * dpr
    c.scale(dpr, dpr)
  }
  size()
  window.addEventListener('resize', size)
  const radar = el('radar') as HTMLCanvasElement,
    mini = radar.getContext('2d')!
  const mp = (p: Point) => ({ x: ((p.x - 12) * 336) / 104, y: ((115 - p.y) * 336) / 104 })
  function map(base: HTMLCanvasElement, units: (Point & { team: number })[], fog = false) {
    mini.drawImage(base, 0, 0, 336, 336)
    if (fog) mini.drawImage(v.air.mini, 24, 26, 208, 208, 0, 0, 336, 336)
    for (const u of units) {
      const p = mp(u)
      mini.fillStyle = u.team ? '#74deff' : '#ff4e34'
      mini.fillRect(p.x - 4, p.y - 4, 8, 8)
    }
    mini.strokeStyle = '#fff'
    mini.lineWidth = 2
    mini.beginPath()
    for (const [x, y] of [
      [0, 0],
      [innerWidth, 0],
      [innerWidth, innerHeight],
      [0, innerHeight],
    ]) {
      const p = mp(v.ground({ x, y }))
      mini.lineTo(p.x, p.y)
    }
    mini.closePath()
    mini.stroke()
  }
  function center(p: Point) {
    v.focus = { x: p.x, y: p.y }
    v.positionCamera()
  }
  function mapPoint(e: MouseEvent) {
    const b = radar.getBoundingClientRect()
    return {
      x: 12 + ((e.clientX - b.left) * 104) / b.width,
      y: 115 - ((e.clientY - b.top) * 104) / b.height,
    }
  }
  radar.onpointerdown = (e) => {
    radar.setPointerCapture(e.pointerId)
    if (!e.button) center(mapPoint(e))
  }
  radar.onpointermove = (e) => {
    if (e.buttons === 1) center(mapPoint(e))
  }
  const keys = new Set<string>()
  window.addEventListener('keydown', (e) => keys.add(e.key))
  window.addEventListener('keyup', (e) => keys.delete(e.key))
  window.addEventListener('blur', () => keys.clear())
  function camera(dt: number) {
    const dx = +keys.has('ArrowRight') - +keys.has('ArrowLeft'),
      dy = +keys.has('ArrowUp') - +keys.has('ArrowDown')
    if (dx || dy)
      center({ x: v.focus.x + dx * v.distance * 0.8 * dt, y: v.focus.y + dy * v.distance * 0.8 * dt })
  }
  canvas.onwheel = (e) => {
    e.preventDefault()
    const p = v.ground(xy(e))
    v.distance = clamp(v.distance * Math.exp(e.deltaY * 0.0015), 7, mode === 'editor' ? 85 : 38)
    v.positionCamera()
    const after = v.ground(xy(e))
    center({ x: v.focus.x + p.x - after.x, y: v.focus.y + p.y - after.y })
  }
  function pan(e: MouseEvent) {
    const a = v.ground(xy(e)),
      b = v.ground({ x: e.clientX - e.movementX, y: e.clientY - e.movementY })
    center({ x: v.focus.x + b.x - a.x, y: v.focus.y + b.y - a.y })
  }
  window.oncontextmenu = (e) => e.preventDefault()
  let timer = 0
  function toast(text: string) {
    show('message', text)
    el('message').hidden = false
    clearTimeout(timer)
    timer = window.setTimeout(() => (el('message').hidden = true), 2200)
  }
  function ring(p: Point, r: number, color: string, fill = '') {
    c.beginPath()
    for (let i = 0; i <= 48; i++) {
      const a = (i * Math.PI) / 24
      const edge = { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r }
      const b = v.screen(edge, Math.max(0, v.game.w.waterLevel - v.vec(edge).z) + 0.06)
      c.lineTo(b.x, b.y)
    }
    if (fill) {
      c.fillStyle = fill
      c.fill()
    }
    c.lineWidth = 1.6
    c.strokeStyle = color
    c.stroke()
  }
  function run(frame: (dt: number) => void) {
    el('loading').remove()
    main.hidden = false
    let last = performance.now()
    function draw(time: number) {
      const dt = clamp((time - last) / 1000, 0, 0.15)
      last = time
      camera(dt)
      c.clearRect(0, 0, innerWidth, innerHeight)
      frame(dt)
      requestAnimationFrame(draw)
    }
    draw(last)
  }
  return { v, c, image, center, pan, map, mapPoint, radar, toast, ring, run }
}
