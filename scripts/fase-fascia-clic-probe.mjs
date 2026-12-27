#!/usr/bin/env node
// Sonda della fase fascia-clic (FC0/FC1): controlla che NESSUN controllo
// cliccabile e visibile sia coperto da una zona `-webkit-app-region: drag` che
// arriva DOPO in ordine di documento (Electron/Chromium calcolano le regioni
// di trascinamento per ordine di documento, non per z-index).
//
// Scene (tutte in chiaro):
//  1. 1280×800 con la barra aperta
//  2. 1280×800 con la barra chiusa
//  3. 1280×800 con la barra chiusa e il riquadro della pillola aperto (>= 1 voce)
//  4. 900×640 col cassetto chiuso
//  5. 900×640 col cassetto aperto
//  6. 1280×800 con la barra chiusa e la pagina Plugin aperta
//  7. 1280×800 con la barra chiusa e «Da approvare» aperto
//  8. 1280×800 con la barra chiusa e una squadra aperta
//  9. 1280×800 col pannello destro aperto
// 10. 1280×800 con le Impostazioni aperte
//
//   node scripts/fase-fascia-clic-probe.mjs
import { avviaSonda, zoneDiTrascinamento, messaggioTentativiLocali, messaggioLlamaServer } from './lib/sonda.mjs'
import { preparaDeterministica, withDb, OVERLAYS, closeOverlays, impostazioni } from './lib/scene.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { ollamaFinto } from './lib/servizio-locale-finto.mjs'

const PREFIX = 'sandbot-fascia-clic'
const T0 = Date.now()
const log = (...a) => console.log('[fase-fascia-clic]', `+${((Date.now() - T0) / 1000).toFixed(1)}s`, ...a)

let failed = 0
const check = (name, ok, detail = '') => {
  if (!ok) failed++
  log(`${ok ? 'OK ' : 'KO '} ${name}${detail ? ` — ${detail}` : ''}`)
}

const formatViolazione = (v) => {
  const id = v.testid ? `[data-testid="${v.testid}"]` : `<${v.tag}>${v.ariaLabel ? `(${v.ariaLabel})` : v.testo ? `«${v.testo}»` : ''}`
  return `${id}@(${v.centro.x},${v.centro.y})<-${v.copertoDa}`
}

const modello = modelloFinto()
const servizio = ollamaFinto()

const providerPort = await modello.avvia()
const urlOllama = await servizio.avvia()

const s = await avviaSonda({
  prefix: PREFIX,
  log,
  envExtra: {
    SANDBOT_TEST_LOCAL_LLM_URLS: `ollama=${urlOllama}`
  }
})

let porta = null

