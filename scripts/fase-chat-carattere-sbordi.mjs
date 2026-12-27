#!/usr/bin/env node
// fase chat-carattere — GLI SBORDI, letti PRIMA e DOPO il cambio di carattere.
// Cambiando il carattere in tutta l'app cambiano quasi tutte le scene della
// galleria visiva: il confronto coi pixel dice CHE qualcosa è diverso, non se
// la disposizione si è rotta. Qui la lettura che manca, nel DOM, scena per
// scena — lo stesso giro della galleria (scripts/galleria.mjs: la guida prima
// del setup, poi le pagine di scene.mjs, le sezioni della pagina dei
// componenti, le scene seminate), alla finestra 1280×800 in chiaro e in scuro:
//   · TAGLI: il testo che sborda dal suo contenitore — scrollWidth >
//     clientWidth su un elemento che ritaglia in orizzontale (truncate,
//     overflow-hidden, text-ellipsis: lo dice l'overflow-x calcolato) ed è
//     nella finestra;
//   · A CAPO: le foglie di testo su due o più righe, e quante (l'altezza
//     divisa l'interlinea calcolata).
// Si legge due volte — prima e dopo — e si CONFRONTANO i due file:
//   node scripts/fase-chat-carattere-sbordi.mjs --out docs/misure/chat-carattere/sbordi-prima.json
//   node scripts/fase-chat-carattere-sbordi.mjs --confronta <prima.json> <dopo.json>
// Un taglio è NUOVO se la stessa voce (tag · classi · testo) non c'era prima;
// un a capo è NUOVO se la stessa voce ha più righe di prima. Esce con 1 se
// c'è qualcosa di nuovo (o una scena letta una volta sola): l'elenco va nel
// REPORT, e ogni scena con un taglio o un a capo nuovo si guarda nel riquadro
// dei pixel diversi prima di riapprovare.
// Niente scatti e niente approvate: le approvate non si toccano.
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { avviaSonda, ROOT } from './lib/sonda.mjs'
import { INTERRUTTORI_GALLERIA, SPESSORE_BARRA_CLASSICA, controlloBarreClassiche, leggiSpessoreBarra } from './lib/galleria-interruttori.mjs'
import { azzeraFuoco } from './lib/galleria-ferma.mjs'
import { PAGES, GALLERIA_PAGES, preparaDeterministica, closeOverlays, openPage, openOverlay, ISTANTE_FERMO } from './lib/scene.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { MODELLI_OLLAMA_FINTO, ollamaFinto } from './lib/servizio-locale-finto.mjs'

const GALLERIA = join(ROOT, 'galleria')
const argv = process.argv.slice(2)
const argValue = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined)

// ---- il confronto dei due file (puro: niente app) ----
/** Quante volte una voce compare in un elenco, per chiave. */
const conteggio = (voci, chiaveDi) => {
  const m = new Map()
  for (const v of voci) {
    const k = chiaveDi(v)
    m.set(k, (m.get(k) ?? 0) + 1)
  }
  return m
}
const chiaveTaglio = (t) => `${t.tag} · ${t.classe} · ${t.testo} · ${t.ellissi ? 'ellissi' : 'taglio'}`
/** Le voci di `dopo` che non hanno una uguale in `prima` (multiset: una voce uguale conta una volta sola). */
const nuovo = (prima, dopo, chiaveDi) => {
  const libere = conteggio(prima, chiaveDi)
  const out = []
  for (const v of dopo) {
    const k = chiaveDi(v)
    if ((libere.get(k) ?? 0) > 0) libere.set(k, libere.get(k) - 1)
    else out.push(v)
  }
  return out
}

