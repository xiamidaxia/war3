import { _electron } from 'playwright'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
const profile = await mkdtemp(join(tmpdir(), 'vale-playtest-'))
const output = process.env.VALE_CAPTURES || 'test-results/vale'
await mkdir(output, { recursive: true })
const app = await _electron.launch({ args: ['--user-data-dir=' + profile, '.'], env: process.env })
try {
  const page = await app.firstWindow()
  page.setDefaultTimeout(20000)
  await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0]
    w.webContents.setBackgroundThrottling(false)
    w.hide()
  })
  const errors = []
  page.on('pageerror', (e) => {
    console.log(e.message.slice(0, 950))
    errors.push(e.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') {
      console.log(m.text().slice(0, 1400))
      errors.push(m.text())
    }
  })
  async function shot(name) {
    await page.waitForTimeout(420)
    const data = await page.screenshot({ path: join(output, name + '.png'), scale: 'css' })
    console.log(name, data.length)
    assert(data.length > 90000)
  }
  await page.locator('#boot').waitFor({ state: 'detached' })
  const click = async (selector) => page.locator(selector).click()
  const key = async (k) => page.keyboard.press(k)
  const read = async () => page.evaluate(() => JSON.parse(localStorage.getItem('vale.map.v1')))
  const select = async (id) => click('[data-tool="' + id + '"]')
  const width = await page.evaluate(() => innerWidth),
    cy = await page.evaluate(() => innerHeight * 0.5),
    cx = width / 2
  const paint = async (x, y, u, v) => {
    await page.mouse.move(x, y)
    await page.mouse.down()
    for (let i = 1; i <= 8; i++) {
      await page.mouse.move(x + ((u - x) * i) / 8, y + ((v - y) * i) / 8)
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)))
    }
    await page.mouse.up()
  }
  await shot('start')
  await key('u')
  await shot('units')
  for (const count of [12, 72, 96]) {
    await click('[data-n="' + count + '"]')
    await page
      .locator('#notice')
      .filter({ hasText: '·　' + count + ' 人' })
      .waitFor()
  }
  await click('#walk')
  await page.waitForTimeout(850)
  await shot('crowd')
  await click('#back')
  await page.waitForTimeout(700)
  await key('m')
  await shot('overview')
  await key('m')
  await click('#pass')
  await page.mouse.click(cx - 290, cy)
  await page.mouse.click(cx + 300, cy)
  const notice = await page.textContent('#notice')
  console.log(notice)
  assert.match(notice, /连通/)
  await shot('path')
  await key('Escape')
  for (const name of ['dusk', 'moon', 'day']) {
    await click('#day')
    await page.waitForTimeout(2000)
    if (name !== 'day') await shot(name)
  }
  await click('#file')
  await click('#blank')
  assert.equal((await read()).items.length, 0)
  await select('river')
  await paint(cx, cy - 219, cx, cy + 211)
  const river = await read()
  assert.ok(river.height.filter((z) => z < 0).length > 10)
  await click('#undo')
  assert.ok((await read()).height.every((z) => z === 0.42))
  await click('#redo')
  assert.deepEqual(river, await read())
  await select('road')
  await paint(cx - 350, cy, cx + 330, cy)
  assert.equal((await read()).items.filter((i) => i.kind === 'bridge').length, 1)
  assert.ok(Math.abs((await read()).items.find((o) => o.kind === 'bridge').angle) < 0.02)
  await select('forest')
  await paint(cx - 331, cy - 145, cx - 224, cy - 126)
  assert.ok((await read()).items.some((i) => i.kind === 'tree'))
  await select('hill')
  await page.mouse.click(cx + 269, cy - 165)
  assert.ok(Math.max(...(await read()).height) > 1)
  for (let i = 0; i < 3; i++) await page.mouse.click(cx + 269, cy - 165 - 43 * (i + 1))
  await page.mouse.move(4, 4)
  await shot('ridge')
  for (let i = 0; i < 3; i++) await click('#undo')
  await select('house')
  await key('r')
  await page.mouse.click(cx + 288, cy - 170)
  assert.ok((await read()).items.some((i) => i.kind === 'lodge'))
  await click('#actors')
  await click('#ember')
  await click('[data-role="ranger"]')
  await page.mouse.click(cx, cy)
  const actors = (await read()).actors
  if (!actors?.length) {
    console.log(
      'failed placement',
      await page.textContent('#toast'),
      (await read()).items.find((o) => o.kind === 'bridge'),
    )
    await shot('placement')
  }
  assert.equal(actors?.[0]?.kind, 'ranger')
  assert.equal(actors[0].team, 0)
  await click('#unstamp')
  await page.mouse.click(cx, cy)
  assert.equal((await read()).actors.length, 0)
  await click('#undo')
  await click('#file')
  await click('#rename')
  await page.fill('#name', '银叶河谷')
  await key('Enter')
  await page.locator('#title').filter({ hasText: '银叶河谷' }).waitFor()
  const edited = await read()
  const path = join(profile, 'test.json')
  await app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: path })
  }, path)
  await click('#export')
  await page.locator('#toast').filter({ hasText: '已导出' }).waitFor()
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), edited)
  await click('#file')
  await click('#sample')
  await page.locator('#upload').setInputFiles(path)
  await page.locator('#title').filter({ hasText: '银叶河谷' }).waitFor()
  assert.deepEqual(await read(), edited)
  await page
    .locator('#upload')
    .setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{}') })
  await page.locator('#toast').filter({ hasText: '未导入' }).waitFor()
  assert.deepEqual(await read(), edited)
  await page.reload()
  await page.locator('#boot').waitFor({ state: 'detached' })
  assert.equal(await page.textContent('#title'), '银叶河谷')
  await shot('edited')
  await click('#file')
  await click('#sample')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(960, 640))
  await shot('compact')
  await key('Tab')
  assert.ok(await page.isHidden('#hud'))
  await key('Tab')
  assert.ok(await page.isVisible('#hud'))
  const hasMaps = await page.evaluate(async () => Boolean((await window.island.maps()).length))
  await click('#file')
  await click('#legacy')
  if (hasMaps) {
    await page.locator('#shore').waitFor()
    await click('#valeReturn')
    await page.waitForURL('**/index.html')
    await page.locator('#boot').waitFor({ state: 'detached' })
  } else await page.locator('#toast').filter({ hasText: '未找到旧版地图' }).waitFor()
  assert.equal(await page.textContent('#title'), '晨溪渡口')
  const portable = app.waitForEvent('window')
  await app.evaluate(async ({ BrowserWindow }, file) => {
    const standalone = new BrowserWindow({
      show: false,
      width: 1300,
      height: 860,
      webPreferences: { sandbox: true, nodeIntegration: false, backgroundThrottling: false },
    })
    await standalone.loadFile(file)
  }, resolve('dist-vale/Vale.html'))
  const browser = await portable
  await browser.locator('#palette').waitFor()
  await browser.locator('#boot').waitFor({ state: 'detached' })
  assert.equal(await browser.locator('#legacy').count(), 0)
  assert.equal(
    await browser.evaluate(
      () => document.styleSheets.length >= 2 && typeof window.island === 'undefined',
    ),
    true,
  )
  await browser.locator('#preview').click()
  await browser.locator('#notice').filter({ hasText: '36 人' }).waitFor()
  console.log('portable loaded')
  assert.deepEqual(errors, [])
} finally {
  await app.close()
}
