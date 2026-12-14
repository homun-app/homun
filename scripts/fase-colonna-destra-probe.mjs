#!/usr/bin/env node
// Sonda della fase colonna-destra (CD1–CD4): 11 controlli automatici.
// Dati temporanei, modello finto su 127.0.0.1, un bot con 2 aiutanti di oggi
// (uno finito, uno che lavora), 6 comandi, 1 routine, chiaro e scuro, 1440×900.
//
//   node scripts/fase-colonna-destra-probe.mjs
import { avviaSonda, zoneDiTrascinamento, messaggioTentativiLocali, messaggioLlamaServer } from './lib/sonda.mjs'
import { preparaDeterministica, withDb } from './lib/scene.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { ollamaFinto } from './lib/servizio-locale-finto.mjs'

const PREFIX = 'sandbot-colonna-destra'
const T0 = Date.now()
const log = (...a) => console.log('[fase-colonna-destra]', `+${((Date.now() - T0) / 1000).toFixed(1)}s`, ...a)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let failed = 0
const check = (name, ok, detail = '') => {
  if (!ok) failed++
  log(`${ok ? 'OK ' : 'KO '} ${name}${detail ? ` — ${detail}` : ''}`)
}

const modello = modelloFinto()
const servizio = ollamaFinto()
const providerPort = await modello.avvia()
const urlOllama = await servizio.avvia()

const s = await avviaSonda({
  prefix: PREFIX,
  log,
  envExtra: { SANDBOT_TEST_LOCAL_LLM_URLS: `ollama=${urlOllama}` }
})

const seminaDati = async (ctx) => {
  const now = Date.now()
  const batchId = 'batch-cd-probe'
  withDb(s, (db) => {
    const insAgent = db.prepare(`
      INSERT OR REPLACE INTO agents (id, name, description, provider_id, model, status, unread, created_at, created_by, section, parent_id, avatar)
      VALUES (?, ?, '', NULL, NULL, ?, 0, ?, 'agent', '', ?, ?)
    `)
    const insSub = db.prepare(`
      INSERT OR REPLACE INTO subagents (id, parent_id, parent_task_id, batch_id, title, brief, status, summary, report_path, contaminated, untrusted, automatic, woken, sealed, created_at, started_at, finished_at, deadline_at)
      VALUES (?, ?, NULL, ?, ?, ?, ?, ?, NULL, 0, 0, 0, 0, 1, ?, ?, ?, ?)
    `)
    // 2 aiutanti di oggi: uno finito, uno che lavora
    insAgent.run('sub_cd000001', 'Confronto tariffe treni', 'idle', now - 600_000, ctx.mainBot.id, JSON.stringify({ family: 'h-creature', color: 'c2' }))
    insSub.run('sub_cd000001', ctx.mainBot.id, batchId, 'Confronto tariffe treni', 'Confronta i prezzi', 'done', 'Fatto.', now - 600_000, now - 590_000, now - 120_000, now + 3_600_000)

    insAgent.run('sub_cd000002', 'Controllo orari musei', 'running', now - 90_000, ctx.mainBot.id, JSON.stringify({ family: 'h-robo', color: 'c4' }))
    insSub.run('sub_cd000002', ctx.mainBot.id, batchId, 'Controllo orari musei', 'Verifica orari', 'running', null, now - 90_000, now - 85_000, null, now + 3_600_000)

    // 6 comandi in shell_jobs
    const insJob = db.prepare(`
      INSERT OR REPLACE INTO shell_jobs (id, agent_id, command, secret_names, mode, pid, log_path, started_at, status, exit_code, finished_at, awaited, notified)
      VALUES (?, ?, ?, '[]', 'host', NULL, '', ?, ?, ?, ?, 0, 0)
    `)
    const jobs = [
      ['sh-cd-1', 'git status --short', now - 900_000, 'done', 0, now - 898_000],
      ['sh-cd-2', 'ls -la workspace/', now - 720_000, 'done', 0, now - 719_000],
      ['sh-cd-3', 'rg -n "Museo Egizio" docs/', now - 540_000, 'done', 0, now - 538_000],
      ['sh-cd-4', 'python3 scripts/estrai_prezzi.py', now - 360_000, 'done', 0, now - 350_000],
      ['sh-cd-5', 'curl -sf https://esempio.invalid/orari', now - 180_000, 'done', 1, now - 175_000],
      ['sh-cd-6', 'npm run build -- --watch', now - 30_000, 'running', null, null]
    ]
    for (const [id, cmd, st, status, code, fin] of jobs) {
      insJob.run(id, ctx.mainBot.id, cmd, st, status, code, fin)
    }

    // 1 routine attiva
    db.prepare(`
      INSERT INTO routines (agent_id, title, prompt, schedule, enabled, last_run, created_at, description, timezone, provenance)
      VALUES (?, 'Rassegna mattutina', 'Riepiloga le novità', '0 9 * * *', 1, NULL, ?, '', '', 'user')
    `).run(ctx.mainBot.id, now - 86_400_000)

    // 2 lavori di oggi
    const insTask = db.prepare(`
      INSERT INTO tasks (agent_id, title, status, created_at, updated_at, summary, untrusted, automatic)
      VALUES (?, ?, 'done', ?, ?, '', 0, 0)
    `)
    insTask.run(ctx.mainBot.id, 'Preventivo weekend Torino', now - 1_800_000, now - 900_000)
    insTask.run(ctx.mainBot.id, 'Controllo meteo sabato', now - 3_600_000, now - 3_000_000)
  })
}

