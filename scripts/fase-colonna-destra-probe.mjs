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

/** The true click of the pointer on an element: the menus of the column open so, not with a synthetic click. */
const clicVeroSelettore = async (selector) => {
  const pt = await s.eval(`
    const el = document.querySelector(${JSON.stringify(selector)})
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
  `)
  if (!pt) throw new Error(`Elemento non trovato: ${selector}`)
  await s.mouse({ type: 'mouseMoved', x: pt.x, y: pt.y, button: 'none', buttons: 0 })
  await s.mouse({ type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', buttons: 1, clickCount: 1 })
  await s.mouse({ type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', buttons: 0, clickCount: 1 })
}

/** The Computer of the bot is a tab added from «+»: if it is not there yet, it gets added. Then it is open. */
const apriComputer = async () => {
  if (await s.eval(`return !!document.querySelector('[data-testid="bot-tab-computer"]')`)) {
    await s.eval(`document.querySelector('[data-testid="bot-tab-computer"]')?.click(); return true`)
  } else {
    await clicVeroSelettore('[data-testid="bot-tab-add"]')
    await clicVeroSelettore('[data-testid="bot-tab-add-computer"]')
  }
  await s.attendi(`!!document.querySelector('[data-testid="computer-panel"]')`, { entro: 6_000, motivo: 'Computer aperto' })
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

  // ---- Controllo 1: the head of the column is one line (the token of the heads), with its tabs, «+» and ✕ on the same row (center y ±2);
  // the name of the bot is not written in it: it is the accessible name of the column. The mascot and the pill of the model
  // are no longer here: the model is chosen under the text (control 7), the settings from the gear in the head of the chat ----
  const c1 = await s.eval(`
    const aside = document.querySelector('[data-testid="bot-panel"]')
    const head = aside?.querySelector('[data-col-head="pannello"]')
    if (!head) return { ok: false, motivo: 'manca [data-col-head="pannello"]' }
    const hr = head.getBoundingClientRect()
    const colHeadPx = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--spacing-col-head')) || 46
    const ariaName = (aside.getAttribute('aria-label') ?? '').trim()
    const tabs = [...head.querySelectorAll('[role="tab"]')]
    const items = [['scheda-1', tabs[0]], ['piu', head.querySelector('[data-testid="bot-tab-add"]')], ['chiudi', head.querySelector('[data-testid="bot-panel-close"]')]]
    const missing = items.filter(([, el]) => !el).map(([k]) => k)
    const headH = Math.round(hr.height * 10) / 10
    if (missing.length > 0) return { ok: false, headH, colHeadPx, missing }
    const cy = (el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2 }
    const cys = items.map(([k, el]) => ({ k, cy: Math.round(cy(el) * 10) / 10 }))
    const spreadY = Math.round((Math.max(...cys.map((x) => x.cy)) - Math.min(...cys.map((x) => x.cy))) * 10) / 10
    // no name in sight: no text of the head says the bot's name
    const botName = ${JSON.stringify(ctx.mainName)}
    const nameWritten = [...head.querySelectorAll('*')].some((el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue.trim()).join('') === botName)
    const ok = Math.abs(headH - colHeadPx) <= 1 && spreadY <= 2 && !nameWritten && ariaName === botName
    return { ok, headH, expectedHeadH: colHeadPx, spreadY, cys, nameWritten, ariaName }
  `)
  check('1. testata della colonna su una riga (la misura delle testate ±1): schede, «+» e ✕ allineati ±2, nessun nome scritto', c1.ok, JSON.stringify(c1))

  // ---- Controllo 2: ONE tablist outside Computer, and it starts with «Lavori» alone: Artefatti, Computer and Routine come from «+».
  // With Computer added, no name of its sub-tabs says like a tab of the column ----
  const c2 = await s.eval(`
    const aside = document.querySelector('[data-testid="bot-panel"]')
    const tablists = [...aside.querySelectorAll('[role="tablist"]')].filter((tl) => !tl.closest('[data-testid="computer-panel"]'))
    const tabLabels = tablists.length === 1 ? [...tablists[0].querySelectorAll('[role="tab"]')].map((t) => (t.textContent ?? '').trim()) : []
    return { tablistsCount: tablists.length, tabLabels }
  `)
  await clicVeroSelettore('[data-testid="bot-tab-add"]')
  const c2menu = await s.attendi(`(() => { const voci = [...document.querySelectorAll('[data-slot="dropdown-menu-content"] [data-testid^="bot-tab-add-"]')].filter((el) => el.getClientRects().length > 0); return voci.length > 0 ? voci.map((v) => v.getAttribute('data-testid')) : false })()`, { entro: 4_000, motivo: 'il menu «+» della colonna' }).catch(() => false)
  const c2addOk = Array.isArray(c2menu) && ['bot-tab-add-library', 'bot-tab-add-computer', 'bot-tab-add-routines'].every((id) => c2menu.includes(id))
  await clicVeroSelettore('[data-testid="bot-tab-add-computer"]')
  await s.attendi(`!!document.querySelector('[data-testid="bot-tab-computer"][role="tab"]') && !!document.querySelector('[data-testid="computer-panel"]')`, { entro: 6_000, motivo: 'la scheda Computer, aggiunta da «+», sia aperta' })
  await sleep(250)
  const c2inner = await s.eval(`
    const aside = document.querySelector('[data-testid="bot-panel"]')
    const topTabs = [...aside.querySelectorAll('[role="tablist"] [role="tab"]')].filter((t) => !t.closest('[data-testid="computer-panel"]')).map((t) => (t.textContent ?? '').trim())
    const innerTabs = [...aside.querySelectorAll('[data-testid="computer-panel"] header button')].map((b) => (b.textContent ?? '').trim()).filter(Boolean)
    const all = [...topTabs, ...innerTabs]
    const dups = all.filter((x, i) => all.indexOf(x) !== i)
    document.querySelector('[data-testid="bot-tab-activity"]')?.click()
    return { topTabs, innerTabs, dups }
  `)
  await sleep(200)
  const c2Ok = c2.tablistsCount === 1 && c2.tabLabels.join('|') === 'Lavori' && c2addOk && c2inner.topTabs.join('|') === 'Lavori|Computer' && c2inner.dups.length === 0
  check('2. un solo tablist fuori da Computer: «Lavori», e «Computer» arriva da «+» (con Artefatti e Routine); 0 nomi duplicati', c2Ok, JSON.stringify({ ...c2, menu: c2menu, topTabs: c2inner.topTabs, innerTabs: c2inner.innerTabs, dups: c2inner.dups }))

  // ---- Controllo 3: what the bot is doing now is said by its jobs. The helper at work is under «In corso · 1» with «adesso», the finished ones
  // (two tasks and the helper that ended) under «Finiti · 3», folded until asked. The status box of the old summary is gone ----
  const c3 = await s.eval(`
    const body = document.querySelector('[data-testid="bot-panel"] [data-testid="bot-jobs"]')
    if (!body) return { ok: false, motivo: 'manca [data-testid="bot-jobs"]' }
    const vecchi = !!document.querySelector('[data-testid="bot-status-box"], [data-testid="cd-group"], [data-testid="riepilogo-root"]')
    const gruppi = [...body.querySelectorAll('[data-testid^="bot-group-"]')].map((g) => ({ id: g.getAttribute('data-testid'), titolo: (g.querySelector('button[aria-expanded]')?.textContent ?? '').trim(), aperto: g.querySelector('button[aria-expanded]')?.getAttribute('aria-expanded') }))
    const working = body.querySelector('[data-testid="bot-group-working"]')
    const alLavoro = [...(working?.querySelectorAll('[data-testid="bot-job"]') ?? [])].map((r) => ({ stato: r.getAttribute('data-state'), testo: (r.textContent ?? '').trim() }))
    return { vecchi, gruppi, alLavoro }
  `)
  // «Finiti» starts folded: one asks for it
  await s.eval(`const b = document.querySelector('[data-testid="bot-group-done"] button[aria-expanded]'); if (b?.getAttribute('aria-expanded') === 'false') b.click(); return true`)
  await sleep(150)
  const c3done = await s.eval(`
    const g = document.querySelector('[data-testid="bot-group-done"]')
    return { titolo: (g?.querySelector('button[aria-expanded]')?.textContent ?? '').trim(), righe: [...(g?.querySelectorAll('[data-testid="bot-job"]') ?? [])].map((r) => ({ stato: r.getAttribute('data-state'), testo: (r.textContent ?? '').trim() })) }
  `)
  const c3Ok = !c3.vecchi && c3.gruppi.map((g) => g.id).join('|') === 'bot-group-working|bot-group-done' && c3.gruppi.find((g) => g.id === 'bot-group-done')?.aperto === 'false' &&
    c3.alLavoro.length === 1 && c3.alLavoro[0].stato === 'running' && c3.alLavoro[0].testo.includes('Controllo orari musei') && c3.alLavoro[0].testo.includes('adesso') &&
    c3done.titolo === 'Finiti · 3' && c3done.righe.length === 3 && c3done.righe.every((r) => r.stato === 'done') && c3done.righe.some((r) => r.testo.includes('Confronto tariffe treni'))
  check('3. i lavori dicono cosa fa il bot: «In corso · 1» (l’aiutante al lavoro, «adesso»), «Finiti · 3» piegati; niente riquadro di stato', c3Ok, JSON.stringify({ ...c3, finiti: c3done }))

  // ---- Controllo 4: the commands are no longer listed in the column: they are all in Computer › Comandi, that opens from its tab ----
  const c4colonna = await s.eval(`const t = document.querySelector('[data-testid="bot-jobs"]')?.textContent ?? ''; return { comandi: ['git status', 'npm run build', 'estrai_prezzi'].some((c) => t.includes(c)) }`)
  await apriComputer()
  await s.eval(`const b = [...document.querySelectorAll('[data-testid="computer-panel"] header button')].find((x) => (x.textContent ?? '').trim() === 'Comandi'); b?.click(); return !!b`)
  const c4righe = await s.attendi(`(() => { const r = [...document.querySelectorAll('[data-testid="computer-panel"] [role="tabpanel"]:not([hidden]) [data-testid="activity-row"]')]; return r.length >= 6 ? r.map((x) => (x.textContent ?? '').trim()) : false })()`, { entro: 6_000, motivo: 'le sei righe Comandi' }).catch(() => false)
  await s.eval(`document.querySelector('[data-testid="bot-tab-activity"]')?.click(); return true`)
  await sleep(200)
  const c4 = { ok: !c4colonna.comandi && Array.isArray(c4righe) && c4righe.length === 6 && ['git status --short', 'python3 scripts/estrai_prezzi.py', 'npm run build -- --watch'].every((c) => c4righe.some((t) => t.includes(c))) }
  check('4. i comandi non stanno più nella colonna: in Computer › Comandi ci sono tutti e 6', c4.ok, JSON.stringify({ colonna: c4colonna, righe: Array.isArray(c4righe) ? c4righe.length : c4righe }))

  // ---- Controllo 5: every job row is as tall as its two lines and their padding (2 × item-pad + 2 × the line of the body, from the tokens), all the same ----
  const c5 = await s.eval(`
    const root = getComputedStyle(document.documentElement)
    const px = (name) => Number.parseFloat(root.getPropertyValue(name)) || 0
    const atteso = 2 * px('--spacing-item-pad') + 2 * px('--text-body--line-height')
    const righe = [...document.querySelectorAll('[data-testid="bot-jobs"] [data-testid="bot-job"]')]
    const heights = righe.map((r) => Math.round(r.getBoundingClientRect().height * 10) / 10)
    if (heights.length === 0) return { ok: false, motivo: 'nessuna riga di lavoro' }
    const out = heights.filter((h) => Math.abs(h - atteso) > 1)
    return { ok: out.length === 0 && Math.max(...heights) - Math.min(...heights) <= 1, count: heights.length, atteso, min: Math.min(...heights), max: Math.max(...heights), out }
  `)
  check('5. ogni riga di lavoro è alta come le sue due righe e il loro padding (dai token, ±1), tutte uguali', c5.ok, JSON.stringify(c5))

  // ---- Controllo 6: a group folds and unfolds — closed, its rows are gone; open, the three finished ones are there.
  // The choice does not survive a reload any more: the column keeps it while it stays open (nothing in the store remembers it) ----
  await s.eval(`const b = document.querySelector('[data-testid="bot-group-done"] button[aria-expanded]'); if (b?.getAttribute('aria-expanded') === 'true') b.click(); return true`)
  await sleep(150)
  const c6chiuso = await s.eval(`const g = document.querySelector('[data-testid="bot-group-done"]'); return { expanded: g?.querySelector('button[aria-expanded]')?.getAttribute('aria-expanded'), righe: g?.querySelectorAll('[data-testid="bot-job"]').length }`)
  await s.eval(`document.querySelector('[data-testid="bot-group-done"] button[aria-expanded]')?.click(); return true`)
  await sleep(150)
  const c6aperto = await s.eval(`const g = document.querySelector('[data-testid="bot-group-done"]'); return { expanded: g?.querySelector('button[aria-expanded]')?.getAttribute('aria-expanded'), righe: g?.querySelectorAll('[data-testid="bot-job"]').length }`)
  const c6 = { ok: c6chiuso.expanded === 'false' && c6chiuso.righe === 0 && c6aperto.expanded === 'true' && c6aperto.righe === 3, chiuso: c6chiuso, aperto: c6aperto }
  check('6. un gruppo si chiude (nessuna riga) e si riapre (le 3 finite)', c6.ok, JSON.stringify(c6))

  // ---- Controllo 7: the pill of the model under the text opens the popover of the SAME ModelSelect; the gear in the head of the chat opens
  // the page of the bot in Settings (before: the pill and the mascot in the head of the panel, and the sheet of the bot) ----
  const c7 = await s.eval(`
    const pill = document.querySelector('[data-testid="prompt-model"]')
    if (!pill) return { ok: false, motivo: 'manca [data-testid="prompt-model"]' }
    const r = pill.getBoundingClientRect()
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
  `)
  let c7Ok = false
  let c7Detail = JSON.stringify(c7)
  if (c7.x !== undefined) {
    await s.mouse({ type: 'mouseMoved', x: c7.x, y: c7.y, button: 'none', buttons: 0 })
    await s.mouse({ type: 'mousePressed', x: c7.x, y: c7.y, button: 'left', buttons: 1, clickCount: 1 })
    await s.mouse({ type: 'mouseReleased', x: c7.x, y: c7.y, button: 'left', buttons: 0, clickCount: 1 })
    const modelOpened = await s.attendi(`!!document.querySelector('[data-slot="model-select-popover"] input[role="combobox"]')`, { entro: 4_000, motivo: 'menu modello' }).catch(() => false)
    await s.tasto({ type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await s.tasto({ type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await sleep(200)
    const voce = `Impostazioni del bot · ${ctx.mainName}`
    const pageOpened = await s.eval(`document.querySelector('[data-col-head="chat"] button[aria-label="Impostazioni del bot"]')?.click(); return !!document.querySelector('[data-col-head="chat"] button[aria-label="Impostazioni del bot"]')`)
      && await s.attendi(`!!document.querySelector('[role="dialog"] nav [aria-current="page"][aria-label="${voce}"]') && document.getElementById('sandbot-settings-title')?.textContent === ${JSON.stringify(ctx.mainName)}`, { entro: 5_000, motivo: 'la pagina del bot in Impostazioni' }).catch(() => false)
    await s.eval(`document.querySelector('[role="dialog"] button[aria-label="Chiudi"]')?.click() ?? document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); return true`)
    await s.attendi(`!document.querySelector('[role="dialog"] nav')`, { entro: 4_000, motivo: 'le Impostazioni si chiudano' }).catch(() => false)
    await sleep(200)
    c7Ok = Boolean(modelOpened && pageOpened)
    c7Detail = JSON.stringify({ modelOpened: Boolean(modelOpened), pageOpened: Boolean(pageOpened) })
  }
  check('7. la pillola del modello sotto il testo apre il selettore; la rotella in testa alla chat apre la pagina del bot in Impostazioni', c7Ok, c7Detail)

  // ---- Controllo 8: inside Computer the sub-tab is called «Comandi» and its rows are 68 px ----
  await apriComputer()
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
    const rows = [...cp.querySelectorAll('[role="tabpanel"]:not([hidden]) [data-testid="activity-row"]')]
    const twoLine = rows.filter((r) => r.querySelector('.min-w-0.flex-1')?.children.length === 2).length
    const heights = rows.map((r) => Math.round(r.getBoundingClientRect().height * 10) / 10)
    const out = heights.filter((h) => Math.abs(h - 68) > 0.5)
    document.querySelector('[data-testid="bot-tab-activity"]')?.click()
    return { count: heights.length, heights, twoLine, out }
  `)
  await sleep(200)
  const c8Ok = c8.hasComandi && c8rows.count >= 6 && c8rows.twoLine === c8rows.count && c8rows.out.length === 0
  check('8. dentro Computer la sotto-scheda «Comandi» e le righe di 68 px', c8Ok, JSON.stringify({ ...c8, ...c8rows }))

  // ---- Controllo 9: nothing stands between the head of the column and its jobs: the first block begins right under the head, at the padding of the body ----
  const c9 = await s.eval(`
    const aside = document.querySelector('[data-testid="bot-panel"]')
    const head = aside?.querySelector('[data-col-head="pannello"]')
    const body = aside?.querySelector('[data-testid="bot-jobs"]')
    const primo = body?.firstElementChild
    if (!head || !body || !primo) return { ok: false, motivo: 'manca la colonna dei lavori' }
    const y = Math.round((primo.getBoundingClientRect().top - head.getBoundingClientRect().bottom) * 10) / 10
    const padding = Number.parseFloat(getComputedStyle(body).paddingTop) || 0
    return { ok: Math.abs(y - padding) <= 1, y, atteso: padding, primo: primo.getAttribute('data-testid') ?? primo.tagName }
  `)
  check('9. niente sopra i lavori: il primo blocco sta subito sotto la testata, al padding del corpo (±1)', c9.ok, JSON.stringify(c9))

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

  // ---- Controllo 11: squadra aperta: la colonna con gli agenti ----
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
        (b.getAttribute('aria-label') ?? '') === 'Mostra il pannello della squadra'
      )
      btn?.click()
      return !!btn
    `)
    await s.attendi(`!!document.querySelector('[data-testid="team-overview"]')`, { entro: 6_000, motivo: 'colonna della squadra' }).catch(() => false)
  }
  await sleep(250)
  const c11 = await s.eval(`
    const panel = document.querySelector('[data-testid="members-panel"]') ?? document.querySelector('[data-testid="team-overview"]')?.closest('aside')
    if (!panel) return { ok: false, motivo: 'colonna della squadra assente' }
    const hr = panel.querySelector('[data-col-head="pannello"]')?.getBoundingClientRect()
    const width = Math.round(panel.getBoundingClientRect().width)
    const heights = [...panel.querySelectorAll('[data-testid="team-member"] > button')].map((r) => Math.round(r.getBoundingClientRect().height * 10) / 10)
    const wanted = Math.round(Math.min(640, Math.max(380, innerWidth * 0.36)))
    return { ok: !!hr && Math.abs(hr.height - 46) <= 1 && Math.abs(width - wanted) <= 1 && heights.length > 0 && heights.every((h) => h === heights[0]) && !!panel.querySelector('[data-testid="bot-panel-close"]'), headH: hr?.height, width, wanted, heights }
  `)
  check('11. squadra aperta: testata da 46, colonna al 36% della finestra e righe alte uguali', c11.ok, JSON.stringify(c11))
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