if (argv.includes('--confronta')) {
  const [a, b] = argv.slice(argv.indexOf('--confronta') + 1).filter((x) => !x.startsWith('--'))
  if (!a || !b) { console.error('uso: --confronta <prima.json> <dopo.json>'); process.exit(2) }
  const prima = JSON.parse(readFileSync(a, 'utf8')).scene
  const dopo = JSON.parse(readFileSync(b, 'utf8')).scene
  const nomi = [...new Set([...Object.keys(prima), ...Object.keys(dopo)])].sort()
  const righe = []
  let tagliNuovi = 0
  let aCapoNuovi = 0
  const sceneConTagli = []
  const sceneConACapo = []
  for (const nome of nomi) {
    const p = prima[nome]
    const d = dopo[nome]
    if (!p || !d) { righe.push(`  ✗ ${nome}: letta ${p ? 'solo PRIMA' : 'solo DOPO'}`); tagliNuovi++; continue }
    if (p.errore || d.errore) righe.push(`  ! ${nome}: errore di apertura ${p.errore ? 'prima: ' + p.errore : ''}${d.errore ? 'dopo: ' + d.errore : ''}`)
    const tagli = nuovo(p.tagli, d.tagli, chiaveTaglio)
    const meno = nuovo(d.tagli, p.tagli, chiaveTaglio).length
    // gli a capo: la stessa voce con PIÙ righe di prima
    const capi = Object.entries(d.aCapo).filter(([k, r]) => r > (p.aCapo[k] ?? 1)).map(([k, r]) => ({ chiave: k, righe: `${p.aCapo[k] ?? 1} → ${r}` }))
    if (tagli.length) { tagliNuovi += tagli.length; sceneConTagli.push(nome) }
    if (capi.length) { aCapoNuovi += capi.length; sceneConACapo.push(nome) }
    righe.push(`${tagli.length || capi.length ? '✗' : '='} ${nome}: tagli ${p.tagli.length} → ${d.tagli.length} (nuovi ${tagli.length}, spariti ${meno}) · a capo ${Object.keys(p.aCapo).length} → ${Object.keys(d.aCapo).length} (nuovi ${capi.length})`)
    for (const t of tagli) righe.push(`      TAGLIO NUOVO <${t.tag} class="${t.classe.slice(0, 70)}"> «${t.testo.slice(0, 50)}» — client ${t.client} px, scroll ${t.scroll} px (sborda ${t.delta} px)${t.ellissi ? ', con ellissi' : ', taglio secco'} · x ${t.x}, y ${t.y}, ${t.w}×${t.h}`)
    for (const c of capi.slice(0, 6)) righe.push(`      A CAPO NUOVO ${c.chiave.slice(0, 110)} — righe ${c.righe}`)
    if (capi.length > 6) righe.push(`      … e altre ${capi.length - 6}`)
  }
  console.log(`scene: ${nomi.length} · con TAGLI nuovi ${sceneConTagli.length} (${tagliNuovi} voci) · con A CAPO nuovi ${sceneConACapo.length} (${aCapoNuovi} voci)`)
  if (sceneConTagli.length) console.log('scene con TAGLI nuovi: ' + sceneConTagli.join(', '))
  if (sceneConACapo.length) console.log('scene con A CAPO nuovi: ' + sceneConACapo.join(', '))
  console.log(righe.join('\n'))
  process.exit(tagliNuovi ? 1 : 0)
}

// ---- la corsa: si leggono le scene ----
const OUT_FILE = resolve(ROOT, argValue('--out') ?? join('docs', 'misure', 'chat-carattere', 'sbordi.json'))
const SOLO = argValue('--solo')?.split(',').map((x) => x.trim()).filter(Boolean) ?? null
const T0 = Date.now()
const log = (...a) => console.log('[sbordi]', `+${((Date.now() - T0) / 1000).toFixed(1)}s`, ...a)

const VISIBILE_JS = `
  const visibile = (el) => {
    if (!el.getClientRects().length) return false
    const r = el.getBoundingClientRect()
    if (r.width === 0 || r.height === 0) return false
    if (r.bottom <= 0 || r.top >= window.innerHeight || r.right <= 0 || r.left >= window.innerWidth) return false
    for (let n = el; n instanceof Element; n = n.parentElement) {
      const st = getComputedStyle(n)
      if (st.visibility === 'hidden' || Number(st.opacity) === 0) return false
    }
    return true
  }`

/** La lettura nella pagina: i TAGLI (testo che sborda da chi ritaglia) e gli A CAPO (foglie di testo su più righe). */
const LETTURA = `return (() => {
  ${VISIBILE_JS}
  const classeDi = (el) => String(el.className?.baseVal ?? el.className ?? '').replace(/\\s+/g, ' ').trim()
  const testoDi = (el) => (el.textContent ?? '').replace(/\\s+/g, ' ').trim().slice(0, 60)
  const tagli = []
  const aCapo = {}
  for (const el of document.querySelectorAll('*')) {
    const st = getComputedStyle(el)
    // chi ritaglia in orizzontale: è lì che un testo più largo del suo contenitore sparisce
    if (/(hidden|clip|ellipsis)/.test(st.overflowX) && el.scrollWidth - el.clientWidth > 0.5 && visibile(el)) {
      const r = el.getBoundingClientRect()
      tagli.push({
        tag: el.tagName.toLowerCase(), classe: classeDi(el).slice(0, 90), testo: testoDi(el),
        client: el.clientWidth, scroll: el.scrollWidth, delta: Math.round(el.scrollWidth - el.clientWidth), ellissi: st.textOverflow === 'ellipsis',
        x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height)
      })
    }
    // una foglia di testo: ha del testo DIRETTO; le righe sono l'altezza sulla interlinea calcolata
    if ([...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && visibile(el)) {
      const lh = parseFloat(st.lineHeight)
      if (lh > 0) {
        const righe = Math.round(el.getBoundingClientRect().height / lh)
        if (righe >= 2) {
          const chiave = el.tagName.toLowerCase() + ' · ' + classeDi(el).slice(0, 70) + ' · ' + testoDi(el).slice(0, 40)
          aCapo[chiave] = Math.max(aCapo[chiave] ?? 0, righe)
        }
      }
    }
  }
  return { tagli, aCapo }
})()`

