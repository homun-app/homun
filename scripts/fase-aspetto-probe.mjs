#!/usr/bin/env node
// Sonda della fase aspetto (A1–A4): i 16 controlli automatici della spec.
// Dati temporanei, modello finto su 127.0.0.1, CLI container finta (pronta),
// 1440×900, chiaro E scuro.
//
//   node scripts/fase-aspetto-probe.mjs
import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { avviaSonda, zoneDiTrascinamento, ROOT, messaggioTentativiLocali, messaggioLlamaServer } from './lib/sonda.mjs'
import { preparaDeterministica, withDb } from './lib/scene.mjs'
import { findProbeDaemons } from './lib/probe-daemons.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { ollamaFinto } from './lib/servizio-locale-finto.mjs'

const PREFIX = 'sandbot-aspetto'
const T0 = Date.now()
const log = (...a) => console.log('[fase-aspetto]', `+${((Date.now() - T0) / 1000).toFixed(1)}s`, ...a)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const MIN = 60_000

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

// CLI container finta dentro s.tmp (ripulita da s.fine()): nessun container vero
const fakeCliSrc = join(ROOT, 'scripts', 'fake-container.mjs')
const fakeCli = join(s.tmp, 'container')
const fakeCliLog = join(s.tmp, 'container.log')
writeFileSync(fakeCli, `#!/bin/sh\nexec "${process.execPath}" "${fakeCliSrc}" "$@"\n`)
chmodSync(fakeCli, 0o755)
s.env.SANDBOT_TEST_CONTAINER_CLI = fakeCli
s.env.SANDBOT_TEST_CONTAINER_MODE = 'ready'
s.env.SANDBOT_TEST_CONTAINER_LOG = fakeCliLog
s.env.SANDBOT_TEST_CONTAINER_APP_ROOT = `${fakeCliLog}-app-root`

const seminaDati = async (ctx) => {
  const now = Date.now()
  withDb(s, (db) => {
    db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)').run(
      'models.main',
      JSON.stringify({ providerId: 'finto', model: 'glm-5.3-flash', thinking: null })
    )
    db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)').run(
      'sandbox.mode',
      JSON.stringify('box')
    )
    db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)').run(
      'box.setup',
      JSON.stringify({
        phase: 'ready',
        bytes: null,
        total: null,
        buildPhase: null,
        error: null,
        startedAt: now - 30 * MIN,
        neededBytes: null,
        skipped: [],
        phaseStartedAt: null
      })
    )
    // principale fermo, modello glm-5.3-flash (via main), senza comandi/routine/lavori
    db.prepare('UPDATE agents SET provider_id = NULL, model = NULL, status = ?, unread = 0, created_at = ? WHERE id = ?')
      .run('idle', now - 3 * 86_400_000, ctx.mainBot.id)
    db.prepare('DELETE FROM shell_jobs WHERE agent_id = ?').run(ctx.mainBot.id)
    db.prepare('DELETE FROM routines WHERE agent_id = ?').run(ctx.mainBot.id)
    db.prepare('DELETE FROM tasks WHERE agent_id = ?').run(ctx.mainBot.id)
    db.prepare('DELETE FROM subagents WHERE parent_id = ?').run(ctx.mainBot.id)

    const ins = db.prepare(`
      INSERT OR REPLACE INTO agents (id, name, description, provider_id, model, status, unread, created_at, section, avatar)
      VALUES (?, ?, ?, 'finto', 'glm-5.3-flash', ?, ?, ?, ?, ?)
    `)
    // 3 bot fissati: lavora, aspetta te, finito con risposta da leggere
    ins.run('agent_asp_lavora', 'Analisi', 'bot che lavora', 'thinking', 0, now - 5 * MIN, '', JSON.stringify({ family: 'h-creature', color: 'c4' }))
    ins.run('agent_asp_aspetta', 'Fatture', 'bot che aspetta te', 'paused-for-approval', 0, now - 12 * MIN, '', JSON.stringify({ family: 'h-creature', color: 'c1' }))
    ins.run('agent_asp_finito', 'Rassegna', 'bot finito con risposta da leggere', 'idle', 1, now - 25 * MIN, '', JSON.stringify({ family: 'h-creature', color: 'c3' }))
    // sezione con nome aperta con 2 bot fermi
    ins.run('agent_asp_sec1', 'Concorrenti', 'bot in sezione Ricerche', 'idle', 0, now - 40 * MIN, 'Ricerche', JSON.stringify({ family: 'h-creature', color: 'c2' }))
    ins.run('agent_asp_sec2', 'Mercato', 'bot in sezione Ricerche', 'idle', 0, now - 55 * MIN, 'Ricerche', JSON.stringify({ family: 'h-creature', color: 'c6' }))

    db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)').run(
      'sidebar.pins',
      JSON.stringify([`a:${ctx.mainBot.id}`, 'a:agent_asp_lavora', 'a:agent_asp_aspetta', 'a:agent_asp_finito'])
    )
    db.prepare('INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)').run(
      'sidebar.sectionOrder',
      JSON.stringify(['s:Ricerche', 'teams', 'bots'])
    )
  })
}

/**
 * Il daemon legge box.setup UNA volta sola, al suo avvio (createBoxSetup):
 * perché il computer risulti «pronto» (fase ready) deve ripartire DOPO la
 * semina. Si chiude solo il daemon di QUESTA corsa (prefisso della sua
 * cartella dati, letto dall'ambiente): il client dell'app lo riavvia da
 * solo alla riconnessione. Poi gli stati dei bot si riaffermano nel DB.
 */
const riavviaDaemon = async () => {
  const trovati = findProbeDaemons(`${PREFIX}-`)
  for (const d of trovati) { try { process.kill(d.pid, 'SIGTERM') } catch { /* già via */ } }
  await s.attendi(
    `await window.sandbot.listAgents().then((a) => Array.isArray(a) && a.length > 0).catch(() => false)`,
    { entro: 45_000, motivo: 'il daemon è ripartito e l\'app è riconnessa' }
  )
  const fase = await s.rpc(`boxSetupState()`).then((r) => r?.phase ?? null).catch(() => null)
  if (fase !== 'ready') throw new Error(`box.setup dopo il riavvio del daemon: ${fase} (atteso «ready»)`)
  log(`daemon riavviato (${trovati.length} chiusi): box.setup = ${fase}`)
}

