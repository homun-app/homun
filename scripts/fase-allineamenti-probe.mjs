#!/usr/bin/env node
// Sonda della fase allineamenti (L1–L4 + zoneDiTrascinamento): i 5 controlli
// automatici della spec, in chiaro e in scuro, 1440×900.
// Dati temporanei, modello finto su 127.0.0.1, CLI container finta, squadra
// con membri e bot con attività nel Computer e voci in Libreria.
//
//   node scripts/fase-allineamenti-probe.mjs
import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { avviaSonda, zoneDiTrascinamento, ROOT, messaggioTentativiLocali, messaggioLlamaServer } from './lib/sonda.mjs'
import { preparaDeterministica, withDb, closeOverlays, OVERLAYS, ISTANTE_FERMO } from './lib/scene.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { ollamaFinto } from './lib/servizio-locale-finto.mjs'

const PREFIX = 'sandbot-allineamenti'
const T0 = Date.now()
const log = (...a) => console.log('[fase-allineamenti]', `+${((Date.now() - T0) / 1000).toFixed(1)}s`, ...a)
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

const seminaComandi = (ctx) => {
  withDb(s, (db) => {
    const insJob = db.prepare(`
      INSERT OR REPLACE INTO shell_jobs (id, agent_id, command, secret_names, mode, pid, log_path, started_at, status, exit_code, finished_at, awaited, notified)
      VALUES (?, ?, ?, '[]', 'box', NULL, '', ?, ?, ?, ?, 0, 0)
    `)
    const jobs = [
      ['sh-all-1', 'git status --short', ISTANTE_FERMO - 900_000, 'done', 0, ISTANTE_FERMO - 898_000],
      ['sh-all-2', 'ls -la workspace/', ISTANTE_FERMO - 600_000, 'done', 0, ISTANTE_FERMO - 599_000],
      ['sh-all-3', 'rg -n "Museo Egizio" docs/', ISTANTE_FERMO - 300_000, 'done', 0, ISTANTE_FERMO - 298_000],
      ['sh-all-4', 'python3 scripts/estrai_prezzi.py', ISTANTE_FERMO - 60_000, 'done', 0, ISTANTE_FERMO - 55_000]
    ]
    for (const [id, cmd, st, status, code, fin] of jobs) {
      insJob.run(id, ctx.mainBot.id, cmd, st, status, code, fin)
    }
  })
}

const muoviMouse = async (x, y) => {
  await s.mouse({ type: 'mouseMoved', x: Math.round(x), y: Math.round(y), button: 'none', buttons: 0 })
  await sleep(260)
}

