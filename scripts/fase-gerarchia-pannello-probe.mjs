#!/usr/bin/env node
// Sonda della fase gerarchia-pannello (G1–G7 + zoneDiTrascinamento):
// gli 11 controlli automatici della spec (9–11: le correzioni G7 della tappa 2),
// in chiaro e in scuro, a 1280×800 e 1440×900. Sulla colonna di un bot del 27 dicembre 2026:
// Lavori · Artefatti (dalla scheda che si aggiunge da «+») · Computer, il modello dalla pillola
// sotto il campo di scrittura; le misure della colonna si leggono dai token (DESIGN.md, side-panel).
// Dati temporanei, modello finto su 127.0.0.1, CLI container finta con file finti,
// nessuna rete fuori da 127.0.0.1.
//
//   node scripts/fase-gerarchia-pannello-probe.mjs
import { chmodSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { avviaSonda, zoneDiTrascinamento, ROOT, messaggioTentativiLocali, messaggioLlamaServer } from './lib/sonda.mjs'
import {
  preparaDeterministica,
  closeOverlays,
  OVERLAYS,
  aggiungiScheda,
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
// the bots' network has an address this Mac always has, or Homun rightly spends 20 s repairing it
if (argv[0] === 'network' && argv[1] === 'inspect') {
  const r = spawnSync(process.execPath, [${JSON.stringify(fakeCliSrc)}, ...argv], { encoding: 'utf8' })
  process.stdout.write(r.stdout.replaceAll('192.168.128.1"', '127.0.0.1"'))
  process.exit(r.status ?? 1)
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
  // the text of a tab or of a group title sits inside a Button, whose invisible 1 px border is not part of the line
  const textLine = (el) => {
    const x = firstCharRect(el)?.left ?? null
    const button = el?.closest('button')
    return x === null ? null : x - (button ? parseFloat(getComputedStyle(button).borderLeftWidth) || 0 : 0)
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
  /** the place that the bar of the list in sight keeps at the right end */
  const scrollBar = (p) => {
    const list = [...p.querySelectorAll('.panel-scroll')].find((el) => el.getClientRects().length > 0)
    return list ? list.offsetWidth - list.clientWidth : 0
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
    return { p, r, innerLeft, innerRight, L: innerLeft + 16, R: innerRight - 16 - scrollBar(p) }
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
  // two finished jobs, here and not in the shared seed: the gallery keeps its empty column
  {
    const db = new DatabaseSync(s.db)
    db.exec('PRAGMA busy_timeout=5000')
    const task = db.prepare("INSERT INTO tasks (agent_id, title, status, created_at, updated_at, summary, untrusted, automatic) VALUES (?, ?, 'done', ?, ?, '', 0, 0)")
    task.run(ctx.mainBot.id, 'Preventivo weekend Torino', ISTANTE_FERMO - 1_800_000, ISTANTE_FERMO - 900_000)
    task.run(ctx.mainBot.id, 'Controllo meteo sabato', ISTANTE_FERMO - 3_600_000, ISTANTE_FERMO - 3_000_000)
    db.close()
  }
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
    // the tabs added with «+» stay until the window is read again: every round starts from the first one alone
    await s.eval(`location.reload(); return true`)
    await s.attendi(`!!document.querySelector('aside nav')`, { entro: 12_000, motivo: 'app ricaricata' })
    await closeOverlays(s)
    await s.viewport(w, h)
    await s.tema(tema)
    await s.puntatoreNeutro()
    await sleep(250)

    // =========================================================================
    // CONTROLLO 5 (G4): the menu «+» of the column (the tabs one can add) and the menu of the model.
    // They come first: the «+» lists three tabs only while none was added
    // =========================================================================
    await closeOverlays(s)
    await OVERLAYS['pannello-menu-altro'](s)
    await sleep(250)
    const g4Altro = await s.eval(`
      ${DOM_HELPERS}
      const btn = document.querySelector('[data-testid="bot-tab-add"]')
      const menu = [...document.querySelectorAll('[data-slot="dropdown-menu-content"]')].find((el) => el.getClientRects().length > 0)
      if (!btn || !menu) return { motivo: 'menu «+» non aperto', hasBtn: !!btn, hasMenu: !!menu }
      const br = btn.getBoundingClientRect()
      const mr = menu.getBoundingClientRect()
      const cs = getComputedStyle(menu)
      const items = [...menu.querySelectorAll('[data-slot="dropdown-menu-item"]')]
      return {
        // the menu opens from the left edge of its button (align="start")
        dLeft: r1(Math.abs(mr.left - br.left)),
        dy: r1(mr.top - br.bottom),
        padL: r1(parseFloat(cs.paddingLeft)),
        padR: r1(parseFloat(cs.paddingRight)),
        voci: items.map((i) => (i.textContent ?? '').trim()),
        itemHs: items.map((i) => r1(i.getBoundingClientRect().height))
      }
    `)
    await closeOverlays(s)

    await OVERLAYS['pannello-menu-modello'](s)
    await sleep(350)
    // G7.1: the menu of the model is the popover of the SAME ModelSelect (its data-slot), anchored to the pill under the text;
    // from there it opens upwards: the gap is read between the pill and the menu, whichever way it opens
    const g4Modello = await s.eval(`
      ${DOM_HELPERS}
      const pill = document.querySelector('[data-testid="prompt-model"]')
      if (!pill) return { motivo: 'pillola del modello mancante' }
      const menu = document.querySelector('[data-slot="model-select-popover"]')
      if (!menu) return { motivo: 'menu del modello non aperto' }
      const pr = pill.getBoundingClientRect()
      const mr = menu.getBoundingClientRect()
      const cs = getComputedStyle(menu)
      const items = [...menu.querySelectorAll('[role="option"]')]
      const labels = [...menu.querySelectorAll('[role="group"] > p')]
      const labelOk = labels.length >= 1 && labels.every((l) => {
        const lcs = getComputedStyle(l)
        return Math.abs(parseFloat(lcs.fontSize) - 13) <= 0.5 && lcs.textTransform === 'none'
      })
      return {
        isPopover: true,
        // it is as wide as its place above the row of the field: the pill stays inside its two sides
        inside: mr.left <= pr.left + 1 && mr.right >= pr.right - 1,
        dLeft: r1(Math.abs(mr.left - pr.left)),
        dRight: r1(mr.right - pr.right),
        dySotto: r1(mr.top - pr.bottom),
        dySopra: r1(pr.top - mr.bottom),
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
      g4Altro.dLeft <= 1 &&
      vicino(g4Altro.dy, 4, 1) &&
      vicino(g4Altro.padL, 4, 0.5) && vicino(g4Altro.padR, 4, 0.5) &&
      g4Altro.voci.join('|') === 'Computer|Artefatti|Routine' &&
      g4Altro.itemHs.length === 3 && g4Altro.itemHs.every((v) => vicino(v, 32, 0.5))
    )
    const g4ModelloOk = Boolean(
      !g4Modello.motivo &&
      g4Modello.isPopover &&
      g4Modello.inside &&
      vicino(g4Modello.dySopra, 8, 1) &&
      vicino(g4Modello.padL, 8, 1) && vicino(g4Modello.padR, 8, 1) &&
      g4Modello.itemHs.length >= 2 && g4Modello.itemHs.every((v) => vicino(v, 36, 1)) &&
      g4Modello.labelOk
    )
    check(
      `5. G4 menu «+» della colonna e menu modello (${tag})`,
      g4AltroOk && g4ModelloOk,
      `piu=${JSON.stringify(g4Altro)} · modello=${JSON.stringify(g4Modello)}`
    )

    // =========================================================================
    // CONTROLLI 1, 2, 3, 4: LAVORI · ARTEFATTI · COMPUTER (4 sotto-schede)
    // Every list of the column stands on 8 px of the body + 8 px of the row (16: DESIGN.md, side-panel), and at the right end on
    // the same 16 before the place of the scroll bar; the first tab and the segments of Computer start at 8
    // =========================================================================

    // --- A. Lavori (the jobs of the bot) ---
    await OVERLAYS['pannello-attivita'](s)
    // the finished jobs start folded
    await s.eval(`document.querySelector('[data-testid="bot-group-done"] button[aria-expanded="false"]')?.click(); return true`)
    await s.attendi(`!!document.querySelector('[data-testid="bot-jobs"] [data-testid="bot-job"]')`, { entro: 6_000, motivo: 'i lavori del bot' })
    await sleep(250)
    const riep = await s.eval(`
      ${DOM_HELPERS}
      const b = panelBounds()
      if (!b) return { motivo: 'pannello mancante' }
      const { p, innerLeft, innerRight } = b
      const L = innerLeft + 16
      const R = innerRight - 16 - scrollBar(p)
      const LTestata = innerLeft + 8
      const head = p.querySelector('[data-col-head="pannello"]')
      const tablist = p.querySelector('[role="tablist"]')
      const tabs = [...(tablist?.querySelectorAll('[role="tab"]') ?? [])]
      const firstTab = tabs[0]
      const activeTab = tabs.find((t) => t.getAttribute('aria-selected') === 'true')
      const body = p.querySelector('[data-testid="bot-jobs"]')
      const blocks = [...(body?.children ?? [])]
      const groups = blocks.filter((el) => el.matches('[data-testid^="bot-group-"]'))
      const firstGroup = groups[0] ?? null

      const leftItems = []
      const rightItems = []
      const pushL = (label, val, line = L) => { if (val !== null) leftItems.push({ label, x: r1(val), fromEdge: r1(val - innerLeft), dL: r1(val - line) }) }
      const pushR = (label, val) => { if (val !== null) rightItems.push({ label, x: r1(val), fromRight: r1(innerRight - val), dR: r1(val - R) }) }

      if (firstTab) pushL('lavori:scheda-1', firstTab.getBoundingClientRect().left, LTestata)
      for (const g of groups) {
        const gid = g.getAttribute('data-testid')
        const titleEl = g.querySelector('button[aria-expanded]')
        pushL('lavori:titolo-' + gid, textLine(titleEl))
        const rows = [...g.querySelectorAll('[data-testid="bot-job"]')]
        if (rows[0]) {
          const leadSvg = rows[0].querySelector('button > span:first-child svg')
          if (leadSvg) pushL('lavori:riga-' + gid, leadSvg.getBoundingClientRect().left)
          else pushL('lavori:riga-' + gid, firstCharRect(rows[0])?.left ?? null)
          const trail = rows[0].querySelector('button > span:nth-child(3)')
          const trailR = lastCharRect(trail)?.right ?? null
          if (trailR !== null) pushR('lavori:valore-' + gid, trailR)
        }
      }

      // G2 misure su Lavori: the tokens of the column (DESIGN.md, side-panel) — the head 46, the tabs 30 in the body
      // size, the titles 28 in the small size, a finished job one line of 32, the sign 16
      const fg = resolveTokenRgba('--foreground')
      const muted = resolveTokenRgba('--muted-foreground')
      const activeTabCs = activeTab ? getComputedStyle(activeTab) : null
      const firstTitle = firstGroup?.querySelector('button[aria-expanded]') ?? null
      const firstRow = p.querySelector('[data-testid="bot-group-done"] [data-testid="bot-job"] button')
      const firstRowTitle = firstRow?.querySelector(':scope > span:nth-child(2)') ?? null
      const firstRowTrail = firstRow?.querySelector(':scope > span:nth-child(3)') ?? null
      const firstRowMark = firstRow?.querySelector(':scope > span:first-child svg') ?? null
      const titleCs = firstTitle ? getComputedStyle(firstTitle) : null

      // G3 misure verticali su Lavori: the tabs are IN the head; the blocks of the body stand one under the other at the body's gap
      const headRect = head?.getBoundingClientRect()
      const tabsWrapRect = tablist?.getBoundingClientRect()
      const bodyRect = body?.getBoundingClientRect()
      const groupGaps = []
      for (let i = 0; i < blocks.length - 1; i++) {
        groupGaps.push(r1(blocks[i + 1].getBoundingClientRect().top - blocks[i].getBoundingClientRect().bottom))
      }

      return {
        innerLeft: r1(innerLeft), innerRight: r1(innerRight), L: r1(L), R: r1(R),
        leftItems, rightItems,
        g2: {
          headH: r1(headRect?.height),
          tabsH: r1(tabsWrapRect?.height),
          tabActiveFs: activeTabCs ? r1(parseFloat(activeTabCs.fontSize)) : null,
          tabActiveFw: activeTabCs ? parseFloat(activeTabCs.fontWeight) : null,
          tabActiveForeground: activeTabCs ? sameRgba(toRgba(activeTabCs.color), fg.rgba) : false,
          titleFs: titleCs ? r1(parseFloat(titleCs.fontSize)) : null,
          titleFw: titleCs ? parseFloat(titleCs.fontWeight) : null,
          titleMuted: titleCs ? sameRgba(toRgba(titleCs.color), muted.rgba) : false,
          titleH: r1(firstTitle?.getBoundingClientRect().height),
          rowH: r1(firstRow?.getBoundingClientRect().height),
          rowTitleFs: firstRowTitle ? r1(parseFloat(getComputedStyle(firstRowTitle).fontSize)) : null,
          rowTitleFw: firstRowTitle ? parseFloat(getComputedStyle(firstRowTitle).fontWeight) : null,
          rowTitleFg: firstRowTitle ? sameRgba(toRgba(getComputedStyle(firstRowTitle).color), fg.rgba) : false,
          rowMetaFs: firstRowTrail ? r1(parseFloat(getComputedStyle(firstRowTrail).fontSize)) : null,
          rowMetaMuted: firstRowTrail ? sameRgba(toRgba(getComputedStyle(firstRowTrail).color), muted.rgba) : false,
          markW: r1(firstRowMark?.getBoundingClientRect().width),
          markH: r1(firstRowMark?.getBoundingClientRect().height)
        },
        g3: {
          headH: r1(headRect?.height),
          tabsInsideHead: !!(headRect && tabsWrapRect && tabsWrapRect.top >= headRect.top - 0.5 && tabsWrapRect.bottom <= headRect.bottom + 0.5),
          gapHeadBody: headRect && bodyRect ? r1(bodyRect.top - headRect.bottom) : null,
          bodyPadTop: body ? r1(Number.parseFloat(getComputedStyle(body).paddingTop)) : null,
          groupGaps
        }
      }
    `)

    // --- B. Artefatti (what the bot made) ---
    await OVERLAYS['pannello-libreria'](s)
    await s.attendi(`document.querySelectorAll('[data-testid="bot-library"] button').length >= 4`, { entro: 6_000, motivo: 'Artefatti caricati' })
    await sleep(250)
    const lib = await s.eval(`
      ${DOM_HELPERS}
      const b = panelBounds()
      if (!b) return { motivo: 'pannello mancante' }
      const { p, innerLeft, innerRight } = b
      const L = innerLeft + 16
      const R = innerRight - 16 - scrollBar(p)
      const LTestata = innerLeft + 8
      const head = p.querySelector('[data-col-head="pannello"]')
      const tablist = p.querySelector('[role="tablist"]')
      const firstTab = tablist?.querySelector('[role="tab"]')
      const libRoot = p.querySelector('[data-testid="bot-library"]')
      // the rows: a sheet, its name with its kind below, when
      const row0 = libRoot?.querySelector('button') ?? null
      const thumb = row0?.querySelector(':scope > span:first-child span') ?? null

      const leftItems = []
      const rightItems = []
      const pushL = (label, val, line = L) => { if (val !== null) leftItems.push({ label, x: r1(val), fromEdge: r1(val - innerLeft), dL: r1(val - line) }) }
      const pushR = (label, val) => { if (val !== null) rightItems.push({ label, x: r1(val), fromRight: r1(innerRight - val), dR: r1(val - R) }) }

      if (firstTab) pushL('libreria:scheda-1', firstTab.getBoundingClientRect().left, LTestata)
      if (thumb) pushL('libreria:riga-1', thumb.getBoundingClientRect().left)
      if (row0) {
        const trail = row0.querySelector(':scope > span:nth-child(3)')
        pushR('libreria:quando', lastCharRect(trail)?.right ?? null)
      }

      const muted = resolveTokenRgba('--muted-foreground')
      const fg = resolveTokenRgba('--foreground')
      const row0Title = row0?.querySelector(':scope > span:nth-child(2) > span:first-child') ?? null
      const row0Trail = row0?.querySelector(':scope > span:nth-child(3)') ?? null
      const headRect = head?.getBoundingClientRect()
      const bodyRect = libRoot?.getBoundingClientRect() ?? null
      const firstRect = row0?.getBoundingClientRect() ?? null

      return {
        leftItems, rightItems,
        g2: {
          // «Lavori» is behind «Artefatti»: the column opens with one tab only
          ...(() => {
            const cs = [...(tablist?.querySelectorAll('[role="tab"][aria-selected="false"]') ?? [])].map((t) => getComputedStyle(t))[0]
            return cs ? { tabInactiveFs: r1(parseFloat(cs.fontSize)), tabInactiveFw: parseFloat(cs.fontWeight), tabInactiveMuted: sameRgba(toRgba(cs.color), muted.rgba) } : {}
          })(),
          rowTitleFs: row0Title ? r1(parseFloat(getComputedStyle(row0Title).fontSize)) : null,
          rowTitleFw: row0Title ? parseFloat(getComputedStyle(row0Title).fontWeight) : null,
          rowTitleFg: row0Title ? sameRgba(toRgba(getComputedStyle(row0Title).color), fg.rgba) : null,
          rowMetaFs: row0Trail ? r1(parseFloat(getComputedStyle(row0Trail).fontSize)) : null,
          rowMetaMuted: row0Trail ? sameRgba(toRgba(getComputedStyle(row0Trail).color), muted.rgba) : null
        },
        g3: {
          headH: r1(headRect?.height),
          gapHeadBody: headRect && bodyRect ? r1(bodyRect.top - headRect.bottom) : null,
          bodyPadTop: libRoot ? r1(Number.parseFloat(getComputedStyle(libRoot).paddingTop)) : null,
          gapHeadFirst: headRect && firstRect ? r1(firstRect.top - headRect.bottom) : null
        }
      }
    `)

    // --- C. Computer (tutte e 4 le sotto-schede: Schermo, Terminale, File, Comandi); la scheda si aggiunge da «+» ---
    await aggiungiScheda(s, 'computer')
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
        const rows = `document.querySelectorAll('[data-testid="computer-panel"] [role="tabpanel"]:not([hidden]) [data-testid="computer-file"]').length >= 1`
        const since = Date.now()
        // the first list waits for the computer to answer: up to 8 s measured with the fake one
        await s.attendi(rows, { entro: 20_000, motivo: 'righe File' }).catch(async (e) => {
          const panel = await s.eval(`return document.querySelector('[data-testid="computer-panel"]')?.innerText ?? 'assente'`)
          const later = await s.attendi(rows, { entro: 60_000, motivo: 'righe File, in ritardo' }).then(() => `arrivate dopo ${Date.now() - since} ms`, () => 'mai arrivate in 80 s')
          throw new Error(`${e.message} — nel pannello: ${panel} — ${later}\n${readFileSync(fakeCliLog, 'utf8').slice(-3000)}`)
        })
        log(`File ${tag}: righe dopo ${Date.now() - since} ms`)
      } else if (subLabel === 'Comandi') {
        await s.attendi(`document.querySelectorAll('[data-testid="computer-panel"] [role="tabpanel"]:not([hidden]) [data-testid="activity-row"]').length >= 1`, { entro: 6_000, motivo: 'righe Comandi' })
      }
      await sleep(250)

      compSubData[subLabel] = await s.eval(`
        ${DOM_HELPERS}
        const b = panelBounds()
        if (!b) return { motivo: 'pannello mancante' }
        const { p, innerLeft, innerRight, L, R } = b
        const head = p.querySelector('[data-col-head="pannello"]')
        const tablist = p.querySelector('[role="tablist"]')
        const firstTab = tablist?.querySelector('[role="tab"]')
        const pills = [...p.querySelectorAll('[data-testid="computer-panel"] header button')]
        const p0 = pills[0]?.closest('[role="radiogroup"]')
        const activePill = pills.find((x) => x.getAttribute('aria-checked') === 'true')
        const inactivePill = pills.find((x) => x.getAttribute('aria-checked') === 'false')
        const panelBody = p.querySelector('[data-testid="computer-panel"] [role="tabpanel"]:not([hidden])')
        const rows = [...(panelBody?.querySelectorAll('[data-testid="activity-row"] button, [data-testid="computer-file"] button') ?? [])].filter((el) => el.getBoundingClientRect().height > 0)
        const r0 = rows[0]

        const subId = ${JSON.stringify(subLabel.toLowerCase())}
        const g72 = { first: null, last: null, box: null, text: panelBody?.innerText.slice(0, 200) ?? '', html: (panelBody?.querySelector('section')?.outerHTML ?? '').slice(0, 1500) }
        if (subId === 'terminale' || subId === 'schermo') {
          const terminal = subId === 'terminale'
          const box = terminal ? panelBody.querySelector('[data-testid="computer-terminal"]') : panelBody.querySelector('section > div')
          // the screen: its picture, or the card that takes its place, from L to R; its line and its buttons stay between the two
          const firstEl = terminal ? panelBody.querySelector('.xterm') : box?.firstElementChild
          const lastBtn = box?.querySelector('[data-testid="bot-screen-detach"]')
          if (firstEl && box) {
            const first = firstEl.getBoundingClientRect()
            g72.first = { label: terminal ? 'xterm' : 'schermo', fromEdge: r1(first.left - innerLeft), dL: r1(first.left - L) }
          }
          // without a network the notice takes the place of the state, and the buttons below it have no frame to stay in
          const notice = terminal ? null : panelBody.querySelector('section > [data-testid="box-network-notice"]')
          if (notice) g72.first = { label: 'avviso di rete', fromEdge: r1(notice.getBoundingClientRect().left - innerLeft), dL: r1(notice.getBoundingClientRect().left - L) }
          if (lastBtn) {
            const end = lastBtn.parentElement.getBoundingClientRect().right
            g72.last = { label: 'azioni', fromRight: r1(innerRight - end), dR: r1(end - R) }
          }
          if (box) {
            const xr = box.getBoundingClientRect()
            g72.box = { left: r1(xr.left), fromEdge: r1(xr.left - innerLeft), dL: r1(xr.left - (terminal ? innerLeft : L)), right: r1(xr.right), fromRight: r1(innerRight - xr.right), dR: r1(xr.right - (terminal ? innerRight : R)), w: r1(xr.width) }
          }
        }

        const leftItems = []
        const rightItems = []
        const pushL = (label, val) => { if (val !== null) leftItems.push({ label, x: r1(val), fromEdge: r1(val - innerLeft), dL: r1(val - L) }) }
        const pushR = (label, val) => { if (val !== null) rightItems.push({ label, x: r1(val), fromRight: r1(innerRight - val), dR: r1(val - R) }) }
        const sub = ${JSON.stringify(subLabel.toLowerCase())}
        let errsInfo = { present: false, text: null }

        // both start at 8, on the line of the heads
        const pushHead = (label, el) => { if (el) leftItems.push({ label, x: r1(el.getBoundingClientRect().left), fromEdge: r1(el.getBoundingClientRect().left - innerLeft), dL: r1(el.getBoundingClientRect().left - innerLeft - 8) }) }
        pushHead('computer-' + sub + ':scheda-1', firstTab)
        pushHead('computer-' + sub + ':segmenti', p0)

        if (sub === 'file' || sub === 'comandi') {
          if (r0) {
            if (sub === 'file') {
              pushL('computer-file:segno', r0.firstElementChild.getBoundingClientRect().left)
              pushR('computer-file:quando', lastCharRect(r0.lastElementChild)?.right ?? null)
            } else {
              pushL('computer-comandi:segno', r0.firstElementChild.getBoundingClientRect().left)
              pushR('computer-comandi:ora', lastCharRect(r0.lastElementChild)?.right ?? null)
            }
          }
          if (sub === 'comandi') {
            const errs = document.querySelector('[data-testid="bot-panel"] [data-testid="computer-activity-errors"]')
            // the switch is a button: its words end where the times end
            if (errs) pushR('computer-comandi:interruttore-errori', errs.getBoundingClientRect().right - 8)
            errsInfo = errs ? { present: true, text: (errs.textContent ?? '').trim() } : { present: false, text: null }
          }
        }

        const muted = resolveTokenRgba('--muted-foreground')
        const fg = resolveTokenRgba('--foreground')
        const actCs = activePill ? getComputedStyle(activePill) : null
        const inactCs = inactivePill ? getComputedStyle(inactivePill) : null
        const actBg = actCs ? toRgba(actCs.backgroundColor) : null
        const inactBg = inactCs ? toRgba(inactCs.backgroundColor) : null
        const r0Title = r0?.querySelector(':scope > span:nth-child(2)')
        const r0Trail = r0?.querySelector(':scope > span:nth-child(3) .tabular-nums')
        const r0Icon = r0?.querySelector(':scope > span:first-child svg')
        const tabsRect = tablist?.getBoundingClientRect()
        const p0Rect = p0?.getBoundingClientRect()
        const r0Rect = r0?.getBoundingClientRect()
        // fase comandi leggibili (C8): il primo contenuto della scheda — il titolo di giorno («Oggi»), o
        // la prima riga se non ci sono gruppi: fra i segmenti e lui valgono i 12 del mockup (8 della riga, 4 del corpo)
        const firstContent = [...(panelBody?.querySelectorAll('[data-testid="activity-row"], section > div:first-child') ?? [])].find((el) =>
          (el.matches('[data-testid="activity-row"]') || (!el.closest('[data-testid="activity-row"]') && !el.closest('button') && (el.textContent ?? '').trim().length > 0)) &&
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
          // fase comandi leggibili (C8): anche la riga con chi ha fatto il comando è una linea sola,
          // col nome prima dell'ora
          authorRow: (() => {
            if (sub !== 'comandi') return null
            const row = rows.find((el) => el.querySelector('[data-testid="activity-author"]')) ?? null
            if (!row) return { assente: true, debug: rows.map((el) => (el.textContent ?? '').trim().slice(0, 44)) }
            const title = row.querySelector(':scope > span:nth-child(2)')
            const when = row.querySelector(':scope > span:nth-child(3)')
            return {
              h: r1(row.getBoundingClientRect().height),
              authorInWhen: when.contains(row.querySelector('[data-testid="activity-author"]')),
              titleFw: parseFloat(getComputedStyle(title).fontWeight),
              whenFs: r1(parseFloat(getComputedStyle(when).fontSize))
            }
          })(),
          g3: {
            gapTabsPills: tabsRect && p0Rect ? r1(p0Rect.top - tabsRect.bottom) : null,
            pillsH: r1(p0Rect?.height),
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
    // Raggruppa per vista per spread max - min (fuori la prima scheda e i segmenti, che partono da 8)
    const views = [
      { name: 'Lavori', L: riep.leftItems ?? [], R: riep.rightItems ?? [] },
      { name: 'Artefatti', L: lib.leftItems ?? [], R: lib.rightItems ?? [] },
      ...Object.entries(compSubData).map(([k, v]) => ({ name: `Computer/${k}`, L: v.leftItems ?? [], R: v.rightItems ?? [] }))
    ]
    const spreadOf = (arr, field) => {
      if (arr.length === 0) return null
      const vals = arr.map((i) => i[field])
      return f1(Math.max(...vals) - Math.min(...vals))
    }
    const g1LeftBad = []
    for (const v of views) {
      const sp = spreadOf(v.L.filter((i) => !/:(scheda-1|segmenti)$/.test(i.label)), 'fromEdge')
      const outL = v.L.filter((i) => Math.abs(i.dL) > 0.5)
      // Schermo and Terminale have no rows: only the tab and the segments are on a line, their box is check 10
      if ((sp === null && !/Schermo|Terminale/.test(v.name)) || sp > 1 || outL.length > 0) {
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
        ? `tutte le viste sulla loro linea ±0.5 (righe 16, schede e segmenti 8; max spread=${Math.max(...views.map((v) => spreadOf(v.L.filter((i) => !/:(scheda-1|segmenti)$/.test(i.label)), 'fromEdge') ?? 0))}px)`
        : g1LeftBad.join(' · ')
    )

    const g1RightBad = []
    for (const v of views) {
      // the right edges of Schermo and Terminale are a box, not a line of text: check 10
      if (v.name === 'Computer/Schermo' || v.name === 'Computer/Terminale') continue
      const sp = spreadOf(v.R, 'fromRight')
      const outR = v.R.filter((i) => Math.abs(i.dR) > 0.5)
      if (sp === null || sp > 1 || outR.length > 0) {
        g1RightBad.push(`${v.name}(spread=${sp} out=[${outR.map((i) => `${i.label}:${i.fromRight}px(Δ${i.dR})`).join(',')}])`)
      }
    }
    // fase comandi leggibili (C8): l'interruttore «Errori · N» sta sulla riga del primo giorno, con le
    // parole che finiscono su R (±0,5) — la scena ha un comando fallito, quindi deve esserci
    if (!compSubData.Comandi?.errs?.present) g1RightBad.push('Computer/Comandi(interruttore «Errori» assente)')
    check(
      `2. G1 linea destra R (${tag})`,
      g1RightBad.length === 0,
      g1RightBad.length === 0
        ? `tutte le viste sulla loro linea ±0.5 (16 e la barra di scorrimento; max spread=${Math.max(...views.map((v) => spreadOf(v.R, 'fromRight') ?? 0))}px)`
        : g1RightBad.join(' · ')
    )

    // ---- Valutazione Controllo 3 (G2 gerarchia livelli) ----
    const g2Bad = []
    const rg2 = riep.g2 ?? {}
    const lg2 = lib.g2 ?? {}
    const cg2Cmd = compSubData.Comandi?.g2 ?? {}
    const cg2File = compSubData.File?.g2 ?? {}
    if (!vicino(rg2.headH, 46, 0.5)) g2Bad.push(`headH=${rg2.headH}(46)`)
    if (!vicino(rg2.tabsH, 30, 0.5)) g2Bad.push(`tabsH=${rg2.tabsH}(30)`)
    if (!vicino(rg2.tabActiveFs, 14, 0.5) || rg2.tabActiveFw !== 400 || !rg2.tabActiveForeground) g2Bad.push(`tabAct=${rg2.tabActiveFs}/${rg2.tabActiveFw}/fg=${rg2.tabActiveForeground}`)
    if (!vicino(lg2.tabInactiveFs, 14, 0.5) || lg2.tabInactiveFw !== 400 || !lg2.tabInactiveMuted) g2Bad.push(`tabInact=${lg2.tabInactiveFs}/${lg2.tabInactiveFw}/mut=${lg2.tabInactiveMuted}`)
    if (!vicino(rg2.titleFs, 13, 0.5) || rg2.titleFw !== 400 || !rg2.titleMuted || !vicino(rg2.titleH, 28, 0.5)) {
      g2Bad.push(`titoloGruppo=${rg2.titleFs}/${rg2.titleFw}/mut=${rg2.titleMuted}/h=${rg2.titleH}(13/400/muted/28)`)
    }
    if (!vicino(rg2.rowH, 32, 0.5) || !vicino(rg2.rowTitleFs, 14, 0.5) || rg2.rowTitleFw !== 400 || !rg2.rowTitleFg) {
      g2Bad.push(`lavoriRiga=${rg2.rowH}(32) titolo=${rg2.rowTitleFs}/${rg2.rowTitleFw}/fg=${rg2.rowTitleFg}`)
    }
    if (!vicino(rg2.rowMetaFs, 13, 0.5) || !rg2.rowMetaMuted) g2Bad.push(`lavoriRigaMeta=${rg2.rowMetaFs}/mut=${rg2.rowMetaMuted}`)
    if (!vicino(rg2.markW, 16, 0.5) || !vicino(rg2.markH, 16, 0.5)) g2Bad.push(`segno=${rg2.markW}x${rg2.markH}(16)`)
    if (!vicino(cg2Cmd.pillH, 32, 0.5) || !vicino(cg2Cmd.pillFs, 14, 0.5) || cg2Cmd.pillFw !== 400 ||
        !cg2Cmd.pillActiveHasBg || !cg2Cmd.pillInactiveTransparent || !cg2Cmd.pillInactiveMuted) {
      g2Bad.push('segmenti Computer ' + JSON.stringify(cg2Cmd))
    }
    for (const [lbl, rg, height] of [['cmd', cg2Cmd, 32], ['file', cg2File, 32]]) {
      if (!vicino(rg.rowH, height, 0.5)) g2Bad.push(lbl + ' altezza ' + rg.rowH)
      if (!vicino(rg.rowTitleFs, 14, 0.5) || rg.rowTitleFw !== 400 || !rg.rowTitleFg) g2Bad.push(lbl + ' titolo')
      if (!vicino(rg.rowMetaFs, 13, 0.5) || !rg.rowMetaTabular) g2Bad.push(lbl + ' ora o dimensione')
    }
    if (!vicino(cg2File.rowIconW, 16, 0.5) || !vicino(cg2File.rowIconH, 16, 0.5) || !cg2File.rowIconMuted || !vicino(cg2Cmd.rowIconW, 16, 0.5)) g2Bad.push('icone File e Comandi')
    if (!vicino(lg2.rowTitleFs, 14, 0.5) || lg2.rowTitleFw !== 500 || !lg2.rowTitleFg) g2Bad.push(`artefattiRigaTitolo=${lg2.rowTitleFs}/${lg2.rowTitleFw}/fg=${lg2.rowTitleFg}`)
    if (!vicino(lg2.rowMetaFs, 13, 0.5) || !lg2.rowMetaMuted) g2Bad.push(`artefattiRigaMeta=${lg2.rowMetaFs}/mut=${lg2.rowMetaMuted}`)
    // anche la riga con chi ha fatto il comando è una linea da 32, col nome prima dell'ora e il titolo a 400
    const ar = compSubData.Comandi?.authorRow ?? null
    if (!ar || ar.assente || !vicino(ar.h, 32, 0.5) || !ar.authorInWhen || ar.titleFw !== 400 || !vicino(ar.whenFs, 13, 0.5)) {
      g2Bad.push(`riga dell'aiutante=${JSON.stringify(ar)}(32, nome prima dell'ora, 400, 13)`)
    }
    check(
      `3. G2 gerarchia livelli (${tag})`,
      g2Bad.length === 0,
      g2Bad.length === 0
        ? `testata=46 schede=30(14/400) titoli=28(13/400 muted) righe finite=${rg2.rowH}(14/400, quando=13 muted, segno=16) · riga dell'aiutante=${ar.h}`
        : g2Bad.join(' · ')
    )

    // ---- Valutazione Controllo 4 (G3 spazi verticali) ----
    const g3Bad = []
    const rg3 = riep.g3 ?? {}
    const lg3 = lib.g3 ?? {}
    const cg3 = compSubData.Comandi?.g3 ?? {}
    if (!vicino(rg3.headH, 46, 0.5)) g3Bad.push(`headH=${rg3.headH}(46)`)
    if (!rg3.tabsInsideHead) g3Bad.push('le schede non stanno dentro la testata')
    // between the head and the body stands the line of the search
    if (!vicino(rg3.gapHeadBody, 48, 0.5)) g3Bad.push(`testata→corpo=${rg3.gapHeadBody}(48)`)
    if (!vicino(rg3.bodyPadTop, 4, 0.5)) g3Bad.push(`corpo→lavori=${rg3.bodyPadTop}(4)`)
    if (!(rg3.groupGaps?.length >= 1) || !rg3.groupGaps.every((v) => vicino(v, 14, 0.5))) g3Bad.push(`lavori: tra i blocchi=[${(rg3.groupGaps ?? []).join(',')}](14)`)
    if (!vicino(lg3.gapHeadBody, 48, 0.5)) g3Bad.push(`artefatti: testata→corpo=${lg3.gapHeadBody}(48)`)
    if (!vicino(lg3.gapHeadFirst, 52, 0.5)) g3Bad.push(`artefatti: testata→primo=${lg3.gapHeadFirst}(52)`)
    if (!vicino(cg3.pillsH, 32, 0.5)) g3Bad.push(`compPillsH=${cg3.pillsH}(32)`)
    // the switch of the failed command stands on the line of the first day
    if (!vicino(cg3.gapPillsFirstRow, 12, 0.5)) g3Bad.push(`compPills→primo=${cg3.gapPillsFirstRow}(12)`)
    check(
      `4. G3 spazi verticali (${tag})`,
      g3Bad.length === 0,
      g3Bad.length === 0
        ? `46 (schede dentro) → ricerca 48 → 4 · lavori: tra i blocchi [${rg3.groupGaps.join(',')}] · artefatti: 52 · comp: sotto-schede→12`
        : g3Bad.join(' · ')
    )

    // =========================================================================
    // CONTROLLO 6 (G5): voce aperta nei Comandi (siamo già su Computer › Comandi)
    // =========================================================================
    await s.eval(`document.querySelector('[data-testid="computer-panel"] [role="tabpanel"]:not([hidden]) [data-testid="activity-row"] button')?.click(); return true`)
    await s.attendi(`!!document.querySelector('[data-testid="computer-panel"] [role="tabpanel"]:not([hidden]) [data-testid="activity-row"] pre')`, { entro: 6_000, motivo: 'dettaglio comando aperto' })
    await sleep(250)
    const g5 = await s.eval(`
      ${DOM_HELPERS}
      const b = panelBounds()
      if (!b) return { motivo: 'pannello mancante' }
      const { R } = b
      const pane = document.querySelector('[data-testid="computer-panel"] [role="tabpanel"]:not([hidden])')
      const rows = [...(pane?.querySelectorAll('[data-testid="activity-row"]') ?? [])]
      const row0 = rows[0]?.querySelector('button')
      const row1 = rows[1]?.querySelector('button')
      // the exact words hang from the row, under its name
      const pre = rows[0]?.querySelector('pre')
      const detail = pre
      if (!row0 || !row1 || !pre || !detail) return { motivo: 'elementi G5 mancanti' }
      const r0Rect = row0.getBoundingClientRect()
      const rBRect = row1.getBoundingClientRect()
      const detRect = detail.getBoundingClientRect()
      const rowTitle = row0.querySelector(':scope > span:nth-child(2)') ?? row0
      const rowTextX = firstCharRect(rowTitle)?.left ?? null
      const detTextX = firstCharRect(pre)?.left ?? null
      const nextItemTop = rows[1].getBoundingClientRect().top
      return {
        gapTop: r1(detRect.top - r0Rect.bottom),
        rowTextX: r1(rowTextX),
        detTextX: r1(detTextX),
        dxText: rowTextX !== null && detTextX !== null ? r1(detTextX - rowTextX) : null,
        bgLeft: r1(detRect.left),
        dBgLeft: r1(detRect.left - rowTitle.getBoundingClientRect().left),
        bgRight: r1(detRect.right),
        expectedBgRight: r1(R),
        dBgRight: r1(detRect.right - R),
        gapBottom: r1(nextItemTop - detRect.bottom),
        gapBottomRow: r1(rBRect.top - detRect.bottom)
      }
    `)
    const g5Ok = Boolean(
      !g5.motivo &&
      vicino(g5.gapTop, 2, 0.5) &&
      vicino(g5.dxText, 10, 1) &&
      vicino(g5.dBgLeft, 0, 0.5) &&
      vicino(g5.dBgRight, 0, 0.5) &&
      vicino(g5.gapBottom, 10, 1)
    )
    check(
      `6. G5 dettaglio voce aperta (${tag})`,
      g5Ok,
      g5.motivo
        ? g5.motivo
        : `gapTop=${g5.gapTop}(2) dxText=${g5.dxText}(10, row=${g5.rowTextX} det=${g5.detTextX}) ΔbgL=${g5.dBgLeft}(0) ΔbgR=${g5.dBgRight}(0) gapBot=${g5.gapBottom}(10)`
    )

    // (controllo 5, i menu: gira all'inizio della combinazione, finché il «+» elenca tre schede)

    // =========================================================================
    // CONTROLLO 9 (G7.1): the pill under the text opens the SAME ModelSelect — its search, ONE list
    // of models only, the popover anchored to the pill, no dialog
    // =========================================================================
    await OVERLAYS['pannello-menu-modello'](s)
    await sleep(350)
    const g71a = await s.eval(`
      ${DOM_HELPERS}
      const pill = document.querySelector('[data-testid="prompt-model"]')
      if (!pill) return { motivo: 'pillola mancante' }
      const search = [...document.querySelectorAll('input[role="combobox"]')].find((i) => i.placeholder === 'Cerca in tutte le fonti' && i.getClientRects().length > 0) ?? null
      const pop = document.querySelector('[data-slot="model-select-popover"]')
      const pr = pill.getBoundingClientRect()
      const mr = pop?.getBoundingClientRect()
      const listsInPopover = [...(pop?.querySelectorAll('[role="listbox"]') ?? [])].filter((el) => el.getClientRects().length > 0).length
      const oldMenus = document.querySelectorAll('[data-testid="bot-model-menu"]').length
      const dialog = [...document.querySelectorAll('[role="dialog"]')].find((el) => el.getClientRects().length > 0 && el.querySelector('input[role="combobox"], [data-testid="bot-model-menu"]')) ?? null
      return {
        hasSearch: !!search,
        searchInPopover: !!search && !!pop && pop.contains(search),
        listsInPopover,
        oldMenus,
        hasDialog: !!dialog,
        inside: !!mr && mr.left <= pr.left + 1 && mr.right >= pr.right - 1,
        dySopra: mr ? r1(pr.top - mr.bottom) : null,
        popoverW: pop ? r1(pop.getBoundingClientRect().width) : null
      }
    `)
    let g71b = { motivo: 'ricerca assente: non si scrive' }
    if (!g71a.motivo && g71a.hasSearch) {
      await s.scrivi('[data-slot="model-select-popover"] input[role="combobox"]', 'piccolo')
      await sleep(250)
      g71b = await s.eval(`
        const pop = document.querySelector('[data-slot="model-select-popover"]')
        // con una ricerca in corso le voci sono solo i modelli trovati, in tutte le fonti
        const options = [...(pop?.querySelectorAll('[role="option"]') ?? [])].map((o) => o.title)
        return { options }
      `)
    }
    await closeOverlays(s)
    const g71Ok = Boolean(
      !g71a.motivo && g71a.hasSearch && g71a.searchInPopover &&
      g71a.listsInPopover + g71a.oldMenus === 1 && !g71a.hasDialog &&
      g71a.inside && vicino(g71a.dySopra, 8, 1) && vicino(g71a.popoverW, 380, 1) &&
      Array.isArray(g71b.options) && g71b.options.length === 1 && g71b.options[0] === 'prova:piccolo'
    )
    check(
      `9. G7.1 pillola sotto il testo → STESSO ModelSelect, ricerca, un elenco, ancorato (${tag})`,
      g71Ok,
      `aperto=${JSON.stringify(g71a)} · dopo «piccolo»=${JSON.stringify(g71b)}`
    )

    // =========================================================================
    // CONTROLLO 10 (G7.2): lo Schermo va da L a R; il Terminale riempie la colonna, col testo su L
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
    check(`10. G7.2 Terminale e Schermo su L e R (${tag})`, g72Ok, g72Parts.join(' ') + (g72Ok ? '' : ` — ${compSubData.Schermo?.g72?.html ?? ''}`))

    // =========================================================================
    // CONTROLLO 7: zoneDiTrascinamento (nessuna regressione)
    // =========================================================================
    await OVERLAYS['pannello-attivita'](s)
    // the finished jobs start folded
    await s.eval(`document.querySelector('[data-testid="bot-group-done"] button[aria-expanded="false"]')?.click(); return true`)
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
      let prev = grp.previousElementSibling
      const reply = '[data-testid="chat-reply"]'
      while (prev && !prev.matches(reply) && !prev.querySelector(reply)) prev = prev.previousElementSibling
      const botBubble = prev?.matches(reply) ? prev : prev?.querySelector(reply)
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
        // the row starts where the words of the bot start; its own text is 8 px further in
        dxLeft: botTextLeft !== null ? r1(Math.abs(tr.left - botTextLeft)) : null,
        textInset: r1(textLine(toggle) - tr.left),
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
          tinted: !!bgRgba && bgRgba[3] > 0,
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
            tinted: (!!bgSum && bgSum[3] > 0) || (!!bgNot && bgNot[3] > 0),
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
      vicino(g6Base.textInset, 8, 0.5) &&
      g6Base.overflowRight <= 0.5 &&
      g6Base.bgBeforeRgba?.[3] === 0 &&
      g6Hover.tinted &&
      !g6Child.motivo &&
      g6Child.right <= g6Base.botRight + 0.5 &&
      g6Child.hoverMatches && g6Child.tinted
    )
    check(
      `8. G6 chat avvii automatici e hover Disclosure (${tag})`,
      g6Ok,
      g6Base.motivo
        ? g6Base.motivo
        : `dxL=${g6Base.dxLeft}(≤0.5) overR=${g6Base.overflowRight}(≤0.5) testo=${g6Base.textInset}(8) fondo al passaggio=${g6Hover.tinted} childR=${g6Child.right}/${g6Base.botRight} childFondo=${g6Child.tinted} childHover=${g6Child.hoverMatches}`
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
      const el = row.closest('[class*="max-w-[85%]"]') ?? row
      const reply = '[data-testid="chat-reply"]'
      const bot = [...document.querySelectorAll(reply)].findLast((r) => r.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)
      if (!bot) return { motivo: 'risposta del bot sopra la riga non trovata' }
      const br = bot.getBoundingClientRect()
      const botTextLeft = firstCharRect(bot)?.left ?? null
      const leadIcon = row.querySelector('svg')
      const rr = row.getBoundingClientRect()
      const rowLeft = rr.left
      const inset = leadIcon ? leadIcon.getBoundingClientRect().left - rowLeft : null
      const rowText = row.firstElementChild?.lastElementChild ?? row
      return {
        testo: (row.textContent ?? '').replace(/\\s+/g, ' ').trim().slice(0, 90),
        avvolto: el !== row,
        botLeft: r1(botTextLeft), botRight: r1(br.right),
        rowLeft: r1(rowLeft), inset,
        dxLeft: rowLeft !== null && botTextLeft !== null ? r1(Math.abs(rowLeft - botTextLeft)) : null,
        rowTextLeft: r1(firstCharRect(rowText)?.left ?? null),
        rowRight: r1(rr.right), rowW: r1(rr.width),
        overflowRight: r1(rr.right - br.right)
      }
    `)
    check(
      `11. G7.3 riga «Risposta vuota» nella colonna del bot (${tag})`,
      !g73.motivo && g73.inset !== null && Math.abs(g73.inset - 16) <= 0.5 && g73.dxLeft !== null && g73.dxLeft <= 0.5 && g73.overflowRight <= 0.5,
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
