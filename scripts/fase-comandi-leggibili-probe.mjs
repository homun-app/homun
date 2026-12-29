#!/usr/bin/env node
// Sonda della fase comandi leggibili (controlli 1–11 della spec, in chiaro e in
// scuro, 1440×900). Dati finti nel DB temporaneo via scene.mjs, modello finto
// su 127.0.0.1, CLI container finta.
//
//   node scripts/fase-comandi-leggibili-probe.mjs
//
import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { avviaSonda, zoneDiTrascinamento, ROOT, messaggioTentativiLocali, messaggioLlamaServer } from './lib/sonda.mjs'
import {
  preparaDeterministica, closeOverlays, OVERLAYS, ISTANTE_FERMO, aggiungiScheda,
  COMANDI_LEGGIBILI_DATI, seminaComandiLeggibili
} from './lib/scene.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { ollamaFinto } from './lib/servizio-locale-finto.mjs'

const PREFIX = 'sandbot-comandi-leggibili'
const T0 = Date.now()
const log = (...a) => console.log('[fase-comandi-leggibili]', `+${((Date.now() - T0) / 1000).toFixed(1)}s`, ...a)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let failed = 0
const check = (name, ok, detail = '') => {
  if (!ok) failed++
  log(`${ok ? 'OK ' : 'KO '} ${name}${detail ? ` — ${detail}` : ''}`)
}
const vicino = (a, b, toll) => typeof a === 'number' && typeof b === 'number' && Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= toll
const f1 = (v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v)

const modello = modelloFinto()
const servizio = ollamaFinto()
const providerPort = await modello.avvia()
const urlOllama = await servizio.avvia()

