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