/** Misura una riga di pillole (Libreria o Computer), inclusi hover attivo e inattivo. */
const misuraRigaPillole = async (selettoreBottoni, idxAttiva, idxInattiva) => {
  await s.puntatoreNeutro()
  await sleep(200)
  const base = await s.eval(`
    const panel = document.querySelector('[data-testid="bot-panel"]')
    const tablist = panel?.querySelector('[role="tablist"]')
    const btns = [...document.querySelectorAll(${JSON.stringify(selettoreBottoni)})]
    if (!panel || !tablist || btns.length < 2) return { motivo: 'elementi mancanti', n: btns.length }
    const pr = panel.getBoundingClientRect()
    const tr = tablist.getBoundingClientRect()
    const b0 = btns[0]
    const b1 = btns[1]
    const r0 = b0.getBoundingClientRect()
    const r1 = b1.getBoundingClientRect()
    const act = btns[${idxAttiva}] ?? btns[0]
    const inact = btns[${idxInattiva}] ?? btns[1]
    const csAct = getComputedStyle(act)
    const csInact = getComputedStyle(inact)
    const cs0 = getComputedStyle(b0)
    const rAct = act.getBoundingClientRect()
    const rInact = inact.getBoundingClientRect()
    return {
      labels: btns.map((b) => (b.textContent ?? '').trim()),
      firstLeftRel: r0.left - pr.left,
      gapFromTabs: r0.top - tr.bottom,
      height: r0.height,
      radius: parseFloat(cs0.borderTopLeftRadius),
      fontSize: parseFloat(cs0.fontSize),
      fontWeight: parseFloat(cs0.fontWeight),
      padLeft: parseFloat(cs0.paddingLeft),
      padRight: parseFloat(cs0.paddingRight),
      gapBetween: r1.left - r0.right,
      activeBg: csAct.backgroundColor,
      inactiveBg: csInact.backgroundColor,
      actPt: { x: rAct.left + rAct.width / 2, y: rAct.top + rAct.height / 2 },
      inactPt: { x: rInact.left + rInact.width / 2, y: rInact.top + rInact.height / 2 }
    }
  `)
  if (base.motivo) return base
  await muoviMouse(base.inactPt.x, base.inactPt.y)
  const inactiveHoverBg = await s.eval(`
    const btns = [...document.querySelectorAll(${JSON.stringify(selettoreBottoni)})]
    const inact = btns[${idxInattiva}] ?? btns[1]
    return inact ? getComputedStyle(inact).backgroundColor : null
  `)
  await muoviMouse(base.actPt.x, base.actPt.y)
  const activeHoverBg = await s.eval(`
    const btns = [...document.querySelectorAll(${JSON.stringify(selettoreBottoni)})]
    const act = btns[${idxAttiva}] ?? btns[0]
    return act ? getComputedStyle(act).backgroundColor : null
  `)
  await s.puntatoreNeutro()
  await sleep(180)
  return { ...base, inactiveHoverBg, activeHoverBg }
}