const ricarica = async () => {
  await s.eval(`location.reload(); return true`)
  await s.attendi(`!!document.querySelector('aside nav')`, { entro: 12_000, motivo: 'app ricaricata' })
  await sleep(350)
}

const apriPannelloBot = async () => {
  const aperto = await s.eval(`return !!document.querySelector('[data-testid="bot-panel"]')`)
  if (!aperto) {
    await s.eval(`
      const btn = [...document.querySelectorAll('button')].find((b) =>
        (b.getAttribute('aria-label') ?? '').includes('pannello del bot') ||
        (b.getAttribute('title') ?? '').includes('pannello del bot')
      )
      btn?.click()
      return !!btn
    `)
    await s.attendi(`!!document.querySelector('[data-testid="bot-panel"]')`, { entro: 6_000, motivo: 'pannello bot aperto' })
  }
  await sleep(200)
}

let porta = null

try {
  const avvio = await s.avvia()
  porta = avvio.porta
  const { ctx } = await preparaDeterministica(s, { providerPort })
  await seminaDati(ctx)
  await ricarica()

  await s.viewport(1440, 900, { scala: 1 })
  await s.eval(`window.dispatchEvent(new Event('resize')); return true`)
  await s.tema('chiaro')
  await apriPannelloBot()
  await sleep(300)

  // ---- Controllo 1: testata del pannello h-col-head (±1), mascotte, pillola modello, ⋯ e ✕ sulla stessa riga (centro y ±2).
  // fase aspetto A3.1: la mascotte è da 16 px (prima ≤ 24) e il NOME del bot esce dalla testata — resta come aria-label del pannello ----
  const c1 = await s.eval(`
    const aside = document.querySelector('[data-testid="bot-panel"]')
    const head = aside?.querySelector('[data-col-head="pannello"]')
    if (!head) return { ok: false, motivo: 'manca [data-col-head="pannello"]' }
    const hr = head.getBoundingClientRect()
    const colHeadPx = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--spacing-col-head')) || 52
    // A3.1: la mascotte è decorativa (il nome accessibile è quello del bottone) — sta nel bottone delle Impostazioni del bot
    const mascot = head.querySelector('[data-testid="bot-settings-trigger"] svg, svg[role="img"], [role="img"] svg, [data-testid="bot-panel-mascot"] svg')
    const nameEl = head.querySelector('[data-testid="bot-panel-name"]')
    const ariaName = (aside.getAttribute('aria-label') ?? '').trim()
    const pillEl = head.querySelector('[data-testid="bot-model-pill"]')
    const menuEl = head.querySelector('[data-testid="bot-panel-menu"]')
    const closeEl = head.querySelector('[data-testid="bot-panel-close"]') ?? head.querySelector('button[aria-label="Chiudi"]')
    const cy = (el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2 }
    const mr = mascot?.getBoundingClientRect() ?? null
    const items = [
      ['mascot', mascot], ['pill', pillEl], ['menu', menuEl], ['close', closeEl]
    ]
    const missing = items.filter(([, el]) => !el).map(([k]) => k)
    const headH = Math.round(hr.height * 10) / 10
    if (missing.length > 0) {
      const legacyMascot = aside.querySelector('[data-testid="bot-settings-trigger"] svg')
      const legacyH = legacyMascot ? Math.round(legacyMascot.getBoundingClientRect().height) : null
      return { ok: false, headH, colHeadPx, missing, legacyMascotH: legacyH }
    }
    const cys = items.map(([k, el]) => ({ k, cy: Math.round(cy(el) * 10) / 10 }))
    const minCy = Math.min(...cys.map((x) => x.cy))
    const maxCy = Math.max(...cys.map((x) => x.cy))
    const spreadY = Math.round((maxCy - minCy) * 10) / 10
    const mascotW = Math.round(mr.width * 10) / 10
    const mascotH = Math.round(mr.height * 10) / 10
    // A3.1 / G2–G3 (fase gerarchia-pannello): testata 48 px (prima 52), mascotte 20 px (prima 16), nessun nome in vista
    const noName = !nameEl
    const ok = Math.abs(headH - 48) <= 1 && Math.abs(mascotW - 20) <= 1 && Math.abs(mascotH - 20) <= 1 && spreadY <= 2 && noName && ariaName.length > 0
    return { ok, headH, expectedHeadH: 48, mascotW, mascotH, spreadY, cys, noName, ariaName }
  `)
  check('1. testata del pannello di una riga (48 ±1, mascotte 20 px, nessun nome, tutti allineati ±2; G2–G3: prima 52 / 16)', c1.ok, JSON.stringify(c1))

  // ---- Controllo 2: UN solo tablist fuori da Computer con Riepilogo, Computer, Libreria; nessun nome scheda duplicato nel pannello ----
  const c2 = await s.eval(`
    const aside = document.querySelector('[data-testid="bot-panel"]')
    const tablists = [...aside.querySelectorAll('[role="tablist"]')].filter((tl) => !tl.closest('[data-testid="computer-panel"]'))
    const tabLabels = tablists.length === 1
      ? [...tablists[0].querySelectorAll('[role="tab"]')].map((t) => (t.textContent ?? '').trim())
      : []
    const expected = ['Riepilogo', 'Computer', 'Libreria']
    const exactMatch = tablists.length === 1 && tabLabels.length === 3 && expected.every((e, i) => tabLabels[i] === e)
    return { exactMatch, tablistsCount: tablists.length, tabLabels }
  `)
  // apriamo anche Computer temporaneamente per verificare che nessun nome scheda sia duplicato nel pannello
  const c2dup = await s.eval(`
    const aside = document.querySelector('[data-testid="bot-panel"]')
    const topTabs = [...aside.querySelectorAll('[role="tablist"] [role="tab"]')].map((t) => (t.textContent ?? '').trim())
    const compTabBtn = aside.querySelector('[data-testid="bot-tab-computer"]')?.closest('button')
    let innerTabs = []
    if (compTabBtn) {
      compTabBtn.click()
    } else {
      aside.querySelector('[data-testid="bot-computer-card"]')?.click()
    }
    return { topTabs, clicked: !!compTabBtn || !!aside.querySelector('[data-testid="bot-computer-card"]') }
  `)
  await sleep(250)
  const c2inner = await s.eval(`
    const aside = document.querySelector('[data-testid="bot-panel"]')
    const topTabs = [...aside.querySelectorAll('[role="tablist"] [role="tab"]')].filter((t) => !t.closest('[data-testid="computer-panel"]')).map((t) => (t.textContent ?? '').trim())
    const innerTabs = [...aside.querySelectorAll('[data-testid="computer-panel"] header button')].map((b) => (b.textContent ?? '').trim()).filter(Boolean)
    const all = [...topTabs, ...innerTabs]
    const dups = all.filter((x, i) => all.indexOf(x) !== i)
    // torna a Riepilogo/Attività
    const back = aside.querySelector('[data-testid="bot-tab-activity"]')?.closest('button')
    back?.click()
    return { topTabs, innerTabs, dups }
  `)
  await sleep(200)
  const c2Ok = c2.exactMatch && c2inner.dups.length === 0
  check('2. un solo tablist fuori da Computer (Riepilogo·Computer·Libreria), 0 nomi duplicati', c2Ok, JSON.stringify({ ...c2, innerTabs: c2inner.innerTabs, dups: c2inner.dups }))

  // ---- Controllo 3: nel Riepilogo il riquadro di stato è il primo blocco sotto le schede e dice uno stato riconosciuto con l'ora.
  // fase aspetto A3.4: due righe — «cosa succede» (bot-status-text: il testo di stato, o «In pausa — nessun lavoro in corso» da fermo) e l'ora in caption (bot-status-time); prima erano l'intestazione «Fermo · aggiornato 16:30» e il corpo ----
  const c3 = await s.eval(`
    const scroll = document.querySelector('[data-testid="bot-panel-scroll"]')
    const box = scroll?.querySelector('[data-testid="bot-status-box"]')
    if (!box) return { ok: false, motivo: 'manca [data-testid="bot-status-box"]' }
    const firstBlock = scroll.querySelector('[data-testid="riepilogo-root"] > :first-child')
    const isFirst = firstBlock === box
    const text = (box.querySelector('[data-testid="bot-status-text"]')?.textContent ?? '').trim()
    const time = (box.querySelector('[data-testid="bot-status-time"]')?.textContent ?? '').trim()
    // A3.4: da fermo una frase sola; mai «Online» o «Fermo» da soli come testo principale
    const hasState = text.length > 0 && !/^(Online|Fermo)$/i.test(text)
    const hasTime = /\\b\\d{1,2}:\\d{2}\\b/.test(time)
    const cs = getComputedStyle(box)
    const noBorder = ['borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth'].every((k) => parseFloat(cs[k]) === 0)
    return { ok: isFirst && hasState && hasTime && noBorder, isFirst, text, time, noBorder }
  `)
  check('3. riquadro di stato primo blocco del Riepilogo: cosa succede e l\'ora (due righe, senza bordo)', c3.ok, JSON.stringify(c3))

  // ---- Controllo 4: Aiutanti ha 2 righe con i due stati; Comandi ne ha 5 + «Tutti ›»; clic su comando apre Computer › Comandi ----
  const c4pre = await s.eval(`
    const subGrp = document.querySelector('[data-testid="cd-group"][data-group="subagents"]')
    const cmdGrp = document.querySelector('[data-testid="cd-group"][data-group="commands"]')
    if (!subGrp || !cmdGrp) return { ok: false, motivo: 'gruppi mancanti', hasSub: !!subGrp, hasCmd: !!cmdGrp }
    const subRows = [...subGrp.querySelectorAll('[data-testid="cd-group-row"]')]
    const subStates = subRows.map((r) => r.getAttribute('data-subagent-status') ?? r.querySelector('[data-subagent-status]')?.getAttribute('data-subagent-status') ?? '')
    const cmdRows = [...cmdGrp.querySelectorAll('[data-testid="cd-group-row"]')]
    const allBtn = cmdGrp.querySelector('[data-testid="cd-commands-all"]')
    const allTxt = (allBtn?.textContent ?? '').trim()
    return {
      subCount: subRows.length,
      subStates,
      cmdCount: cmdRows.length,
      hasAllBtn: !!allBtn && allTxt.includes('Tutti'),
      allTxt
    }
  `)
  let c4clickOk = false
  let c4clickDetail = ''
  if (c4pre.cmdCount > 0) {
    await s.eval(`document.querySelector('[data-testid="cd-group"][data-group="commands"] [data-testid="cd-group-row"]')?.click(); return true`)
    await sleep(300)
    const afterClick = await s.eval(`
      const cp = document.querySelector('[data-testid="computer-panel"]')
      const activeBtn = cp ? [...cp.querySelectorAll('header button')].find((b) => b.className.includes('secondary') || b.getAttribute('aria-pressed') === 'true' || b.getAttribute('data-active') === 'true') : null
      const comandiBtn = cp ? [...cp.querySelectorAll('header button')].find((b) => (b.textContent ?? '').trim() === 'Comandi') : null
      // torna a Riepilogo
      document.querySelector('[data-testid="bot-tab-activity"]')?.closest('button')?.click()
      return { hasComputer: !!cp, activeText: (activeBtn?.textContent ?? '').trim(), comandiActive: comandiBtn?.getAttribute('data-active') === 'true' }
    `)
    c4clickOk = afterClick.hasComputer && (afterClick.comandiActive || afterClick.activeText === 'Comandi')
    c4clickDetail = JSON.stringify(afterClick)
    await sleep(200)
  }
  const c4Ok = c4pre.subCount === 2 &&
    c4pre.subStates?.includes('done') && c4pre.subStates?.includes('running') &&
    c4pre.cmdCount === 5 && c4pre.hasAllBtn && c4clickOk
  check('4. Aiutanti 2 righe (done+running), Comandi 5 + Tutti ›, clic apre Computer › Comandi', c4Ok, JSON.stringify({ ...c4pre, click: c4clickDetail }))

  // ---- Controllo 5: l'altezza di OGNI riga dei gruppi è 32 ±2 px (fase aspetto A3.7: prima 28 ±2) ----
  const c5 = await s.eval(`
    const scroll = document.querySelector('[data-testid="bot-panel-scroll"]')
    const cdRows = [...scroll.querySelectorAll('[data-testid="cd-group-row"]')]
    if (cdRows.length > 0) {
      const heights = cdRows.map((r) => Math.round(r.getBoundingClientRect().height * 10) / 10)
      // fase gerarchia-pannello G2: righe del pannello 36 px (prima 32)
      const out = heights.filter((h) => h < 34 || h > 38)
      return { ok: out.length === 0, count: heights.length, min: Math.min(...heights), max: Math.max(...heights), out }
    }
    // PRIMA del codice nuovo: misura le FlatRow presenti in bot-panel-scroll
    const legacyRows = [...scroll.querySelectorAll('.min-h-row, .min-h-row-text')]
    const heights = legacyRows.map((r) => Math.round(r.getBoundingClientRect().height * 10) / 10)
    return { ok: false, legacy: true, count: heights.length, heights }
  `)
  check('5. altezza di ogni riga dei gruppi = 36 ±2 px (G2: prima 32)', c5.ok, JSON.stringify(c5))

  // ---- Controllo 6: chiudere un gruppo, ricaricare: resta chiuso ----
  let c6 = { ok: false, motivo: 'toggle non trovato' }
  const hasToggle = await s.eval(`return !!document.querySelector('[data-testid="cd-group-toggle-commands"]')`)
  if (hasToggle) {
    await s.eval(`
      const b = document.querySelector('[data-testid="cd-group-toggle-commands"]')
      if (b.getAttribute('aria-expanded') === 'true') b.click()
      return b.getAttribute('aria-expanded')
    `)
    await sleep(150)
    const closedBefore = await s.eval(`return document.querySelector('[data-testid="cd-group-toggle-commands"]')?.getAttribute('aria-expanded')`)
    await ricarica()
    await s.viewport(1440, 900, { scala: 1 })
    await apriPannelloBot()
    const closedAfter = await s.eval(`return document.querySelector('[data-testid="cd-group-toggle-commands"]')?.getAttribute('aria-expanded')`)
    c6 = { ok: closedBefore === 'false' && closedAfter === 'false', closedBefore, closedAfter }
    // riapre per i controlli successivi
    await s.eval(`
      const b = document.querySelector('[data-testid="cd-group-toggle-commands"]')
      if (b?.getAttribute('aria-expanded') === 'false') b.click()
      return true
    `)
    await sleep(150)
  }
  check('6. chiudere un gruppo, ricaricare: resta chiuso', c6.ok, JSON.stringify(c6))

  // ---- Controllo 7: clic sulla pillola modello apre il popover dello STESSO ModelSelect (fase gerarchia-pannello G7.1; prima: il DropdownMenu della tappa 1, e prima ancora bot-model-sheet); clic sulla mascotte apre Impostazioni del bot ----
  const c7 = await s.eval(`
    const pill = document.querySelector('[data-testid="bot-model-pill"]')
    if (!pill) return { ok: false, motivo: 'manca [data-testid="bot-model-pill"]' }
    const r = pill.getBoundingClientRect()
    return { clickedPill: true, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
  `)
  let c7Ok = false
  let c7Detail = JSON.stringify(c7)
  if (c7.clickedPill) {
    await s.mouse({ type: 'mouseMoved', x: c7.x, y: c7.y, button: 'none', buttons: 0 })
    await s.mouse({ type: 'mousePressed', x: c7.x, y: c7.y, button: 'left', buttons: 1, clickCount: 1 })
    await s.mouse({ type: 'mouseReleased', x: c7.x, y: c7.y, button: 'left', buttons: 0, clickCount: 1 })
    const modelOpened = await s.attendi(`!!document.querySelector('[data-slot="model-select-popover"] input[role="combobox"]')`, { entro: 4_000, motivo: 'menu modello' }).catch(() => false)
    await s.tasto({ type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await s.tasto({ type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await sleep(200)
    // fase aspetto A3.1: il nome non c'è più in testata — il foglio lo apre il clic sulla MASCOTTE (lo stesso bottone)
    const clickedName = await s.eval(`
      const n = document.querySelector('[data-testid="bot-settings-trigger"]')
      n?.click()
      return !!n
    `)
    const sheetOpened = clickedName && await s.attendi(`!!document.querySelector('[data-testid="bot-sheet"]')`, { entro: 4_000, motivo: 'Impostazioni del bot' }).catch(() => false)
    await s.eval(`document.querySelector('[data-testid="bot-sheet"] button[aria-label="Chiudi"]')?.click() ?? document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true`)
    await sleep(200)
    c7Ok = Boolean(modelOpened && sheetOpened)
    c7Detail = JSON.stringify({ modelOpened: Boolean(modelOpened), sheetOpened: Boolean(sheetOpened) })
  }
  check('7. clic pillola modello apre selettore; clic sulla mascotte apre Impostazioni del bot', c7Ok, c7Detail)

  // ---- Controllo 8: dentro Computer la scheda comandi si chiama «Comandi» e le righe sono 32 ±2 px (fase aspetto A3.7: prima 28 ±2) ----
  await s.eval(`
    const tab = document.querySelector('[data-testid="bot-tab-computer"]')?.closest('button')
    if (tab) tab.click()
    else document.querySelector('[data-testid="bot-computer-card"]')?.click()
    return true
  `)
  await s.attendi(`!!document.querySelector('[data-testid="computer-panel"]')`, { entro: 6_000, motivo: 'Computer aperto' }).catch(() => false)
  await sleep(250)
  const c8 = await s.eval(`
    const cp = document.querySelector('[data-testid="computer-panel"]')
    if (!cp) return { ok: false, motivo: 'computer-panel assente' }
    const headerBtns = [...cp.querySelectorAll('header button')].map((b) => (b.textContent ?? '').trim()).filter(Boolean)
    const hasComandi = headerBtns.includes('Comandi')
    const targetBtn = [...cp.querySelectorAll('header button')].find((b) => (b.textContent ?? '').trim() === 'Comandi' || (b.textContent ?? '').trim() === 'Attività')
    targetBtn?.click()
    return { headerBtns, hasComandi }
  `)
  await sleep(300)
  const c8rows = await s.eval(`
    const cp = document.querySelector('[data-testid="computer-panel"]')
    const rows = [...cp.querySelectorAll('[data-flat-row], .min-h-row, .min-h-row-text')]
    // fase comandi leggibili (C8): le righe Comandi sono tornate COMPATTE — 36 px (G2, fase
    // gerarchia-pannello; prima 32). 415ddc49c le misurava a 56 (la misura default di FlatRow,
    // con l'aria vuota): allentamento annullato. La riga con la seconda riga (il nome di chi ha
    // fatto il comando) è alta quanto il contenuto (48): si conta a parte
    const single = rows.filter((r) => (r.querySelector('.min-w-0.flex-1')?.children.length ?? 1) === 1)
    const twoLine = rows.length - single.length
    const heights = single.map((r) => Math.round(r.getBoundingClientRect().height * 10) / 10)
    const out = heights.filter((h) => h < 34 || h > 38)
    // torna a Riepilogo
    document.querySelector('[data-testid="bot-tab-activity"]')?.closest('button')?.click()
    return { count: heights.length, heights, twoLine, out }
  `)
  await sleep(200)
  const c8Ok = c8.hasComandi && c8rows.count >= 6 && c8rows.out.length === 0
  check('8. dentro Computer scheda «Comandi» e righe = 36 ±2 px (G2: prima 32; fase comandi leggibili C8: torna 36, dopo i 56 di C3)', c8Ok, JSON.stringify({ ...c8, ...c8rows }))

  // ---- Controllo 9: il primo gruppo del Riepilogo comincia vicino alla cima del pannello (niente di grosso sopra).
  // fase aspetto A3: il disegno è 52 (testata) + 26 (schede) + 12 + 58 (riquadro di stato: 12 + 18 + 16 + 12) + 20 (spazio sopra il titolo) = 168 — prima il limite era 140 ----
  const c9 = await s.eval(`
    const aside = document.querySelector('[data-testid="bot-panel"]')
    const asideTop = aside.getBoundingClientRect().top
    const firstGroup = aside.querySelector('[data-testid="cd-group"]')
    if (firstGroup) {
      const y = Math.round((firstGroup.getBoundingClientRect().top - asideTop) * 10) / 10
      return { ok: y <= 172, y, atteso: 168, target: 'cd-group' }
    }
    const scroll = aside.querySelector('[data-testid="bot-panel-scroll"]')
    const firstChild = scroll?.querySelector('div > div > :first-child') ?? scroll
    const y = firstChild ? Math.round((firstChild.getBoundingClientRect().top - asideTop) * 10) / 10 : null
    return { ok: y !== null && y <= 172, y, atteso: 168, target: 'legacy-content' }
  `)
  check('9. primo gruppo del Riepilogo entro 172 px dalla cima del pannello (il disegno: 168)', c9.ok, JSON.stringify(c9))

  // ---- Controllo 10: zoneDiTrascinamento nel pannello (chiaro e scuro): 0 violazioni ----
  const zChiaro = await zoneDiTrascinamento(s)
  await s.tema('scuro')
  await sleep(250)
  const zScuro = await zoneDiTrascinamento(s)
  await s.tema('chiaro')
  await sleep(200)
  const violPanel = (z) => (z.violazioni ?? []).filter((v) => v.centro && v.centro.x >= 1440 - 600)
  const vCh = violPanel(zChiaro)
  const vSc = violPanel(zScuro)
  check('10. zoneDiTrascinamento nel pannello (chiaro e scuro): 0 violazioni', vCh.length === 0 && vSc.length === 0, JSON.stringify({ chiaro: vCh.length, scuro: vSc.length }))

  // ---- Controllo 11: squadra aperta: testata Membri di una riga e righe compatte ----
  await s.eval(`
    const btn = [...document.querySelectorAll('aside nav button')].find((b) => (b.textContent ?? '').includes(${JSON.stringify(ctx.teamName)}))
    btn?.click()
    return !!btn
  `)
  await s.attendi(`!!document.querySelector('form textarea')`, { entro: 6_000, motivo: 'chat squadra' }).catch(() => false)
  await sleep(250)
  const teamAlready = await s.eval(`return !!document.querySelector('[data-testid="team-overview"]')`)
  if (!teamAlready) {
    await s.eval(`
      const btn = [...document.querySelectorAll('button')].find((b) =>
        (b.getAttribute('aria-label') ?? '').toLowerCase().includes('membri') ||
        (b.getAttribute('title') ?? '').toLowerCase().includes('membri') ||
        (b.getAttribute('aria-label') ?? '').includes('pannello')
      )
      btn?.click()
      return !!btn
    `)
    await s.attendi(`!!document.querySelector('[data-testid="team-overview"]')`, { entro: 6_000, motivo: 'pannello membri' }).catch(() => false)
  }
  await sleep(250)
  const c11 = await s.eval(`
    const panel = document.querySelector('[data-testid="members-panel"]') ?? document.querySelector('[data-testid="team-overview"]')?.closest('aside')
    if (!panel) return { ok: false, motivo: 'pannello membri assente' }
    const head = panel.querySelector('[data-col-head="pannello"]')
    const hr = head?.getBoundingClientRect()
    const colHeadPx = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--spacing-col-head')) || 52
    const nameEl = head?.querySelector('[data-testid="team-panel-name"]')
    const menuEl = head?.querySelector('[data-testid="team-panel-menu"]')
    const closeEl = head?.querySelector('[data-testid="bot-panel-close"]') ?? head?.querySelector('button[aria-label="Chiudi"]')
    const rows = [...panel.querySelectorAll('[data-testid="team-overview"] [data-flat-row="compact"]')]
    const heights = rows.map((r) => Math.round(r.getBoundingClientRect().height * 10) / 10)
    const legacyRows = rows.length === 0 ? [...panel.querySelectorAll('[data-testid="team-overview"] > div')] : []
    const legacyHeights = legacyRows.map((r) => Math.round(r.getBoundingClientRect().height * 10) / 10)
    // fase gerarchia-pannello G2–G3: testata 48 px (prima 52), righe compatte 36 px (prima 32)
    const okHead = !!hr && Math.abs(hr.height - 48) <= 1 && !!nameEl && !!menuEl && !!closeEl
    const okRows = rows.length > 0 && heights.every((h) => h >= 34 && h <= 38)
    return { ok: okHead && okRows, headH: hr ? Math.round(hr.height * 10) / 10 : null, hasName: !!nameEl, hasMenu: !!menuEl, hasClose: !!closeEl, heights, legacyHeights }
  `)
  check('11. squadra aperta: testata Membri 48 ±1 e righe compatte 36 ±2 px (G2–G3: prima 52 / 32)', c11.ok, JSON.stringify(c11))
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