/** I1: la riga «Ollama (locale)» di Impostazioni › Modelli dice il numero fisso del servizio finto (come in galleria.mjs). */
const RIGA_OLLAMA = `(() => {
  const nome = [...document.querySelectorAll('span[title="Ollama (locale)"]')].find((s) => s.getClientRects().length)
  if (!nome) return 'la riga non c\\'è'
  const riga = nome.closest('[data-testid="source-row"]')
  if (!riga) return 'non è una riga di provider'
  const sotto = [...riga.querySelectorAll('span')].map((s) => (s.textContent ?? '').replace(/\\s+/g, ' ').trim()).find((t) => t.startsWith('Sul tuo Mac')) ?? ''
  const stato = ['Collegato', 'Non risponde'].find((t) => [...riga.querySelectorAll('span')].some((s) => (s.textContent ?? '').trim() === t)) ?? ''
  return sotto === 'Sul tuo Mac, ${MODELLI_OLLAMA_FINTO.length} modelli' && stato === 'Collegato' ? null : 'sottotitolo «' + sotto + '», stato «' + stato + '»'
})()`

/**
 * Apre una scena come la galleria (viewport, tema, chiusura di ciò che era aperto, fuoco tolto, apertura, preparazione, le attese
 * di condizione) e la legge. Un'eccezione non ferma la corsa: la scena resta nell'elenco con il suo errore.
 */
const leggiScena = async (s, page, ctx, tema, errori) => {
  await s.scena(`${page.id} 1280/${tema}`)
  await s.viewport(1280, 800)
  await s.tema(tema)
  await closeOverlays(s)
  await azzeraFuoco(s)
  if (page.open === 'componenti') {
    await s.eval(`window.__galleriaComponenti?.apri(${JSON.stringify(page.sezione)}); return true`)
    await s.attendi(`!!document.querySelector('[data-testid="galleria-componenti-contenuto"]')`, { entro: 10_000, motivo: `la sezione ${page.sezione} della pagina componenti si apra` })
  } else {
    await openPage(s, page, ctx)
  }
  if (page.overlay && page.open !== 'componenti') await openOverlay(s, page)
  if (page.prepare === 'chat-fondo') await s.eval(`
    const sc = document.querySelector('main .overflow-y-auto')
    const n = document.querySelector('[data-notice]')
    if (sc && n) sc.scrollTop = Math.max(0, n.getBoundingClientRect().top - sc.getBoundingClientRect().top - 60)
    else if (sc) sc.scrollTop = sc.scrollHeight
    return true`)
  if (page.prepare === 'chat-md') await s.eval(`
    const sc = document.querySelector('main .overflow-y-auto')
    if (sc) sc.scrollTop = sc.scrollHeight
    return true`)
  if (page.prepare === 'hover-riga') {
    // il puntatore sul NOME della riga del bot, come lo scatto della galleria (BR6): il tempo lascia il posto al «⋯»
    const hover = await s.eval(`
      const m = [...document.querySelectorAll('aside [data-testid="row-more"][data-agent]')].find((b) => ((b.closest('.group')?.querySelector('span.truncate')?.textContent) ?? '').trim() === ${JSON.stringify(ctx.botName)})
      if (!m) return null
      const q = m.closest('.group').querySelector('span.truncate').getBoundingClientRect()
      return { x: Math.round(q.x + Math.min(q.width / 2, 24)), y: Math.round(q.y + q.height / 2) }`)
    if (!hover) errori.push(`la scena della riga in hover: nessuna riga del bot «${ctx.botName}» nella barra`)
    else {
      await s.assesta()
      await s.mouse({ type: 'mouseMoved', x: hover.x, y: hover.y, button: 'none', buttons: 0 })
      await s.eval('await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))); return true')
    }
  }
  if (page.id === 'impostazioni-dati') {
    await s.attendi(`(() => {
      const d = [...document.querySelectorAll('[role="dialog"]')].find((x) => x.querySelector('nav'))
      if (!d) return false
      const t = d.textContent ?? ''
      if (t.includes('Sto guardando')) return false
      return !!d.querySelector('[data-testid="disk-space-section"]') && t.includes('Spazio libero sul Mac')
    })()`, { entro: 10_000, motivo: 'le sezioni asincrone di «Dati e computer» siano caricate' }).catch(() => undefined)
  }
  if (page.id === 'plugin-autorizzazioni') {
    await s.attendi(`!!document.querySelector('[data-testid="plugin-permissions"] [data-testid^="plugin-group-"]')`, { entro: 15_000, motivo: 'gli strumenti del plugin siano arrivati' }).catch(() => undefined)
  }
  if (page.id === 'impostazioni-modelli') {
    await s.attendi(`(() => { return ${RIGA_OLLAMA} === null })()`, { entro: 15_000, motivo: 'la riga di Ollama (locale) dica il numero fisso' }).catch(() => undefined)
  }
  await s.attendiRete({ quieta: 300, entro: 8_000 }).catch(() => undefined)
  await s.attendiStabile('body', { entro: 4_000 }).catch(() => undefined)
  return s.eval(LETTURA)
}

