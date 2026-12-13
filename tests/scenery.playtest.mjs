import { _electron } from 'playwright'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const dir = process.env.ISLE_SCREENSHOTS
if (dir) await mkdir(dir, { recursive: true })
const profile = await mkdtemp(path.join(tmpdir(), 'scenery-test-'))
const app = await _electron.launch({ args: ['--user-data-dir=' + profile, '.', '--map=tr'] })
try {
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.setDefaultTimeout(15000)
  const key = (value) => page.keyboard.press(value)
  const quality = page.locator('#quality')
  const check = async (enhanced) => {
    assert.equal(await quality.getAttribute('aria-pressed'), String(enhanced))
    assert.equal(await quality.textContent(), enhanced ? '增强' : '经典')
  }
  async function shot(name) {
    await page.waitForTimeout(250)
    const image = await page.screenshot({ scale: 'css', path: dir && path.join(dir, name + '.png') })
    assert.ok(image.length > 45000)
    assert.deepEqual(errors, [])
    return image
  }
  async function compare(name) {
    await check(true)
    // Capture after the next HUD redraw, including any pending camera jump.
    const state = (compare = false) =>
      page.evaluate(async (compare) => {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        const mini = document.getElementById('mini')
        const rgba = mini.getContext('2d').getImageData(0, 0, mini.width, mini.height).data
        // GPU and CPU canvas rasterization may round antialiased edges differently.
        let changed = 0
        if (compare) {
          for (let i = 0; i < rgba.length; i += 4) {
            if (
              Math.abs(rgba[i] - window.before[i]) > 12 ||
              Math.abs(rgba[i + 1] - window.before[i + 1]) > 12 ||
              Math.abs(rgba[i + 2] - window.before[i + 2]) > 12
            )
              changed++
          }
        } else window.before = rgba
        const labels = ['day', 'fog', 'all', 'mapPicker'].map(
          (id) => document.getElementById(id).textContent,
        )
        return { labels, changed }
      }, compare)
    const initial = await state()
    await key('Tab')
    await quality.waitFor({ state: 'hidden' })
    const enhanced = await shot(name + '-enhanced')
    await key('v')
    await check(false)
    const classic = await shot(name + '-classic')
    assert.notDeepEqual(enhanced, classic)
    await key('Tab')
    await quality.click()
    await check(true)
    const final = await state(true)
    assert.deepEqual(final.labels, initial.labels, name + ' changed map state')
    assert.ok(final.changed < 100, name + ' changed minimap pixels ' + final.changed)
  }
  await quality.waitFor()
  await compare('night')
  await key('d')
  await key('f')
  await key('f')
  await compare('river')
  await key('1')
  await compare('camp')
  await page.mouse.move(720, 440)
  await page.mouse.wheel(0, -280)
  await page.waitForTimeout(150)
  await compare('close')
  await page.mouse.move(460, 420)
  await page.mouse.down()
  await page.mouse.move(920, 330, { steps: 6 })
  await page.mouse.up()
  await page.mouse.wheel(0, -290)
  await page.waitForTimeout(150)
  await compare('woods')
  await key('m')
  await compare('overview')
  await key('v')
  await page.locator('#mapPicker').click()
  await page.locator('[data-map="lt-tft"]').click()
  await page.waitForURL((url) => url.searchParams.get('map') === 'lt-tft')
  await quality.waitFor()
  await check(false)
  await key('v')
  await compare('ice')
  for (const [id, label] of [
    ['ts', 'village'],
    ['mv', 'snow'],
    ['ei', 'glade'],
    ['lr', 'autumn'],
  ]) {
    await page.locator('#mapPicker').click()
    await page.locator('[data-map="' + id + '"]').click()
    await page.waitForURL((url) => url.searchParams.get('map') === id)
    await quality.waitFor()
    if (id === 'lr') {
      const box = await page.locator('#mini').boundingBox()
      await page.mouse.click(box.x + (box.width * 31) / 84, box.y + (box.height * 10) / 84)
      await key('f')
      await key('f')
    }
    await compare(label)
  }
  await key('F10')
  await page.locator('#mapHelp').getByText(/按 V/).waitFor()
  await key('v')
  await check(true)
  await key('Escape')
  assert.deepEqual(errors, [])
  console.log(
    'PASS · toggles, minimap and fog, night, day, camp, zoom, overview, persistence, ice, pause',
  )
} finally {
  await app.close()
  await rm(profile, { recursive: true, force: true })
}
