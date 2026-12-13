import type { Scenery } from './scenery/lighting'
import type { MapEntry } from './data'

export function setupMapMenu(maps: MapEntry[], current: string) {
  const menu = document.getElementById('mapList')!
  const toggle = document.getElementById('mapPicker')!
  for (const m of maps) {
    const item = document.createElement('button')
    item.dataset.map = m.id
    const english = m.name
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace('_', ' ')
      .replace('-', ' ')
    const code = m.id.toUpperCase()
    if (m.id === current) {
      item.setAttribute('aria-current', 'true')
      toggle.textContent = m.title
      toggle.title = english + ' · 切换比赛地图'
    }
    for (const label of [code, m.title, english, m.players + ' 人']) {
      const text = document.createElement('span')
      text.textContent = label
      item.append(text)
    }
    item.onclick = () => {
      menu.hidePopover()
      if (m.id !== current) window.island.openMode('map', m.id)
    }
    menu.append(item)
  }
  menu.addEventListener('toggle', () => {
    if (menu.matches(':popover-open')) menu.querySelector<HTMLElement>('[aria-current]')?.focus()
  })
  menu.onkeydown = (e) => {
    if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return
    e.preventDefault()
    const entries = Array.from(menu.querySelectorAll('button'))
    const i = entries.indexOf(document.activeElement as HTMLButtonElement)
    entries[(i + (e.key === 'ArrowDown' ? 1 : -1) + entries.length) % entries.length].focus()
  }
}

export function setupVisuals(detail: Scenery) {
  const quality = document.createElement('button')
  document.getElementById('fog')!.after(quality)
  quality.id = 'quality'
  quality.title = '切换增强与经典画面（V）'
  quality.setAttribute('aria-label', '增强画面')
  quality.setAttribute('aria-keyshortcuts', 'V')
  const hint = document.createElement('p')
  hint.textContent = '按 V 原地切换增强与经典画面。画面设置会在切图后保留。'
  document.getElementById('mapHelp')!.append(hint)
  detail.enabled = localStorage.getItem('map.visuals') !== 'classic'
  const reflect = () => {
    quality.textContent = detail.enabled ? '增强' : '经典'
    quality.setAttribute('aria-pressed', String(detail.enabled))
    quality.classList.toggle('on', detail.enabled)
  }
  reflect()
  quality.onclick = () => {
    detail.enabled = !detail.enabled
    localStorage.setItem('map.visuals', detail.enabled ? 'enhanced' : 'classic')
    reflect()
  }
  return quality
}