const s = await avviaSonda({
  prefix: PREFIX,
  log,
  orologioFermo: new Date(ISTANTE_FERMO).toISOString(),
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

const apriSchedaPannello = async (tabId) => {
  const aperto = await s.eval(`return !!document.querySelector('[data-testid="bot-panel"]')`)
  if (!aperto) {
    await s.clicAria('Mostra il pannello del bot')
    await s.attendi(`!!document.querySelector('[data-testid="bot-panel"]')`, { entro: 6_000, motivo: 'il pannello del bot si apra' })
  }
  // le schede oltre «Lavori» si aggiungono da «+» (e restano finché l'app non si ricarica)
  await aggiungiScheda(s, tabId.replace(/^bot-tab-/, ''))
  await s.clic(tabId)
  await s.attendiStabile('[data-testid="bot-panel"]', { entro: 4_000 }).catch(() => undefined)
}

const apriComandi = async () => {
  await apriSchedaPannello('bot-tab-computer')
  await s.attendi(`!!document.querySelector('[data-testid="computer-panel"]')`, { entro: 6_000, motivo: 'la scheda Computer si apra' })
  await s.eval(`
    const b = [...document.querySelectorAll('[data-testid="computer-panel"] header button')]
      .find((x) => (x.textContent ?? '').trim() === 'Comandi')
    b?.click()
    return !!b
  `)
  await s.attendi(`document.querySelectorAll('[data-testid="computer-panel"] [data-testid="activity-row"]').length >= 1`, { entro: 8_000, motivo: 'righe Comandi caricate' })
  await sleep(300)
}

const D = COMANDI_LEGGIBILI_DATI
const EXPECTED_DESCRIBED = [D.runningDescription, D.longDescription, D.failedDescription, D.helperDescription]
const EXPECTED_C2 = D.c2.map((c) => c.expectedLabel)

let porta = null
try {
  porta = (await s.avvia()).porta
  await s.viewport(1440, 900)
  const { ctx } = await preparaDeterministica(s, { providerPort })
  await s.rpc(`settingsSet('sandbox.mode', 'box')`)
  await s.rpc(`settingsSet('sandbox.network', 'bridge')`)
  seminaComandiLeggibili(s, ctx)
  await s.eval(`location.reload(); return true`)
  await s.attendi(`!!document.querySelector('aside nav')`, { entro: 12_000, motivo: 'app ricaricata' })
  await sleep(500)

  for (const tema of ['chiaro', 'scuro']) {
    await closeOverlays(s)
    await s.tema(tema)
    await s.clicRigaBarra(ctx.mainName)
    await sleep(250)

    // (la misura di riferimento della Libreria — il titolo di giorno «Oggi» — non c'è più: la scheda Artefatti non raggruppa per giorno)

    // Apri Computer → Comandi sul bot principale
    await apriComandi()

    // ---- Controllo 1: titoli (description + commandLabel) e nessun monospazio ----
    const c1 = await s.eval(`
      const isMono = (ff) => /mono|menlo|monaco|consolas|courier|sfmono|jetbrains|fira code/i.test(ff || '')
      const panel = document.querySelector('[data-testid="computer-panel"]')
      const rows = [...(panel?.querySelectorAll('[data-testid="activity-row"]') ?? [])]
      const titles = []
      const monoRows = []
      for (const row of rows) {
        const titleEl = row.querySelector('button > span:nth-child(2)') ?? row
        const txt = (titleEl?.textContent ?? '').trim()
        titles.push(txt)
        let hasMono = false
        let monoFont = ''
        const w = document.createTreeWalker(titleEl, NodeFilter.SHOW_TEXT)
        let n
        while ((n = w.nextNode())) {
          if (!(n.textContent ?? '').trim()) continue
          const ff = getComputedStyle(n.parentElement).fontFamily
          if (isMono(ff)) { hasMono = true; monoFont = ff; break }
        }
        if (hasMono) monoRows.push({ txt: txt.slice(0, 40), ff: monoFont })
      }
      const expDesc = ${JSON.stringify(EXPECTED_DESCRIBED)}
      const expC2 = ${JSON.stringify(EXPECTED_C2)}
      const descFound = expDesc.filter((t) => titles.includes(t))
      const c2Found = expC2.filter((t) => titles.includes(t))
      return {
        rowCount: rows.length,
        descMatched: descFound.length,
        descTotal: expDesc.length,
        descMissing: expDesc.filter((t) => !titles.includes(t)),
        c2Matched: c2Found.length,
        c2Total: expC2.length,
        c2Missing: expC2.filter((t) => !titles.includes(t)),
        monoCount: monoRows.length,
        sampleTitle: titles[0] ?? null,
        sampleMono: monoRows[0] ?? null
      }
    `)
    const c1Ok = Boolean(
      c1.rowCount >= 10 &&
      c1.descMatched === c1.descTotal &&
      c1.c2Matched === c1.c2Total &&
      c1.monoCount === 0
    )
    check(
      `1. titoli description/commandLabel e niente monospazio (${tema})`,
      c1Ok,
      `righe=${c1.rowCount} · desc=${c1.descMatched}/${c1.descTotal} · c2=${c1.c2Matched}/${c1.c2Total} · mono=${c1.monoCount}` +
      (c1.sampleMono ? ` (es. «${c1.sampleMono.txt}» ${c1.sampleMono.ff.split(',')[0]})` : '')
    )

    // ---- Controllo 2: every row carries the sign of how it went: the tick on what succeeded, «Non riuscito» in the destructive colour on what failed ----
    const c2 = await s.eval(`
      const panel = document.querySelector('[data-testid="computer-panel"]')
      const probe = document.createElement('span')
      probe.style.color = 'var(--destructive)'
      panel.appendChild(probe)
      const destructiveColor = getComputedStyle(probe).color
      probe.remove()

      const rows = [...(panel?.querySelectorAll('[data-testid="activity-row"]') ?? [])]
      const senzaSpunta = []
      let failedFound = false
      let failedStatusText = ''
      let failedHasErrore = false
      let failedColor = null
      let failedColorOk = false

      const failNeedles = [${JSON.stringify(D.failedDescription)}, 'estrai_prezzi.py']
      const runNeedles = [${JSON.stringify(D.runningDescription)}, 'annuncio-moto-guzzi-v7.html']

      for (const row of rows) {
        const full = (row.textContent ?? '')
        const isFailed = failNeedles.some((k) => full.includes(k))
        const isRunning = runNeedles.some((k) => full.includes(k))
        if (isFailed) {
          failedFound = true
          const errEl = row.querySelector('[role="img"][data-sign="failed"]')
          failedStatusText = errEl?.getAttribute('aria-label') ?? ''
          if (failedStatusText === 'Non riuscito') {
            failedHasErrore = true
            failedColor = getComputedStyle(errEl).color
            failedColorOk = failedColor === destructiveColor
          }
        } else if (!isRunning) {
          if (row.querySelector('[role="img"][data-sign="done"]')?.getAttribute('aria-label') !== 'Finito') senzaSpunta.push(full.trim().slice(0, 40))
        }
      }
      return {
        senzaSpunta,
        failedFound,
        failedStatusText,
        failedHasErrore,
        failedColor,
        destructiveColor,
        failedColorOk
      }
    `)
    const c2Ok = Boolean(
      c2.senzaSpunta.length === 0 &&
      c2.failedFound &&
      c2.failedHasErrore &&
      c2.failedColorOk
    )
    check(
      `2. la spunta sulle riuscite e il segno «Non riuscito» destructive (${tema})`,
      c2Ok,
      `riusciteSenzaSpunta=${JSON.stringify(c2.senzaSpunta)} · fallita=«${c2.failedStatusText || '(nessuno)'}» · errore=${c2.failedHasErrore} · colore=${c2.failedColor ?? 'n/a'} (atteso ${c2.destructiveColor})`
    )

    // ---- Controllo 3: the helper is said on the same line, before the time, in grey and without a pill ----
    const c3 = await s.eval(`
      const alphaOf = (bg) => {
        if (!bg || bg === 'transparent') return 0
        const m = bg.match(/rgba?\\(([^)]+)\\)/)
        if (!m) return 1
        const parts = m[1].split(/[\\s,/]+/).filter(Boolean)
        return parts.length >= 4 ? parseFloat(parts[3]) : 1
      }
      const panel = document.querySelector('[data-testid="computer-panel"]')
      const helperName = ${JSON.stringify(D.helperName)}
      const rows = [...(panel?.querySelectorAll('[data-testid="activity-row"]') ?? [])]
      const row = rows.find((r) => (r.textContent ?? '').includes(helperName))
      if (!row) return { found: false }

      const titleEl = row.querySelector('button > span:nth-child(2)')
      const whenEl = row.querySelector('button > span:nth-child(3)')
      const titleRect = titleEl?.getBoundingClientRect()

      const helperEl = row.querySelector('[data-testid="activity-author"]')
      if (helperEl?.textContent.trim() !== helperName + ',') return { found: true, helperEl: false }
      const hr = helperEl.getBoundingClientRect()
      const inWhen = Boolean(whenEl && whenEl.contains(helperEl) && /\\d/.test(whenEl.textContent.replace(helperEl.textContent, '')))
      const sameLine = Boolean(titleRect && hr.left >= titleRect.right && Math.abs((hr.top + hr.bottom) / 2 - (titleRect.top + titleRect.bottom) / 2) <= 1.5)
      // verifica nessuna pillola con sfondo non trasparente sugli antenati del nome dentro la riga
      let pillBg = null
      let cur = helperEl
      while (cur && cur !== row) {
        const bg = getComputedStyle(cur).backgroundColor
        if (alphaOf(bg) > 0.01) { pillBg = bg; break }
        cur = cur.parentElement
      }
      return {
        found: true,
        helperEl: true,
        inWhen,
        sameLine,
        pillBg
      }
    `)
    const c3Ok = Boolean(c3.found && c3.helperEl && c3.inWhen && c3.sameLine && !c3.pillBg)
    check(
      `3. aiutante sulla stessa riga, prima dell'ora, senza pillola (${tema})`,
      c3Ok,
      !c3.found
        ? 'riga aiutante non trovata'
        : `primaDellOra=${c3.inWhen} · stessaRiga=${c3.sameLine} · pillBg=${c3.pillBg ?? 'nessuno'}`
    )

    // ---- Controllo 4: gruppi «Oggi», «Ieri» e la data con le stesse misure della Libreria ----
    const c4 = await s.eval(`
      const panel = document.querySelector('[data-testid="computer-panel"]')
      const expectedDate = new Intl.DateTimeFormat('it-IT').format(${D.threeDaysAgoTs})
      const candidates = [...(panel?.querySelectorAll('p, h2, h3, h4, span, div') ?? [])]
        .filter((el) => !el.closest('header') && !el.closest('[data-testid="activity-row"]') && !el.closest('button') && el.children.length === 0)
      const measure = (el) => {
        if (!el) return null
        const cs = getComputedStyle(el)
        return {
          text: (el.textContent ?? '').trim(),
          fontSize: parseFloat(cs.fontSize),
          fontWeight: cs.fontWeight,
          color: cs.color
        }
      }
      const findExact = (txt) => candidates.find((el) => (el.textContent ?? '').trim() === txt) ?? null
      const oggi = measure(findExact('Oggi'))
      const ieri = measure(findExact('Ieri'))
      const dataEl = findExact(expectedDate) ?? candidates.find((el) => /17\\/11\\/2026|17\\s+nov/i.test((el.textContent ?? '').trim())) ?? null
      const data = measure(dataEl)
      return { expectedDate, oggi, ieri, data }
    `)
    // la scheda Artefatti della colonna non raggruppa più per giorno: resta una lista sola coi titoli di giorno, e i suoi tre titoli
    // (Oggi · Ieri · la data) devono avere UNO stile, come prima avevano quello della Libreria
    const stesso = (h) => Boolean(c4.oggi && h && vicino(h.fontSize, c4.oggi.fontSize, 0.5) && h.fontWeight === c4.oggi.fontWeight && h.color === c4.oggi.color)
    const c4Ok = Boolean(c4.oggi && stesso(c4.oggi) && stesso(c4.ieri) && stesso(c4.data))
    check(
      `4. titoli giorno Oggi/Ieri/data: uno stile solo (${tema})`,
      c4Ok,
      `Oggi=${c4.oggi ? `${f1(c4.oggi.fontSize)}px/${c4.oggi.fontWeight}/${c4.oggi.color}` : 'assente'} · ` +
      `Oggi=${c4.oggi ? `${f1(c4.oggi.fontSize)}px/${c4.oggi.fontWeight}/${c4.oggi.color}` : 'assente'} · ` +
      `Ieri=${c4.ieri ? `${f1(c4.ieri.fontSize)}px/${c4.ieri.fontWeight}/${c4.ieri.color}` : 'assente'} · ` +
      `data(${c4.expectedDate})=${c4.data ? `«${c4.data.text}» ${f1(c4.data.fontSize)}px/${c4.data.fontWeight}/${c4.data.color}` : 'assente'}`
    )

    // ---- Controllo 5: voce aperta mostra comando intero in monospazio, senza uscire dal pannello ----
    await s.eval(`
      const panel = document.querySelector('[data-testid="computer-panel"]')
      const rows = [...(panel?.querySelectorAll('[data-testid="activity-row"]') ?? [])]
      const target = rows.find((r) => {
        const t = r.textContent ?? ''
        return t.includes(${JSON.stringify(D.longDescription)}) || t.includes('ricerca-subito-v7-special.html')
      })
      target?.querySelector('button')?.click()
      return !!target
    `)
    await sleep(350)
    const c5 = await s.eval(`
      const isMono = (ff) => /mono|menlo|monaco|consolas|courier|sfmono|jetbrains|fira code/i.test(ff || '')
      const panel = document.querySelector('[data-testid="computer-panel"]')
      const botPanel = document.querySelector('[data-testid="bot-panel"]')
      const rows = [...(panel?.querySelectorAll('[data-testid="activity-row"]') ?? [])]
      const target = rows.find((r) => {
        const t = r.textContent ?? ''
        return t.includes(${JSON.stringify(D.longDescription)}) || t.includes('ricerca-subito-v7-special.html')
      })
      const detail = target?.querySelector('pre') ?? null
      const fullCmd = ${JSON.stringify(D.longCommand)}
      const detailText = detail ? (detail.textContent ?? '') : ''
      const hasFullCmd = detailText.includes(fullCmd)
      let cmdMono = false
      let cmdFont = null
      if (detail && hasFullCmd) {
        const els = [detail, ...detail.querySelectorAll('*')]
        // prende l'elemento più interno che contiene il comando intero
        let inner = null
        for (const el of els) {
          if ((el.textContent ?? '').includes(fullCmd)) inner = el
        }
        if (inner) {
          cmdFont = getComputedStyle(inner).fontFamily
          cmdMono = isMono(cmdFont)
        }
      }
      return {
        detailOpen: Boolean(detail),
        hasFullCmd,
        cmdMono,
        cmdFont: cmdFont ? cmdFont.split(',')[0] : null,
        detailTextSample: detailText.trim().slice(0, 60),
        panelScrollW: panel?.scrollWidth ?? null,
        panelClientW: panel?.clientWidth ?? null,
        botPanelScrollW: botPanel?.scrollWidth ?? null,
        botPanelClientW: botPanel?.clientWidth ?? null,
        detailScrollW: detail?.scrollWidth ?? null,
        detailClientW: detail?.clientWidth ?? null
      }
    `)
    const c5Ok = Boolean(
      c5.detailOpen &&
      c5.hasFullCmd &&
      c5.cmdMono &&
      c5.panelScrollW <= c5.panelClientW &&
      c5.botPanelScrollW <= c5.botPanelClientW &&
      c5.detailScrollW <= c5.detailClientW
    )
    check(
      `5. voce aperta comando intero mono senza overflow (${tema})`,
      c5Ok,
      `aperto=${c5.detailOpen} · comandoIntero=${c5.hasFullCmd} · mono=${c5.cmdMono} (${c5.cmdFont ?? 'n/a'}) · panel=${c5.panelScrollW}/${c5.panelClientW} · detail=${c5.detailScrollW}/${c5.detailClientW} · testo=«${c5.detailTextSample}»`
    )

    const c9 = await s.eval(`
      const rows = [...document.querySelectorAll('[data-testid="computer-panel"] [data-testid="activity-row"]')]
      return rows.map((row) => {
        // the open one has its words below: the line is its button
        const line = row.querySelector('button')
        const title = line.querySelector(':scope > span:nth-child(2)')
        const when = line.querySelector(':scope > span:nth-child(3)')
        const cs = getComputedStyle(title)
        const rr = line.getBoundingClientRect()
        const tr = title.getBoundingClientRect()
        return {
          h: rr.height,
          top: tr.top - rr.top,
          bottom: rr.bottom - tr.bottom,
          fw: cs.fontWeight, fs: parseFloat(cs.fontSize), sub: parseFloat(getComputedStyle(when).fontSize),
          helper: when.textContent.includes(${JSON.stringify(D.helperName)})
        }
      })
    `)
    const c9Ok = c9.length >= 10 && c9.filter((r) => r.helper).length === 1 && c9.every((r) =>
      vicino(r.h, 32, 0.5) && vicino(r.top, 6, 0.5) && vicino(r.bottom, 6, 0.5) &&
      r.fw === '400' && vicino(r.fs, 14, 0.5) && vicino(r.sub, 13, 0.5))
    check(`9. Comandi, una riga da 32 con titolo 14/400 e ora 13 (${tema})`, c9Ok, JSON.stringify(c9))

    const c10 = await s.eval(`
      const botPanel = document.querySelector('[data-testid="bot-panel"]')
      const panel = document.querySelector('[data-testid="computer-panel"]')
      const rows = [...(panel?.querySelectorAll('[data-testid="activity-row"]') ?? [])]
      const r = botPanel.getBoundingClientRect()
      const cs = getComputedStyle(botPanel)
      const L = r.left + (parseFloat(cs.borderLeftWidth) || 0) + 16
      // glifo di riferimento su L (G1): il primo carattere del titolo di giorno «Oggi»
      const oggi = [...(panel?.querySelectorAll('[role="tabpanel"]:not([hidden]) section > div:first-child > span') ?? [])].find((el) => !el.closest('[data-testid="activity-row"]') && (el.textContent ?? '').trim() === 'Oggi') ?? null
      let refX = null
      if (oggi) {
        const w = document.createTreeWalker(oggi, NodeFilter.SHOW_TEXT)
        let n
        while ((n = w.nextNode())) {
          const i = (n.nodeValue ?? '').search(/\\S/)
          if (i < 0) continue
          const range = document.createRange()
          range.setStart(n, i)
          range.setEnd(n, i + 1)
          const rects = range.getClientRects()
          if (rects.length > 0) { refX = rects[0].left; break }
        }
      }
      const out = []
      let maxD = 0
      rows.forEach((row, i) => {
        const sign = row.querySelector('button > span:first-child')
        const x = sign.getBoundingClientRect().left
        const d = x - L
        maxD = Math.max(maxD, Math.abs(d))
        if (Math.abs(d) > 0.5 && out.length < 4) out.push({ i, x: Math.round(x * 10) / 10, d: Math.round(d * 10) / 10 })
      })
      return { L: Math.round(L * 10) / 10, refX: refX === null ? null : Math.round(refX * 10) / 10, count: rows.length, maxD: Math.round(maxD * 10) / 10, out }
    `)
    const c10Ok = Boolean(c10.count >= 10 && c10.maxD <= 0.5 && (c10.refX === null || Math.abs(c10.refX - c10.L) <= 0.5))
    check(
      `10. segno delle righe su L (${tema})`,
      c10Ok,
      `L=${c10.L} · titolo «Oggi» x=${c10.refX} · righe=${c10.count} · max |ΔL|=${c10.maxD}` +
      (c10.out.length ? ` · fuori: ${c10.out.map((o) => `#${o.i} x=${o.x}(Δ${o.d})`).join(', ')}` : '')
    )

    // ---- Controllo 6: l'interruttore «Errori» filtra la voce fallita; con 0 errori non c'è ----
    // (dal 29/12 si chiama «Solo errori» e sta alla fine della riga del primo giorno, su R.
    // Le misure geometriche servono anche al controllo 11)
    const c6Main = await s.eval(`
      const panel = document.querySelector('[data-testid="computer-panel"]')
      const botPanel = document.querySelector('[data-testid="bot-panel"]')
      const tabpane = panel?.querySelector('[role="tabpanel"]:not([hidden])') ?? null
      const totalBefore = panel?.querySelectorAll('[data-testid="activity-row"]').length ?? 0
      // controllo 11: niente terza riga di pillole — nel corpo della scheda nessun bottone fuori dalle righe
      const thirdRow = [...(tabpane?.querySelectorAll('button') ?? [])].filter((b) => !b.closest('[data-testid="activity-row"]') && b.dataset.testid !== 'computer-activity-errors' && b.getBoundingClientRect().height > 0)
      const headBtns = [...(panel?.querySelectorAll('header button') ?? [])]
      const errBtn = tabpane?.querySelector('[data-testid="computer-activity-errors"]') ?? null
      const pills = headBtns.map((b) => b.getBoundingClientRect())
      const comandiBtn = headBtns.find((b) => (b.textContent ?? '').trim() === 'Comandi') ?? null
      // R = bordo destro delle righe: il pannello meno il posto della barra di scorrimento e gli 8 del corpo; il primo contenuto della scheda è il titolo di giorno «Oggi»
      const bpRect = botPanel?.getBoundingClientRect() ?? null
      const bpCs = botPanel ? getComputedStyle(botPanel) : null
      const scorre = tabpane?.querySelector('.panel-scroll') ?? null
      const innerRight = bpRect && bpCs ? bpRect.right - (parseFloat(bpCs.borderRightWidth) || 0) : null
      const R = innerRight !== null ? innerRight - 8 - (scorre ? scorre.offsetWidth - scorre.clientWidth : 0) : null
      const eRect = errBtn?.getBoundingClientRect() ?? null
      const cRect = comandiBtn?.closest('[role="radiogroup"]')?.getBoundingClientRect() ?? null
      const oggi = [...(tabpane?.querySelectorAll('section > div:first-child > span') ?? [])].find((el) => !el.closest('[data-testid="activity-row"]') && !el.closest('button') && (el.textContent ?? '').trim() === 'Oggi') ?? null
      const oRect = oggi?.getBoundingClientRect() ?? null
      const rd = (v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : null)
      const geom = {
        thirdRowCount: thirdRow.length,
        thirdRowTexts: thirdRow.map((b) => (b.textContent ?? '').trim()),
        headTexts: headBtns.map((b) => (b.textContent ?? '').trim()),
        errBtn: errBtn ? (errBtn.textContent ?? '').trim() : null,
        // sulla riga del primo giorno; le sotto-schede restano intere dentro il pannello
        dyDay: rd(eRect && oRect ? (eRect.top + eRect.bottom - oRect.top - oRect.bottom) / 2 : null),
        whole: innerRight !== null && pills.length > 0 && pills.every((b) => b.right <= innerRight + 0.5),
        // bordo destro su R
        dR: rd(eRect && R !== null ? eRect.right - R : null),
        // dalle sotto-schede al primo titolo di giorno
        gapPillsDay: rd(cRect && oRect ? oRect.top - cRect.bottom : null)
      }
      if (!errBtn) return { hasErrBtn: false, totalBefore, geom }
      errBtn.click()
      return { hasErrBtn: true, errBtnText: geom.errBtn, totalBefore, geom }
    `)
    let c6Filtered = null
    if (c6Main.hasErrBtn) {
      await sleep(250)
      c6Filtered = await s.eval(`
        const panel = document.querySelector('[data-testid="computer-panel"]')
        const rows = [...(panel?.querySelectorAll('[data-testid="activity-row"]') ?? [])]
        const texts = rows.map((r) => (r.textContent ?? '').trim())
        const hasFailed = texts.some((t) => t.includes(${JSON.stringify(D.failedDescription)}) || t.includes('estrai_prezzi.py'))
        // spegne l'interruttore: tornano tutte le voci («Tutto» non c'è più)
        const errBtn = panel?.querySelector('[data-testid="computer-activity-errors"]')
        const pressed = errBtn?.getAttribute('aria-pressed') ?? null
        errBtn?.click()
        return { countAfterFilter: rows.length, hasFailed, pressed }
      `)
      await sleep(200)
    }
    // 0 errori: passa al secondo bot (solo 1 comando riuscito, 0 errori) — in TUTTO il Computer
    // (header compreso) non deve esserci nessun interruttore «Errori»
    await s.clicRigaBarra(ctx.botName)
    await sleep(300)
    await apriComandi()
    const c6Zero = await s.eval(`
      const panel = document.querySelector('[data-testid="computer-panel"]')
      const rowCount = panel?.querySelectorAll('[data-testid="activity-row"]').length ?? 0
      const errBtn = [...(panel?.querySelectorAll('button') ?? [])].find((b) => /^Solo errori\\b/i.test((b.textContent ?? '').trim()))
      return { rowCount, errBtnPresentWhenZero: Boolean(errBtn) }
    `)
    // Torna al bot principale per il controllo 7 (Riepilogo)
    await s.clicRigaBarra(ctx.mainName)
    await sleep(300)
    const c6Ok = Boolean(
      c6Main.hasErrBtn &&
      c6Filtered?.countAfterFilter === 1 &&
      c6Filtered?.hasFailed &&
      c6Zero.rowCount >= 1 &&
      !c6Zero.errBtnPresentWhenZero
    )
    check(
      `6. interruttore Errori filtra le voci fallite e con 0 errori non c'è (${tema})`,
      c6Ok,
      !c6Main.hasErrBtn
        ? `interruttore Errori=assente (righe=${c6Main.totalBefore}) · 0errori: righe=${c6Zero.rowCount}, interruttore=${c6Zero.errBtnPresentWhenZero}`
        : `interruttore=«${c6Main.errBtnText}» · acceso: righe=${c6Filtered?.countAfterFilter}/${c6Main.totalBefore} (fallita=${c6Filtered?.hasFailed}) · 0errori: righe=${c6Zero.rowCount}, interruttore=${c6Zero.errBtnPresentWhenZero}`
    )

    // ---- Controllo 11 (C8): sotto-schede intere; sulla riga del primo giorno solo l'interruttore «Solo errori · 1»,
    // col bordo destro su R; acceso lascia 1 riga; con 0 errori non c'è ----
    const g11 = c6Main.geom ?? {}
    const c11Ok = Boolean(
      c6Main.hasErrBtn &&
      g11.thirdRowCount === 0 &&
      g11.errBtn === 'Solo errori · 1' &&
      g11.whole && vicino(g11.dyDay, 0, 1) &&
      g11.dR !== null && Math.abs(g11.dR) <= 0.5 &&
      vicino(g11.gapPillsDay, 17, 1) &&
      c6Filtered?.countAfterFilter === 1 &&
      c6Zero.rowCount >= 1 &&
      !c6Zero.errBtnPresentWhenZero
    )
    check(
      `11. sotto-schede intere · sulla riga del primo giorno solo l'interruttore «Solo errori · 1», bordo destro su R (${tema})`,
      c11Ok,
      `altri bottoni sopra l'elenco=${g11.thirdRowCount}${g11.thirdRowTexts?.length ? ` [${g11.thirdRowTexts.join(' · ')}]` : ''}` +
      ` · header=[${(g11.headTexts ?? []).join(' · ')}] · interruttore=${g11.errBtn ?? 'assente'}` +
      ` · sotto-schede intere=${g11.whole} · interruttore−giorno=${g11.dyDay}(0)` +
      ` · bordo destro−R=${g11.dR}(±0,5)` +
      ` · sotto-schede→«Oggi»=${g11.gapPillsDay}(17)` +
      ` · acceso: righe=${c6Filtered?.countAfterFilter}/${c6Main.totalBefore} (aria-pressed=${c6Filtered?.pressed})` +
      ` · 0 errori: righe=${c6Zero.rowCount}, interruttore=${c6Zero.errBtnPresentWhenZero}`
    )

    // (controllo 7, «Riepilogo — titoli comandi non mono e senza spunta»: la colonna non elenca più i comandi; le stesse righe
    //  sono misurate dai controlli 1, 2 e 9 in Computer › Comandi)

    // ---- Controllo 8: zone di trascinamento ----
    const zone = await zoneDiTrascinamento(s)
    const violazioni = zone?.violazioni ?? []
    check(
      `8. zone di trascinamento (${tema})`,
      violazioni.length === 0,
      `violazioni=${violazioni.length}${violazioni.length ? ` · ${JSON.stringify(violazioni.slice(0, 2)).slice(0, 200)}` : ''}`
    )
  }

  log(`fine: ${failed === 0 ? 'VERDE' : `${failed} KO`}`)
  process.exitCode = failed === 0 ? 0 : 1
} finally {
  const esito = await s.fine({ porta }).catch((e) => ({ errore: e.message }))
  modello.chiudi()
  await servizio.chiudi().catch(() => undefined)
  if (esito?.errore) log('KO pulizia:', esito.errore)
  if (esito?.tentativiLocali?.length) log('KO I1 (servizi locali veri toccati):', messaggioTentativiLocali(esito.tentativiLocali))
  if (esito?.llamaDellaCorsa?.length) log('KO I2 (llama-server rimasti vivi):', messaggioLlamaServer(esito.llamaDellaCorsa))
}
