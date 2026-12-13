import { riverVale, validate, type Draft } from './world'

export function showcase(): Draft {
  const d = riverVale()
  d.actors = [
    { x: 60.25, y: 63.68, kind: 'warden', team: 1, angle: -0.38 },
    { x: 58.95, y: 64.14, kind: 'sentinel', team: 1, angle: -0.26 },
    { x: 58.94, y: 62.94, kind: 'ranger', team: 1, angle: 0.24 },
    { x: 69.04, y: 64.87, kind: 'sentinel', team: 0, angle: 3.59 },
    { x: 70.34, y: 64.42, kind: 'ranger', team: 0, angle: 3.25 },
  ]
  return d
}

export const storageKey = 'vale.map.v1'
export class MapFile {
  draft: Draft
  private prev: string[] = []
  private next: string[] = []
  private current: string
  warning = ''
  constructor() {
    try {
      const raw = localStorage.getItem(storageKey)
      this.draft = raw ? validate(raw) : showcase()
    } catch {
      this.warning = '无法读取本地草稿，已打开示例地图'
      this.draft = showcase()
    }
    this.current = JSON.stringify(this.draft)
  }
  get canUndo() {
    return this.prev.length > 0
  }
  get canRedo() {
    return this.next.length > 0
  }
  get json() {
    return this.current
  }
  private write(value: string) {
    this.current = value
    try {
      localStorage.setItem(storageKey, value)
      this.warning = ''
    } catch {
      this.warning = '本地保存失败，请导出地图文件'
    }
  }
  commit(d = this.draft) {
    const v = JSON.stringify(d)
    if (v === this.current) return false
    this.prev.push(this.current)
    if (this.prev.length > 40) this.prev.shift()
    this.next = []
    this.draft = d
    this.write(v)
    return true
  }
  step(redo: boolean) {
    const v = (redo ? this.next : this.prev).pop()
    if (!v) return false
    ;(redo ? this.prev : this.next).push(this.current)
    this.draft = JSON.parse(v)
    this.write(v)
    return true
  }
  async export() {
    if (window.island) return window.island.exportScene(this.current)
    const url = URL.createObjectURL(new Blob([this.current], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download =
      (this.draft.title.replace(/[^\p{Letter}\p{Number} _-]/gu, '').trim() || '星炬谷') + '.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
    return true
  }
}