let porta = null
try {
  porta = (await s.avvia()).porta
  await s.viewport(1440, 900)
  const { ctx } = await preparaDeterministica(s, { providerPort })
  // Modalità box + bridge con CLI finta ready: così Computer mostra Schermo · Terminale · File · Comandi
  await s.rpc(`settingsSet('sandbox.mode', 'box')`)
  await s.rpc(`settingsSet('sandbox.network', 'bridge')`)
  seminaComandi(ctx)
  await s.eval(`location.reload(); return true`)
  await s.attendi(`!!document.querySelector('aside nav')`, { entro: 12_000, motivo: 'app ricaricata' })
  await sleep(500)

  for (const tema of ['chiaro', 'scuro']) {
    await closeOverlays(s)
    await s.tema(tema)
    await s.puntatoreNeutro()
    await sleep(200)

    // ---- Controllo 1 (L1): freccia della squadra chiusa e aperta ----
    const l1 = await (async () => {
      const gid = ctx.group.id
      // Assicura stato chiuso all'inizio
      await s.eval(`
        const b = document.querySelector('[data-group="${gid}"] button[aria-expanded]')
        if (b && b.getAttribute('aria-expanded') === 'true') b.click()
        return true
      `)
      await sleep(300)
      const readTeam = () => s.eval(`
        const row = document.querySelector('[data-group="${gid}"]')
        const btn = row?.querySelector('button[aria-expanded]')
        const svg = row?.querySelector('.side-chevron svg')
        const name = row?.querySelector('[data-testid="row-name"]')
        if (!row || !btn || !svg || !name) return { motivo: 'elementi squadra mancanti' }
        const sr = svg.getBoundingClientRect()
        const nr = name.getBoundingClientRect()
        const br = btn.getBoundingClientRect()
        return {
          expanded: btn.getAttribute('aria-expanded'),
          svgCx: sr.left + sr.width / 2,
          svgCy: sr.top + sr.height / 2,
          nameCy: nr.top + nr.height / 2,
          dy: Math.abs((sr.top + sr.height / 2) - (nr.top + nr.height / 2)),
          btnCy: br.top + br.height / 2
        }
      `)
      const closed = await readTeam()
      await s.eval(`document.querySelector('[data-group="${gid}"] button[aria-expanded]')?.click(); return true`)
      await sleep(350)
      const open = await readTeam()
      const dx = closed.motivo || open.motivo ? null : Math.abs(open.svgCx - closed.svgCx)
      // Richiudi per pulizia
      await s.eval(`
        const b = document.querySelector('[data-group="${gid}"] button[aria-expanded]')
        if (b && b.getAttribute('aria-expanded') === 'true') b.click()
        return true
      `)
      await sleep(200)
      return { closed, open, dx }
    })()
    const l1Ok = Boolean(
      !l1.closed.motivo && !l1.open.motivo &&
      l1.closed.expanded === 'false' && l1.open.expanded === 'true' &&
      l1.closed.dy <= 1 && l1.open.dy <= 1 && l1.dx !== null && l1.dx <= 0.5
    )
    check(
      `1. L1 freccia squadra chiusa/aperta (${tema})`,
      l1Ok,
      l1.closed.motivo || l1.open.motivo
        ? JSON.stringify(l1)
        : `chiusa Δy=${f1(l1.closed.dy)} (≤1) · aperta Δy=${f1(l1.open.dy)} (≤1) · Δx(chiusa↔aperta)=${f1(l1.dx)} (≤0.5) · svgCx=${f1(l1.closed.svgCx)}→${f1(l1.open.svgCx)}`
    )

    // ---- Controllo 2 (L2): pillole Libreria ↔ sotto-schede Computer ----
    await OVERLAYS['pannello-libreria'](s)
    await s.attendi(`document.querySelectorAll('[data-testid="bot-library-filters"] button').length === 3`, { entro: 6_000, motivo: 'pillole Libreria' })
    const libPills = await misuraRigaPillole('[data-testid="bot-library-filters"] button', 0, 1)

    await s.clic('bot-tab-computer')
    await s.attendi(`document.querySelectorAll('[data-testid="computer-panel"] header button').length >= 2`, { entro: 6_000, motivo: 'sotto-schede Computer' })
    await sleep(250)
    // Attiva la prima sotto-scheda così indice 0 è attiva e indice 1 inattiva come in Libreria
    await s.eval(`document.querySelector('[data-testid="computer-panel"] header button')?.click(); return true`)
    await sleep(250)
    const compPills = await misuraRigaPillole('[data-testid="computer-panel"] header button', 0, 1)

    const l2Diffs = []
    if (libPills.motivo || compPills.motivo) {
      l2Diffs.push(`mancanti: lib=${libPills.motivo ?? 'ok'} comp=${compPills.motivo ?? 'ok'}`)
    } else {
      for (const [k, label] of [
        ['firstLeftRel', 'x'], ['gapFromTabs', 'distTabs'], ['height', 'h'], ['radius', 'r'],
        ['fontSize', 'fs'], ['fontWeight', 'fw'], ['padLeft', 'pl'], ['padRight', 'pr'], ['gapBetween', 'gap']
      ]) {
        const a = libPills[k], b = compPills[k]
        const eq = k === 'radius' ? (a >= 999 && b >= 999) || vicino(a, b, 0.5) : vicino(a, b, 0.5)
        if (!eq) l2Diffs.push(`${label}:${f1(a)}≠${f1(b)}`)
      }
      if (libPills.activeBg !== compPills.activeBg) l2Diffs.push(`activeBg:${libPills.activeBg}≠${compPills.activeBg}`)
      if (libPills.inactiveHoverBg !== compPills.inactiveHoverBg) l2Diffs.push(`hoverInact:${libPills.inactiveHoverBg}≠${compPills.inactiveHoverBg}`)
      if (libPills.activeHoverBg !== compPills.activeHoverBg) l2Diffs.push(`hoverAct:${libPills.activeHoverBg}≠${compPills.activeHoverBg}`)
    }
    check(
      `2. L2 pillole Libreria ↔ Computer (${tema})`,
      l2Diffs.length === 0,
      l2Diffs.length === 0
        ? `x=${f1(libPills.firstLeftRel)}/${f1(compPills.firstLeftRel)} distTabs=${f1(libPills.gapFromTabs)}/${f1(compPills.gapFromTabs)} h=${f1(libPills.height)}/${f1(compPills.height)} r=${libPills.radius >= 999 ? 'full' : f1(libPills.radius)}/${compPills.radius >= 999 ? 'full' : f1(compPills.radius)} fs=${libPills.fontSize}/${compPills.fontSize} fw=${libPills.fontWeight}/${compPills.fontWeight} px=${libPills.padLeft}/${compPills.padLeft} gap=${f1(libPills.gapBetween)}/${f1(compPills.gapBetween)} bg=uguali`
        : `diff=[${l2Diffs.join(' · ')}]`
    )

    // ---- Controllo 3 (L3): hover delle righe con inset 8/8, raggio rounded-control, x testo = x titolo ----
    // 3a. Libreria
    await s.clic('bot-tab-library')
    await s.attendi(`document.querySelectorAll('[data-testid="bot-library"] button').length >= 4`, { entro: 6_000, motivo: 'righe Libreria' })
    await sleep(250)
    const libTarget = await s.eval(`
      const lib = document.querySelector('[data-testid="bot-library"]')
      const rowBtn = [...(lib?.querySelectorAll('button') ?? [])].find((b) => !b.closest('[data-testid="bot-library-filters"]'))
      if (!rowBtn) return null
      const r = rowBtn.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    `)
    let l3Lib = { motivo: 'riga Libreria non trovata' }
    if (libTarget) {
      await muoviMouse(libTarget.x, libTarget.y)
      l3Lib = await s.eval(`
        const panel = document.querySelector('[data-testid="bot-panel"]')
        const scroll = document.querySelector('[data-testid="bot-panel-scroll"]')
        const lib = document.querySelector('[data-testid="bot-library"]')
        const rowBtn = [...(lib?.querySelectorAll('button') ?? [])].find((b) => !b.closest('[data-testid="bot-library-filters"]'))
        const titleP = [...(lib?.querySelectorAll('p') ?? [])].find((p) => (p.textContent ?? '').trim().length > 0)
        if (!panel || !scroll || !rowBtn || !titleP) return { motivo: 'elementi Libreria mancanti' }
        const textBox = (el) => {
          const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
          let n
          while ((n = w.nextNode())) {
            if ((n.textContent ?? '').trim().length > 0) {
              const range = document.createRange()
              range.selectNodeContents(n)
              return range.getBoundingClientRect()
            }
          }
          return el.getBoundingClientRect()
        }
        const csRow = getComputedStyle(rowBtn)
        const flat = rowBtn.firstElementChild
        const csFlat = flat ? getComputedStyle(flat) : null
        const hoverEl = csRow.backgroundColor !== 'rgba(0, 0, 0, 0)' ? rowBtn : (csFlat && csFlat.backgroundColor !== 'rgba(0, 0, 0, 0)' ? flat : rowBtn)
        const csH = getComputedStyle(hoverEl)
        const hr = hoverEl.getBoundingClientRect()
        const pr = panel.getBoundingClientRect()
        const sr = scroll.getBoundingClientRect()
        const flatRow = flat ?? rowBtn
        const firstInner = flatRow.firstElementChild
        const lastInner = flatRow.lastElementChild
        const rowTextRect = textBox(firstInner ?? flatRow)
        const titleRect = textBox(titleP)
        const trailRect = (lastInner ?? flatRow).getBoundingClientRect()
        return {
          bg: csH.backgroundColor,
          radius: parseFloat(csH.borderTopLeftRadius),
          insetLeft: rowTextRect.left - hr.left,
          insetRight: hr.right - trailRect.right,
          marginPanelLeft: hr.left - (pr.left + parseFloat(getComputedStyle(panel).borderLeftWidth)),
          // fase gerarchia-pannello G1: con R = bordo destro − 20 px e hover che sporge di 8 px (a −12 px dal pannello, 6 px prima della barra da 6 px), si misura dal bordo destro del pannello come in Comandi (12 px ≥ 8)
          marginPanelRight: pr.right - hr.right,
          dxTitle: Math.abs(rowTextRect.left - titleRect.left),
          textX: rowTextRect.left - pr.left,
          titleX: titleRect.left - pr.left
        }
      `)
      await s.puntatoreNeutro()
      await sleep(180)
    }

    // 3b. Computer › Comandi
    // (le righe Comandi sono compatte, FlatRow compact: si prendono con data-flat-row="compact" —
    // fase comandi leggibili C8: erano passate al data-testid quando stavano nella misura default)
    await s.clic('bot-tab-computer')
    await s.attendi(`!!document.querySelector('[data-testid="computer-panel"]')`, { entro: 6_000, motivo: 'Computer aperto' })
    await s.eval(`
      const b = [...document.querySelectorAll('[data-testid="computer-panel"] header button')].find((x) => (x.textContent ?? '').trim() === 'Comandi')
      b?.click()
      return !!b
    `)
    await s.attendi(`document.querySelectorAll('[data-testid="computer-panel"] [data-flat-row="compact"]').length >= 1`, { entro: 6_000, motivo: 'righe Comandi caricate' })
    await sleep(250)
    const cmdTarget = await s.eval(`
      const row = document.querySelector('[data-testid="computer-panel"] [data-flat-row="compact"]')
      if (!row) return null
      const r = row.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    `)
    let l3Cmd = { motivo: 'riga Comandi non trovata' }
    if (cmdTarget) {
      await muoviMouse(cmdTarget.x, cmdTarget.y)
      l3Cmd = await s.eval(`
        const panel = document.querySelector('[data-testid="bot-panel"]')
        const flat = document.querySelector('[data-testid="computer-panel"] [data-flat-row="compact"]')
        if (!panel || !flat) return { motivo: 'riga Comandi mancante' }
        const btn = flat.closest('button')
        const csFlat = getComputedStyle(flat)
        const csBtn = btn ? getComputedStyle(btn) : null
        const hoverEl = csFlat.backgroundColor !== 'rgba(0, 0, 0, 0)' ? flat : (csBtn && csBtn.backgroundColor !== 'rgba(0, 0, 0, 0)' ? btn : (btn ?? flat))
        const csH = getComputedStyle(hoverEl)
        const hr = hoverEl.getBoundingClientRect()
        const pr = panel.getBoundingClientRect()
        const firstChild = flat.firstElementChild
        const lastChild = flat.lastElementChild
        const rFirst = firstChild ? firstChild.getBoundingClientRect() : flat.getBoundingClientRect()
        const rLast = lastChild ? lastChild.getBoundingClientRect() : flat.getBoundingClientRect()
        return {
          bg: csH.backgroundColor,
          radius: parseFloat(csH.borderTopLeftRadius),
          insetLeft: rFirst.left - hr.left,
          insetRight: hr.right - rLast.right,
          marginPanelLeft: hr.left - (pr.left + parseFloat(getComputedStyle(panel).borderLeftWidth)),
          marginPanelRight: pr.right - hr.right
        }
      `)
      await s.puntatoreNeutro()
      await sleep(180)
    }

    const l3LibOk = Boolean(
      !l3Lib.motivo &&
      l3Lib.bg !== 'rgba(0, 0, 0, 0)' &&
      vicino(l3Lib.insetLeft, 8, 0.5) && vicino(l3Lib.insetRight, 8, 0.5) &&
      vicino(l3Lib.radius, 8, 0.5) &&
      l3Lib.marginPanelLeft >= 8 && l3Lib.marginPanelRight >= 8 &&
      l3Lib.dxTitle <= 0.5
    )
    const l3CmdOk = Boolean(
      !l3Cmd.motivo &&
      l3Cmd.bg !== 'rgba(0, 0, 0, 0)' &&
      vicino(l3Cmd.insetLeft, 8, 0.5) && vicino(l3Cmd.insetRight, 8, 0.5) &&
      vicino(l3Cmd.radius, 8, 0.5) &&
      l3Cmd.marginPanelLeft >= 8 && l3Cmd.marginPanelRight >= 8
    )
    check(
      `3. L3 hover righe pannello inset 8/8 + rounded-control + x titolo (${tema})`,
      l3LibOk && l3CmdOk,
      `Lib[in=${f1(l3Lib.insetLeft)}/${f1(l3Lib.insetRight)} r=${f1(l3Lib.radius)} Δtitle=${f1(l3Lib.dxTitle)} pad=${f1(l3Lib.marginPanelLeft)}/${f1(l3Lib.marginPanelRight)} bg=${l3Lib.bg}] · Cmd[in=${f1(l3Cmd.insetLeft)}/${f1(l3Cmd.insetRight)} r=${f1(l3Cmd.radius)} pad=${f1(l3Cmd.marginPanelLeft)}/${f1(l3Cmd.marginPanelRight)} bg=${l3Cmd.bg}]`
    )
    await closeOverlays(s)

    // ---- Controllo 4 (L4): riga utente in fondo alla barra laterale ----
    const l4 = await s.eval(`
      const trigger = document.querySelector('[data-testid="account-menu-trigger"]')
      const nav = document.querySelector('[data-testid="sidebar-nav-fixed"]')
      if (!trigger || !nav) return { motivo: 'trigger o nav mancanti' }
      const circle = [...trigger.querySelectorAll('span')].find((sp) => sp.className.includes('rounded-full'))
      const nameSpan = [...trigger.querySelectorAll('span')].find((sp) => sp.className.includes('truncate'))
      const navBtn = nav.querySelector('button')
      const navIcon = navBtn?.querySelector('svg')
      const navLabel = [...(navBtn?.querySelectorAll('span') ?? [])].find((sp) => !sp.querySelector('svg') && (sp.textContent ?? '').trim().length > 0)
      if (!circle || !nameSpan || !navIcon || !navLabel) return { motivo: 'figli account/nav mancanti' }
      const textBox = (el) => {
        const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
        let n
        while ((n = w.nextNode())) {
          if ((n.textContent ?? '').trim().length > 0) {
            const range = document.createRange()
            range.selectNodeContents(n)
            return range.getBoundingClientRect()
          }
        }
        return el.getBoundingClientRect()
      }
      const cr = circle.getBoundingClientRect()
      const nr = nameSpan.getBoundingClientRect()
      const ntr = textBox(nameSpan)
      const ir = navIcon.getBoundingClientRect()
      const lr = textBox(navLabel)
      return {
        userName: (nameSpan.textContent ?? '').trim(),
        dy: Math.abs((cr.top + cr.height / 2) - (nr.top + nr.height / 2)),
        dxCircle: Math.abs((cr.left + cr.width / 2) - (ir.left + ir.width / 2)),
        dxName: Math.abs(ntr.left - lr.left),
        circleCx: cr.left + cr.width / 2,
        navIconCx: ir.left + ir.width / 2,
        nameX: ntr.left,
        navLabelX: lr.left,
        circleCy: cr.top + cr.height / 2,
        nameCy: nr.top + nr.height / 2
      }
    `)
    const l4Ok = Boolean(
      !l4.motivo &&
      l4.userName.length > 0 &&
      l4.dy <= 1 && l4.dxCircle <= 0.5 && l4.dxName <= 0.5
    )
    check(
      `4. L4 riga utente in fondo alla barra (${tema})`,
      l4Ok,
      l4.motivo
        ? JSON.stringify(l4)
        : `«${l4.userName}» Δy=${f1(l4.dy)} (≤1) · ΔxCerchio=${f1(l4.dxCircle)} (≤0.5, ${f1(l4.circleCx)} vs ${f1(l4.navIconCx)}) · ΔxNome=${f1(l4.dxName)} (≤0.5, ${f1(l4.nameX)} vs ${f1(l4.navLabelX)})`
    )

    // ---- Controllo 5: zone di trascinamento ----
    const zone = await zoneDiTrascinamento(s)
    const violazioni = zone?.violazioni ?? []
    check(
      `5. zone di trascinamento (${tema})`,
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
