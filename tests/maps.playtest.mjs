import { _electron } from 'playwright'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { installedMaps } from '../electron/maps.cjs'

const maps = installedMaps()
assert.equal(maps[0]?.id, 'lt', 'Lost Temple is missing')
const app = await _electron.launch({ args: ['.', '--map=losttemp'] })
try {
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  page.setDefaultTimeout(15000)
  const dir = process.env.ISLE_SCREENSHOTS
  if (dir) await mkdir(dir, { recursive: true })
  async function shot(name) {
    const image = await page.screenshot({ scale: 'css', path: dir && dir + '/' + name + '.png' })
    assert.ok(image.length > 45000, name + ' has too little detail')
  }
  const picker = page.locator('#mapPicker')
  const ready = (id) =>
    page.waitForURL(
      (url) => url.searchParams.get('mode') === 'map' && url.searchParams.get('map') === id,
    )
  for (const { id, title, players } of maps) {
    if (id !== 'lt') {
      await picker.click()
      await page.locator('[data-map="' + id + '"]').click()
    }
    await ready(id)
    await picker.waitFor()
    assert.equal(await picker.innerText(), title)
    assert.equal(await page.locator('#locations button').count(), players)
    await shot(id)
    if (id === 'lt-tft' || id === 'gw') {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(960, 640))
      await page.waitForFunction(() => innerWidth <= 960)
      const tools = await page.locator('#atlas').boundingBox()
      const starts = await page.locator('#locations').boundingBox()
      assert.ok(tools.x + tools.width < starts.x, 'map toolbar overlaps start buttons')
      await picker.click()
      await shot(id + '-compact')
      await page.keyboard.press('Escape')
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 930))
    }
    if (id === 'lt') {
      await picker.click()
      assert.equal(await page.locator('#mapList button').count(), maps.length)
      await shot('menu')
      await page.keyboard.press('Escape')
    }
    await page.keyboard.press('m')
    await page.locator('#all').getByText('近景').waitFor()
    await shot(id + '-overview')
    await page.keyboard.press(String(players))
    await page.locator('#all').getByText('全图').waitFor()
    await page.keyboard.press(String(players + 1))
    await page.locator('#mini').click()
    await page.keyboard.press('Space')
    if (['lt', 'lt-tft', 'ei', 'mv'].includes(id)) {
      await page.locator('#build').click()
      await page.locator('[data-id=hhou]').waitFor()
      assert.equal(await page.locator('#homeMap').innerText(), title)
      await shot(id + '-practice')
      await page.locator('#atlasReturn').click()
      await ready(id)
      await picker.waitFor()
      assert.equal(await picker.innerText(), title)
    }
    if (id === 'lt') {
      for (const mode of ['battle', 'editor']) {
        await page.locator('#' + mode).click()
        await page.locator('#back').click()
        await ready(id)
        await picker.waitFor()
        assert.equal(await picker.innerText(), title)
      }
    }
    assert.deepEqual(errors, [])
    console.log('PASS', id, title, players)
  }
} catch (error) {
  const page = app.windows()[0]
  if (page) console.error(page.url(), (await page.locator('body').innerText()).slice(0, 500))
  throw error
} finally {
  await app.close()
}
