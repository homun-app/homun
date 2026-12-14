#!/usr/bin/env node
// Sonda della fase gerarchia-pannello (G1–G7 + zoneDiTrascinamento):
// gli 11 controlli automatici della spec (9–11: le correzioni G7 della tappa 2),
// in chiaro e in scuro, a 1280×800 e 1440×900.
// Dati temporanei, modello finto su 127.0.0.1, CLI container finta con file finti,
// nessuna rete fuori da 127.0.0.1.
//
//   node scripts/fase-gerarchia-pannello-probe.mjs
import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { avviaSonda, zoneDiTrascinamento, ROOT, messaggioTentativiLocali, messaggioLlamaServer } from './lib/sonda.mjs'
import {
  preparaDeterministica,
  closeOverlays,
  OVERLAYS,
  ISTANTE_FERMO,
  GERARCHIA_FAKE_FILES,
  GERARCHIA_FAKE_LOG,
  seminaGerarchiaPannello
} from './lib/scene.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { ollamaFinto } from './lib/servizio-locale-finto.mjs'

const PREFIX = 'sandbot-gerarchia-pannello'
const T0 = Date.now()
const log = (...a) => console.log('[fase-gerarchia]', `+${((Date.now() - T0) / 1000).toFixed(1)}s`, ...a)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let failed = 0
const check = (name, ok, detail = '') => {
  if (!ok) failed++
  log(`${ok ? 'OK ' : 'KO '} ${name}${detail ? ` — ${detail}` : ''}`)
}
const vicino = (a, b, toll) =>
  typeof a === 'number' && typeof b === 'number' && Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= toll
const f1 = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10) / 10 : v)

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

// CLI container finta dentro s.tmp: delega a fake-container.mjs e risponde con
// file finti a find/realpath e log finto al comando espanso (nessun container vero)
const fakeCliSrc = join(ROOT, 'scripts', 'fake-container.mjs')
const fakeWrapperJs = join(s.tmp, 'fake-container-gerarchia.mjs')
writeFileSync(
  fakeWrapperJs,
  `import { spawnSync } from 'node:child_process'
const argv = process.argv.slice(2)
if (argv[0] === 'exec') {
  if (argv.includes('realpath')) {
    const target = argv[argv.length - 1] ?? '/box'
    process.stdout.write(target + '\\n')
    process.exit(0)
  }
  if (argv.includes('find') && argv.includes('-printf')) {
    process.stdout.write(${JSON.stringify(GERARCHIA_FAKE_FILES + '\n')})
    process.exit(0)
  }
  if (argv.some((a) => typeof a === 'string' && a.includes('/tmp/gp-out.log'))) {
    process.stdout.write(${JSON.stringify(GERARCHIA_FAKE_LOG + '\n')})
    process.exit(0)
  }
}
const r = spawnSync(process.execPath, [${JSON.stringify(fakeCliSrc)}, ...argv], { stdio: 'inherit' })
process.exit(r.status ?? 1)
`
)
const fakeCli = join(s.tmp, 'container')
const fakeCliLog = join(s.tmp, 'container.log')
writeFileSync(fakeCli, `#!/bin/sh\nexec "${process.execPath}" "${fakeWrapperJs}" "$@"\n`)
chmodSync(fakeCli, 0o755)
s.env.SANDBOT_TEST_CONTAINER_CLI = fakeCli
s.env.SANDBOT_TEST_CONTAINER_MODE = 'ready'
s.env.SANDBOT_TEST_CONTAINER_LOG = fakeCliLog
s.env.SANDBOT_TEST_CONTAINER_APP_ROOT = `${fakeCliLog}-app-root`

const DOM_HELPERS = `
  const r1 = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10) / 10 : null)
  const firstCharRect = (el) => {
    if (!el) return null
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let n
    while ((n = w.nextNode())) {
      const txt = n.nodeValue ?? ''
      const idx = txt.search(/\\S/)
      if (idx >= 0) {
        const range = document.createRange()
        range.setStart(n, idx)
        range.setEnd(n, idx + 1)
        const rects = range.getClientRects()
        if (rects.length > 0) return rects[0]
      }
    }
    return null
  }
  const lastCharRect = (el) => {
    if (!el) return null
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let n
    let last = null
    while ((n = w.nextNode())) {
      const txt = n.nodeValue ?? ''
      if (/\\S/.test(txt)) last = n
    }
    if (!last) return null
    const txt = last.nodeValue ?? ''
    let idx = txt.length - 1
    while (idx >= 0 && /\\s/.test(txt[idx])) idx--
    if (idx < 0) return null
    const range = document.createRange()
    range.setStart(last, idx)
    range.setEnd(last, idx + 1)
    const rects = range.getClientRects()
    return rects.length > 0 ? rects[rects.length - 1] : null
  }
  const toRgba = (cssColor) => {
    if (!cssColor) return null
    const c = document.createElement('canvas')
    c.width = 1; c.height = 1
    const ctx = c.getContext('2d')
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = cssColor
    ctx.fillRect(0, 0, 1, 1)
    const d = ctx.getImageData(0, 0, 1, 1).data
    return [d[0], d[1], d[2], d[3]]
  }
  const sameRgba = (a, b, tol = 2) =>
    Array.isArray(a) && Array.isArray(b) && a.length === 4 && b.length === 4 &&
    a.every((v, i) => Math.abs(v - b[i]) <= tol)
  const resolveTokenRgba = (varName) => {
    const sp = document.createElement('span')
    sp.style.color = 'var(' + varName + ')'
    document.body.appendChild(sp)
    const css = getComputedStyle(sp).color
    sp.remove()
    return { css, rgba: toRgba(css) }
  }
  const panelBounds = () => {
    const p = document.querySelector('[data-testid="bot-panel"]')
    if (!p) return null
    const r = p.getBoundingClientRect()
    const cs = getComputedStyle(p)
    const bl = parseFloat(cs.borderLeftWidth) || 0
    const br = parseFloat(cs.borderRightWidth) || 0
    const innerLeft = r.left + bl
    const innerRight = r.right - br
    return { p, r, innerLeft, innerRight, L: innerLeft + 20, R: innerRight - 20 }
  }
`

const muoviMouse = async (x, y) => {
  await s.mouse({ type: 'mouseMoved', x: Math.round(x), y: Math.round(y), button: 'none', buttons: 0 })
  await sleep(260)
}

const clicVero = async (selector) => {
  const pt = await s.eval(`
    const el = document.querySelector(${JSON.stringify(selector)})
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  `)
  if (!pt) throw new Error(`Elemento non trovato: ${selector}`)
  const x = Math.round(pt.x), y = Math.round(pt.y)
  await s.mouse({ type: 'mouseMoved', x, y, button: 'none', buttons: 0 })
  await s.mouse({ type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 })
  await s.mouse({ type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 })
}

