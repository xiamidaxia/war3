// VALE_ONLY creates a single module and a single style sheet. Bundle them into
// a file that can open directly offline without a module server or Electron.
import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { resolve, dirname } from 'node:path'
const dir = resolve('dist-vale')
let source = await readFile(resolve(dir, 'index.html'), 'utf8')
const [script, src] = source.match(/<script type="module" crossorigin src="([^"]+)"><\/script>/)
const [style, href] = source.match(/<link rel="stylesheet" crossorigin href="([^"]+)">/)
const js = (await readFile(resolve(dir, src), 'utf8')).replace(/<\/script/gi, '<\\/script')
const hash = createHash('sha256').update(js).digest('base64')
const sheet = resolve(dir, href)
let css = await readFile(sheet, 'utf8')
for (const [url, path] of css.matchAll(/url\(["']?([^"')]+\.png)["']?\)/g)) {
  css = css.replaceAll(
    url,
    'url(data:image/png;base64,' +
      (await readFile(resolve(dirname(sheet), path))).toString('base64') +
      ')',
  )
}
source = source
  .replace("default-src 'self';", "default-src 'self'; script-src 'sha256-" + hash + "';")
  .replace(style, () => '<style>' + css + '</style>')
  .replace(script, () => '<script type="module">' + js + '</script>')
if (/<link rel="modulepreload"/.test(source)) throw Error('Unexpected split build')
await writeFile(resolve(dir, 'Vale.html'), source)
