import { _electron } from 'playwright'
const app = await _electron.launch({ args: ['.',process.argv[2]??'--battle'] })
try {
const page=await app.firstWindow()
page.on('console',m=>{if(!['info','warning'].includes(m.type()))console.log(m.text().slice(0,850))})
page.on('pageerror',e=>console.log(e.message))
await page.waitForTimeout(2100)
console.log((await page.locator('body').innerText()).slice(0,300))
await page.screenshot({path:'/tmp/isle-view.png',scale:'css'})
}finally{await app.close()}