let porta = null
try {
  porta = (await s.avvia()).porta
  await s.viewport(1440, 900)
  const { ctx } = await preparaDeterministica(s, { providerPort })
  await s.rpc(`settingsSet('sandbox.mode', 'box')`)
  await s.rpc(`settingsSet('sandbox.network', 'bridge')`)
  await seminaGerarchiaPannello(s, ctx, { urlOllama })
  await s.eval(`location.reload(); return true`)
  await s.attendi(`!!document.querySelector('aside nav')`, { entro: 12_000, motivo: 'app ricaricata' })
  await sleep(500)

  const COMBOS = [
    { tema: 'chiaro', w: 1280, h: 800 },
    { tema: 'scuro', w: 1280, h: 800 },
    { tema: 'chiaro', w: 1440, h: 900 },
    { tema: 'scuro', w: 1440, h: 900 }
  ]

  for (const { tema, w, h } of COMBOS) {
    const tag = `${tema} ${w}`
    await closeOverlays(s)
    await s.viewport(w, h)
    await s.tema(tema)
    await s.puntatoreNeutro()
    await sleep(250)

    // =========================================================================
    // CONTROLLI 1, 2, 3, 4: RIEPILOGO · COMPUTER (4 sotto-schede) · LIBRERIA
    // =========================================================================

    // --- A. Riepilogo ---
    await OVERLAYS['pannello-attivita'](s)
    await s.attendi(`!!document.querySelector('[data-testid="bot-status-box"]')`, { entro: 6_000, motivo: 'Riepilogo visibile' })
    await sleep(250)
    const riep = await s.eval(`
      ${DOM_HELPERS}
      const b = panelBounds()
      if (!b) return { motivo: 'pannello mancante' }
      const { p, innerLeft, innerRight, L, R } = b
      const head = p.querySelector('[data-col-head="pannello"]')
      const mascotSvg = head?.querySelector('[data-testid="bot-settings-trigger"] svg')
      const closeSvg = head?.querySelector('[data-testid="bot-panel-close"] svg')
      const pillBtn = head?.querySelector('[data-testid="bot-model-pill"]')
      const tablist = p.querySelector('[role="tablist"]')
      const tabs = [...(tablist?.querySelectorAll('[role="tab"]') ?? [])]
      const firstTab = tabs[0]
      const activeTab = tabs.find((t) => t.getAttribute('aria-selected') === 'true')
      const inactiveTab = tabs.find((t) => t.getAttribute('aria-selected') !== 'true')
      const statusBox = p.querySelector('[data-testid="bot-status-box"]')
      const statusText = statusBox?.querySelector('[data-testid="bot-status-text"]')
      const groups = [...p.querySelectorAll('[data-testid="cd-group"]')]

      const leftItems = []
      const rightItems = []
      const pushL = (label, val) => { if (val !== null) leftItems.push({ label, x: r1(val), fromEdge: r1(val - innerLeft), dL: r1(val - L) }) }
      const pushR = (label, val) => { if (val !== null) rightItems.push({ label, x: r1(val), fromRight: r1(innerRight - val), dR: r1(val - R) }) }

      if (mascotSvg) pushL('riepilogo:mascotte', mascotSvg.getBoundingClientRect().left)
      if (firstTab) pushL('riepilogo:scheda-1', firstCharRect(firstTab)?.left ?? null)
      if (statusText) pushL('riepilogo:stato', firstCharRect(statusText)?.left ?? null)
      if (closeSvg) pushR('riepilogo:chiudi-x', closeSvg.getBoundingClientRect().right)

      for (const g of groups) {
        const gid = g.getAttribute('data-group')
        const titleEl = g.querySelector('[data-testid="section-title-text"], [data-testid^="cd-group-title-"]')
        pushL('riepilogo:titolo-' + gid, firstCharRect(titleEl)?.left ?? null)
        const emptyEl = g.querySelector('[data-testid^="cd-group-empty-"]')
        if (emptyEl) pushR('riepilogo:vuoto-' + gid, lastCharRect(emptyEl)?.right ?? null)
        const rows = [...g.querySelectorAll('[data-testid="cd-group-row"]')]
        if (rows[0]) {
          const leadSvg = rows[0].querySelector(':scope > span:first-child svg')
          if (leadSvg) pushL('riepilogo:riga-' + gid, leadSvg.getBoundingClientRect().left)
          else pushL('riepilogo:riga-' + gid, firstCharRect(rows[0])?.left ?? null)
          const trail = rows[0].querySelector(':scope > span:last-child')
          const trailR = lastCharRect(trail)?.right ?? null
          if (trailR !== null) pushR('riepilogo:valore-' + gid, trailR)
        }
      }

      // G2 misure su Riepilogo
      const primary = resolveTokenRgba('--primary')
      const fg = resolveTokenRgba('--foreground')
      const muted = resolveTokenRgba('--muted-foreground')
      const pillTextEl = pillBtn?.querySelector('span')
      const pillCs = pillTextEl ? getComputedStyle(pillTextEl) : null
      const activeTabCs = activeTab ? getComputedStyle(activeTab) : null
      const inactiveTabCs = inactiveTab ? getComputedStyle(inactiveTab) : null
      const firstRow = p.querySelector('[data-testid="cd-group-row"]')
      const firstRowTitle = firstRow?.querySelector(':scope > span.flex-1 > span:first-child') ?? firstRow
      const firstRowTrail = firstRow?.querySelector(':scope > span:last-child span') ?? firstRow?.querySelector(':scope > span:last-child')
      const firstRowIcon = firstRow?.querySelector(':scope > span:first-child svg')

      // G3 misure verticali su Riepilogo
      const headRect = head?.getBoundingClientRect()
      const tabsWrapRect = tablist?.getBoundingClientRect()
      const statusRect = statusBox?.getBoundingClientRect()
      const firstOpenGroup = groups.find((g) => g.getAttribute('data-side-block') === 'open')
      const groupGaps = []
      const sideBlocks = [...p.querySelectorAll('[data-testid="riepilogo-root"] > [data-side-block]')]
      for (let i = 0; i < sideBlocks.length - 1; i++) {
        if (sideBlocks[i].getAttribute('data-side-block') === 'open') {
          groupGaps.push(r1(sideBlocks[i + 1].getBoundingClientRect().top - sideBlocks[i].getBoundingClientRect().bottom))
        }
      }

      return {
        innerLeft: r1(innerLeft), innerRight: r1(innerRight), L: r1(L), R: r1(R),
        leftItems, rightItems,
        g2: {
          headH: r1(headRect?.height),
          mascotW: r1(mascotSvg?.getBoundingClientRect().width),
          mascotH: r1(mascotSvg?.getBoundingClientRect().height),
          pillFs: pillCs ? r1(parseFloat(pillCs.fontSize)) : null,
          pillFw: pillCs ? parseFloat(pillCs.fontWeight) : null,
          tabsH: r1(tabsWrapRect?.height),
          tabActiveFs: activeTabCs ? r1(parseFloat(activeTabCs.fontSize)) : null,
          tabActiveFw: activeTabCs ? parseFloat(activeTabCs.fontWeight) : null,
          tabActivePrimary: activeTabCs ? sameRgba(toRgba(activeTabCs.color), primary.rgba) : false,
          tabInactiveFs: inactiveTabCs ? r1(parseFloat(inactiveTabCs.fontSize)) : null,
          tabInactiveFw: inactiveTabCs ? parseFloat(inactiveTabCs.fontWeight) : null,
          tabInactiveMuted: inactiveTabCs ? sameRgba(toRgba(inactiveTabCs.color), muted.rgba) : false,
          rowH: r1(firstRow?.getBoundingClientRect().height),
          rowTitleFs: firstRowTitle ? r1(parseFloat(getComputedStyle(firstRowTitle).fontSize)) : null,
          rowTitleFw: firstRowTitle ? parseFloat(getComputedStyle(firstRowTitle).fontWeight) : null,
          rowTitleFg: firstRowTitle ? sameRgba(toRgba(getComputedStyle(firstRowTitle).color), fg.rgba) : false,
          rowMetaFs: firstRowTrail ? r1(parseFloat(getComputedStyle(firstRowTrail).fontSize)) : null,
          rowMetaMuted: firstRowTrail ? sameRgba(toRgba(getComputedStyle(firstRowTrail).color), muted.rgba) : false,
          rowMetaTabular: firstRowTrail ? getComputedStyle(firstRowTrail).fontVariantNumeric.includes('tabular-nums') : false,
          rowIconW: r1(firstRowIcon?.getBoundingClientRect().width),
          rowIconH: r1(firstRowIcon?.getBoundingClientRect().height),
          rowIconMuted: firstRowIcon ? sameRgba(toRgba(getComputedStyle(firstRowIcon).color), muted.rgba) : false
        },
        g3: {
          headH: r1(headRect?.height),
          gapHeadTabs: headRect && tabsWrapRect ? r1(tabsWrapRect.top - headRect.bottom) : null,
          tabsH: r1(tabsWrapRect?.height),
          gapTabsStatus: tabsWrapRect && statusRect ? r1(statusRect.top - tabsWrapRect.bottom) : null,
          groupGaps,
          hasFirstOpen: !!firstOpenGroup
        }
      }
    `)

    // --- B. Libreria ---
    await s.clic('bot-tab-library')
    await s.attendi(`document.querySelectorAll('[data-testid="bot-library"] button').length >= 4`, { entro: 6_000, motivo: 'Libreria caricata' })
    await sleep(250)
    const lib = await s.eval(`
      ${DOM_HELPERS}
      const b = panelBounds()
      if (!b) return { motivo: 'pannello mancante' }
      const { p, innerLeft, innerRight, L, R } = b
      const head = p.querySelector('[data-col-head="pannello"]')
      const mascotSvg = head?.querySelector('[data-testid="bot-settings-trigger"] svg')
      const closeSvg = head?.querySelector('[data-testid="bot-panel-close"] svg')
      const tablist = p.querySelector('[role="tablist"]')
      const firstTab = tablist?.querySelector('[role="tab"]')
      const pills = [...p.querySelectorAll('[data-testid="bot-library-filters"] button')]
      const p0 = pills[0], p1 = pills[1]
      const libRoot = p.querySelector('[data-testid="bot-library"]')
      const dayGroups = [...(libRoot?.querySelectorAll(':scope > div:last-child > div') ?? [])]
      const dayTitles = dayGroups.map((g) => g.querySelector('p')).filter(Boolean)
      const rowBtns = [...(libRoot?.querySelectorAll('button') ?? [])].filter((btn) => !btn.closest('[data-testid="bot-library-filters"]'))
      const row0 = rowBtns[0]
      const row0Flat = row0?.querySelector('[data-flat-row]') ?? row0?.firstElementChild ?? row0

      const leftItems = []
      const rightItems = []
      const pushL = (label, val) => { if (val !== null) leftItems.push({ label, x: r1(val), fromEdge: r1(val - innerLeft), dL: r1(val - L) }) }
      const pushR = (label, val) => { if (val !== null) rightItems.push({ label, x: r1(val), fromRight: r1(innerRight - val), dR: r1(val - R) }) }

      if (mascotSvg) pushL('libreria:mascotte', mascotSvg.getBoundingClientRect().left)
      if (firstTab) pushL('libreria:scheda-1', firstCharRect(firstTab)?.left ?? null)
      if (p0) pushL('libreria:pillola-1', firstCharRect(p0)?.left ?? null)
      if (dayTitles[0]) pushL('libreria:giorno-1', firstCharRect(dayTitles[0])?.left ?? null)
      if (row0Flat) pushL('libreria:riga-1', firstCharRect(row0Flat)?.left ?? null)
      if (closeSvg) pushR('libreria:chiudi-x', closeSvg.getBoundingClientRect().right)
      if (row0Flat) {
        const trail = row0Flat.querySelector(':scope > span:last-child')
        pushR('libreria:pagina', lastCharRect(trail)?.right ?? null)
      }

      const muted = resolveTokenRgba('--muted-foreground')
      const fg = resolveTokenRgba('--foreground')
      const p0Cs = p0 ? getComputedStyle(p0) : null
      const p1Cs = p1 ? getComputedStyle(p1) : null
      const p0Bg = p0Cs ? toRgba(p0Cs.backgroundColor) : null
      const p1Bg = p1Cs ? toRgba(p1Cs.backgroundColor) : null
      const row0Title = row0Flat?.querySelector(':scope > span.flex-1 > span:first-child') ?? row0Flat
      const row0Trail = row0Flat?.querySelector(':scope > span:last-child span') ?? row0Flat?.querySelector(':scope > span:last-child')

      const tabsRect = tablist?.getBoundingClientRect()
      const p0Rect = p0?.getBoundingClientRect()
      const t0Rect = dayTitles[0]?.getBoundingClientRect()
      const dayGaps = []
      for (let i = 0; i < dayGroups.length - 1; i++) {
        dayGaps.push(r1(dayGroups[i + 1].getBoundingClientRect().top - dayGroups[i].getBoundingClientRect().bottom))
      }

      return {
        leftItems, rightItems,
        g2: {
          pillH: r1(p0Rect?.height),
          pillFs: p0Cs ? r1(parseFloat(p0Cs.fontSize)) : null,
          pillFw: p0Cs ? parseFloat(p0Cs.fontWeight) : null,
          pillActiveHasBg: Array.isArray(p0Bg) && p0Bg[3] > 0,
          pillInactiveTransparent: Array.isArray(p1Bg) && p1Bg[3] === 0,
          pillInactiveMuted: p1Cs ? sameRgba(toRgba(p1Cs.color), muted.rgba) : false,
          rowH: r1(row0Flat?.getBoundingClientRect().height),
          rowTitleFs: row0Title ? r1(parseFloat(getComputedStyle(row0Title).fontSize)) : null,
          rowTitleFw: row0Title ? parseFloat(getComputedStyle(row0Title).fontWeight) : null,
          rowTitleFg: row0Title ? sameRgba(toRgba(getComputedStyle(row0Title).color), fg.rgba) : false,
          rowMetaFs: row0Trail ? r1(parseFloat(getComputedStyle(row0Trail).fontSize)) : null,
          rowMetaTabular: row0Trail ? getComputedStyle(row0Trail).fontVariantNumeric.includes('tabular-nums') : false
        },
        g3: {
          gapTabsPills: tabsRect && p0Rect ? r1(p0Rect.top - tabsRect.bottom) : null,
          pillsH: r1(p0Rect?.height),
          gapPillsFirstGroup: p0Rect && t0Rect ? r1(t0Rect.top - p0Rect.bottom) : null,
          dayGaps
        }
      }
    `)

    // --- C. Computer (tutte e 4 le sotto-schede: Schermo, Terminale, File, Comandi) ---
    await s.clic('bot-tab-computer')
    await s.attendi(`document.querySelectorAll('[data-testid="computer-panel"] header button').length >= 4`, { entro: 6_000, motivo: 'Computer con 4 sotto-schede' })
    await sleep(250)

    const compSubData = {}
    for (const subLabel of ['Schermo', 'Terminale', 'File', 'Comandi']) {
      await s.eval(`
        const b = [...document.querySelectorAll('[data-testid="computer-panel"] header button')].find((x) => (x.textContent ?? '').trim() === ${JSON.stringify(subLabel)})
        b?.click()
        return !!b
      `)
      if (subLabel === 'File') {
        await s.attendi(`document.querySelectorAll('[data-testid="computer-panel"] [role="tabpanel"]:not([hidden]) [role="button"]').length >= 1`, { entro: 6_000, motivo: 'righe File' })
      } else if (subLabel === 'Comandi') {
        await s.attendi(`document.querySelectorAll('[data-testid="computer-panel"] [role="tabpanel"]:not([hidden]) [data-flat-row]').length >= 1`, { entro: 6_000, motivo: 'righe Comandi' })
      }
      await sleep(250)

      compSubData[subLabel] = await s.eval(`
        ${DOM_HELPERS}
        const b = panelBounds()
        if (!b) return { motivo: 'pannello mancante' }
        const { p, innerLeft, innerRight, L, R } = b
        const head = p.querySelector('[data-col-head="pannello"]')
        const mascotSvg = head?.querySelector('[data-testid="bot-settings-trigger"] svg')
        const closeSvg = head?.querySelector('[data-testid="bot-panel-close"] svg')
        const tablist = p.querySelector('[role="tablist"]')
        const firstTab = tablist?.querySelector('[role="tab"]')
        const pills = [...p.querySelectorAll('[data-testid="computer-panel"] header button')]
        const p0 = pills[0]
        const activePill = pills.find((x) => x.getAttribute('aria-pressed') === 'true')
        const inactivePill = pills.find((x) => x.getAttribute('aria-pressed') !== 'true')
        const panelBody = p.querySelector('[data-testid="computer-panel"] [role="tabpanel"]:not([hidden])')
        const rows = [...(panelBody?.querySelectorAll('[data-flat-row], [role="button"]') ?? [])].filter((el) => el.getBoundingClientRect().height > 0)
        const r0 = rows[0]

        // G7.2 (controllo 10): Terminale e Schermo — il primo glifo su L, l'ultimo
        // su R; il terminale (xterm) e l'immagine dello schermo sono CONTENUTI: il
        // loro bordo sinistro su L e quello destro su R (±1)
        const subId = ${JSON.stringify(subLabel.toLowerCase())}
        const g72 = { first: null, last: null, box: null }
        if (subId === 'terminale' || subId === 'schermo') {
          const root = panelBody?.firstElementChild ?? null
          const statusRow = subId === 'terminale' ? (root?.firstElementChild ?? null) : null
          const headScreen = subId === 'schermo' ? (panelBody?.querySelector('header') ?? null) : null
          const firstEl = subId === 'terminale' ? statusRow : headScreen
          const lastBtn = subId === 'terminale' ? (statusRow?.querySelector('button') ?? null) : ([...(headScreen?.querySelectorAll('button') ?? [])].at(-1) ?? null)
          const box = subId === 'terminale'
            ? (panelBody?.querySelector('.xterm') ?? null)
            : (panelBody?.querySelector('[data-testid="bot-screen-view"]') ?? panelBody?.querySelector('section > div.flex-1') ?? null)
          const fx = firstEl ? firstCharRect(firstEl)?.left ?? null : null
          if (fx !== null) g72.first = { label: subId === 'terminale' ? 'stato' : 'titolo', x: r1(fx), fromEdge: r1(fx - innerLeft), dL: r1(fx - L) }
          if (lastBtn) {
            const lr = lastCharRect(lastBtn)?.right ?? null
            const t = (lastBtn.textContent ?? '').trim()
            if (lr !== null) g72.last = { label: t, right: r1(lr), fromRight: r1(innerRight - lr), dR: r1(lr - R) }
          }
          if (box) {
            const xr = box.getBoundingClientRect()
            g72.box = { left: r1(xr.left), fromEdge: r1(xr.left - innerLeft), dL: r1(xr.left - L), right: r1(xr.right), fromRight: r1(innerRight - xr.right), dR: r1(xr.right - R), w: r1(xr.width) }
          }
        }

        const leftItems = []
        const rightItems = []
        const pushL = (label, val) => { if (val !== null) leftItems.push({ label, x: r1(val), fromEdge: r1(val - innerLeft), dL: r1(val - L) }) }
        const pushR = (label, val) => { if (val !== null) rightItems.push({ label, x: r1(val), fromRight: r1(innerRight - val), dR: r1(val - R) }) }
        const sub = ${JSON.stringify(subLabel.toLowerCase())}
        let errsInfo = { present: false, text: null }

        if (mascotSvg) pushL('computer-' + sub + ':mascotte', mascotSvg.getBoundingClientRect().left)
        if (firstTab) pushL('computer-' + sub + ':scheda-1', firstCharRect(firstTab)?.left ?? null)
        if (p0) pushL('computer-' + sub + ':pillola-1', firstCharRect(p0)?.left ?? null)
        if (closeSvg) pushR('computer-' + sub + ':chiudi-x', closeSvg.getBoundingClientRect().right)

        if (sub === 'file' || sub === 'comandi') {
          if (r0) {
            const leadSvg = r0.querySelector(':scope > span:first-child svg')
            if (leadSvg) pushL('computer-' + sub + ':riga-icona', leadSvg.getBoundingClientRect().left)
            else pushL('computer-' + sub + ':riga-testo', firstCharRect(r0)?.left ?? null)
            const trail = r0.querySelector(':scope > span:last-child')
            pushR('computer-' + sub + ':riga-dx', lastCharRect(trail)?.right ?? null)
          }
          // fase comandi leggibili (C8): l'interruttore «Errori · N» sta nella riga delle sotto-schede
          // (header), allineato a destra: il suo BORDO destro va su R (±0,5). L si misura di nuovo
          // sull'icona: 46584ef60 misurava lo slot da 32 della misura default, che metteva l'icona
          // 8 px dentro L — allentamento annullato, le righe sono tornate compatte (icona 16 su L)
          if (sub === 'comandi') {
            const errs = pills.find((x) => /^Errori\\b/.test((x.textContent ?? '').trim())) ?? null
            if (errs) pushR('computer-comandi:interruttore-errori', errs.getBoundingClientRect().right)
            errsInfo = errs ? { present: true, text: (errs.textContent ?? '').trim() } : { present: false, text: null }
          }
        }

        const muted = resolveTokenRgba('--muted-foreground')
        const fg = resolveTokenRgba('--foreground')
        const actCs = activePill ? getComputedStyle(activePill) : null
        const inactCs = inactivePill ? getComputedStyle(inactivePill) : null
        const actBg = actCs ? toRgba(actCs.backgroundColor) : null
        const inactBg = inactCs ? toRgba(inactCs.backgroundColor) : null
        const r0Title = r0?.querySelector(':scope > span.flex-1 > span:first-child') ?? r0
        const r0Trail = r0?.querySelector(':scope > span:last-child span:last-child') ?? r0?.querySelector(':scope > span:last-child')
        const r0Icon = r0?.querySelector(':scope > span:first-child svg')
        const tabsRect = tablist?.getBoundingClientRect()
        const p0Rect = p0?.getBoundingClientRect()
        const r0Rect = r0?.getBoundingClientRect()
        // fase comandi leggibili (C8): il primo contenuto della scheda — il titolo di giorno («Oggi»), o
        // la prima riga se non ci sono gruppi: fra le pillole e lui valgono i 16 di G3
        const firstContent = [...(panelBody?.querySelectorAll('[data-flat-row], p') ?? [])].find((el) =>
          (el.matches('[data-flat-row]') || (!el.closest('[data-flat-row]') && !el.closest('button') && (el.textContent ?? '').trim().length > 0)) &&
          el.getBoundingClientRect().height > 0
        ) ?? null
        const firstContentRect = firstContent?.getBoundingClientRect() ?? null

        return {
          leftItems, rightItems,
          g2: {
            pillH: r1(p0Rect?.height),
            pillFs: actCs ? r1(parseFloat(actCs.fontSize)) : null,
            pillFw: actCs ? parseFloat(actCs.fontWeight) : null,
            pillActiveHasBg: Array.isArray(actBg) && actBg[3] > 0,
            pillInactiveTransparent: Array.isArray(inactBg) && inactBg[3] === 0,
            pillInactiveMuted: inactCs ? sameRgba(toRgba(inactCs.color), muted.rgba) : false,
            rowH: r1(r0Rect?.height),
            rowTitleFs: r0Title ? r1(parseFloat(getComputedStyle(r0Title).fontSize)) : null,
            rowTitleFw: r0Title ? parseFloat(getComputedStyle(r0Title).fontWeight) : null,
            rowTitleFg: r0Title ? sameRgba(toRgba(getComputedStyle(r0Title).color), fg.rgba) : false,
            rowMetaFs: r0Trail ? r1(parseFloat(getComputedStyle(r0Trail).fontSize)) : null,
            rowMetaTabular: r0Trail ? getComputedStyle(r0Trail).fontVariantNumeric.includes('tabular-nums') : false,
            rowIconW: r1(r0Icon?.getBoundingClientRect().width),
            rowIconH: r1(r0Icon?.getBoundingClientRect().height),
            rowIconMuted: r0Icon ? sameRgba(toRgba(getComputedStyle(r0Icon).color), muted.rgba) : false
          },
          // fase comandi leggibili (C8): la riga a DUE linee (chi ha fatto il comando) è alta quanto il
          // contenuto, con lo stesso padding sopra e sotto
          twoLine: (() => {
            if (sub !== 'comandi') return null
            const row = rows.find((el) => (el.querySelector(':scope > span.min-w-0.flex-1')?.children.length ?? 0) >= 2) ?? null
            if (!row) return { assente: true, debug: rows.map((el) => (el.textContent ?? '').trim().slice(0, 44) + '|' + (el.querySelector(':scope > span.min-w-0.flex-1')?.children.length ?? -1)) }
            const rr = row.getBoundingClientRect()
            const col = row.querySelector(':scope > span.min-w-0.flex-1')
            const title = col.children[0]
            const last = col.children[col.children.length - 1]
            return {
              h: r1(rr.height),
              padTop: r1(title.getBoundingClientRect().top - rr.top),
              padBottom: r1(rr.bottom - last.getBoundingClientRect().bottom),
              contentH: r1(col.getBoundingClientRect().height),
              titleFw: parseFloat(getComputedStyle(title).fontWeight),
              subFs: r1(parseFloat(getComputedStyle(last).fontSize))
            }
          })(),
          g3: {
            gapTabsPills: tabsRect && p0Rect ? r1(p0Rect.top - tabsRect.bottom) : null,
            pillsH: r1(p0Rect?.height),
            // fase comandi leggibili (C8): 16 fra le pillole e il primo TITOLO DI GIORNO, o la prima riga
            // se non ci sono gruppi (prima di 46584ef60: 16 fino alla prima riga, quando non c'erano i giorni)
            gapPillsFirstRow: p0Rect && firstContentRect ? r1(firstContentRect.top - p0Rect.bottom) : null
          },
          errs: errsInfo,
          g72
        }
      `)
    }

    // ---- Valutazione Controllo 1 (G1 sinistra) e Controllo 2 (G1 destra) ----
    const allLeft = [
      ...(riep.leftItems ?? []),
      ...(lib.leftItems ?? []),
      ...Object.values(compSubData).flatMap((d) => d.leftItems ?? [])
    ]
    const allRight = [
      ...(riep.rightItems ?? []),
      ...(lib.rightItems ?? []),
      ...Object.values(compSubData).flatMap((d) => d.rightItems ?? [])
    ]
    // Raggruppa per vista per spread max - min (perché Computer ha larghezza diversa da Riepilogo/Libreria!)
    const views = [
      { name: 'Riepilogo', L: riep.leftItems ?? [], R: riep.rightItems ?? [] },
      { name: 'Libreria', L: lib.leftItems ?? [], R: lib.rightItems ?? [] },
      ...Object.entries(compSubData).map(([k, v]) => ({ name: `Computer/${k}`, L: v.leftItems ?? [], R: v.rightItems ?? [] }))
    ]
    const spreadOf = (arr, field) => {
      if (arr.length === 0) return null
      const vals = arr.map((i) => i[field])
      return f1(Math.max(...vals) - Math.min(...vals))
    }
    const g1LeftBad = []
    for (const v of views) {
      const sp = spreadOf(v.L, 'fromEdge')
      const outL = v.L.filter((i) => Math.abs(i.dL) > 0.5)
      if (sp === null || sp > 1 || outL.length > 0) {
        g1LeftBad.push(`${v.name}(spread=${sp} out=[${outL.map((i) => `${i.label}:${i.fromEdge}px(Δ${i.dL})`).join(',')}])`)
      }
    }
    if (tema === 'chiaro' && w === 1280) {
      log('TABELLA X SINISTRA (1280 chiaro):')
      for (const i of allLeft) log(`  L | ${i.label.padEnd(28)} | x=${String(i.x).padStart(6)} | dal bordo=${String(i.fromEdge).padStart(5)} | ΔL=${i.dL}`)
      log('TABELLA X DESTRA (1280 chiaro):')
      for (const i of allRight) log(`  R | ${i.label.padEnd(28)} | x=${String(i.x).padStart(6)} | dal bordo dx=${String(i.fromRight).padStart(5)} | ΔR=${i.dR}`)
    }
    check(
      `1. G1 linea sinistra L (${tag})`,
      g1LeftBad.length === 0,
      g1LeftBad.length === 0
        ? `tutte le 6 viste su L=20±0.5 (max spread=${Math.max(...views.map((v) => spreadOf(v.L, 'fromEdge') ?? 0))}px)`
        : g1LeftBad.join(' · ')
    )

    const g1RightBad = []
    for (const v of views) {
      const sp = spreadOf(v.R, 'fromRight')
      const outR = v.R.filter((i) => Math.abs(i.dR) > 0.5)
      if (sp === null || sp > 1 || outR.length > 0) {
        g1RightBad.push(`${v.name}(spread=${sp} out=[${outR.map((i) => `${i.label}:${i.fromRight}px(Δ${i.dR})`).join(',')}])`)
      }
    }
    // fase comandi leggibili (C8): l'interruttore «Errori · N» sta nella riga delle sotto-schede con il
    // bordo destro su R (±0,5) — la scena ha un comando fallito, quindi deve esserci
    if (!compSubData.Comandi?.errs?.present) g1RightBad.push('Computer/Comandi(interruttore «Errori» assente)')
    check(
      `2. G1 linea destra R (${tag})`,
      g1RightBad.length === 0,
      g1RightBad.length === 0
        ? `tutte le 6 viste su R=20±0.5 (max spread=${Math.max(...views.map((v) => spreadOf(v.R, 'fromRight') ?? 0))}px)`
        : g1RightBad.join(' · ')
    )

    // ---- Valutazione Controllo 3 (G2 gerarchia livelli) ----
    const g2Bad = []
    const rg2 = riep.g2 ?? {}
    const lg2 = lib.g2 ?? {}
    const cg2Cmd = compSubData.Comandi?.g2 ?? {}
    const cg2File = compSubData.File?.g2 ?? {}
    if (!vicino(rg2.headH, 48, 0.5)) g2Bad.push(`botRowH=${rg2.headH}(48)`)
    if (!vicino(rg2.mascotW, 20, 0.5) || !vicino(rg2.mascotH, 20, 0.5)) g2Bad.push(`mascot=${rg2.mascotW}x${rg2.mascotH}(20)`)
    if (!vicino(rg2.pillFs, 13, 0.5) || rg2.pillFw !== 500) g2Bad.push(`modelPill=${rg2.pillFs}/${rg2.pillFw}(13/500)`)
    if (!vicino(rg2.tabsH, 36, 0.5)) g2Bad.push(`tabsH=${rg2.tabsH}(36)`)
    if (!vicino(rg2.tabActiveFs, 14, 0.5) || rg2.tabActiveFw !== 500 || !rg2.tabActivePrimary) g2Bad.push(`tabAct=${rg2.tabActiveFs}/${rg2.tabActiveFw}/pri=${rg2.tabActivePrimary}`)
    if (!vicino(rg2.tabInactiveFs, 14, 0.5) || rg2.tabInactiveFw !== 500 || !rg2.tabInactiveMuted) g2Bad.push(`tabInact=${rg2.tabInactiveFs}/${rg2.tabInactiveFw}/mut=${rg2.tabInactiveMuted}`)
    for (const [lbl, pg] of [['lib', lg2], ['comp', cg2Cmd]]) {
      if (!vicino(pg.pillH, 28, 0.5)) g2Bad.push(`${lbl}PillH=${pg.pillH}(28)`)
      if (!vicino(pg.pillFs, 13, 0.5) || pg.pillFw !== 500) g2Bad.push(`${lbl}Pill=${pg.pillFs}/${pg.pillFw}(13/500)`)
      if (!(pg.pillFs < rg2.tabActiveFs)) g2Bad.push(`${lbl}PillFs(${pg.pillFs})!<tabFs(${rg2.tabActiveFs})`)
      if (!pg.pillActiveHasBg || !pg.pillInactiveTransparent || !pg.pillInactiveMuted) g2Bad.push(`${lbl}PillStyle(actBg=${pg.pillActiveHasBg},inactTr=${pg.pillInactiveTransparent},mut=${pg.pillInactiveMuted})`)
    }
    // fase comandi leggibili (C8): 46584ef60 misurava le righe Comandi a 56 e titolo 500 (la misura
    // default di FlatRow, con aria vuota) — allentamento annullato: 36 e 400 come tutte le righe del pannello
    for (const [lbl, rg] of [['riep', rg2], ['lib', lg2], ['cmd', cg2Cmd], ['file', cg2File]]) {
      if (!vicino(rg.rowH, 36, 0.5)) g2Bad.push(`${lbl}RowH=${rg.rowH}(36)`)
      if (!vicino(rg.rowTitleFs, 14, 0.5) || rg.rowTitleFw !== 400 || !rg.rowTitleFg) g2Bad.push(`${lbl}RowTitle=${rg.rowTitleFs}/${rg.rowTitleFw}/fg=${rg.rowTitleFg}`)
      if (!vicino(rg.rowMetaFs, 12, 0.5) || !rg.rowMetaTabular) g2Bad.push(`${lbl}RowMeta=${rg.rowMetaFs}/tab=${rg.rowMetaTabular}`)
      if (lbl !== 'lib' && (!vicino(rg.rowIconW, 16, 0.5) || !vicino(rg.rowIconH, 16, 0.5) || !rg.rowIconMuted)) {
        g2Bad.push(`${lbl}Icon=${rg.rowIconW}x${rg.rowIconH}/mut=${rg.rowIconMuted}`)
      }
    }
    // fase comandi leggibili (C8 — l'unica aggiunta): la riga a DUE linee (chi ha fatto il comando) è
    // alta quanto il contenuto, con lo stesso padding sopra e sotto (±0,5) e il titolo a 400
    const tl = compSubData.Comandi?.twoLine ?? null
    const tlTxt = tl?.assente ? `assente ${JSON.stringify(tl.debug)}` : tl ? `${tl.h}=${tl.contentH}+${tl.padTop}+${tl.padBottom}` : 'assente'
    if (!tl || tl.assente || tl.padTop < 4 || !vicino(tl.padTop, tl.padBottom, 0.5) || !vicino(tl.h, tl.contentH + tl.padTop + tl.padBottom, 0.5) || tl.titleFw !== 400) {
      g2Bad.push(`cmdTwoLine=${tlTxt}/fw=${tl?.titleFw}(contenuto, padding uguale, 400)`)
    }
    check(
      `3. G2 gerarchia livelli (${tag})`,
      g2Bad.length === 0,
      g2Bad.length === 0
        ? `botRow=48 mascot=20 pillMod=13/500 tabs=36(14/500) pills=28(13/500) rows=36(14/400,meta=12 tabular,icon=16) · Comandi 2 linee=${tlTxt}`
        : g2Bad.join(' · ')
    )

    // ---- Valutazione Controllo 4 (G3 spazi verticali) ----
    const g3Bad = []
    const rg3 = riep.g3 ?? {}
    const lg3 = lib.g3 ?? {}
    const cg3 = compSubData.Comandi?.g3 ?? {}
    if (!vicino(rg3.headH, 48, 0.5)) g3Bad.push(`headH=${rg3.headH}(48)`)
    if (!vicino(rg3.gapHeadTabs, 0, 0.5)) g3Bad.push(`head→tabs=${rg3.gapHeadTabs}(0)`)
    if (!vicino(rg3.tabsH, 36, 0.5)) g3Bad.push(`tabsH=${rg3.tabsH}(36)`)
    if (!vicino(rg3.gapTabsStatus, 16, 0.5)) g3Bad.push(`tabs→status=${rg3.gapTabsStatus}(16)`)
    if (!(rg3.groupGaps?.length >= 2) || !rg3.groupGaps.every((v) => vicino(v, 12, 0.5))) g3Bad.push(`riepGaps=[${(rg3.groupGaps ?? []).join(',')}](12)`)
    if (!vicino(lg3.gapTabsPills, 12, 0.5)) g3Bad.push(`libTabs→pills=${lg3.gapTabsPills}(12)`)
    if (!vicino(lg3.pillsH, 28, 0.5)) g3Bad.push(`libPillsH=${lg3.pillsH}(28)`)
    if (!vicino(lg3.gapPillsFirstGroup, 16, 0.5)) g3Bad.push(`libPills→grp=${lg3.gapPillsFirstGroup}(16)`)
    if (!(lg3.dayGaps?.length >= 1) || !lg3.dayGaps.every((v) => vicino(v, 12, 0.5))) g3Bad.push(`libDayGaps=[${(lg3.dayGaps ?? []).join(',')}](12)`)
    if (!vicino(cg3.gapTabsPills, 12, 0.5)) g3Bad.push(`compTabs→pills=${cg3.gapTabsPills}(12)`)
    if (!vicino(cg3.pillsH, 28, 0.5)) g3Bad.push(`compPillsH=${cg3.pillsH}(28)`)
    // fase comandi leggibili (C8): 16 fra le pillole e il primo titolo di giorno (o la prima riga) —
    // 46584ef60 misurava 88 (88 = filtro 16·28·16 + giorno 16·12): la terza riga di pillole non c'è più
    if (!vicino(cg3.gapPillsFirstRow, 16, 0.5)) g3Bad.push(`compPills→primo=${cg3.gapPillsFirstRow}(16)`)
    check(
      `4. G3 spazi verticali (${tag})`,
      g3Bad.length === 0,
      g3Bad.length === 0
        ? `48→0→36 · riep:16/[${rg3.groupGaps.join(',')}] · lib:12→28→16/[${lg3.dayGaps.join(',')}] · comp:12→28→16`
        : g3Bad.join(' · ')
    )

    // =========================================================================
    // CONTROLLO 6 (G5): voce aperta nei Comandi (siamo già su Computer › Comandi)
    // =========================================================================
    await s.eval(`document.querySelector('[data-testid="computer-panel"] [role="tabpanel"]:not([hidden]) [data-flat-row]')?.click(); return true`)
    await s.attendi(`!!document.querySelector('[data-testid="computer-panel"] [role="tabpanel"]:not([hidden]) pre')`, { entro: 6_000, motivo: 'dettaglio comando aperto' })
    await sleep(250)
    const g5 = await s.eval(`
      ${DOM_HELPERS}
      const b = panelBounds()
      if (!b) return { motivo: 'pannello mancante' }
      const { L, R } = b
      const pane = document.querySelector('[data-testid="computer-panel"] [role="tabpanel"]:not([hidden])')
      const rows = [...(pane?.querySelectorAll('[data-flat-row]') ?? [])]
      const row0 = rows[0]
      const row1 = rows[1]
      const pre = pane?.querySelector('pre')
      const detail = pre?.closest('[data-flat-row-detail]') ?? pre?.parentElement
      if (!row0 || !row1 || !pre || !detail) return { motivo: 'elementi G5 mancanti' }
      const r0Rect = row0.getBoundingClientRect()
      const rBRect = row1.getBoundingClientRect()
      const detRect = detail.getBoundingClientRect()
      const rowTitle = row0.querySelector(':scope > span.flex-1 > span:first-child') ?? row0
      const rowTextX = firstCharRect(rowTitle)?.left ?? null
      const detTextX = firstCharRect(pre)?.left ?? null
      const nextItemTop = row1.parentElement ? row1.parentElement.getBoundingClientRect().top : rBRect.top
      return {
        gapTop: r1(detRect.top - r0Rect.bottom),
        rowTextX: r1(rowTextX),
        detTextX: r1(detTextX),
        dxText: rowTextX !== null && detTextX !== null ? r1(Math.abs(detTextX - rowTextX)) : null,
        bgLeft: r1(detRect.left),
        expectedBgLeft: r1(L - 8),
        dBgLeft: r1(detRect.left - (L - 8)),
        bgRight: r1(detRect.right),
        expectedBgRight: r1(R),
        dBgRight: r1(detRect.right - R),
        gapBottom: r1(nextItemTop - detRect.bottom),
        gapBottomRow: r1(rBRect.top - detRect.bottom)
      }
    `)
    const g5Ok = Boolean(
      !g5.motivo &&
      vicino(g5.gapTop, 4, 0.5) &&
      g5.dxText !== null && g5.dxText <= 0.5 &&
      vicino(g5.dBgLeft, 0, 0.5) &&
      vicino(g5.dBgRight, 0, 0.5) &&
      vicino(g5.gapBottom, 8, 1)
    )
    check(
      `6. G5 dettaglio voce aperta (${tag})`,
      g5Ok,
      g5.motivo
        ? g5.motivo
        : `gapTop=${g5.gapTop}(4) dxText=${g5.dxText}(≤0.5, row=${g5.rowTextX} det=${g5.detTextX}) ΔbgL=${g5.dBgLeft}(0) ΔbgR=${g5.dBgRight}(0) gapBot=${g5.gapBottom}(8)`
    )

    // =========================================================================
    // CONTROLLO 5 (G4): menu contestuale ⋯ e menu del modello
    // =========================================================================
    await closeOverlays(s)
    await OVERLAYS['pannello-menu-altro'](s)
    await sleep(250)
    const g4Altro = await s.eval(`
      ${DOM_HELPERS}
      const btn = document.querySelector('[data-testid="bot-panel-menu"]')
      const menu = [...document.querySelectorAll('[data-slot="dropdown-menu-content"]')].find((el) => el.getClientRects().length > 0)
      if (!btn || !menu) return { motivo: 'menu ⋯ non aperto', hasBtn: !!btn, hasMenu: !!menu }
      const br = btn.getBoundingClientRect()
      const mr = menu.getBoundingClientRect()
      const cs = getComputedStyle(menu)
      const items = [...menu.querySelectorAll('[data-slot="dropdown-menu-item"]')]
      return {
        dRight: r1(Math.abs(mr.right - br.right)),
        dy: r1(mr.top - br.bottom),
        padL: r1(parseFloat(cs.paddingLeft)),
        padR: r1(parseFloat(cs.paddingRight)),
        itemHs: items.map((i) => r1(i.getBoundingClientRect().height))
      }
    `)
    await closeOverlays(s)

    await OVERLAYS['pannello-menu-modello'](s)
    await sleep(350)
    // G7.1: il menu del modello è il popover dello STESSO ModelSelect (data-slot
    // suo); il DropdownMenu della tappa 1 resta riconosciuto (la sonda l'ha vista verde così)
    const g4Modello = await s.eval(`
      ${DOM_HELPERS}
      const pill = document.querySelector('[data-testid="bot-model-pill"]')
      if (!pill) return { motivo: 'pillola mancante' }
      const menu = [...document.querySelectorAll('[data-testid="bot-model-menu"][data-slot="dropdown-menu-content"]')].find((el) => el.getClientRects().length > 0)
        ?? document.querySelector('[data-slot="model-select-popover"]')
      if (!menu) return { motivo: 'menu del modello non aperto' }
      const isPopover = menu.matches('[data-slot="model-select-popover"]')
      const pr = pill.getBoundingClientRect()
      const mr = menu.getBoundingClientRect()
      const cs = getComputedStyle(menu)
      const items = [...menu.querySelectorAll(isPopover ? '[role="option"]' : '[data-slot="dropdown-menu-item"]')]
      const labels = [...menu.querySelectorAll(isPopover ? '[role="group"] > p' : '[data-slot="dropdown-menu-label"]')]
      const labelOk = labels.length >= 1 && labels.every((l) => {
        const lcs = getComputedStyle(l)
        return Math.abs(parseFloat(lcs.fontSize) - 11) <= 0.5 && lcs.textTransform === 'uppercase'
      })
      return {
        isDropdown: !isPopover,
        isPopover,
        dLeft: r1(Math.abs(mr.left - pr.left)),
        dy: r1(mr.top - pr.bottom),
        padL: r1(parseFloat(cs.paddingLeft)),
        padR: r1(parseFloat(cs.paddingRight)),
        itemHs: items.map((i) => r1(i.getBoundingClientRect().height)),
        labelCount: labels.length,
        labelOk
      }
    `)
    await closeOverlays(s)

    const g4AltroOk = Boolean(
      !g4Altro.motivo &&
      g4Altro.dRight <= 1 &&
      vicino(g4Altro.dy, 4, 1) &&
      vicino(g4Altro.padL, 8, 1) && vicino(g4Altro.padR, 8, 1) &&
      g4Altro.itemHs.length >= 3 && g4Altro.itemHs.every((v) => vicino(v, 32, 1))
    )
    const g4ModelloOk = Boolean(
      !g4Modello.motivo &&
      (g4Modello.isDropdown || g4Modello.isPopover) &&
      g4Modello.dLeft <= 1 &&
      vicino(g4Modello.dy, 4, 1) &&
      vicino(g4Modello.padL, 8, 1) && vicino(g4Modello.padR, 8, 1) &&
      g4Modello.itemHs.length >= 2 && g4Modello.itemHs.every((v) => vicino(v, 32, 1)) &&
      g4Modello.labelOk
    )
    check(
      `5. G4 menu ⋯ e menu modello (${tag})`,
      g4AltroOk && g4ModelloOk,
      `altro=${JSON.stringify(g4Altro)} · modello=${JSON.stringify(g4Modello)}`
    )

    // =========================================================================
    // CONTROLLO 9 (G7.1): la pillola apre lo STESSO ModelSelect — ricerca, UN
    // elenco di modelli solo, popover ancorato alla pillola, nessun dialogo
    // =========================================================================
    await OVERLAYS['pannello-menu-modello'](s)
    await sleep(350)
    const g71a = await s.eval(`
      ${DOM_HELPERS}
      const p = document.querySelector('[data-testid="bot-panel"]')
      const pill = document.querySelector('[data-testid="bot-model-pill"]')
      if (!p || !pill) return { motivo: 'pillola mancante' }
      const search = [...document.querySelectorAll('input[role="combobox"]')].find((i) => i.placeholder === 'Cerca un modello o un provider' && i.getClientRects().length > 0) ?? null
      const pop = document.querySelector('[data-slot="model-select-popover"]')
      const oldMenu = [...document.querySelectorAll('[data-testid="bot-model-menu"]')].find((el) => el.getClientRects().length > 0) ?? null
      const pr = pill.getBoundingClientRect()
      const mr = (pop ?? oldMenu)?.getBoundingClientRect()
      const listsInPanel = [...p.querySelectorAll('[role="listbox"]')].filter((el) => el.getClientRects().length > 0)
      const oldMenus = document.querySelectorAll('[data-testid="bot-model-menu"]').length
      const dialog = [...document.querySelectorAll('[role="dialog"]')].find((el) => el.getClientRects().length > 0 && el.querySelector('input[role="combobox"], [data-testid="bot-model-menu"]')) ?? null
      return {
        hasSearch: !!search,
        searchInPanel: !!search && p.contains(search),
        listsInPanel: listsInPanel.length,
        oldMenus,
        hasDialog: !!dialog,
        dLeft: mr ? r1(Math.abs(mr.left - pr.left)) : null,
        dy: mr ? r1(mr.top - pr.bottom) : null,
        popoverW: pop ? r1(pop.getBoundingClientRect().width) : null
      }
    `)
    let g71b = { motivo: 'ricerca assente: non si scrive' }
    if (!g71a.motivo && g71a.hasSearch) {
      await s.scrivi('[data-slot="model-select-popover"] input[role="combobox"]', 'piccolo')
      await sleep(250)
      g71b = await s.eval(`
        const pop = document.querySelector('[data-slot="model-select-popover"]')
        // i MODELLI sono le voci dentro i gruppi dei provider; «Come gli altri» (e «Nessuno») sono
        // le opzioni d'uso e restano SEMPRE in cima, anche durante la ricerca (I1.3): si contano a parte
        const options = [...(pop?.querySelectorAll('[role="group"] [role="option"]') ?? [])].map((o) => (o.textContent ?? '').replace(/\\s+/g, ' ').trim())
        const useOptions = [...(pop?.querySelectorAll('[role="option"]') ?? [])].filter((o) => !o.closest('[role="group"]')).map((o) => (o.textContent ?? '').replace(/\\s+/g, ' ').trim())
        const groups = [...(pop?.querySelectorAll('[role="group"] > p') ?? [])].map((g) => (g.textContent ?? '').trim())
        const connects = [...(pop?.querySelectorAll('[data-testid^="connect-row-"]') ?? [])].length
        return { options, useOptions, groups, connects }
      `)
    }
    await closeOverlays(s)
    const g71Ok = Boolean(
      !g71a.motivo && g71a.hasSearch && g71a.searchInPanel &&
      g71a.listsInPanel + g71a.oldMenus === 1 && !g71a.hasDialog &&
      g71a.dLeft !== null && g71a.dLeft <= 1 && vicino(g71a.dy, 4, 1) &&
      Array.isArray(g71b.options) && g71b.options.length === 1 && g71b.options[0] === 'prova:piccolo (1B)'
    )
    check(
      `9. G7.1 pillola → STESSO ModelSelect, ricerca, un elenco, ancorato (${tag})`,
      g71Ok,
      `aperto=${JSON.stringify(g71a)} · dopo «piccolo»=${JSON.stringify(g71b)}`
    )

    // =========================================================================
    // CONTROLLO 10 (G7.2): Terminale e Schermo del Computer su L e R
    // =========================================================================
    const g72Parts = []
    let g72Ok = true
    for (const subLabel of ['Terminale', 'Schermo']) {
      const g = compSubData[subLabel]?.g72 ?? {}
      const parts = []
      if (g.first) {
        parts.push(`primo «${g.first.label}» dal bordo=${g.first.fromEdge} ΔL=${g.first.dL}`)
        if (Math.abs(g.first.dL) > 1) g72Ok = false
      } else { parts.push('primo glifo mancante'); g72Ok = false }
      if (g.last) {
        parts.push(`ultimo «${g.last.label}» dal bordo dx=${g.last.fromRight} ΔR=${g.last.dR}`)
        if (Math.abs(g.last.dR) > 1) g72Ok = false
      }
      if (g.box) {
        parts.push(`contenuto bordo sx=${g.box.fromEdge} ΔL=${g.box.dL} · bordo dx=${g.box.fromRight} ΔR=${g.box.dR} (largo ${g.box.w})`)
        if (!(Math.abs(g.box.dL) <= 1 && Math.abs(g.box.dR) <= 1)) g72Ok = false
      } else { parts.push('contenuto (xterm/immagine) mancante'); g72Ok = false }
      g72Parts.push(`${subLabel}[${parts.join(' · ')}]`)
    }
    check(`10. G7.2 Terminale e Schermo su L e R (${tag})`, g72Ok, g72Parts.join(' '))

    // =========================================================================
    // CONTROLLO 7: zoneDiTrascinamento (nessuna regressione)
    // =========================================================================
    await OVERLAYS['pannello-attivita'](s)
    await sleep(200)
    const zone = await zoneDiTrascinamento(s)
    const vZone = zone.violazioni ?? []
    check(
      `7. zoneDiTrascinamento (${tag})`,
      vZone.length === 0,
      `violazioni=${vZone.length}${vZone.length ? ` ${JSON.stringify(vZone.slice(0, 3))}` : ''}`
    )
    await closeOverlays(s)

    // =========================================================================
    // CONTROLLO 8 (G6): gruppo «avvii automatici» in chat + hover Disclosure
    // =========================================================================
    await s.attendi(`!!document.querySelector('[data-testid="system-events-group"]')`, { entro: 6_000, motivo: 'gruppo avvii automatici visibile' })
    await s.eval(`document.querySelector('[data-testid="system-events-group"]')?.scrollIntoView({ block: 'center' }); return true`)
    await s.puntatoreNeutro()
    await sleep(250)

    const g6Base = await s.eval(`
      ${DOM_HELPERS}
      const grp = document.querySelector('[data-testid="system-events-group"]')
      const toggle = grp?.querySelector('[data-testid="system-events-toggle"]')
      if (!grp || !toggle) return { motivo: 'gruppo avvii mancante' }
      // Trova la bolla di risposta del bot subito prima del gruppo
      let prev = grp.previousElementSibling
      while (prev && !prev.className?.includes('max-w-[85%]') && !prev.querySelector?.('.max-w-\\\\[85\\\\%\\\\]')) {
        prev = prev.previousElementSibling
      }
      const botBubble = prev?.className?.includes('max-w-[85%]') ? prev : prev?.querySelector?.('[class*="max-w-[85%]"]')
      if (!botBubble) return { motivo: 'risposta del bot sopra il gruppo non trovata' }
      const br = botBubble.getBoundingClientRect()
      const botTextLeft = firstCharRect(botBubble)?.left ?? null
      const tr = toggle.getBoundingClientRect()
      const toggleTextLeft = firstCharRect(toggle)?.left ?? null
      const chevron = toggle.querySelector('svg:last-of-type')
      const chevRight = chevron ? chevron.getBoundingClientRect().right : tr.right
      const cs = getComputedStyle(toggle)
      const primary = resolveTokenRgba('--primary')
      return {
        botLeft: r1(botTextLeft),
        botRight: r1(br.right),
        toggleTextLeft: r1(toggleTextLeft),
        dxLeft: botTextLeft !== null && toggleTextLeft !== null ? r1(Math.abs(toggleTextLeft - botTextLeft)) : null,
        toggleRight: r1(tr.right),
        chevRight: r1(chevRight),
        overflowRight: r1(Math.max(tr.right, chevRight) - br.right),
        bgBefore: cs.backgroundColor,
        bgBeforeRgba: toRgba(cs.backgroundColor),
        primaryRgba: primary.rgba,
        primaryCss: primary.css,
        pt: { x: tr.left + Math.min(40, tr.width / 2), y: tr.top + tr.height / 2 }
      }
    `)
    let g6Hover = { motivo: 'skip' }
    let g6Child = { motivo: 'skip' }
    if (!g6Base.motivo) {
      await muoviMouse(g6Base.pt.x, g6Base.pt.y)
      g6Hover = await s.eval(`
        ${DOM_HELPERS}
        const toggle = document.querySelector('[data-testid="system-events-toggle"]')
        if (!toggle) return { motivo: 'toggle sparito' }
        const cs = getComputedStyle(toggle)
        const primary = resolveTokenRgba('--primary')
        const bgRgba = toRgba(cs.backgroundColor)
        const colRgba = toRgba(cs.color)
        return {
          bgAfter: cs.backgroundColor,
          bgTransparentOrSame: bgRgba && bgRgba[3] === 0,
          colorAfter: cs.color,
          colorIsPrimary: sameRgba(colRgba, primary.rgba)
        }
      `)
      // Clicca per aprire le righe figlie («Routine …», «Al tuo rientro»)
      await clicVero('[data-testid="system-events-toggle"]')
      await s.attendi(`!!document.querySelector('[data-testid="system-events-list"] summary')`, { entro: 5_000, motivo: 'righe figlie aperte' })
      await s.eval(`document.querySelector('[data-testid="system-events-list"] summary')?.scrollIntoView({ block: 'center' }); return true`)
      await s.puntatoreNeutro()
      await sleep(220)
      const childPre = await s.eval(`
        ${DOM_HELPERS}
        const sum = document.querySelector('[data-testid="system-events-list"] summary')
        const notice = sum?.querySelector('[data-notice]') ?? sum
        if (!sum || !notice) return { motivo: 'riga figlia mancante' }
        const sr = sum.getBoundingClientRect()
        const cs = getComputedStyle(notice)
        return {
          right: r1(sr.right),
          bgBefore: cs.backgroundColor,
          bgBeforeRgba: toRgba(cs.backgroundColor),
          pt: { x: sr.left + Math.min(40, sr.width / 2), y: sr.top + sr.height / 2 }
        }
      `)
      if (!childPre.motivo) {
        await muoviMouse(childPre.pt.x, childPre.pt.y)
        g6Child = await s.eval(`
          ${DOM_HELPERS}
          const sum = document.querySelector('[data-testid="system-events-list"] summary')
          const notice = sum?.querySelector('[data-notice]') ?? sum
          if (!sum || !notice) return { motivo: 'riga figlia sparita' }
          const csSum = getComputedStyle(sum)
          const csNot = getComputedStyle(notice)
          const primary = resolveTokenRgba('--primary')
          const bgSum = toRgba(csSum.backgroundColor)
          const bgNot = toRgba(csNot.backgroundColor)
          const colNot = toRgba(csNot.color)
          return {
            right: r1(sum.getBoundingClientRect().right),
            bgTransparent: (bgSum && bgSum[3] === 0) && (bgNot && bgNot[3] === 0),
            colorAfter: csNot.color,
            sumColorAfter: csSum.color,
            hoverMatches: sum.matches(':hover') && notice.matches(':hover'),
            colorIsPrimary: sameRgba(colNot, primary.rgba)
          }
        `)
      }
      // Richiudi per pulizia prima della combinazione successiva
      await clicVero('[data-testid="system-events-toggle"]')
      await s.puntatoreNeutro()
      await sleep(180)
    }

    const g6Ok = Boolean(
      !g6Base.motivo &&
      g6Base.dxLeft !== null && g6Base.dxLeft <= 0.5 &&
      g6Base.overflowRight <= 0.5 &&
      g6Hover.bgTransparentOrSame &&
      g6Hover.colorIsPrimary &&
      !g6Child.motivo &&
      g6Child.right <= g6Base.botRight + 0.5 &&
      g6Child.bgTransparent &&
      g6Child.colorIsPrimary
    )
    check(
      `8. G6 chat avvii automatici e hover Disclosure (${tag})`,
      g6Ok,
      g6Base.motivo
        ? g6Base.motivo
        : `dxL=${g6Base.dxLeft}(≤0.5) overR=${g6Base.overflowRight}(≤0.5) hoverBgTr=${g6Hover.bgTransparentOrSame} hoverPri=${g6Hover.colorIsPrimary} childR=${g6Child.right}/${g6Base.botRight} childBgTr=${g6Child.bgTransparent} childPri=${g6Child.colorIsPrimary} childHover=${g6Child.hoverMatches} childCol=${g6Child.colorAfter} primary=${g6Base.primaryCss}`
    )

    // =========================================================================
    // CONTROLLO 11 (G7.3): la riga «Risposta vuota» sta nella colonna della
    // risposta del bot (stessa x del testo, bordo destro entro la colonna)
    // =========================================================================
    await s.eval(`[...document.querySelectorAll('[data-notice]')].find((n) => (n.textContent ?? '').includes('Risposta vuota'))?.scrollIntoView({ block: 'center' }); return true`)
    await s.puntatoreNeutro()
    await sleep(250)
    const g73 = await s.eval(`
      ${DOM_HELPERS}
      const row = [...document.querySelectorAll('[data-notice]')].find((n) => (n.textContent ?? '').includes('Risposta vuota') && n.getClientRects().length > 0)
      if (!row) return { motivo: 'riga «Risposta vuota» non trovata' }
      // G7.3: la riga può stare nell'involucro della colonna del bot (dopo la correzione) o nuda (prima)
      const el = row.parentElement?.classList.contains('max-w-[85%]') ? row.parentElement : row
      let prev = el.previousElementSibling
      while (prev && !(prev.classList.contains('max-w-[85%]') && !prev.querySelector('[data-notice]'))) prev = prev.previousElementSibling
      if (!prev) return { motivo: 'risposta del bot sopra la riga non trovata' }
      const br = prev.getBoundingClientRect()
      const botTextLeft = firstCharRect(prev)?.left ?? null
      const leadIcon = row.querySelector(':scope > span:first-child svg')
      const rowLeft = leadIcon ? leadIcon.getBoundingClientRect().left : (firstCharRect(row)?.left ?? null)
      const rowText = row.querySelector(':scope > span:nth-child(2)') ?? row
      const rr = row.getBoundingClientRect()
      return {
        testo: (row.textContent ?? '').replace(/\\s+/g, ' ').trim().slice(0, 90),
        avvolto: el !== row,
        botLeft: r1(botTextLeft), botRight: r1(br.right),
        rowLeft: r1(rowLeft),
        dxLeft: rowLeft !== null && botTextLeft !== null ? r1(Math.abs(rowLeft - botTextLeft)) : null,
        rowTextLeft: r1(firstCharRect(rowText)?.left ?? null),
        rowRight: r1(rr.right), rowW: r1(rr.width),
        overflowRight: r1(rr.right - br.right)
      }
    `)
    check(
      `11. G7.3 riga «Risposta vuota» nella colonna del bot (${tag})`,
      !g73.motivo && g73.dxLeft !== null && g73.dxLeft <= 0.5 && g73.overflowRight <= 0.5,
      g73.motivo ?? `«${g73.testo}» avvolta=${g73.avvolto} dxL=${g73.dxLeft}(≤0.5) overR=${g73.overflowRight}(≤0.5) riga sx=${g73.rowLeft} testo riga sx=${g73.rowTextLeft} dx riga=${g73.rowRight}/${g73.botRight} (larga ${g73.rowW})`
    )
  }

  log(`fine: ${failed} KO`)
} finally {
  const esito = await s.fine({ porta }).catch((e) => ({ errore: e.message }))
  modello.chiudi()
  await servizio.chiudi().catch(() => undefined)
  if (esito?.errore) check('pulizia', false, esito.errore)
  if (esito?.tentativiLocali?.length) check('I1: servizi locali non toccati', false, messaggioTentativiLocali(esito.tentativiLocali))
  if (esito?.llamaDellaCorsa?.length) check('I2: nessun llama-server rimasto vivo', false, messaggioLlamaServer(esito.llamaDellaCorsa))
  if ((esito?.conteggio ?? 0) > 0) check('pulizia: nessuna cartella temporanea rimasta', false, JSON.stringify(esito.cartelleRimaste))
}

process.exit(failed === 0 ? 0 : 1)