/** Gli stati dei bot (lavora, aspetta te, finito): riaffermati DOPO il riavvio del daemon, che li può riportare a idle. */
const statiDeiBot = (ctx) => withDb(s, (db) => {
  db.prepare('UPDATE agents SET status = ? WHERE id = ?').run('idle', ctx.mainBot.id)
  db.prepare('UPDATE agents SET status = ? WHERE id = ?').run('thinking', 'agent_asp_lavora')
  db.prepare('UPDATE agents SET status = ? WHERE id = ?').run('paused-for-approval', 'agent_asp_aspetta')
  db.prepare('UPDATE agents SET status = ?, unread = ? WHERE id = ?').run('idle', 1, 'agent_asp_finito')
})

/** Le sezioni della scena: «Ricerche» APERTA (con le sue 2 righe), «Team» e «Bot» CHIUSE una sotto l'altra. */
const statoSezioni = () => s.eval(`
  localStorage.setItem('sandbot:sidebar.sectionOpen.group.section.Ricerche', '1')
  localStorage.setItem('sandbot:sidebar.sectionOpen.group.teams', '0')
  localStorage.setItem('sandbot:sidebar.sectionOpen.group.bots', '0')
  return true
`)

const ricarica = async () => {
  await s.eval(`location.reload(); return true`)
  await s.attendi(`!!document.querySelector('aside nav')`, { entro: 12_000, motivo: 'app ricaricata' })
  await sleep(400)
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
  await sleep(300)
}

// Helper inline JS per convertire qualsiasi colore CSS (incluso oklch) in [r,g,b,a] sRGB e calcolare contrasto WCAG
const COLOR_HELPERS = `
  const toRgba = (css) => {
    if (!css) return null
    const c = document.createElement('canvas')
    c.width = 1; c.height = 1
    const ctx = c.getContext('2d', { colorSpace: 'srgb' })
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = css
    ctx.fillRect(0, 0, 1, 1)
    const d = ctx.getImageData(0, 0, 1, 1).data
    return [d[0], d[1], d[2], d[3]]
  }
  const resolveVarRgba = (varName) => {
    const probe = document.createElement('span')
    probe.style.color = 'var(' + varName + ')'
    probe.style.display = 'none'
    document.body.appendChild(probe)
    const cs = getComputedStyle(probe).color
    probe.remove()
    return { css: cs, rgba: toRgba(cs) }
  }
  const sameRgb = (a, b, tol = 2) => !!a && !!b && a[3] > 0 && b[3] > 0 &&
    Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol && Math.abs(a[2] - b[2]) <= tol
  const relLum = ([r, g, b]) => {
    const ch = (v) => {
      const s = v / 255
      return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
    }
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)
  }
  const contrastRatio = (c1, c2) => {
    const l1 = relLum(c1)
    const l2 = relLum(c2)
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
  }
  const textBoxOf = (el) => {
    if (!el) return null
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let node
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity
    while ((node = w.nextNode())) {
      if (!node.nodeValue || !node.nodeValue.trim()) continue
      const r = document.createRange()
      r.selectNodeContents(node)
      const rect = r.getBoundingClientRect()
      if (rect.width === 0 && rect.height === 0) continue
      left = Math.min(left, rect.left)
      right = Math.max(right, rect.right)
      top = Math.min(top, rect.top)
      bottom = Math.max(bottom, rect.bottom)
    }
    return Number.isFinite(left) ? { left, right, top, bottom, width: right - left, height: bottom - top } : null
  }
  const round1 = (n) => Math.round(n * 10) / 10
`

