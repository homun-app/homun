import { avviaSonda } from './lib/sonda.mjs'
import { preparaDeterministica, withDb } from './lib/scene.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { ollamaFinto } from './lib/servizio-locale-finto.mjs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const requests = []
const server = createServer((req, res) => {
  requests.push({ path: req.url, ref: req.headers.referer, cookie: req.headers.cookie })
  if (requests.length === 1) return res.writeHead(404).end()
  res.writeHead(200, { 'Content-Type': 'image/png' })
  res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64'))
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const origin = 'http://127.0.0.1:' + server.address().port
const model = modelloFinto()
const local = ollamaFinto()
const providerPort = await model.avvia()
const url = await local.avvia()
const s = await avviaSonda({ prefix: 'sandbot-remote-image-' + process.pid,
  envExtra: { SANDBOT_TEST_LOCAL_LLM_URLS: 'ollama=' + url, SANDBOT_WEB_FETCH_ALLOW_LOOPBACK: '1' } })
const wait = (expr, motivo) => s.attendi(expr,{entro:10000,motivo})
const selector = '[data-testid=remote-load]'
const shot = async name => {
  await s.attendiStabile(selector, { entro: 4000 })
  await s.eval('await Promise.all(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished.catch(() => {})));return true')
  await s.cattura(join(process.env.HOMUN_BUILD_ROOT, name + '.png'))
}
const reopen = async () => {
  await s.eval('location.reload();return true')
  await wait(`document.querySelector('${selector}')?.innerText.includes('127.0.0.1')`, 'image placeholder')
}
let porta
try {
  porta = (await s.avvia()).porta
  const { ctx } = await preparaDeterministica(s,{providerPort})
  const md = 'Ecco la foto allegata al listino.\n\n![Libreria in rovere](' + origin + '/photo.png?q=private)'
  withDb(s,db => db.prepare("INSERT INTO entries(agent_id,kind,role,content,meta,created_at) VALUES(?,'message','assistant',?,'{}',?)").run(ctx.mainBot.id, md, Date.now()))
  await s.viewport(1100,800,{scala:1})
  await reopen()
  assert.equal(await s.eval("return document.body.innerHTML.includes('q=private')"), false)
  await s.tema('chiaro')
  await shot('image')
  assert.equal(requests.length,0)
  await s.eval(`const b=document.querySelector('${selector}'); b.focus();return true`)
  for (const type of ['keyDown','keyUp']) await s.tasto({ type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:type==='keyDown'?'\r':'' })
  await wait(`document.querySelector('${selector}')?.textContent.includes('Riprova')`, 'retry')
  assert.equal(requests.length,1)
  await s.tema('scuro')
  await shot('image-dark')
  await s.clic('remote-load') // scripted DOM clicks are not a reader gesture
  assert.ok(await s.eval(`return document.querySelector('${selector}')?.textContent.includes('Riprova')`))
  const { x, y } = await s.centro(`document.querySelector('${selector}')`)
  for (const type of ['mousePressed','mouseReleased']) await s.mouse({ type, x, y, button:'left', clickCount:1 })
  await wait("document.querySelector('[data-testid=remote-loaded]')?.naturalWidth===1", 'loaded')
  await reopen()
  assert.equal(requests.length,2)
  for (const r of requests) assert.deepEqual(r,{path:'/photo.png?q=private',ref:undefined,cookie:undefined})
  console.log('No request on read/reopen. One on Enter, one on explicit retry. No referrer or cookies.')
} catch (e) {
  console.error(e, requests.length)
  await s.cattura(join(process.env.HOMUN_BUILD_ROOT, 'image-failure.png'))
  process.exitCode = 1
} finally {
  server.close()
  const clean = await s.fine({porta})
  model.chiudi()
  await local.chiudi()
  assert.equal(clean.conteggio + clean.tentativiLocali.length + clean.llamaDellaCorsa.length + clean.cartelleRimaste.length,0)
}
