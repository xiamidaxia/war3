import { tools, type Tool } from './world'

const paths = {
  arrow: 'm6 9 6 6 6-6',
  undo: 'M4 11h10a6 6 0 0 1 6 6v2M9 5l-6 6 6 6',
  redo: 'M20 11H10a6 6 0 0 0-6 6v2m11-14 6 6-6 6',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  moon: 'M20.5 14A9 9 0 0 1 10 3.4 9 9 0 1 0 20.5 14Z M17 3v6m-3-3h6',
  dusk: 'M3 17h18m-15 4h12M6 17a6 6 0 1 1 12 0M3 9l1 1m17-1-1 1m-8-7v4',
  people:
    'M15 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0ZM5.5 20v-1a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v1M18 5a3.5 3.5 0 0 1 0 6m2 3a4 4 0 0 1 2 4M5 5a3.5 3.5 0 0 0 0 6m-2 3a4 4 0 0 0-2 4',
  route:
    'M7 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM22 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM7 6h9a3 3 0 1 1 0 6H8a3 3 0 1 0 0 6h9',
  export: 'M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  file: 'M12 21H5V3h9l5 5v4m-5-9v6h5m-1 6v7m-3.5-3.5h7',
  open: 'M3 18l3-9h16l-3 11H3L2 4h7l2 2h7v3',
  reset: 'M3 11a9 9 0 1 1 1 6M3 5v6h6',
  legacy: 'M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10H3zM12 16v4m-5 0h10M8 10h8m-3-3 3 3-3 3',
  pen: 'M4 15 16 3l5 5L9 20l-6 1zm10-9 4 4',
  map: 'M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16',
  plus: 'M5 12h14M12 5v14',
  minus: 'M5 12h14',
  center: 'M2 12h5m10 0h5M12 2v5m0 10v5M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M11 12h2',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 5 2c-1 1-2 1-2 3m0 3v.1',
  close: 'M6 6l12 12M6 18 18 6',
  play: 'M6 3l14 9-14 9Z',
  pause: 'M8 5v14M16 5v14',
  brush: 'M10 13 18.7 3A2 2 0 0 1 22 5L12 16M3 20c4-1 1-5 5-6 5-1 6 6 1 7-3 1-4 0-6-1Z',
  check: 'M4 12l5 5L20 6',
  hide: 'M3 8V3h5m8 0h5v5M3 16v5h5m8 0h5v-5',
}
export function icon(key: keyof typeof paths) {
  return `<svg class="line" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${paths[key]}"/></svg>`
}
const logo = '<span class="crest"></span>'
export const byId = (id: string) => document.getElementById(id)!
export const button = (id: string) => byId(id) as HTMLButtonElement
export const palette = Object.keys(tools) as Tool[]
export const info: Record<Tool, string> = {
  grass: '铺草地，填平水面',
  river: '挖出河道，自动生成河岸',
  road: '铺路清障，跨水自动架桥',
  forest: '拖出树林，按住 Shift 伐木',
  hill: '抬高地面，按住 Shift 降低',
  rock: '点按或拖出岩石群',
  house: '单击放置并整平地基，R 旋转',
  relic: '单击放置遗迹，R 旋转',
  erase: '擦除物件，保留地形',
  smooth: '柔化坡面，反复涂抹可减缓陡坡',
  ford: '刷出可以通行的浅水区',
}
const action = (id: string, symbol: keyof typeof paths, label: string, text = '', hint = '') =>
  `<button id="${id}" type="button" title="${label}" aria-label="${label}">${icon(symbol)}${text}${hint ? '<kbd>' + hint + '</kbd>' : ''}</button>`