try {
  const avvio = await s.avvia()
  porta = avvio.porta
  const { ctx } = await preparaDeterministica(s, { providerPort })
  await s.tema('chiaro')

  const ridimensiona = async (w, h) => {
    await s.viewport(w, h, { scala: 1 })
    await s.eval(`window.dispatchEvent(new Event('resize')); return true`)
    await s.attendi(`(() => {
      const iw = window.innerWidth
      const drawer = !!document.querySelector('[data-testid="sidebar-drawer"]')
      const nav = document.querySelector('aside nav')
      const navVis = !!nav && nav.offsetParent !== null && nav.getBoundingClientRect().width > 0
      const collapsed = localStorage.getItem('sandbot:sidebar.collapsed') === '1'
      const toggleVis = !![...document.querySelectorAll('[data-testid="sidebar-toggle"]')].find((b) => b.offsetParent !== null)
      return ${w >= 1000}
        ? iw === ${w} && !drawer && (collapsed || navVis)
        : iw === ${w} && (drawer || (toggleVis && !navVis))
    })()`, { entro: 8_000, motivo: `il layout prenda ${w}×${h}` })
  }

  const assicuraBarra = async (aperta) => {
    const isAperta = await s.eval(`const n = document.querySelector('aside nav'); return !!(n && n.offsetParent !== null && n.getBoundingClientRect().width > 0)`)
    if (isAperta !== aperta) {
      await s.clic('sidebar-toggle')
      await s.attendi(
        aperta
          ? `(() => { const n = document.querySelector('aside nav'); return !!(n && n.offsetParent !== null && n.getBoundingClientRect().width > 0) })()`
          : `(() => { const n = document.querySelector('aside nav'); return !(n && n.offsetParent !== null && n.getBoundingClientRect().width > 0) && !!document.querySelector('[data-testid="top-new"]') })()`,
        { entro: 6_000, motivo: aperta ? 'la barra si apra' : 'la barra si chiuda' }
      )
    }
  }

  const controllaScena = async (nome) => {
    s.scena(nome)
    await s.assesta()
    const res = await zoneDiTrascinamento(s)
    const dettaglio = res.ok
      ? `0 violazioni (${res.totaleControlli} controlli, ${res.dragZoneCount} zone drag)`
      : `${res.violazioni.length} violazioni su ${res.totaleControlli} controlli: ${res.violazioni.map(formatViolazione).join(' ; ')}`
    check(nome, res.ok, dettaglio)
    return res
  }

  // ---- Scena 1: 1280×800 barra aperta ----
  await ridimensiona(1280, 800)
  await assicuraBarra(true)
  await controllaScena('1. 1280×800 barra aperta')

  // ---- Scena 2: 1280×800 barra chiusa ----
  await assicuraBarra(false)
  await controllaScena('2. 1280×800 barra chiusa')

  // ---- Scena 3: 1280×800 barra chiusa + riquadro della pillola aperto (>= 1 voce) ----
  withDb(s, (db) => {
    db.prepare(`UPDATE agents SET status = 'paused-for-approval' WHERE id = ?`).run(ctx.others[0].id)
  })
  await s.eval(`location.reload(); return true`)
  await s.attendi(`!!document.querySelector('form textarea')`, { entro: 20_000, motivo: 'la pagina torni dopo il reload per la pillola' })
  await s.tema('chiaro')
  await ridimensiona(1280, 800)
  await assicuraBarra(false)
  await s.attendiTestid('attention-pill', { entro: 8_000, motivo: 'compaia attention-pill con un bot in attesa' })
  await controllaScena('3a. 1280×800 barra chiusa + pillola visibile')
  await s.clic('attention-pill')
  await s.attendiTestid('attention-menu', { entro: 6_000, motivo: 'si apra il riquadro della pillola' })
  const vociPillola = await s.eval(`return document.querySelectorAll('[data-testid="attention-menu-item"], [data-testid="attention-menu-approvals"]').length`)
  check('3b. riquadro pillola ha almeno una voce', vociPillola >= 1, `voci=${vociPillola}`)
  await controllaScena('3. 1280×800 barra chiusa + pillola aperta')
  // chiudi il menu della pillola e rimetti idle
  await s.tasto({ type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await s.tasto({ type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await s.attendi(`!document.querySelector('[data-testid="attention-menu"]')`, { entro: 5_000, motivo: 'il riquadro della pillola si chiuda' }).catch(() => undefined)
  withDb(s, (db) => {
    db.prepare(`UPDATE agents SET status = 'idle' WHERE id = ?`).run(ctx.others[0].id)
  })

  // ---- Scena 4: 900×640 cassetto chiuso ----
  // Riapriamo la barra a 1280 prima di scendere a 900 così la condizione di
  // ridimensiona() aspetta davvero che App.tsx abbia applicato windowWidth=900
  await assicuraBarra(true)
  await ridimensiona(900, 640)
  await s.attendi(`!document.querySelector('[data-testid="sidebar-drawer"]') && !!document.querySelector('[data-testid="top-new"]')`, { entro: 6_000, motivo: 'cassetto chiuso a 900×640' })
  await controllaScena('4. 900×640 cassetto chiuso')

  // ---- Scena 5: 900×640 cassetto aperto ----
  await s.clic('sidebar-toggle')
  await s.attendiTestid('sidebar-drawer', { entro: 6_000, motivo: 'si apra il cassetto a 900×640' })
  await controllaScena('5. 900×640 cassetto aperto')
  // chiudi il cassetto prima di tornare a 1280
  await s.tasto({ type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await s.tasto({ type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await s.attendi(`!document.querySelector('[data-testid="sidebar-drawer"]')`, { entro: 5_000, motivo: 'il cassetto si chiuda con Esc' })

  // ---- Scena 6: 1280×800 barra chiusa + pagina Plugin ----
  await ridimensiona(1280, 800)
  await assicuraBarra(true)
  await s.clic('sidebar-plugin')
  await s.attendiTestid('plugin-page', { entro: 8_000, motivo: 'si apra la pagina Plugin' })
  await assicuraBarra(false)
  await controllaScena('6. 1280×800 barra chiusa + Plugin')

  // ---- Scena 7: 1280×800 barra chiusa + «Da approvare» ----
  await assicuraBarra(true)
  await s.clic('sidebar-approvals')
  await s.attendiTestid('approvals-center', { entro: 8_000, motivo: 'si apra Da approvare' })
  await assicuraBarra(false)
  await controllaScena('7. 1280×800 barra chiusa + Da approvare')

  // ---- Scena 8: 1280×800 barra chiusa + squadra aperta ----
  await assicuraBarra(true)
  await s.clicRigaBarra(ctx.teamName, { team: true })
  await s.attendi(`(document.querySelector('form textarea')?.placeholder ?? '').startsWith('Scrivi alla squadra')`, { entro: 8_000, motivo: 'si apra la chat della squadra' })
  await assicuraBarra(false)
  await controllaScena('8. 1280×800 barra chiusa + squadra')

  // ---- Scena 9: 1280×800 pannello destro aperto ----
  await assicuraBarra(true)
  await s.clicRigaBarra(ctx.mainName)
  await s.attendi(`!(document.querySelector('form textarea')?.placeholder ?? '').startsWith('Scrivi alla squadra')`, { entro: 8_000, motivo: 'torni alla chat del bot principale' })
  await OVERLAYS.pannello(s)
  await controllaScena('9. 1280×800 pannello destro aperto')
  await closeOverlays(s)

  // ---- Scena 10: 1280×800 Impostazioni aperte ----
  await impostazioni('Generali')(s)
  await controllaScena('10. 1280×800 Impostazioni aperte')
  await closeOverlays(s)
} finally {
  const esito = await s.fine({ porta }).catch((e) => ({ errore: e.message }))
  modello.chiudi()
  await servizio.chiudi().catch(() => undefined)
  if (esito?.tentativiLocali?.length) check('I1: servizi locali non toccati', false, messaggioTentativiLocali(esito.tentativiLocali))
  if (esito?.llamaDellaCorsa?.length) check('I2: nessun llama-server rimasto vivo', false, messaggioLlamaServer(esito.llamaDellaCorsa))
  if ((esito?.conteggio ?? 0) > 0) check('pulizia: nessuna cartella temporanea rimasta', false, JSON.stringify(esito.cartelleRimaste))
}

log(`fine: ${failed === 0 ? 'VERDE' : `ROSSO (${failed} KO)`}`)
process.exit(failed === 0 ? 0 : 1)
