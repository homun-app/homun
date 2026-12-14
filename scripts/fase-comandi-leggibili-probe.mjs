#!/usr/bin/env node
// Sonda della fase comandi leggibili (controlli 1–8 della spec, in chiaro e in
// scuro, 1440×900). Dati finti nel DB temporaneo via scene.mjs, modello finto
// su 127.0.0.1, CLI container finta.
//
//   node scripts/fase-comandi-leggibili-probe.mjs
//
// Le righe della scheda Comandi si prendono con [data-testid="activity-row"]:
// dalla fase stanno nella misura di FlatRow che ha la seconda riga (default),
// che non porta data-flat-row (è solo delle righe compatte). Il Riepilogo
// resta compatto: lì le righe si prendono ancora con [data-flat-row].
import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { avviaSonda, zoneDiTrascinamento, ROOT, messaggioTentativiLocali, messaggioLlamaServer } from './lib/sonda.mjs'
import {
  preparaDeterministica, closeOverlays, OVERLAYS, ISTANTE_FERMO,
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

    // Misura di riferimento dalla Libreria del pannello (titolo di data «Oggi») per il controllo 4
    await apriSchedaPannello('bot-tab-library')
    await s.attendi(`document.querySelectorAll('[data-testid="bot-library"] button').length >= 4`, { entro: 6_000, motivo: 'righe Libreria' })
    await sleep(200)
    const libDayStyle = await s.eval(`
      const root = document.querySelector('[data-testid="bot-library"]')
      const p = [...(root?.querySelectorAll('p, h2, h3, span') ?? [])]
        .find((el) => !el.closest('button') && (el.textContent ?? '').trim() === 'Oggi')
      if (!p) return null
      const cs = getComputedStyle(p)
      return {
        tag: p.tagName,
        fontSize: parseFloat(cs.fontSize),
        fontWeight: cs.fontWeight,
        color: cs.color
      }
    `)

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
        const textCol = row.querySelector('.min-w-0.flex-1')
        const titleEl = textCol?.firstElementChild ?? row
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

    // ---- Controllo 2: niente spunta sulle riuscite; riga fallita mostra «errore» destructive ----
    const c2 = await s.eval(`
      const panel = document.querySelector('[data-testid="computer-panel"]')
      const probe = document.createElement('span')
      probe.style.color = 'var(--destructive)'
      panel.appendChild(probe)
      const destructiveColor = getComputedStyle(probe).color
      probe.remove()

      const rows = [...(panel?.querySelectorAll('[data-testid="activity-row"]') ?? [])]
      let checkIconsInSucceeded = 0
      let failedFound = false
      let failedStatusText = ''
      let failedHasErrore = false
      let failedColor = null
      let failedColorOk = false

      const failNeedles = [${JSON.stringify(D.failedDescription)}, 'estrai_prezzi.py']
      const runNeedles = [${JSON.stringify(D.runningDescription)}, 'annuncio-moto-guzzi-v7.html']

      for (const row of rows) {
        const full = (row.textContent ?? '')
        const trailing = row.lastElementChild
        const isFailed = failNeedles.some((k) => full.includes(k))
        const isRunning = runNeedles.some((k) => full.includes(k))
        if (isFailed) {
          failedFound = true
          // testo nello slot trailing escluso l'orario HH:MM
          const children = trailing ? [...trailing.children] : []
          const nonTime = children.filter((el) => !/^\\d{1,2}:\\d{2}$/.test((el.textContent ?? '').trim()))
          failedStatusText = nonTime.map((el) => (el.textContent ?? '').trim()).join(' ').trim()
          const errEl = nonTime.find((el) => /\\berrore\\b/i.test((el.textContent ?? '').trim()))
          if (errEl) {
            failedHasErrore = true
            failedColor = getComputedStyle(errEl).color
            failedColorOk = failedColor === destructiveColor
          }
        } else if (!isRunning) {
          // riga riuscita: nessuna icona di spunta nello slot trailing
          const checkSvgs = trailing ? trailing.querySelectorAll('svg.lucide-check, svg') : []
          if (checkSvgs.length > 0) checkIconsInSucceeded++
        }
      }
      return {
        checkIconsInSucceeded,
        failedFound,
        failedStatusText,
        failedHasErrore,
        failedColor,
        destructiveColor,
        failedColorOk
      }
    `)
    const c2Ok = Boolean(
      c2.checkIconsInSucceeded === 0 &&
      c2.failedFound &&
      c2.failedHasErrore &&
      c2.failedColorOk
    )
    check(
      `2. niente spunta riuscite e «errore» destructive (${tema})`,
      c2Ok,
      `spunteRiuscite=${c2.checkIconsInSucceeded} · fallita=«${c2.failedStatusText || '(nessuno)'}» · errore=${c2.failedHasErrore} · colore=${c2.failedColor ?? 'n/a'} (atteso ${c2.destructiveColor})`
    )

    // ---- Controllo 3: aiutante su seconda riga e nessuna pillola con sfondo ----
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

      const textCol = row.querySelector('.min-w-0.flex-1')
      const titleEl = textCol?.firstElementChild
      const titleRect = titleEl?.getBoundingClientRect()

      // trova il nodo testuale che porta il nome dell'aiutante
      let helperEl = null
      const w = document.createTreeWalker(row, NodeFilter.SHOW_TEXT)
      let n
      while ((n = w.nextNode())) {
        if ((n.textContent ?? '').trim() === helperName) {
          helperEl = n.parentElement
          break
        }
      }
      if (!helperEl) return { found: true, helperEl: false }
      const hr = helperEl.getBoundingClientRect()
      const inTextCol = Boolean(textCol && textCol.contains(helperEl))
      const belowTitle = Boolean(titleRect && hr.top >= titleRect.bottom - 2)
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
        inTextCol,
        belowTitle,
        titleBottom: titleRect ? Math.round(titleRect.bottom) : null,
        helperTop: Math.round(hr.top),
        pillBg
      }
    `)
    const c3Ok = Boolean(c3.found && c3.helperEl && c3.inTextCol && c3.belowTitle && !c3.pillBg)
    check(
      `3. aiutante su seconda riga senza pillola (${tema})`,
      c3Ok,
      !c3.found
        ? 'riga aiutante non trovata'
        : `inTextCol=${c3.inTextCol} · sottoTitolo=${c3.belowTitle} (titleBottom=${c3.titleBottom}, helperTop=${c3.helperTop}) · pillBg=${c3.pillBg ?? 'nessuno'}`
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
    const sameAsLib = (h) => Boolean(
      h && libDayStyle &&
      vicino(h.fontSize, libDayStyle.fontSize, 0.5) &&
      h.fontWeight === libDayStyle.fontWeight &&
      h.color === libDayStyle.color
    )
    const c4Ok = Boolean(sameAsLib(c4.oggi) && sameAsLib(c4.ieri) && sameAsLib(c4.data))
    check(
      `4. titoli giorno Oggi/Ieri/data = Libreria (${tema})`,
      c4Ok,
      `libreria=${libDayStyle ? `${f1(libDayStyle.fontSize)}px/${libDayStyle.fontWeight}/${libDayStyle.color}` : 'null'} · ` +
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
      target?.click()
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
      const detail = target?.nextElementSibling ?? null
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

    // ---- Controllo 6: filtro «Errori» filtra la voce fallita; con 0 errori la pillola non c'è ----
    const c6Main = await s.eval(`
      const panel = document.querySelector('[data-testid="computer-panel"]')
      const totalBefore = panel?.querySelectorAll('[data-testid="activity-row"]').length ?? 0
      const filterBtns = [...(panel?.querySelectorAll('button') ?? [])].filter((b) => !b.closest('header') && !b.closest('[data-testid="activity-row"]'))
      const errBtn = filterBtns.find((b) => /^Errori\\b/i.test((b.textContent ?? '').trim()))
      const allBtn = filterBtns.find((b) => /^Tutto\\b/i.test((b.textContent ?? '').trim()))
      if (!errBtn) return { hasErrBtn: false, totalBefore, buttons: filterBtns.map((b) => (b.textContent ?? '').trim()) }
      const errBtnText = (errBtn.textContent ?? '').trim()
      errBtn.click()
      return { hasErrBtn: true, errBtnText, hasAllBtn: Boolean(allBtn), totalBefore }
    `)
    let c6Filtered = null
    if (c6Main.hasErrBtn) {
      await sleep(250)
      c6Filtered = await s.eval(`
        const panel = document.querySelector('[data-testid="computer-panel"]')
        const rows = [...(panel?.querySelectorAll('[data-testid="activity-row"]') ?? [])]
        const texts = rows.map((r) => (r.textContent ?? '').trim())
        const hasFailed = texts.some((t) => t.includes(${JSON.stringify(D.failedDescription)}) || t.includes('estrai_prezzi.py'))
        // torna su Tutto
        const allBtn = [...(panel?.querySelectorAll('button') ?? [])].find((b) => !b.closest('header') && !b.closest('[data-testid="activity-row"]') && /^Tutto\\b/i.test((b.textContent ?? '').trim()))
        allBtn?.click()
        return { countAfterFilter: rows.length, hasFailed }
      `)
      await sleep(200)
    }
    // 0 errori: passa al secondo bot (solo 1 comando riuscito, 0 errori)
    await s.clicRigaBarra(ctx.botName)
    await sleep(300)
    await apriComandi()
    const c6Zero = await s.eval(`
      const panel = document.querySelector('[data-testid="computer-panel"]')
      const rowCount = panel?.querySelectorAll('[data-testid="activity-row"]').length ?? 0
      const filterBtns = [...(panel?.querySelectorAll('button') ?? [])].filter((b) => !b.closest('header') && !b.closest('[data-testid="activity-row"]'))
      const errBtn = filterBtns.find((b) => /^Errori\\b/i.test((b.textContent ?? '').trim()))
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
      `6. filtro Errori e assenza pillola con 0 errori (${tema})`,
      c6Ok,
      !c6Main.hasErrBtn
        ? `pillolaErrori=assente (righe=${c6Main.totalBefore}) · 0errori: righe=${c6Zero.rowCount}, pillola=${c6Zero.errBtnPresentWhenZero}`
        : `pillola=«${c6Main.errBtnText}» · filtrate=${c6Filtered?.countAfterFilter}/${c6Main.totalBefore} (fallita=${c6Filtered?.hasFailed}) · 0errori: righe=${c6Zero.rowCount}, pillola=${c6Zero.errBtnPresentWhenZero}`
    )

    // ---- Controllo 7: Riepilogo — titoli comandi non monospazio e niente spunta ----
    await apriSchedaPannello('bot-tab-activity')
    await s.attendi(`document.querySelectorAll('section[data-testid="cd-group"][data-group="commands"] [data-flat-row]').length >= 1`, { entro: 6_000, motivo: 'righe Comandi nel Riepilogo' })
    await sleep(250)
    const c7 = await s.eval(`
      const isMono = (ff) => /mono|menlo|monaco|consolas|courier|sfmono|jetbrains|fira code/i.test(ff || '')
      const sec = document.querySelector('section[data-testid="cd-group"][data-group="commands"]')
      const rows = [...(sec?.querySelectorAll('[data-flat-row]') ?? [])]
      const titles = []
      let monoCount = 0
      let checkCount = 0
      for (const row of rows) {
        const textCol = row.querySelector('.min-w-0.flex-1')
        const titleEl = textCol?.firstElementChild ?? row
        titles.push((titleEl?.textContent ?? '').trim())
        const w = document.createTreeWalker(titleEl, NodeFilter.SHOW_TEXT)
        let n
        while ((n = w.nextNode())) {
          if (!(n.textContent ?? '').trim()) continue
          if (isMono(getComputedStyle(n.parentElement).fontFamily)) { monoCount++; break }
        }
        const trailing = row.lastElementChild
        if (trailing?.querySelector('svg.lucide-check')) checkCount++
      }
      const hasDesc = titles.includes(${JSON.stringify(D.runningDescription)}) && titles.includes(${JSON.stringify(D.longDescription)})
      const hasC2 = titles.includes('ls · subagents')
      return { rowCount: rows.length, monoCount, checkCount, hasDesc, hasC2, sample: titles[0]?.slice(0, 45) ?? null }
    `)
    const c7Ok = Boolean(c7.rowCount >= 5 && c7.monoCount === 0 && c7.checkCount === 0 && c7.hasDesc && c7.hasC2)
    check(
      `7. Riepilogo Comandi non mono e senza spunta (${tema})`,
      c7Ok,
      `righe=${c7.rowCount} · mono=${c7.monoCount} · spunte=${c7.checkCount} · desc=${c7.hasDesc} · c2=${c7.hasC2} · es=«${c7.sample}»`
    )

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