let porta = null
try {
  const avvio = await s.avvia()
  porta = avvio.porta
  const { ctx } = await preparaDeterministica(s, { providerPort })
  await seminaDati(ctx)
  await riavviaDaemon()
  await statiDeiBot(ctx)
  await statoSezioni()
  await ricarica()

  await s.viewport(1440, 900, { scala: 1 })
  await s.eval(`window.dispatchEvent(new Event('resize')); return true`)
  await s.tema('chiaro')
  await s.eval(`document.querySelector('[data-agent="${ctx.mainBot.id}"] button')?.click(); return true`)
  await sleep(250)
  await apriPannelloBot()
  await s.attendi(`!!document.querySelector('[data-testid="bot-status-box"]')`, { entro: 6_000, motivo: 'riquadro di stato visibile' })
  await s.eval(`await document.fonts.ready; return true`)
  await s.puntatoreNeutro()
  await sleep(300)

  // ---- Controllo 1: nessun bot-dot-color, side-robot o pallino colorato davanti alle righe delle chat ----
  const c1 = await s.eval(`
    const nav = document.querySelector('aside nav')
    const dots = nav.querySelectorAll('[data-testid="bot-dot-color"]').length
    const robots = nav.querySelectorAll('.side-robot').length
    const chatRows = [...nav.querySelectorAll('div[data-agent], div[data-group]')]
    const mascotsInChatRows = chatRows.filter((r) => r.querySelector('.bot-svg')).length
    const botDotStyles = chatRows.filter((r) => r.querySelector('[style*="--bot-dot-"]')).length
    const ok = dots === 0 && robots === 0 && mascotsInChatRows === 0 && botDotStyles === 0
    return { ok, dots, robots, mascotsInChatRows, botDotStyles }
  `)
  check('1. barra senza bot-dot-color, side-robot o pallini colorati nelle righe chat', c1.ok, JSON.stringify(c1))

  // ---- Controllo 2: ordine nav fissa sopra la prima chat, 24±1 px di spazio, nessun separator e nessun bordo superiore visibile ----
  const c2 = await s.eval(`
    ${COLOR_HELPERS}
    const aside = document.querySelector('aside')
    const nav = aside.querySelector('nav')
    const findNavBtn = (label) => [...nav.querySelectorAll('button')].find((b) => {
      const txt = (b.textContent ?? '').replace(/\\d+$/, '').trim()
      return txt === label
    })
    const names = ['Nuovo', 'Da approvare', 'Plugin', 'Attività', 'Libreria']
    const navRects = names.map((n) => {
      const el = findNavBtn(n)
      const r = el?.getBoundingClientRect()
      return { name: n, found: !!el, top: r ? round1(r.top) : null, bottom: r ? round1(r.bottom) : null }
    })
    const firstChat = nav.querySelector('div[data-agent], div[data-group]')
    const firstChatTop = firstChat ? round1(firstChat.getBoundingClientRect().top) : null
    const allFound = navRects.every((x) => x.found) && firstChatTop !== null
    const ordered = allFound && navRects.every((x, i) => i === 0 || x.top >= navRects[i - 1].bottom - 0.5)
    const allAbove = allFound && navRects.every((x) => x.bottom <= firstChatTop + 0.5)
    const libreriaBottom = navRects[navRects.length - 1]?.bottom ?? null
    const gap = (libreriaBottom !== null && firstChatTop !== null) ? round1(firstChatTop - libreriaBottom) : null
    const gapOk = gap !== null && Math.abs(gap - 24) <= 1
    const separators = aside.querySelectorAll('[role="separator"]').length
    // una LINEA sopra (un divisore): bordo superiore visibile e nessun bordo a sinistra — il bordo intero di un campo o di un cerchio non è una linea
    const visibleTopBorders = [...aside.querySelectorAll('*')].filter((el) => {
      const cs = getComputedStyle(el)
      const w = parseFloat(cs.borderTopWidth)
      if (!w || w <= 0 || cs.borderTopStyle === 'none') return false
      if (parseFloat(cs.borderLeftWidth) > 0) return false
      const rgba = toRgba(cs.borderTopColor)
      return rgba && rgba[3] > 0
    }).map((el) => el.tagName + (el.getAttribute('data-testid') ? '[' + el.getAttribute('data-testid') + ']' : '') + '.' + (el.className?.toString?.().slice(0, 40) ?? ''))
    const ok = allFound && ordered && allAbove && gapOk && separators === 0 && visibleTopBorders.length === 0
    return { ok, ordered, allAbove, gap, separators, visibleTopBorders, navRects, firstChatTop }
  `)
  check('2. nav fissa sopra le chat, gap 24±1 px, 0 separator e 0 bordi superiori visibili', c2.ok, JSON.stringify(c2))

  // ---- Controllo 3: bordo DESTRO del tempo uguale (±0.5 px) in tutte le righe con tempo, incluse lavora e aspetta; lavora HA il tempo ----
  const c3 = await s.eval(`
    ${COLOR_HELPERS}
    const nav = document.querySelector('aside nav')
    const workingTime = nav.querySelector('[data-agent="agent_asp_lavora"] [data-testid="row-time"]')
    const waitingTime = nav.querySelector('[data-agent="agent_asp_aspetta"] [data-testid="row-time"]')
    const finishedTime = nav.querySelector('[data-agent="agent_asp_finito"] [data-testid="row-time"]')
    const idleTime = nav.querySelector('[data-agent="agent_asp_sec1"] [data-testid="row-time"]')
    const mainRow = nav.querySelector('[data-agent="${ctx.mainBot.id}"]')
    const mainTime = mainRow?.querySelector('[data-testid="row-time"]') ??
      [...(mainRow?.querySelectorAll('span') ?? [])].find((sp) => (sp.textContent ?? '').trim() === 'la tua chat') ?? null
    const times = [...nav.querySelectorAll('[data-testid="row-time"]')]
    if (mainTime && !times.includes(mainTime)) times.push(mainTime)
    const items = times.map((el) => {
      const r = el.getBoundingClientRect()
      const agent = el.closest('[data-agent]')?.getAttribute('data-agent') ?? '?'
      return { agent, text: (el.textContent ?? '').trim(), right: round1(r.right), rawRight: r.right }
    })
    const rights = items.map((x) => x.rawRight)
    const spread = rights.length > 0 ? Math.round((Math.max(...rights) - Math.min(...rights)) * 100) / 100 : null
    const hasWorking = !!workingTime && (workingTime.textContent ?? '').trim().length > 0
    const hasWaiting = !!waitingTime && (waitingTime.textContent ?? '').trim().length > 0
    const hasFinished = !!finishedTime && (finishedTime.textContent ?? '').trim().length > 0
    const hasIdle = !!idleTime && (idleTime.textContent ?? '').trim().length > 0
    const ok = hasWorking && hasWaiting && hasFinished && hasIdle && items.length >= 6 && spread !== null && spread <= 0.5
    return { ok, hasWorking, hasWaiting, hasFinished, hasIdle, count: items.length, spread, items: items.map(({ agent, text, right }) => ({ agent, text, right })) }
  `)
  check('3. bordo destro del tempo uguale (±0.5 px) ovunque, lavora e aspetta hanno il tempo', c3.ok, JSON.stringify(c3))

  // ---- Controllo 4 (chiaro e scuro): segni stato nella casella di sinistra, centro x = centro icone nav (±1), aspetta=6px --primary, finito=6px --muted-foreground, ferma vuota ----
  const misuraC4 = () => s.eval(`
    ${COLOR_HELPERS}
    const nav = document.querySelector('aside nav')
    const primary = resolveVarRgba('--primary')
    const muted = resolveVarRgba('--muted-foreground')
    const navBtn = [...nav.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === 'Libreria')
    const navSvg = navBtn?.querySelector('svg')
    const navCx = navSvg ? navSvg.getBoundingClientRect().left + navSvg.getBoundingClientRect().width / 2 : null

    const inspectSign = (agentId) => {
      const row = nav.querySelector('[data-agent="' + agentId + '"]')
      // il segno della casella di sinistra (variant="slot" di StateSign); a riposo il bottone Radix porta data-state="closed", che non è uno stato della riga
      const sign = row?.querySelector('[data-testid="row-state"]') ?? null
      if (!sign) return { found: false }
      const sr = sign.getBoundingClientRect()
      const cx = sr.left + sr.width / 2
      const dot = sign.querySelector('.state-slot-dot')
      const arc = sign.querySelector('.state-slot-arc')
      const ring = sign.querySelector('svg')
      const dr = dot ? dot.getBoundingClientRect() : null
      // la misura di LAYOUT del cerchio (il riquadro trasformato di un cerchio che gira è più largo di 12)
      const ringW = ring ? round1(parseFloat(getComputedStyle(ring).width)) : null
      const ringH = ring ? round1(parseFloat(getComputedStyle(ring).height)) : null
      const bgCss = dot ? getComputedStyle(dot).backgroundColor : arc ? getComputedStyle(arc).stroke : null
      const bgRgba = bgCss ? toRgba(bgCss) : null
      return {
        found: true,
        state: sign.getAttribute('data-state'),
        aria: sign.getAttribute('aria-label'),
        cx: round1(cx),
        dx: navCx !== null ? round1(cx - navCx) : null,
        dotW: dr ? round1(dr.width) : null,
        dotH: dr ? round1(dr.height) : null,
        ringW,
        ringH,
        bgCss,
        bgRgba,
        isPrimary: sameRgb(bgRgba, primary.rgba),
        isMuted: sameRgb(bgRgba, muted.rgba)
      }
    }

    const lavora = inspectSign('agent_asp_lavora')
    const aspetta = inspectSign('agent_asp_aspetta')
    const finito = inspectSign('agent_asp_finito')

    // riga ferma: la casella di sinistra deve essere vuota
    const idleRow = nav.querySelector('[data-agent="agent_asp_sec1"]')
    const idleBtn = idleRow?.querySelector('button')
    const idleSlot = idleBtn?.firstElementChild ?? null
    const idleSlotChildren = idleSlot ? idleSlot.children.length : -1
    const idleSlotText = idleSlot ? (idleSlot.textContent ?? '').trim() : ''
    const idleEmpty = !!idleSlot && idleSlotChildren === 0 && idleSlotText === '' && !idleRow.querySelector('[data-testid="row-state"], .side-sign, [data-testid="bot-dot-color"]')

    const lavoraOk = lavora.found && lavora.state === 'lavora' && lavora.dx !== null && Math.abs(lavora.dx) <= 1 && lavora.isPrimary && Math.abs(lavora.ringW - 12) <= 0.5 && Math.abs(lavora.ringH - 12) <= 0.5
    const aspettaOk = aspetta.found && aspetta.state === 'aspetta-te' && aspetta.dx !== null && Math.abs(aspetta.dx) <= 1 && Math.abs(aspetta.dotW - 6) <= 0.5 && Math.abs(aspetta.dotH - 6) <= 0.5 && aspetta.isPrimary
    const finitoOk = finito.found && finito.state === 'finito' && finito.dx !== null && Math.abs(finito.dx) <= 1 && Math.abs(finito.dotW - 6) <= 0.5 && Math.abs(finito.dotH - 6) <= 0.5 && finito.isMuted
    return {
      ok: lavoraOk && aspettaOk && finitoOk && idleEmpty,
      navCx: navCx !== null ? round1(navCx) : null,
      primaryCss: primary.css,
      mutedCss: muted.css,
      lavoraOk, lavora,
      aspettaOk, aspetta,
      finitoOk, finito,
      idleEmpty, idleSlotChildren
    }
  `)
  const c4Chiaro = await misuraC4()
  await s.tema('scuro')
  const c4Scuro = await misuraC4()
  await s.tema('chiaro')
  check('4. segni stato a sinistra (centro=nav ±1, aspetta 6px --primary, finito 6px muted, ferma vuota)', c4Chiaro.ok && c4Scuro.ok, JSON.stringify({ chiaro: c4Chiaro, scuro: c4Scuro }))

  // ---- Controllo 5: passaggio del mouse su una riga: tempo visibility:hidden stesso riquadro, nome fermo ±0.5, ⋯ visibile dentro la riga a destra ----
  await s.puntatoreNeutro()
  await sleep(150)
  const c5Before = await s.eval(`
    ${COLOR_HELPERS}
    const row = document.querySelector('aside nav [data-agent="agent_asp_sec1"]')
    const time = row?.querySelector('[data-testid="row-time"]')
    const more = row?.querySelector('[data-testid="row-more"]')
    const nameEl = [...(row?.querySelectorAll('button span') ?? [])].find((sp) => (sp.textContent ?? '').trim() === 'Concorrenti')
    if (!row || !time || !more || !nameEl) return { ok: false, motivo: 'elementi mancanti' }
    const rr = row.getBoundingClientRect()
    const tr = time.getBoundingClientRect()
    const nr = nameEl.getBoundingClientRect()
    return {
      ok: true,
      cx: Math.round(rr.left + rr.width / 2),
      cy: Math.round(rr.top + rr.height / 2),
      row: { left: rr.left, right: rr.right, top: rr.top, bottom: rr.bottom },
      time: { left: tr.left, top: tr.top, width: tr.width, height: tr.height, vis: getComputedStyle(time).visibility },
      name: { left: nr.left, top: nr.top, width: nr.width },
      moreOpacityBefore: parseFloat(getComputedStyle(more).opacity)
    }
  `)
  let c5Ok = false
  let c5Detail = c5Before
  if (c5Before.ok) {
    await s.mouse({ type: 'mouseMoved', x: c5Before.cx, y: c5Before.cy, button: 'none', buttons: 0 })
    await sleep(250)
    const c5After = await s.eval(`
      const row = document.querySelector('aside nav [data-agent="agent_asp_sec1"]')
      const time = row.querySelector('[data-testid="row-time"]')
      const more = row.querySelector('[data-testid="row-more"]')
      const nameEl = [...row.querySelectorAll('button span')].find((sp) => (sp.textContent ?? '').trim() === 'Concorrenti')
      const rr = row.getBoundingClientRect()
      const tr = time.getBoundingClientRect()
      const nr = nameEl.getBoundingClientRect()
      const mr = more.getBoundingClientRect()
      const ms = getComputedStyle(more)
      return {
        row: { left: rr.left, right: rr.right, top: rr.top, bottom: rr.bottom },
        time: { left: tr.left, top: tr.top, width: tr.width, height: tr.height, vis: getComputedStyle(time).visibility },
        name: { left: nr.left, top: nr.top, width: nr.width },
        more: { left: mr.left, right: mr.right, top: mr.top, bottom: mr.bottom, opacity: parseFloat(ms.opacity), vis: ms.visibility }
      }
    `)
    await s.puntatoreNeutro()
    await sleep(100)
    const sameBox = (a, b, keys) => keys.every((k) => Math.abs(a[k] - b[k]) <= 0.5)
    const timeHiddenSame = c5After.time.vis === 'hidden' && sameBox(c5Before.time, c5After.time, ['left', 'top', 'width', 'height'])
    const nameStill = sameBox(c5Before.name, c5After.name, ['left', 'top', 'width'])
    const moreInsideRight = c5After.more.opacity > 0.9 && c5After.more.vis === 'visible' &&
      c5After.more.left >= c5After.row.left - 0.5 && c5After.more.right <= c5After.row.right + 0.5 &&
      c5After.more.top >= c5After.row.top - 0.5 && c5After.more.bottom <= c5After.row.bottom + 0.5 &&
      c5After.more.left > c5After.name.left
    c5Ok = timeHiddenSame && nameStill && moreInsideRight
    c5Detail = { timeHiddenSame, nameStill, moreInsideRight, before: c5Before, after: c5After }
  }
  check('5. hover riga: tempo visibility:hidden stesso riquadro, nome fermo ±0.5, ⋯ visibile a destra dentro la riga', c5Ok, JSON.stringify(c5Detail))

  // ---- Controllo 6: titoli di sezione (barra e pannello): mono, uppercase, 11px, muted-foreground, freccetta a destra del testo ----
  const c6 = await s.eval(`
    ${COLOR_HELPERS}
    const muted = resolveVarRgba('--muted-foreground')
    const checkHead = (el, requireChevron) => {
      // trova l'elemento con il testo del titolo (non il contatore, non il riassunto)
      const labelEl = el.querySelector('[data-testid="section-title-text"], .text-label') ??
        [...el.querySelectorAll('span')].find((sp) => !sp.querySelector('svg') && (sp.textContent ?? '').trim().length > 0) ?? el
      const cs = getComputedStyle(labelEl)
      const ff = cs.fontFamily.toLowerCase()
      const isMono = ff.includes('mono') || ff.includes('menlo') || ff.includes('courier')
      const isUpper = cs.textTransform === 'uppercase'
      const fs = round1(parseFloat(cs.fontSize))
      const is11 = Math.abs(fs - 11) <= 0.5
      const colRgba = toRgba(cs.color)
      const isMuted = sameRgb(colRgba, muted.rgba)
      const txtBox = textBoxOf(labelEl)
      const svg = el.querySelector('svg')
      const svgRect = svg ? svg.getBoundingClientRect() : null
      const chevronOk = svgRect
        ? (txtBox ? svgRect.left >= txtBox.right - 1 : false)
        : !requireChevron
      return {
        ok: isMono && isUpper && is11 && isMuted && chevronOk,
        text: (labelEl.textContent ?? '').trim(),
        fontFamily: cs.fontFamily.slice(0, 40),
        textTransform: cs.textTransform,
        fontSize: fs,
        isMono, isUpper, is11, isMuted, chevronOk,
        txtRight: txtBox ? round1(txtBox.right) : null,
        svgLeft: svgRect ? round1(svgRect.left) : null
      }
    }
    // i bottoni dei titoli (fuori il «⋯» del menu: anche lui è un trigger con aria-expanded)
    const sideHeads = [...document.querySelectorAll('aside nav [data-section-head] button[aria-expanded]:not([data-testid="section-more"])')]
    const sideRes = sideHeads.map((h) => checkHead(h, true))
    const sidebarOk = sideRes.length >= 3 && sideRes.every((r) => r.ok)

    const panelGroups = [...document.querySelectorAll('[data-testid="bot-panel"] [data-testid="cd-group"]')]
    const panelRes = panelGroups.map((g) => checkHead(g.firstElementChild, false))
    const panelOk = panelRes.length >= 3 && panelRes.every((r) => r.ok)

    return { ok: sidebarOk && panelOk, sidebarOk, panelOk, sidebar: sideRes, panel: panelRes }
  `)
  check('6. titoli di sezione (barra e pannello): mono, uppercase, 11px, muted-foreground, freccetta a destra', c6.ok, JSON.stringify(c6))

  // ---- Controllo 7: due sezioni chiuse una sotto l'altra: 32±1 px tra le cime; dopo sezione aperta: 20±1 px di spazio in più ----
  const c7 = await s.eval(`
    ${COLOR_HELPERS}
    const nav = document.querySelector('aside nav')
    const secOpen = nav.querySelector('div[data-section="s:Ricerche"]')
    const secClosed1 = nav.querySelector('div[data-section="teams"]')
    const secClosed2 = nav.querySelector('div[data-section="bots"]')
    if (!secOpen || !secClosed1 || !secClosed2) return { ok: false, motivo: 'sezioni mancanti', hasOpen: !!secOpen, hasC1: !!secClosed1, hasC2: !!secClosed2 }
    const openRows = [...secOpen.querySelectorAll('div[data-agent]')]
    const lastRow = openRows[openRows.length - 1]
    const head1 = secClosed1.querySelector('[data-section-head]')
    const head2 = secClosed2.querySelector('[data-section-head]')
    const lastRowBottom = lastRow ? round1(lastRow.getBoundingClientRect().bottom) : null
    const h1Top = head1 ? round1(head1.getBoundingClientRect().top) : null
    const h2Top = head2 ? round1(head2.getBoundingClientRect().top) : null
    const closedStep = (h1Top !== null && h2Top !== null) ? round1(h2Top - h1Top) : null
    const gapAfterOpen = (lastRowBottom !== null && h1Top !== null) ? round1(h1Top - lastRowBottom) : null
    const closedOk = closedStep !== null && Math.abs(closedStep - 32) <= 1
    const openGapOk = gapAfterOpen !== null && Math.abs(gapAfterOpen - 20) <= 1
    return { ok: closedOk && openGapOk, closedStep, gapAfterOpen, closedOk, openGapOk, openRowCount: openRows.length }
  `)
  check('7. sezioni chiuse consecutive: 32±1 px tra le cime; dopo sezione aperta: 20±1 px di spazio', c7.ok, JSON.stringify(c7))

  // ---- Controllo 8: ogni riga e ogni titolo di sezione della barra e del pannello è alto 32±1 px ----
  const c8 = await s.eval(`
    ${COLOR_HELPERS}
    const nav = document.querySelector('aside nav')
    const sideTargets = [
      ...[...nav.querySelectorAll(':scope > button, [data-testid="sidebar-nav-fixed"] > button')],
      ...nav.querySelectorAll('div[data-agent], div[data-group]'),
      ...nav.querySelectorAll('[data-section-head]')
    ]
    const uniqueSide = [...new Set(sideTargets)].filter((el) => el.getBoundingClientRect().height > 0)
    const sideH = uniqueSide.map((el) => ({
      tag: el.getAttribute('data-agent') ?? el.getAttribute('data-section-head') ?? (el.textContent ?? '').trim().slice(0, 20),
      h: round1(el.getBoundingClientRect().height)
    }))
    const sideBad = sideH.filter((x) => Math.abs(x.h - 32) > 1)
    const sidebarOk = sideH.length >= 10 && sideBad.length === 0

    const panel = document.querySelector('[data-testid="bot-panel"]')
    const panelHeads = [...panel.querySelectorAll('[data-testid="cd-group"] > :first-child')]
    const panelRows = [...panel.querySelectorAll('[data-testid="cd-group-row"]')]
    // fase gerarchia-pannello G2: i titoli di sezione restano 32 px, le righe del pannello passano a 36 px (prima 32)
    const panelH = [
      ...panelHeads.map((el) => ({ tag: el.closest('[data-group]')?.getAttribute('data-group') ?? 'head', h: round1(el.getBoundingClientRect().height), atteso: 32 })),
      ...panelRows.map((el) => ({ tag: el.getAttribute('data-testid') ?? 'row', h: round1(el.getBoundingClientRect().height), atteso: 36 }))
    ]
    const panelBad = panelH.filter((x) => Math.abs(x.h - x.atteso) > 1)
    const panelOk = panelH.length >= 4 && panelBad.length === 0
    return { ok: sidebarOk && panelOk, sidebarOk, panelOk, sideCount: sideH.length, sideBad, panelCount: panelH.length, panelBad }
  `)
  check('8. barra 32±1 px · pannello: titoli 32±1 px, righe 36±1 px (G2: prima 32)', c8.ok, JSON.stringify(c8))

  // ---- Controllo 9: bordo dei 20 px (barra: icone nav e titoli sezione a 20±1, nomi chat a 44±1; pannello: titoli sezione, testo stato, icona Computer a 20±1) ----
  const c9 = await s.eval(`
    ${COLOR_HELPERS}
    const aside = document.querySelector('aside')
    const nav = aside.querySelector('nav')
    const asideLeft = aside.getBoundingClientRect().left

    const navLabels = ['Nuovo', 'Da approvare', 'Plugin', 'Attività', 'Libreria']
    const navIconXs = navLabels.map((lbl) => {
      const b = [...nav.querySelectorAll('button')].find((x) => (x.textContent ?? '').replace(/\\d+$/, '').trim() === lbl)
      const svg = b?.querySelector('svg')
      return { lbl, x: svg ? round1(svg.getBoundingClientRect().left - asideLeft) : null }
    })
    const sideTitleXs = [...nav.querySelectorAll('[data-section-head] button[aria-expanded]:not([data-testid="section-more"])')].map((b) => {
      const sp = b.querySelector('[data-testid="section-title-text"], .text-label') ??
        [...b.querySelectorAll('span')].find((s) => !s.querySelector('svg') && (s.textContent ?? '').trim().length > 0) ?? b
      const tb = textBoxOf(sp)
      return { text: (sp.textContent ?? '').trim(), x: tb ? round1(tb.left - asideLeft) : null }
    })
    const chatNameXs = [...nav.querySelectorAll('div[data-agent]')].map((row) => {
      const btn = row.querySelector('button')
      const nameSpan = btn?.querySelector('[data-testid="row-name"]') ??
        [...(btn?.querySelectorAll('span') ?? [])].find((sp) => !sp.querySelector('span, svg') && (sp.textContent ?? '').trim().length > 0 && (sp.textContent ?? '').trim() !== 'la tua chat' && sp.getAttribute('data-testid') !== 'row-time')
      const tb = textBoxOf(nameSpan)
      return { id: row.getAttribute('data-agent'), text: (nameSpan?.textContent ?? '').trim(), x: tb ? round1(tb.left - asideLeft) : null }
    })

    const navIconsOk = navIconXs.every((i) => i.x !== null && Math.abs(i.x - 20) <= 1)
    const sideTitlesOk = sideTitleXs.length >= 3 && sideTitleXs.every((i) => i.x !== null && Math.abs(i.x - 20) <= 1)
    const chatNamesOk = chatNameXs.length >= 6 && chatNameXs.every((i) => i.x !== null && Math.abs(i.x - 44) <= 1)
    const sidebarOk = navIconsOk && sideTitlesOk && chatNamesOk

    const panel = document.querySelector('[data-testid="bot-panel"]')
    const panelLeft = panel.getBoundingClientRect().left
    const panelTitleXs = [...panel.querySelectorAll('[data-testid="cd-group"]')].map((g) => {
      const head = g.firstElementChild
      const sp = head?.querySelector('[data-testid="section-title-text"], .text-label') ??
        [...(head?.querySelectorAll('span') ?? [])].find((s) => !s.querySelector('svg') && (s.textContent ?? '').trim().length > 0) ?? head
      const tb = textBoxOf(sp)
      return { group: g.getAttribute('data-group'), x: tb ? round1(tb.left - panelLeft) : null }
    })
    const statusBox = panel.querySelector('[data-testid="bot-status-box"]')
    const statusTextEl = statusBox?.querySelector('[data-testid="bot-status-text"]') ?? statusBox?.firstElementChild
    const statusTextTb = textBoxOf(statusTextEl)
    const statusX = statusTextTb ? round1(statusTextTb.left - panelLeft) : null
    const compIcon = panel.querySelector('[data-testid="bot-computer-card"] svg')
    const compX = compIcon ? round1(compIcon.getBoundingClientRect().left - panelLeft) : null

    const panelTitlesOk = panelTitleXs.length >= 3 && panelTitleXs.every((i) => i.x !== null && Math.abs(i.x - 20) <= 1)
    const statusXOk = statusX !== null && Math.abs(statusX - 20) <= 1
    const compXOk = compX !== null && Math.abs(compX - 20) <= 1
    const panelOk = panelTitlesOk && statusXOk && compXOk

    return {
      ok: sidebarOk && panelOk,
      sidebarOk, panelOk,
      sidebar: { navIconsOk, sideTitlesOk, chatNamesOk, navIconXs, sideTitleXs, chatNameXs },
      panel: { panelTitlesOk, statusXOk, compXOk, panelTitleXs, statusX, compX }
    }
  `)
  check('9. bordo dei 20 px (barra: nav/titoli 20±1, nomi chat 44±1; pannello: titoli/stato/Computer 20±1)', c9.ok, JSON.stringify(c9))

  // ---- Controllo 10: intestazione pannello senza nome del bot; pillola modello non troncata con glm-5.3-flash; mascotte ≤ 16 px ----
  const c10 = await s.eval(`
    ${COLOR_HELPERS}
    const head = document.querySelector('[data-testid="bot-panel"] [data-col-head="pannello"]')
    if (!head) return { ok: false, motivo: 'manca testata pannello' }
    const nameEl = head.querySelector('[data-testid="bot-panel-name"]')
    const botName = ${JSON.stringify(ctx.mainName)}
    const visibleNameText = [...head.querySelectorAll('*')].some((el) => {
      if (el.closest('[data-testid="bot-model-pill"]')) return false
      const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue.trim()).join('')
      return own === botName
    })
    const noBotName = !nameEl && !visibleNameText
    const pill = head.querySelector('[data-testid="bot-model-pill"]')
    const pillText = (pill?.textContent ?? '').trim()
    const pillInner = pill ? [...pill.querySelectorAll('span')].filter((sp) => (sp.textContent ?? '').trim().includes('glm-5.3-flash')) : []
    const pillOverflow = pill
      ? (pill.scrollWidth > pill.clientWidth + 0.5 || pillInner.some((sp) => sp.scrollWidth > sp.clientWidth + 0.5))
      : true
    const pillOk = !!pill && pillText.includes('glm-5.3-flash') && !pillOverflow
    const mascot = head.querySelector('[data-testid="bot-settings-trigger"] svg, svg[role="img"], [role="img"] svg')
    const mr = mascot?.getBoundingClientRect() ?? null
    const mascotW = mr ? round1(mr.width) : null
    const mascotH = mr ? round1(mr.height) : null
    // fase gerarchia-pannello G2: mascotte del pannello 20 px (prima ≤ 16 px)
    const mascotOk = !!mr && Math.abs(mascotW - 20) <= 1 && Math.abs(mascotH - 20) <= 1
    return { ok: noBotName && pillOk && mascotOk, noBotName, hasNameEl: !!nameEl, pillOk, pillText, pillOverflow, mascotOk, mascotW, mascotH }
  `)
  check('10. testata pannello senza nome bot, pillola glm-5.3-flash intera, mascotte 20 px (G2: prima ≤ 16)', c10.ok, JSON.stringify(c10))

  // ---- Controllo 11: riquadro stato bordo 0, «In pausa — nessun lavoro in corso», ora in caption, niente «Online» ----
  const c11 = await s.eval(`
    ${COLOR_HELPERS}
    const panel = document.querySelector('[data-testid="bot-panel"]')
    const box = panel?.querySelector('[data-testid="bot-status-box"]')
    if (!box) return { ok: false, motivo: 'manca bot-status-box' }
    const cs = getComputedStyle(box)
    const borders = ['borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth'].map((k) => parseFloat(cs[k]))
    const borderZero = borders.every((b) => b === 0)
    const boxText = (box.textContent ?? '').trim()
    const hasIdleCopy = boxText.includes('In pausa — nessun lavoro in corso')
    const timeEl = [...box.querySelectorAll('*')].find((el) => /\\b\\d{1,2}:\\d{2}\\b/.test((el.textContent ?? '').trim()) && el.children.length === 0)
    const timeFs = timeEl ? round1(parseFloat(getComputedStyle(timeEl).fontSize)) : null
    const hasCaptionTime = timeFs !== null && Math.abs(timeFs - 12) <= 0.5
    const riepilogo = panel.querySelector('[data-testid="riepilogo-root"]') ?? box
    const hasOnline = [...riepilogo.querySelectorAll('*')].some((el) => el.children.length === 0 && (el.textContent ?? '').trim().toLowerCase() === 'online')
    const ok = borderZero && hasIdleCopy && hasCaptionTime && !hasOnline
    return { ok, borderZero, borders, hasIdleCopy, hasCaptionTime, timeFs, hasOnline, boxText }
  `)
  check('11. riquadro stato bordo 0, «In pausa — nessun lavoro in corso», ora in caption, niente Online', c11.ok, JSON.stringify(c11))

  // ---- Controllo 12: Computer ha UNA sola riga col computer pronto ----
  const c12 = await s.eval(`
    const group = document.querySelector('[data-testid="bot-panel"] [data-testid="cd-group"][data-group="computer"]')
    if (!group) return { ok: false, motivo: 'manca gruppo computer' }
    const card = group.querySelector('[data-testid="bot-computer-card"]')
    const prep = group.querySelector('[data-testid="bot-prep-row"]')
    const compText = (card?.textContent ?? '').trim()
    const rowCount = (card ? 1 : 0) + (prep ? 1 : 0)
    const ok = !!card && !prep && rowCount === 1
    return { ok, rowCount, hasCard: !!card, hasPrep: !!prep, compText }
  `)
  check('12. Computer ha UNA sola riga col computer pronto (niente bot-prep-row)', c12.ok, JSON.stringify(c12))

  // ---- Controllo 13: sezioni vuote Comandi, Routine, Lavori di oggi con riassunto sulla riga del titolo, 0 freccette, 0 righe sotto ----
  const c13 = await s.eval(`
    const panel = document.querySelector('[data-testid="bot-panel"]')
    const expected = [
      ['commands', 'nessuno recente'],
      ['routines', 'nessuna in programma'],
      ['tasks', 'ancora niente']
    ]
    const groups = expected.map(([id, summary]) => {
      const g = panel?.querySelector('[data-testid="cd-group"][data-group="' + id + '"]')
      if (!g) return { id, ok: false, motivo: 'assente' }
      const head = g.firstElementChild
      const headText = (head?.textContent ?? '').trim()
      const hasSummary = headText.toLowerCase().includes(summary)
      const chevrons = head ? head.querySelectorAll('svg').length : -1
      const extraChildren = g.children.length - 1
      const rows = g.querySelectorAll('[data-testid="cd-group-row"]').length
      return { id, ok: hasSummary && chevrons === 0 && extraChildren === 0 && rows === 0, hasSummary, chevrons, extraChildren, rows, headText }
    })
    const panelText = panel?.innerText ?? ''
    const hasLegacyCmd = panelText.includes('Nessun comando recente.')
    const hasLegacyTask = panelText.includes('Oggi ancora niente.')
    const ok = groups.every((g) => g.ok) && !hasLegacyCmd && !hasLegacyTask
    return { ok, groups, hasLegacyCmd, hasLegacyTask }
  `)
  check('13. sezioni vuote: riassunto sulla riga del titolo, 0 freccette, 0 righe sotto, niente frasi vecchie', c13.ok, JSON.stringify(c13))

  // ---- Controllo 14 (chiaro e scuro): nome riga selezionata e scheda attiva in --primary; scheda attiva senza sottolineatura ----
  const misuraC14 = () => s.eval(`
    ${COLOR_HELPERS}
    const primary = resolveVarRgba('--primary')
    const mainRow = document.querySelector('aside nav [data-agent="${ctx.mainBot.id}"]')
    const mainName = mainRow?.querySelector('[data-testid="row-name"]') ??
      [...(mainRow?.querySelectorAll('button span') ?? [])].find((sp) => (sp.textContent ?? '').trim() === ${JSON.stringify(ctx.mainName)})
    const mainCs = mainName ? getComputedStyle(mainName) : null
    const mainRgba = mainCs ? toRgba(mainCs.color) : null
    const sidebarOk = !!mainCs && sameRgb(mainRgba, primary.rgba) && parseInt(mainCs.fontWeight, 10) >= 500

    const activeTab = document.querySelector('[data-testid="bot-panel"] [role="tablist"] [role="tab"][aria-selected="true"]')
    const tabCs = activeTab ? getComputedStyle(activeTab) : null
    const tabRgba = tabCs ? toRgba(tabCs.color) : null
    const tabColorOk = !!tabCs && sameRgb(tabRgba, primary.rgba)
    const tabBorderW = tabCs ? parseFloat(tabCs.borderBottomWidth) : -1
    const tabBorderCol = tabCs ? toRgba(tabCs.borderBottomColor) : null
    const noBorderBottom = tabBorderW === 0 || (tabBorderCol && tabBorderCol[3] === 0)
    const hasPseudoBar = (pseudo) => {
      if (!activeTab) return false
      const ps = getComputedStyle(activeTab, pseudo)
      if (!ps || ps.content === 'none' || ps.content === '') return false
      const h = parseFloat(ps.height)
      const bg = toRgba(ps.backgroundColor)
      const bw = parseFloat(ps.borderBottomWidth)
      return (h > 0 && bg && bg[3] > 0) || bw > 0
    }
    const noPseudo = !hasPseudoBar('::after') && !hasPseudoBar('::before')
    const panelOk = tabColorOk && noBorderBottom && noPseudo
    return {
      ok: sidebarOk && panelOk,
      sidebarOk, panelOk,
      primaryCss: primary.css,
      mainColor: mainCs?.color ?? null,
      mainWeight: mainCs?.fontWeight ?? null,
      tabColor: tabCs?.color ?? null,
      tabBorderW, noBorderBottom, noPseudo
    }
  `)
  const c14Chiaro = await misuraC14()
  await s.tema('scuro')
  const c14Scuro = await misuraC14()
  await s.tema('chiaro')
  check('14. riga selezionata e scheda attiva in --primary, scheda attiva senza sottolineatura (chiaro e scuro)', c14Chiaro.ok && c14Scuro.ok, JSON.stringify({ chiaro: c14Chiaro, scuro: c14Scuro }))

  // ---- Controllo 15: contrasto --primary-foreground su --primary ≥ 4.5 (chiaro e scuro) ----
  const misuraC15 = () => s.eval(`
    ${COLOR_HELPERS}
    const p = resolveVarRgba('--primary')
    const fg = resolveVarRgba('--primary-foreground')
    const ratio = (p.rgba && fg.rgba) ? Math.round(contrastRatio(fg.rgba, p.rgba) * 100) / 100 : null
    return { ok: ratio !== null && ratio >= 4.5, ratio, primary: p.css, primaryFg: fg.css, primaryRgb: p.rgba, fgRgb: fg.rgba }
  `)
  const c15Chiaro = await misuraC15()
  await s.tema('scuro')
  const c15Scuro = await misuraC15()
  await s.tema('chiaro')
  check('15. contrasto --primary-foreground su --primary ≥ 4.5 (chiaro e scuro)', c15Chiaro.ok && c15Scuro.ok, JSON.stringify({ chiaro: c15Chiaro, scuro: c15Scuro }))

  // ---- Controllo 16: zoneDiTrascinamento (chiaro e scuro): 0 violazioni ----
  const zChiaro = await zoneDiTrascinamento(s)
  await s.tema('scuro')
  await sleep(250)
  const zScuro = await zoneDiTrascinamento(s)
  await s.tema('chiaro')
  const vCh = zChiaro.violazioni ?? []
  const vSc = zScuro.violazioni ?? []
  check('16. zoneDiTrascinamento (chiaro e scuro): 0 violazioni', vCh.length === 0 && vSc.length === 0, JSON.stringify({ chiaro: vCh.length, scuro: vSc.length, vCh, vSc }))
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
