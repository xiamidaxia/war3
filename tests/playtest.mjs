import { _electron } from 'playwright'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'

const app = await _electron.launch({ args: ['.','--legacy'] })
try {
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.setDefaultTimeout(10000)
  const snapshots = process.env.ISLE_SCREENSHOTS
  if (snapshots) await mkdir(snapshots, { recursive: true })
  async function shot(id) {
    await page.waitForTimeout(300)
    const buffer = await page.screenshot({
      path: snapshots ? snapshots + '/' + id + '.png' : undefined,
      scale: 'css',
    })
    assert.ok(buffer.length > 45000, id + ' has too little detail')
    return buffer
  }
  const see = async (id, text) =>
    page
      .locator('#' + id)
      .getByText(text, { exact: true })
      .waitFor()
  await page.locator('#shore').waitFor()
  const west = await shot('west')
  await page.keyboard.press('f')
  await see('atlas', '探索中')
  const fog = await shot('exploring')
  assert.notDeepEqual(west, fog)
  await page.keyboard.press('f')
  await see('atlas', '无迷雾')
  await page.keyboard.press('d')
  await see('atlas', '白天')
  for (const k of ['4', '1', '2', '3']) {
    await page.keyboard.press(k)
    await shot('spawn' + k)
  }
  await page.keyboard.press('m')
  await see('atlas', '近景')
  await shot('overview')
  const { width, height } = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  await page.mouse.click(width * 0.5, height * 0.5)
  await see('atlas', '全图')
  await shot('middle')
  await page.keyboard.press('Space')
  await page.keyboard.press('Tab')
  await page.locator('#atlas').waitFor({ state: 'hidden' })
  await shot('clean')
  await page.keyboard.press('Tab')
  await page.locator('#help').click()
  await page.locator('#mapHelp').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('#build').click()
  await page.locator('[data-id=hhou]').waitFor()
  await page.locator('[data-id=hhou]').click()
  const x = width * 0.64,
    y = height * 0.47
  await page.mouse.move(x, y)
  await page
    .locator('#guide')
    .getByText(/左键放置/)
    .waitFor()
  await page.mouse.click(x, y)
  await see('economy', '1,120')
  await shot('placement')
  await page.locator('#atlasReturn').click()
  await page.locator('#shore').waitFor()
  await shot('return')
  assert.deepEqual(errors, [])
  console.log(
    'PASS · west shore, fog, day, four spawns, overview, pan, HUD, mode switch, placement and return',
  )
} finally {
  await app.close()
}