const sceneLette = {}
const modello = modelloFinto()
let servizio = null
let s = null
try {
  const porta = await modello.avvia()
  servizio = ollamaFinto()
  const urlServizio = await servizio.avvia()
  // la pagina dei COMPONENTI: compilata fuori dal build dell'app, copiata accanto a index.html (come la galleria)
  log('compilo il modulo della pagina dei componenti…')
  const compilo = spawnSync('node', ['node_modules/vite/bin/vite.js', 'build', '--config', 'scripts/galleria-modulo.config.mjs'], { cwd: ROOT, encoding: 'utf8' })
  if (compilo.status !== 0) throw new Error('la compilazione del modulo è fallita: ' + String(compilo.stderr ?? compilo.stdout).slice(-800))
  const MODULO = 'galleria-componenti.js'
  copyFileSync(join(GALLERIA, '.modulo', MODULO), join(ROOT, 'out', 'renderer', MODULO))
  s = await avviaSonda({
    prefix: 'sandbot-sbordi',
    appDir: ROOT,
    envExtra: { SANDBOT_TEST_GALLERIA: '1', SANDBOT_TEST_LOCAL_LLM_URLS: `ollama=${urlServizio}` },
    orologioFermo: new Date(ISTANTE_FERMO).toISOString(),
    interruttoriChromium: INTERRUTTORI_GALLERIA,
    foglioGalleria: true,
    scriptAvvio: [`window.__galleriaUrl = 'homun://app/${MODULO}'`],
    log
  })
  await s.avvia()
  // L'elemento del foglio del modulo: qui come in galleria.mjs, alla LETTERA (l'id galleria-modulo-css con un segnaposto dentro, non il css
  // del modulo). Le scene della pagina dei componenti devono essere le STESSE del confronto coi pixel: cambiare l'una senza l'altra
  // sposta l'altra.
  await s.eval(`(() => { if (document.getElementById('galleria-modulo-css')) return true; const st = document.createElement('style'); st.id = 'galleria-modulo-css'; st.textContent = 'CSS_PLACEHOLDER'; document.head.appendChild(st); return true })()`)
  {
    const barre = controlloBarreClassiche(await leggiSpessoreBarra(s))
    if (barre) throw new Error(barre)
    log(`barre di scorrimento classiche: verificate nella pagina (una barra vera occupa ${SPESSORE_BARRA_CLASSICA} px)`)
  }

  // la GUIDA prima del setup (poi non si vede più)
  await s.viewport(1280, 800)
  await s.attendi(`!!document.querySelector('[data-testid="guide-view"]')`, { entro: 25_000, motivo: 'la guida iniziale compaia' })
  const guida = PAGES.find((p) => p.id === 'guida')
  for (const tema of ['chiaro', 'scuro']) {
    await s.scena(`guida 1280/${tema}`)
    await s.tema(tema)
    await s.attendiRete({ quieta: 300, entro: 8_000 }).catch(() => undefined)
    await s.attendiStabile('[data-testid="guide-view"]', { entro: 4_000 }).catch(() => undefined)
    sceneLette[`guida ${tema}`] = await s.eval(LETTURA)
  }

  await s.scena('setup deterministico')
  const { ctx } = await preparaDeterministica(s, { providerPort: porta })
  // le immagini fisse della sezione card-presa della pagina dei componenti (come la galleria)
  {
    const cartella = join(s.data, 'data', 'chat-images')
    mkdirSync(cartella, { recursive: true })
    for (const f of readdirSync(join(GALLERIA, 'immagini-card'))) copyFileSync(join(GALLERIA, 'immagini-card', f), join(cartella, f))
  }
  const sezioni = await s.attendi(`(() => { const a = window.__galleriaComponenti?.sezioni?.(); return Array.isArray(a) && a.length > 0 ? a : null })()`, { entro: 15_000, motivo: 'la pagina dei componenti dia le sue sezioni' })
  const pages = [
    ...PAGES.filter((p) => p.when !== 'prima-del-setup'),
    ...sezioni.map((id) => ({ id: `componenti-${id}`, open: 'componenti', sezione: id })),
    ...GALLERIA_PAGES
  ].filter((p) => !SOLO || SOLO.includes(p.id))
  log(`scene da leggere: ${pages.length} (+ la guida), in chiaro e in scuro`)
  const ricarica = async () => {
    await s.eval(`location.reload(); return true`)
    await s.attendi(`!!document.querySelector('form textarea')`, { entro: 30_000, motivo: 'la pagina sia tornata dopo il reload (scena seminata)' })
    await s.eval(`document.querySelector('button[aria-label="Chiudi il pannello"]')?.click(); return true`)
  }
  for (const page of pages) {
    if (page.seed) { await page.seed(s, ctx); await ricarica() }
    for (const tema of ['chiaro', 'scuro']) {
      const errori = []
      try {
        sceneLette[`${page.id} ${tema}`] = await leggiScena(s, page, ctx, tema, errori)
      } catch (e) {
        sceneLette[`${page.id} ${tema}`] = { tagli: [], aCapo: {}, errore: String(e?.message ?? e).slice(0, 300) }
        errori.push(String(e?.message ?? e).slice(0, 300))
      }
      const letto = sceneLette[`${page.id} ${tema}`]
      log(page.id, tema, `→ tagli ${letto.tagli.length} · a capo ${Object.keys(letto.aCapo).length}${letto.errore ? ' · ERRORE ' + letto.errore.slice(0, 120) : ''}`)
      if (errori.length) sceneLette[`${page.id} ${tema}`].note = errori.slice(0, 5)
    }
    if (page.unseed) { await page.unseed(s, ctx); await ricarica() }
  }

  // G0: nessun turno dal vivo
  const turni = modello.requests.length
  if (turni) log('✗ TURNI DAL VIVO:', turni)
  const git = (...args) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' }).stdout.trim()
  mkdirSync(dirname(OUT_FILE), { recursive: true })
  writeFileSync(OUT_FILE, JSON.stringify({
    fase: 'chat-carattere', finestra: '1280x800', istanteFermo: ISTANTE_FERMO,
    head: git('rev-parse', 'HEAD'), "codice dell'app modificato": git('status', '--porcelain', '--', 'src', 'package.json') || '(no)',
    turniDalVivo: turni, scene: sceneLette
  }, null, 1) + '\n')
  const n = Object.keys(sceneLette).length
  const rosse = Object.values(sceneLette).filter((x) => x.errore).length
  log(`scene lette: ${n} · con errore ${rosse} · turni dal vivo ${turni} · scritto in ${OUT_FILE}`)
  if (rosse || turni) process.exitCode = 1
} catch (e) {
  log('FATAL:', e?.stack ?? e)
  process.exitCode = 1
} finally {
  modello.chiudi()
  try { await servizio?.chiudi() } catch { /* già chiuso */ }
  // il modulo della pagina componenti si TIRA GIÙ da out/: il build deve restare senza il marcatore
  try { rmSync(join(ROOT, 'out', 'renderer', 'galleria-componenti.js')) } catch { /* già via */ }
  if (s) {
    const fine = await s.fine()
    if (fine.cartelleRimaste.length) { log('ERRORE DI PULIZIA:', fine.cartelleRimaste.join(', ')); process.exitCode = 1 }
    if (fine.tentativiLocali.length) { log('✗ I1: servizi locali veri toccati —', JSON.stringify(fine.tentativiLocali).slice(0, 400)); process.exitCode = 1 }
    if (fine.llamaDellaCorsa.length) { log('✗ I2: llama-server rimasti vivi'); process.exitCode = 1 }
    log('pulizia:', fine.cartelleRimaste.length === 0 ? 'nessuna cartella rimasta' : fine.cartelleRimaste.join(', '))
  }
}
process.exit(process.exitCode ?? 0)
