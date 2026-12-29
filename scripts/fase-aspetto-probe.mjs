#!/usr/bin/env node
// Sonda della fase aspetto (A1–A4): i 16 controlli automatici della spec.
// Dati temporanei, modello finto su 127.0.0.1, CLI container finta (pronta),
// 1440×900, chiaro E scuro.
//
//   node scripts/fase-aspetto-probe.mjs
import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { avviaSonda, zoneDiTrascinamento, ROOT, messaggioTentativiLocali, messaggioLlamaServer } from './lib/sonda.mjs'
import { preparaDeterministica, withDb, aggiungiScheda } from './lib/scene.mjs'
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

/** Le sezioni della scena: «Ricerche» APERTA (con le sue 2 righe), «Squadre» e «Bot» CHIUSE una sotto l'altra. */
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
  await s.attendi(`!!document.querySelector('[data-testid="bot-jobs"]')`, { entro: 6_000, motivo: 'la colonna dei lavori visibile' })
  await s.eval(`await document.fonts.ready; return true`)
  await s.puntatoreNeutro()
  await sleep(300)

  // ---- Controllo 1: davanti a ogni bot c'è il suo volto, 18 px; niente bot-dot-color, side-robot o pallini colorati ----
  const c1 = await s.eval(`
    const nav = document.querySelector('aside nav')
    const dots = nav.querySelectorAll('[data-testid="bot-dot-color"]').length
    const robots = nav.querySelectorAll('.side-robot').length
    const chatRows = [...nav.querySelectorAll('div[data-agent], div[data-group]')]
    const senzaVolto = [...nav.querySelectorAll('div[data-agent]')].filter((r) => {
      const volto = r.querySelector('button')?.firstElementChild
      const b = volto?.getBoundingClientRect()
      return !b || volto.getAttribute('data-testid') === 'row-name' || Math.abs(b.width - 18) > 0.5 || Math.abs(b.height - 18) > 0.5
    }).map((r) => r.getAttribute('data-agent'))
    const botDotStyles = chatRows.filter((r) => r.querySelector('[style*="--bot-dot-"]')).length
    const ok = dots === 0 && robots === 0 && senzaVolto.length === 0 && botDotStyles === 0
    return { ok, dots, robots, senzaVolto, botDotStyles }
  `)
  check('1. ogni bot della barra ha il suo volto da 18, senza bot-dot-color, side-robot o pallini colorati', c1.ok, JSON.stringify(c1))

  // ---- Controllo 2: ordine nav fissa sopra la prima chat, 14±1 px di spazio, nessun separator e una sola linea: quella sopra il nome, in fondo ----
  const c2 = await s.eval(`
    ${COLOR_HELPERS}
    const aside = document.querySelector('aside')
    const nav = aside.querySelector('nav')
    const findNavBtn = (label) => [...nav.querySelectorAll('button')].find((b) => {
      const txt = (b.textContent ?? '').replace(/\\d+$/, '').trim()
      return txt === label
    })
    const names = ['Nuovo', 'Cerca', 'Da approvare', 'Libreria', 'Plugin']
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
    const navBottom = navRects[navRects.length - 1]?.bottom ?? null
    const gap = (navBottom !== null && firstChatTop !== null) ? round1(firstChatTop - navBottom) : null
    const gapOk = gap !== null && Math.abs(gap - 14) <= 1
    const separators = aside.querySelectorAll('[role="separator"]').length
    // una LINEA sopra (un divisore): bordo superiore visibile e nessun bordo a sinistra — il bordo intero di un campo o di un cerchio non è una linea
    const visibleTopBorders = [...aside.querySelectorAll('*')].filter((el) => {
      const cs = getComputedStyle(el)
      const w = parseFloat(cs.borderTopWidth)
      if (!w || w <= 0 || cs.borderTopStyle === 'none') return false
      if (parseFloat(cs.borderLeftWidth) > 0) return false
      const rgba = toRgba(cs.borderTopColor)
      return rgba && rgba[3] > 0
    }).filter((el) => el !== aside.querySelector('[data-testid="account-name"]')?.parentElement).map((el) => el.tagName + (el.getAttribute('data-testid') ? '[' + el.getAttribute('data-testid') + ']' : '') + '.' + (el.className?.toString?.().slice(0, 40) ?? ''))
    const ok = allFound && ordered && allAbove && gapOk && separators === 0 && visibleTopBorders.length === 0
    return { ok, ordered, allAbove, gap, separators, visibleTopBorders, navRects, firstChatTop }
  `)
  check('2. nav fissa sopra le chat, gap 14±1 px, 0 separator e nessuna linea oltre a quella sopra il nome', c2.ok, JSON.stringify(c2))

  // ---- Controllo 3: le righe non portano l'ora; i segni di stato sono in colonna, a destra, dove al passaggio compare il «⋯» ----
  const c3 = await s.eval(`
    ${COLOR_HELPERS}
    const nav = document.querySelector('aside nav')
    const centro = (el) => { const r = el.getBoundingClientRect(); return r.left + r.width / 2 }
    const ore = nav.querySelectorAll('[data-testid="row-time"]').length
    const items = [...nav.querySelectorAll('[data-testid="row-state"]:not(.sr-only)')].map((el) => {
      const riga = el.closest('[data-agent], [data-group]')
      const more = riga?.querySelector('[data-testid="row-more"]')
      return { riga: riga?.getAttribute('data-agent') ?? riga?.getAttribute('data-group') ?? '?', cx: round1(centro(el)), dMore: more ? round1(Math.abs(centro(el) - centro(more))) : null }
    })
    const spread = items.length > 0 ? round1(Math.max(...items.map((x) => x.cx)) - Math.min(...items.map((x) => x.cx))) : null
    const ok = ore === 0 && items.length >= 2 && spread !== null && spread <= 0.5 && items.every((x) => x.dMore !== null && x.dMore <= 0.5)
    return { ok, ore, spread, items }
  `)
  check('3. nessuna ora nelle righe; i segni di stato in colonna, al centro del «⋯» (±0.5 px)', c3.ok, JSON.stringify(c3))

  // ---- Controllo 4 (chiaro e scuro): segni stato a destra del nome: aspetta=punto 7px --waiting (l'ambra è l'unico colore che si accende, mockup del 29 dicembre 2026), lavora=cerchietto 9px --muted-foreground, finito=nome in evidenza (il segno resta per chi ascolta), ferma=niente ----
  const misuraC4 = () => s.eval(`
    ${COLOR_HELPERS}
    const nav = document.querySelector('aside nav')
    const waiting = resolveVarRgba('--waiting')
    const muted = resolveVarRgba('--muted-foreground')
    const inspectSign = (agentId) => {
      const row = nav.querySelector('[data-agent="' + agentId + '"]')
      const sign = row?.querySelector('[data-testid="row-state"]') ?? null
      const nome = row?.querySelector('[data-testid="row-name"]') ?? null
      if (!sign || !nome) return { found: false }
      const dot = sign.querySelector('.state-slot-dot, .state-slot-work')
      const dr = dot?.getBoundingClientRect() ?? null
      const cs = dot ? getComputedStyle(dot) : null
      const css = cs ? (dot.classList.contains('state-slot-work') ? cs.borderTopColor : cs.backgroundColor) : null
      const rgba = css ? toRgba(css) : null
      return {
        found: true,
        state: sign.getAttribute('data-state'),
        aria: sign.getAttribute('aria-label'),
        soloLetto: sign.classList.contains('sr-only'),
        aDestra: sign.getBoundingClientRect().left >= nome.getBoundingClientRect().right - 0.5,
        w: dr ? round1(dr.width) : null,
        h: dr ? round1(dr.height) : null,
        peso: getComputedStyle(nome).fontWeight,
        css,
        isWaiting: sameRgb(rgba, waiting.rgba),
        isMuted: sameRgb(rgba, muted.rgba)
      }
    }

    const lavora = inspectSign('agent_asp_lavora')
    const aspetta = inspectSign('agent_asp_aspetta')
    const finito = inspectSign('agent_asp_finito')

    // riga ferma: solo volto e nome
    const idleRow = nav.querySelector('[data-agent="agent_asp_sec1"]')
    const idleEmpty = !!idleRow?.querySelector('[data-testid="row-name"]') && !idleRow.querySelector('[data-testid="row-state"], .side-sign, [data-testid="bot-dot-color"]')

    const misura = (x, px) => x.w !== null && Math.abs(x.w - px) <= 0.5 && Math.abs(x.h - px) <= 0.5
    const lavoraOk = lavora.found && lavora.state === 'lavora' && lavora.aDestra && misura(lavora, 9) && lavora.isMuted && lavora.peso === '400'
    const aspettaOk = aspetta.found && aspetta.state === 'aspetta-te' && aspetta.aDestra && misura(aspetta, 7) && aspetta.isWaiting && aspetta.peso === '400'
    const finitoOk = finito.found && finito.state === 'finito' && finito.aria === 'finito' && finito.soloLetto && finito.w === null && finito.peso === '600'
    return {
      ok: lavoraOk && aspettaOk && finitoOk && idleEmpty,
      waitingCss: waiting.css,
      mutedCss: muted.css,
      lavoraOk, lavora,
      aspettaOk, aspetta,
      finitoOk, finito,
      idleEmpty
    }
  `)
  const c4Chiaro = await misuraC4()
  await s.tema('scuro')
  const c4Scuro = await misuraC4()
  await s.tema('chiaro')
  check('4. segni stato a destra (aspetta 7px --waiting, lavora 9px muted, finito col nome in evidenza, ferma senza segno)', c4Chiaro.ok && c4Scuro.ok, JSON.stringify({ chiaro: c4Chiaro, scuro: c4Scuro }))

  // ---- Controllo 5: passaggio del mouse su una riga che lavora: il segno esce, il nome non si sposta, ⋯ visibile dentro la riga a destra ----
  await s.puntatoreNeutro()
  await sleep(150)
  const c5Before = await s.eval(`
    ${COLOR_HELPERS}
    const row = document.querySelector('aside nav [data-agent="agent_asp_lavora"]')
    const segno = row?.querySelector('[data-testid="row-state"]')
    const more = row?.querySelector('[data-testid="row-more"]')
    const nameEl = row?.querySelector('[data-testid="row-name"]')
    if (!row || !segno || !more || !nameEl) return { ok: false, motivo: 'elementi mancanti' }
    const rr = row.getBoundingClientRect()
    const nr = nameEl.getBoundingClientRect()
    return {
      ok: true,
      cx: Math.round(rr.left + rr.width / 2),
      cy: Math.round(rr.top + rr.height / 2),
      row: { left: rr.left, right: rr.right, top: rr.top, bottom: rr.bottom },
      segnoVisibile: segno.getClientRects().length > 0,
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
      const row = document.querySelector('aside nav [data-agent="agent_asp_lavora"]')
      const segno = row.querySelector('[data-testid="row-state"]')
      const more = row.querySelector('[data-testid="row-more"]')
      const nameEl = row.querySelector('[data-testid="row-name"]')
      const rr = row.getBoundingClientRect()
      const nr = nameEl.getBoundingClientRect()
      const mr = more.getBoundingClientRect()
      const ms = getComputedStyle(more)
      return {
        row: { left: rr.left, right: rr.right, top: rr.top, bottom: rr.bottom },
        segnoVisibile: segno.getClientRects().length > 0,
        name: { left: nr.left, top: nr.top, width: nr.width },
        more: { left: mr.left, right: mr.right, top: mr.top, bottom: mr.bottom, opacity: parseFloat(ms.opacity), vis: ms.visibility }
      }
    `)
    await s.puntatoreNeutro()
    await sleep(100)
    const sameBox = (a, b, keys) => keys.every((k) => Math.abs(a[k] - b[k]) <= 0.5)
    const segnoEsce = c5Before.segnoVisibile && c5Before.moreOpacityBefore < 0.1 && !c5After.segnoVisibile
    // il nome resta dov'è: può solo accorciarsi per far posto al «⋯»
    const nameStill = sameBox(c5Before.name, c5After.name, ['left', 'top']) && c5After.name.left + c5After.name.width <= c5After.more.left + 0.5
    const moreInsideRight = c5After.more.opacity > 0.9 && c5After.more.vis === 'visible' &&
      c5After.more.left >= c5After.row.left - 0.5 && c5After.more.right <= c5After.row.right + 0.5 &&
      c5After.more.top >= c5After.row.top - 0.5 && c5After.more.bottom <= c5After.row.bottom + 0.5 &&
      c5After.more.left > c5After.name.left
    c5Ok = segnoEsce && nameStill && moreInsideRight
    c5Detail = { segnoEsce, nameStill, moreInsideRight, before: c5Before, after: c5After }
  }
  check('5. hover riga: il segno esce, nome fermo ±0.5, ⋯ visibile a destra dentro la riga', c5Ok, JSON.stringify(c5Detail))

  // ---- Controllo 6: titoli di sezione: nella barra 13px, muted-foreground, scritti come sono e senza freccetta; nella colonna del bot
  // i gruppi (PanelGroup) sono testo 14px muted, non mono e non maiuscolo, con la freccetta da 14 px DOPO il testo ----
  const c6 = await s.eval(`
    ${COLOR_HELPERS}
    const muted = resolveVarRgba('--muted-foreground')
    const checkHead = (el, barra) => {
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
      // nella barra la freccetta da 12 sta subito dopo il testo (mockup del 29 dicembre 2026)
      const chevronOk = barra
        ? !!svgRect && !!txtBox && svgRect.left >= txtBox.right - 1 && svgRect.left - txtBox.right <= 6 && Math.abs(svgRect.width - 12) <= 0.5
        : svgRect ? !!txtBox && svgRect.left >= txtBox.right - 1 : true
      const stile = barra ? !isMono && cs.textTransform === 'none' && Math.abs(fs - 13) <= 0.5 : isMono && isUpper && is11
      return {
        ok: stile && isMuted && chevronOk,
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

    // the groups of the column (DESIGN.md, side-panel): the title is a ghost button in the small size, muted, with a 12 px chevron after the text
    const checkGroup = (b) => {
      const cs = getComputedStyle(b)
      const ff = cs.fontFamily.toLowerCase()
      const isMono = ff.includes('mono') || ff.includes('menlo') || ff.includes('courier')
      const isUpper = cs.textTransform === 'uppercase'
      const fs = round1(parseFloat(cs.fontSize))
      const isMuted = sameRgb(toRgba(cs.color), muted.rgba)
      const svgRect = b.querySelector('svg')?.getBoundingClientRect() ?? null
      const txtBox = textBoxOf(b)
      const chevronOk = !!svgRect && !!txtBox && svgRect.left >= txtBox.right - 1 && Math.abs(svgRect.width - 12) <= 0.5 && Math.abs(svgRect.height - 12) <= 0.5
      return { ok: !isMono && !isUpper && Math.abs(fs - 13) <= 0.5 && isMuted && chevronOk, text: (b.textContent ?? '').trim(), fontSize: fs, isMono, isUpper, isMuted, chevronOk }
    }
    const panelGroups = [...document.querySelectorAll('[data-testid="bot-panel"] [data-testid="bot-jobs"] section > div:first-child > button:first-child')]
    const panelRes = panelGroups.map(checkGroup)
    const panelOk = panelRes.length >= 1 && panelRes.every((r) => r.ok)

    return { ok: sidebarOk && panelOk, sidebarOk, panelOk, sidebar: sideRes, panel: panelRes }
  `)
  check('6. titoli di sezione: barra 13px muted, freccetta 12px dopo il testo; colonna del bot: gruppi 13px muted, non mono, freccetta 12px dopo il testo', c6.ok, JSON.stringify(c6))

  // ---- Controllo 7: due sezioni chiuse una sotto l'altra: 44±1 px tra le cime (28 + 16); dopo sezione aperta: 16±1 px di spazio ----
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
    const closedOk = closedStep !== null && Math.abs(closedStep - 44) <= 1
    const openGapOk = gapAfterOpen !== null && Math.abs(gapAfterOpen - 16) <= 1
    return { ok: closedOk && openGapOk, closedStep, gapAfterOpen, closedOk, openGapOk, openRowCount: openRows.length }
  `)
  check('7. sezioni chiuse consecutive: 44±1 px tra le cime; dopo sezione aperta: 16±1 px di spazio', c7.ok, JSON.stringify(c7))

  // ---- Controllo 8: nella barra le righe sono alte 32±1 px e i titoli 28±1; nella colonna del bot i titoli 28, le righe finite 32 (una linea) e le altre 54 (due linee) ----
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
      h: round1(el.getBoundingClientRect().height),
      atteso: el.hasAttribute('data-section-head') ? 28 : 32
    }))
    const sideBad = sideH.filter((x) => Math.abs(x.h - x.atteso) > 1)
    const sidebarOk = sideH.length >= 10 && sideBad.length === 0

    const panel = document.querySelector('[data-testid="bot-panel"]')
    const panelHeads = [...panel.querySelectorAll('[data-testid="bot-jobs"] section > div:first-child > button:first-child')]
    const panelRows = [...panel.querySelectorAll('[data-testid="bot-jobs"] [data-testid="bot-job"]')]
    // colonna del bot (DESIGN.md, side-panel): i titoli da 28, una linea per ciò che è finito e due per ciò che è vivo
    const panelH = [
      ...panelHeads.map((el) => ({ tag: 'titolo ' + (el.textContent ?? '').trim().slice(0, 12), h: round1(el.getBoundingClientRect().height), atteso: 28 })),
      ...panelRows.map((el) => ({ tag: 'riga', h: round1(el.getBoundingClientRect().height), atteso: el.closest('[data-testid="bot-group-done"]') ? 32 : 54 }))
    ]
    const panelBad = panelH.filter((x) => Math.abs(x.h - x.atteso) > 1)
    const panelOk = panelHeads.length >= 1 && panelBad.length === 0
    return { ok: sidebarOk && panelOk, sidebarOk, panelOk, sideCount: sideH.length, sideBad, panelCount: panelH.length, panelBad }
  `)
  check('8. barra: righe 32±1 e titoli 28±1 · colonna del bot: titoli 28, righe finite 32, le altre 54 (±1)', c8.ok, JSON.stringify(c8))

  // ---- Controllo 9: bordi di sinistra (barra: icone nav e titoli sezione a 16±1, nomi chat a 44±1; colonna del bot: testi dei gruppi e segni delle righe a 16±1: 8 del corpo + 8 della riga) ----
  const c9 = await s.eval(`
    ${COLOR_HELPERS}
    const aside = document.querySelector('aside')
    const nav = aside.querySelector('nav')
    const asideLeft = aside.getBoundingClientRect().left

    const navLabels = ['Nuovo', 'Cerca', 'Da approvare', 'Libreria', 'Plugin']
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
        [...(btn?.querySelectorAll('span') ?? [])].find((sp) => !sp.querySelector('span, svg') && (sp.textContent ?? '').trim().length > 0 && (sp.textContent ?? '').trim() !== 'la tua chat')
      const tb = textBoxOf(nameSpan)
      return { id: row.getAttribute('data-agent'), text: (nameSpan?.textContent ?? '').trim(), x: tb ? round1(tb.left - asideLeft) : null }
    })

    const navIconsOk = navIconXs.every((i) => i.x !== null && Math.abs(i.x - 16) <= 1)
    const sideTitlesOk = sideTitleXs.length >= 3 && sideTitleXs.every((i) => i.x !== null && Math.abs(i.x - 16) <= 1)
    const chatNamesOk = chatNameXs.length >= 6 && chatNameXs.every((i) => i.x !== null && Math.abs(i.x - 44) <= 1)
    const sidebarOk = navIconsOk && sideTitlesOk && chatNamesOk

    const panel = document.querySelector('[data-testid="bot-panel"]')
    const panelLeft = panel.getBoundingClientRect().left + (parseFloat(getComputedStyle(panel).borderLeftWidth) || 0)
    const panelTitleXs = [...panel.querySelectorAll('[data-testid="bot-jobs"] section > div:first-child > button:first-child')].map((b) => {
      const tb = textBoxOf(b)
      return { titolo: (b.textContent ?? '').trim().slice(0, 14), x: tb ? round1(tb.left - panelLeft) : null }
    })
    const panelMarkXs = [...panel.querySelectorAll('[data-testid="bot-jobs"] [data-testid="bot-job"] > div > button > span:first-child')].map((sp, i) => ({ riga: i, x: round1(sp.getBoundingClientRect().left - panelLeft) }))
    const panelOk = panelTitleXs.length >= 1 && panelTitleXs.every((i) => i.x !== null && Math.abs(i.x - 16) <= 1) && panelMarkXs.every((i) => Math.abs(i.x - 16) <= 1)

    return {
      ok: sidebarOk && panelOk,
      sidebarOk, panelOk,
      sidebar: { navIconsOk, sideTitlesOk, chatNamesOk, navIconXs, sideTitleXs, chatNameXs },
      panel: { panelTitleXs, panelMarkXs }
    }
  `)
  check('9. bordi di sinistra (barra: nav/titoli 16±1, nomi chat 44±1; colonna del bot: gruppi e righe a 16±1)', c9.ok, JSON.stringify(c9))

  // ---- Controllo 10: nella testata della colonna non c'è il nome del bot (è il nome accessibile della colonna); la pillola del modello,
  // sotto il campo di scrittura, dice glm-5.3-flash per intero; la mascotte, in testa alla chat, è da 20 px ----
  const c10 = await s.eval(`
    ${COLOR_HELPERS}
    const head = document.querySelector('[data-testid="bot-panel"] [data-col-head="pannello"]')
    if (!head) return { ok: false, motivo: 'manca testata pannello' }
    const botName = ${JSON.stringify(ctx.mainName)}
    const visibleNameText = [...head.querySelectorAll('*')].some((el) => {
      const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue.trim()).join('')
      return own === botName
    })
    const noBotName = !visibleNameText && head.querySelector('[data-testid="bot-panel-name"]') === null
    const pill = document.querySelector('[data-testid="prompt-model"]')
    const pillText = (pill?.textContent ?? '').trim()
    const pillInner = pill ? [...pill.querySelectorAll('span')].filter((sp) => (sp.textContent ?? '').trim().includes('glm-5.3-flash')) : []
    const pillOverflow = pill
      ? (pill.scrollWidth > pill.clientWidth + 0.5 || pillInner.some((sp) => sp.scrollWidth > sp.clientWidth + 0.5))
      : true
    const pillOk = !!pill && pillText.includes('glm-5.3-flash') && !pillOverflow
    const mascot = document.querySelector('[data-col-head="chat"] .bot-ferma svg')
    const mr = mascot?.getBoundingClientRect() ?? null
    const mascotW = mr ? round1(mr.width) : null
    const mascotH = mr ? round1(mr.height) : null
    const mascotOk = !!mr && Math.abs(mascotW - 20) <= 1 && Math.abs(mascotH - 20) <= 1
    return { ok: noBotName && pillOk && mascotOk, noBotName, pillOk, pillText, pillOverflow, mascotOk, mascotW, mascotH }
  `)
  check('10. testata della colonna senza nome bot, pillola glm-5.3-flash intera sotto il testo, mascotte 20 px in testa alla chat', c10.ok, JSON.stringify(c10))

  // ---- Controllo 11: da fermo la colonna non dice che il bot lavora né che aspetta: nessun gruppo «In corso» o «Aspetta te», mai «Online»,
  // e senza lavori una riga sola: «Qui trovi i lavori di …» (il riquadro di stato non c'è più) ----
  const c11 = await s.eval(`
    ${COLOR_HELPERS}
    const panel = document.querySelector('[data-testid="bot-panel"]')
    const body = panel?.querySelector('[data-testid="bot-jobs"]')
    if (!body) return { ok: false, motivo: 'manca la colonna dei lavori' }
    const alLavoro = body.querySelector('[data-testid="bot-group-working"], [data-testid="bot-group-waiting"]') !== null
    const hasOnline = [...body.querySelectorAll('*')].some((el) => el.children.length === 0 && (el.textContent ?? '').trim().toLowerCase() === 'online')
    const hasVecchio = !!panel.querySelector('[data-testid="bot-status-box"]')
    const nota = [...body.querySelectorAll('[data-testid="bot-jobs-empty"]')].filter((x) => x.textContent.includes('Qui trovi i lavori di')).length
    const ok = !alLavoro && !hasOnline && !hasVecchio && nota === 1
    return { ok, alLavoro, hasOnline, hasVecchio, nota, testo: (body.textContent ?? '').trim().slice(0, 160) }
  `)
  check('11. da fermo nessun lavoro in corso o in attesa, mai «Online», una riga sola che lo dice', c11.ok, JSON.stringify(c11))

  // ---- Controllo 12: a computer pronto la colonna ha UNA riga che lo dice, e sta nella scheda Computer (niente bot-prep-row, niente riga «Computer» tra i lavori) ----
  const c12a = await s.eval(`
    const body = document.querySelector('[data-testid="bot-jobs"]')
    return { prep: body?.querySelectorAll('[data-testid="bot-prep-row"]').length ?? -1, computer: body?.querySelectorAll('[data-testid="bot-computer-card"], [data-testid="computer-panel"]').length ?? -1 }
  `)
  await aggiungiScheda(s, 'computer')
  await s.clic('bot-tab-computer')
  await s.attendi(`!!document.querySelector('[data-testid="bot-panel"] [data-testid="bot-tab-computer-dot"]')`, { entro: 6_000, motivo: 'lo stato del computer nella scheda Computer' })
  const c12b = await s.eval(`
    const panel = document.querySelector('[data-testid="bot-panel"]')
    const status = panel.querySelectorAll('[data-testid="bot-tab-computer-dot"]')
    return { status: status.length, testo: status[0]?.getAttribute('aria-label') ?? '', prep: panel.querySelectorAll('[data-testid="bot-prep-row"]').length }
  `)
  await s.clic('bot-tab-activity')
  await sleep(200)
  const c12 = { ok: c12a.prep === 0 && c12a.computer === 0 && c12b.status === 1 && c12b.testo.length > 0 && c12b.prep === 0, lavori: c12a, scheda: c12b }
  check('12. Computer pronto: nessuna riga tra i lavori (niente bot-prep-row); la scheda Computer lo dice una volta sola', c12.ok, JSON.stringify(c12))

  // ---- Controllo 13: i gruppi vuoti non si disegnano (ogni gruppo ha almeno una riga); con il bot fermo nessun gruppo e una riga sola; niente frasi vecchie ----
  const c13 = await s.eval(`
    const panel = document.querySelector('[data-testid="bot-panel"]')
    const body = panel?.querySelector('[data-testid="bot-jobs"]')
    const groups = [...(body?.querySelectorAll('[data-testid^="bot-group-"]') ?? [])].map((g) => ({ id: g.getAttribute('data-testid'), righe: g.querySelectorAll('[data-testid="bot-job"]').length, testo: (g.textContent ?? '').trim().slice(0, 60) }))
    const panelText = panel?.innerText ?? ''
    const hasLegacyCmd = panelText.includes('Nessun comando recente.')
    const hasLegacyTask = panelText.includes('Oggi ancora niente.')
    const hasLegacyEmpty = /nessuno recente|nessuna in programma|ancora niente/.test(panelText)
    const nota = [...(body?.querySelectorAll('[data-testid="bot-jobs-empty"]') ?? [])].filter((x) => x.textContent.includes('Qui trovi i lavori di')).length
    const ok = groups.every((g) => g.righe > 0) && groups.length === 0 && nota === 1 && !hasLegacyCmd && !hasLegacyTask && !hasLegacyEmpty
    return { ok, groups, nota, hasLegacyCmd, hasLegacyTask, hasLegacyEmpty }
  `)
  check('13. nessun gruppo vuoto (bot fermo: nessun gruppo, una riga che lo dice), niente frasi vecchie', c13.ok, JSON.stringify(c13))

  // ---- Controllo 14 (chiaro e scuro): riga selezionata col fondo --sidebar-accent e il nome normale; scheda attiva in --primary; scheda attiva senza sottolineatura ----
  const misuraC14 = () => s.eval(`
    ${COLOR_HELPERS}
    const primary = resolveVarRgba('--primary')
    const mainRow = document.querySelector('aside nav [data-agent="${ctx.mainBot.id}"]')
    const mainName = mainRow?.querySelector('[data-testid="row-name"]') ??
      [...(mainRow?.querySelectorAll('button span') ?? [])].find((sp) => (sp.textContent ?? '').trim() === ${JSON.stringify(ctx.mainName)})
    const mainCs = mainName ? getComputedStyle(mainName) : null
    const mainBg = mainRow ? getComputedStyle(mainRow).backgroundColor : null
    const sidebarOk = !!mainCs && sameRgb(toRgba(mainBg), resolveVarRgba('--sidebar-accent').rgba) && mainCs.fontWeight === '400'

    const activeTab = document.querySelector('[data-testid="bot-panel"] [role="tablist"] [role="tab"][aria-selected="true"]')
    const tabCs = activeTab ? getComputedStyle(activeTab) : null
    const tabRgba = tabCs ? toRgba(tabCs.color) : null
    // the active tab of the column (UnderlineTabs, quiet): in the foreground inside its frame — a frame on four sides, not an underline
    const foreground = resolveVarRgba('--foreground')
    const tabColorOk = !!tabCs && sameRgb(tabRgba, foreground.rgba)
    // the frame is a thin line inside the box that holds the tab and its cross (mockups of 29 December 2026): one shadow of 1 px, the same on four sides
    const tabFrame = activeTab ? getComputedStyle(activeTab.parentElement).boxShadow : ''
    const tabFrameOk = tabFrame.split(/,(?![^(]*\\))/).some((x) => {
      const m = /^(.+?) 0px 0px 0px 1px inset$/.exec(x.trim())
      return !!m && toRgba(m[1])[3] > 0
    })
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
    const panelOk = tabColorOk && tabFrameOk && noPseudo
    return {
      ok: sidebarOk && panelOk,
      sidebarOk, panelOk,
      primaryCss: primary.css,
      mainBg,
      mainWeight: mainCs?.fontWeight ?? null,
      tabColor: tabCs?.color ?? null,
      tabFrame, tabFrameOk, noPseudo
    }
  `)
  const c14Chiaro = await misuraC14()
  await s.tema('scuro')
  const c14Scuro = await misuraC14()
  await s.tema('chiaro')
  check('14. riga selezionata col fondo --sidebar-accent e nome normale; scheda attiva in primo piano dentro la sua cornice, senza sottolineatura (chiaro e scuro)', c14Chiaro.ok && c14Scuro.ok, JSON.stringify({ chiaro: c14Chiaro, scuro: c14Scuro }))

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