export function panel() {
  byId('hud').innerHTML = `
 <section class="top left">
  <nav class="paper"><button id="file" aria-label="地图菜单" aria-expanded="false">${logo}<span id="title"></span>${icon('arrow')}</button>
   <i></i>${action('undo', 'undo', '撤销　⌘ Z')}${action('redo', 'redo', '重做　⇧ ⌘ Z')}</nav>
  <div class="paper menu" id="files" hidden>
   ${action('rename', 'pen', '重命名', '重命名')}${action('blank', 'file', '新建空白地图', '新建空白地图')}${action('sample', 'reset', '载入示例地图', '载入示例地图')}
   <hr/>${action('load', 'open', '导入地图', '导入地图')}${action('save', 'export', '导出地图', '导出地图', '⌘ S')}
   <hr/><div id="saved">本机自动保存</div>
   ${window.island ? action('legacy', 'legacy', '旧版入口', '旧版入口') : ''}
  </div>
 </section>
 <section class="top right">
  <nav class="paper">
   ${action('day', 'sun', '切换时段　L')}<i></i>${action('pass', 'route', '通行检查　P', '通行检查')}
   ${action('preview', 'people', '角色预览　U', '角色预览')}
   <i></i>${action('help', 'help', '操作指南')}
  </nav>
  <button class="primary" id="export" title="导出 JSON　⌘ S">${icon('export')}导出</button>
  <div class="paper menu" id="guide" hidden>
    <strong>绘制地图</strong>
    <p>左键点按或拖动画笔。按住 Shift 反向绘制，山丘会降低，森林会移除。</p>
    <p>道路跨河会自动搭桥，也可以直接画浅滩。用通行检查选两点，就能查看绕行路线。</p>
    <hr/>
    ${[
      ['移动视角', '右键拖动 / WASD'],
      ['缩放视角', '滚轮'],
      ['画笔大小', '[　]'],
      ['旋转建筑', 'R'],
      ['查看全图', 'M'],
      ['返回中心', '空格'],
      ['隐藏界面', 'Tab'],
      ['退出预览', 'Esc'],
    ]
      .map(([a, b]) => `<div>${a}<kbd>${b}</kbd></div>`)
      .join('')}
    <hr/>${action('detail', 'check', '切换地表细节', '地表细节')}${action('clean', 'hide', '隐藏界面', '隐藏界面', 'Tab')}
  </div>
 </section>
 <aside class="paper">
  ${action('overview', 'map', '查看全图　M')}${action('center', 'center', '返回中心　空格')}<hr/>
  ${action('zoomIn', 'plus', '放大')}<output id="zoom"></output>${action('zoomOut', 'minus', '缩小')}
 </aside>
 <section id="studio">
  <nav id="casting" class="paper" hidden>
    <button id="jade" class="active" data-team="1">青队</button>
    <button id="ember" data-team="0">红队</button><i></i>
    <button data-role="warden" class="active">巡林使</button>
    <button data-role="sentinel">近卫</button>
    <button data-role="ranger">斥候</button>
    <i></i>${action('turn', 'redo', '旋转　R', '旋转')}
    <button id="unstamp" title="移除单个角色，也可按住 Shift 点选">移除</button>
  </nav>
  <div class="paper" id="settings">
    <span>${icon('brush')}画笔大小</span>
    ${action('smaller', 'minus', '减小画笔　[')}
    <input id="radius" aria-label="画笔大小" type="range" min="0.65" max="4" step=".05" value="1.65">
    ${action('larger', 'plus', '增大画笔　]')}
    <div id="rotateBox" hidden><i></i>${action('rotate', 'redo', '旋转　R', '旋转')}</div>
  </div>
  <nav class="paper" id="palette">
   ${palette.map((id, i) => `${[3, 6, 8].includes(i) ? '<i></i>' : ''}<button data-tool="${id}" aria-label="${tools[id]}" title="${info[id]}${i < 9 ? '　' + (i + 1) : ''}"><span class="painting" style="background-position:${((i % 4) * 100) / 3}% ${Math.floor(i / 4) * 50}%"></span>${tools[id]}</button>`).join('')}
    <button id="actors" title="摆放角色　0"><span class="painting" style="background-position:100% 100%"></span>角色</button>
  </nav>
 </section>
 <section id="inspection" hidden>
   <div id="notice"></div>
   <nav class="paper">
    <span id="checks" hidden><b></b>红色区域不可通行<i></i>${action('resetRoute', 'reset', '重新选择起点', '重新选点')}</span>
    <span id="troops" hidden>${icon('people')}${[12, 36, 72, 96].map((n) => `<button data-n="${n}">${n} 人</button>`).join('')}<i></i>${action('walk', 'play', '步行动作', '步行')}</span>
    <i></i>${action('back', 'brush', '返回绘制　Esc', '返回绘制')}
   </nav>
 </section>
 <div role="status" id="toast" hidden></div>
 <input type="file" id="upload" hidden accept=".json,application/json">
 <dialog id="renameBox" class="paper">
   <form method="dialog"><label for="name">地图名称</label><input id="name" required maxlength="36" autocomplete="off">
   <div><button type="button" id="cancel">取消</button><button class="primary" value="ok">完成</button></div></form>
 </dialog>`
}
