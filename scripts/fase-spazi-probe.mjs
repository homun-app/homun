#!/usr/bin/env node
// Sonda della fase spazi (S1–S5): gli 8 controlli automatici della spec.
// Dati temporanei, modello finto e DUE provider finti (2 modelli ciascuno) su
// 127.0.0.1, CLI container finta, 1440×900, chiaro E scuro.
//
//   node scripts/fase-spazi-probe.mjs
import { createServer } from 'node:http'
import { chmodSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { avviaSonda, zoneDiTrascinamento, ROOT, messaggioTentativiLocali, messaggioLlamaServer } from './lib/sonda.mjs'
import { preparaDeterministica, withDb, closeOverlays, OVERLAYS, SETTINGS_ROOT, impostazioni, apriPaginaBot } from './lib/scene.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { ollamaFinto } from './lib/servizio-locale-finto.mjs'

const PREFIX = 'sandbot-spazi'
const RENDERER = join(ROOT, 'src/renderer/src')
const GUARDIA = join(ROOT, 'src/__tests__/guardie/spacing-scale.test.ts')
const ECCEZIONI = join(ROOT, 'src/__tests__/guardie/spacing-eccezioni.json')
const T0 = Date.now()
const log = (...a) => console.log('[fase-spazi]', `+${((Date.now() - T0) / 1000).toFixed(1)}s`, ...a)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let failed = 0
const check = (name, ok, detail = '') => {
  if (!ok) failed++
  log(`${ok ? 'OK ' : 'KO '} ${name}${detail ? ` — ${detail}` : ''}`)
}
const vicino = (v, atteso, toll) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v - atteso) <= toll
const f1 = (v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v)

/** Controllo 6 (statico): la guardia della scala esiste, le eccezioni sono al massimo 15, nei .tsx del renderer restano 0 classi di spazio fuori scala. */
const controlloScala = () => {
  const test = existsSync(GUARDIA)
  let eccezioni = null
  if (existsSync(ECCEZIONI)) {
    try { eccezioni = JSON.parse(readFileSync(ECCEZIONI, 'utf8')) } catch { eccezioni = null }
  }
  const ammesse = new Set(Array.isArray(eccezioni) ? eccezioni.map((e) => `${e.file}::${e.classe ?? e.className ?? e.class}`) : [])
  // le classi di SPAZIO con una misura fuori dalla scala da 4 px (S4): 0.5 · 1.5 · 2.5 · 3.5 · [Npx]
  const fuori = /(?<![\w-])-?(?:p|px|py|pt|pr|pb|pl|ps|pe|m|mx|my|mt|mr|mb|ml|ms|me|gap|gap-x|gap-y|space-x|space-y)-(0\.5|1\.5|2\.5|3\.5|\[[^\]\s]+)(?![\w.])/g
  const violazioni = []
  const cammina = (dir) => {
    for (const nome of readdirSync(dir).sort()) {
      const percorso = join(dir, nome)
      if (statSync(percorso).isDirectory()) cammina(percorso)
      else if (nome.endsWith('.tsx')) {
        const rel = relative(ROOT, percorso)
        readFileSync(percorso, 'utf8').split('\n').forEach((riga, i) => {
          for (const classe of riga.matchAll(fuori)) {
            if (!ammesse.has(`${rel}::${classe[0]}`)) violazioni.push(`${rel}:${i + 1} ${classe[0]}`)
          }
        })
      }
    }
  }
  cammina(RENDERER)
  const file = new Set(violazioni.map((v) => v.split(':')[0])).size
  const ok = test && Array.isArray(eccezioni) && eccezioni.length <= 15 && violazioni.length === 0
  check(
    '6. guardia della scala',
    ok,
    `test=${test ? 'esiste' : 'ASSENTE'} · eccezioni=${Array.isArray(eccezioni) ? `${eccezioni.length}/15` : 'assenti'} · fuori scala=${violazioni.length} in ${file} file${violazioni.length ? ` (es. ${violazioni.slice(0, 3).join(' · ')})` : ''}`
  )
}

// Due provider finti, 2 modelli ciascuno, su 127.0.0.1: così il selettore del modello ha due gruppi
const serverModelli = createServer((req, res) => {
  const percorso = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
  const dati = percorso.startsWith('/p1/')
    ? [{ id: 'deepseek-chat' }, { id: 'deepseek-reasoner' }]
    : percorso.startsWith('/p2/')
      ? [{ id: 'glm-5.3' }, { id: 'glm-5.3-flash' }]
      : []
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: dati }))
})
await new Promise((r) => serverModelli.listen(0, '127.0.0.1', r))
const portaModelli = serverModelli.address().port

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

const salvaProvider = (p) => s.rpc(`saveProvider(${JSON.stringify(p)})`)

/** Il clic VERO del mouse (i menu a discesa di Radix si aprono alla pressione, non al click). */
const clicVero = async (selettore) => {
  const c = await s.centro(`document.querySelector(${JSON.stringify(selettore)})`)
  if (!c) throw new Error(`clicVero: ${selettore} non trovato`)
  await s.mouse({ type: 'mouseMoved', x: c.x, y: c.y, button: 'none', buttons: 0 })
  await s.mouse({ type: 'mousePressed', x: c.x, y: c.y, button: 'left', buttons: 1, clickCount: 1 })
  await s.mouse({ type: 'mouseReleased', x: c.x, y: c.y, button: 'left', buttons: 0, clickCount: 1 })
}

// Misura di un elemento: stile del testo, riquadro, dove parte il TESTO e i centri
const STILE = `
  const stile = (el) => {
    const cs = getComputedStyle(el)
    const b = el.getBoundingClientRect()
    const r = document.createRange()
    r.selectNodeContents(el)
    const righe = r.getClientRects()
    const t = righe.length ? righe[0] : b
    return {
      testo: (el.textContent ?? '').trim().slice(0, 24),
      mono: /mono/i.test(cs.fontFamily), maiuscolo: cs.textTransform === 'uppercase',
      px: parseFloat(cs.fontSize), peso: cs.fontWeight, colore: cs.color, spazio: cs.letterSpacing,
      h: b.height, top: b.top, bottom: b.bottom, left: b.left, right: b.right, width: b.width,
      x: t.left, cy: t.top + t.height / 2
    }
  }
`

let porta = null
try {
  controlloScala()

  porta = (await s.avvia()).porta
  await s.viewport(1440, 900)
  const { ctx } = await preparaDeterministica(s, { providerPort })

  await salvaProvider({ id: 'spazi-p1', name: 'DeepSeek', kind: 'openai-compatible', baseUrl: `http://127.0.0.1:${portaModelli}/p1/v1`, apiKey: 'chiave-finta-1', enabled: true })
  await salvaProvider({ id: 'spazi-p2', name: 'Z.ai', kind: 'openai-compatible', baseUrl: `http://127.0.0.1:${portaModelli}/p2/v1`, apiKey: 'chiave-finta-2', enabled: true })
  await salvaProvider({ id: 'finto', name: 'Finto (locale)', kind: 'openai-compatible', baseUrl: `http://127.0.0.1:${providerPort}/v1`, apiKey: 'chiave-finta-di-prova', enabled: false })
  await s.rpc(`settingsSet('models.main', ${JSON.stringify({ providerId: 'spazi-p2', model: 'glm-5.3-flash', thinking: null })})`)
  withDb(s, (db) => {
    db.prepare('UPDATE agents SET provider_id = NULL, model = NULL, status = ?, unread = 0 WHERE id = ?').run('idle', ctx.mainBot.id)
  })
  await s.eval(`location.reload(); return true`)
  await s.attendi(`!!document.querySelector('aside nav')`, { entro: 12_000, motivo: 'app ricaricata' })
  await sleep(600)

  // S1, parte statica: NESSUN menu dell'app usa oggi DropdownMenuLabel (grep: solo la definizione in ui/dropdown-menu.tsx) — lo stile si legge dal componente
  const dmSrc = readFileSync(join(RENDERER, 'components/ui/dropdown-menu.tsx'), 'utf8')
  const etichetta = /<DropdownMenuPrimitive\.Label[\s\S]*?className=\{cn\('([^']*)'/.exec(dmSrc)?.[1] ?? ''
  const etichettaLabel = /\btext-label\b/.test(etichetta) && /\btext-muted-foreground\b/.test(etichetta) && !/\btext-caption\b/.test(etichetta)
  const chiUsaEtichetta = (() => {
    const usi = []
    const cammina = (dir) => {
      for (const nome of readdirSync(dir).sort()) {
        const p = join(dir, nome)
        if (statSync(p).isDirectory()) cammina(p)
        else if (nome.endsWith('.tsx') && !p.endsWith('ui/dropdown-menu.tsx') && /<DropdownMenuLabel\b/.test(readFileSync(p, 'utf8'))) usi.push(relative(RENDERER, p))
      }
    }
    cammina(RENDERER)
    return usi
  })()
  log(`INFO DropdownMenuLabel: la usano ${chiUsaEtichetta.length} file (${chiUsaEtichetta.join(', ') || 'nessuno'}); classe del componente: «${etichetta}»`)

  for (const tema of ['chiaro', 'scuro']) {
    await closeOverlays(s)
    await s.tema(tema)
    const muted = await s.eval(`const e = document.createElement('span'); e.style.color = 'var(--muted-foreground)'; document.body.appendChild(e); const c = getComputedStyle(e).color; e.remove(); return c`)

    // ---- 3. un menu a discesa: il «+» della colonna del bot (le schede che si possono aggiungere) ----
    await OVERLAYS['pannello-menu-altro'](s)
    await sleep(500)
    const menu = await s.eval(`${STILE}
      const c = [...document.querySelectorAll('[data-slot="dropdown-menu-content"]')].find((el) => el.getClientRects().length > 0)
      if (!c) return null
      const cs = getComputedStyle(c)
      const voci = [...c.querySelectorAll('[data-slot="dropdown-menu-item"]')]
      return { padSx: parseFloat(cs.paddingLeft), padDx: parseFloat(cs.paddingRight),
        etichette: [...c.querySelectorAll('[data-slot="dropdown-menu-label"]')].map(stile), voci: voci.map(stile) }
    `)
    const vociOk = Boolean(menu && menu.voci.length > 0 && menu.voci.every((v) => vicino(v.h, 34, 0.5)))
    const insetOk = Boolean(menu && vicino(menu.padSx, 5, 0.5) && vicino(menu.padDx, 5, 0.5))
    check(
      `3. menu a discesa «+» della colonna del bot (${tema})`,
      vociOk && insetOk && etichettaLabel,
      menu
        ? `vociH=[${menu.voci.map((v) => f1(v.h)).join(',')}] (34) · inset=${f1(menu.padSx)}/${f1(menu.padDx)} (8±1) · titolo di gruppo nel menu: ${menu.etichette.length} · DropdownMenuLabel=${etichettaLabel ? 'livello label' : 'caption'}`
        : 'menu non aperto'
    )
    await closeOverlays(s)

    // ---- 1 e 2. il menu del modello, dalla pillola sotto il campo di scrittura (fase gerarchia-pannello G7.1: il popover dello STESSO ModelSelect — ricerca, gruppi, «Collega» — al posto del DropdownMenu della tappa 1 e del foglio di prima; la pillola stava nella testata del pannello). Misure dei mockup approvati il 27 dicembre 2026: voci 36, inset 8, titoli di gruppo 13 px alti 28, 4 tra un gruppo e l'altro ----
    await OVERLAYS['pannello-menu-modello'](s)
    await s.attendi(`(() => { const m = document.querySelector('[data-slot="model-select-popover"]'); return !!m && m.querySelectorAll('[role="group"]').length >= 2 && m.querySelectorAll('[role="group"] [role="option"]').length >= 4 })()`, { entro: 10_000, motivo: 'il menu del modello aperto con due gruppi caricati' })
    await sleep(500)
    const sel = await s.eval(`${STILE}
      const box = document.querySelector('[data-slot="model-select-popover"]')
      if (!box) return null
      const cs = getComputedStyle(box)
      const gruppi = [...box.querySelectorAll('[role="group"]')].map((g) => {
        const testa = g.querySelector(':scope > p[role="presentation"]')
        return testa ? { testa: stile(testa), voci: [...g.querySelectorAll('[role="option"]')].map(stile) } : null
      }).filter(Boolean)
      const riquadro = box.getBoundingClientRect()
      return { padSx: parseFloat(cs.paddingLeft), padDx: parseFloat(cs.paddingRight), riquadro: { left: riquadro.left, right: riquadro.right }, gruppi }
    `)
    const teste = sel?.gruppi.map((g) => g.testa) ?? []
    const vociSel = sel?.gruppi.flatMap((g) => g.voci) ?? []
    const t0 = teste[0]
    check(
      `1. titoli dei gruppi del selettore (${tema})`,
      teste.length >= 2 && teste.every((t) => !t.mono && !t.maiuscolo && vicino(t.px, 13, 0.5) && t.colore === muted),
      t0
        ? `n=${teste.length} («${teste.map((t) => t.testo).join('», «')}») mono=${t0.mono} maiuscolo=${t0.maiuscolo} px=${t0.px} peso=${t0.peso} colore=${t0.colore} (muted ${muted})`
        : 'titoli dei gruppi non trovati'
    )
    let traGruppi = null
    if (sel && sel.gruppi.length >= 2 && sel.gruppi[0].voci.length) {
      traGruppi = sel.gruppi[1].testa.top - sel.gruppi[0].voci.at(-1).bottom
    }
    check(
      `2. misure dei gruppi del selettore (${tema})`,
      vicino(traGruppi, 4, 1) && teste.length >= 2 && teste.every((t) => vicino(t.h, 28, 1)) &&
        vociSel.length >= 4 && vociSel.every((v) => vicino(v.h, 36, 1)) &&
        sel.gruppi.every((g) => g.voci.length > 0 && Math.abs(g.voci[0].x - g.testa.x) <= 1) &&
        vicino(sel.padSx, 8, 1) && vicino(sel.padDx, 8, 1),
      `traGruppi=${f1(traGruppi)} (4±1) · titoloH=[${teste.map((t) => f1(t.h)).join(',')}] (28±1) · voceH=[${vociSel.map((v) => f1(v.h)).join(',')}] (36±1) · x titolo−voce=[${(sel?.gruppi ?? []).map((g) => (g.voci[0] ? f1(g.testa.x - g.voci[0].x) : '?')).join(',')}] (±1) · inset riquadro=${f1(sel?.padSx)}/${f1(sel?.padDx)} (8±1)`
    )
    await closeOverlays(s)

    // ---- 4. la pagina del bot in Impostazioni: i suoi gruppi vengono da SettingsGroup, con l'etichetta delle altre pagine
    // (il foglio «Impostazioni del bot» con le sue Section di tono caption non c'è più) ----
    await apriPaginaBot(s)
    await s.attendi(`document.querySelectorAll('[role="dialog"] h3').length >= 4`, { entro: 8_000, motivo: 'la pagina del bot con i suoi gruppi' })
    await sleep(500)
    const etichetteBot = await s.eval(`${STILE}
      return [...document.querySelectorAll('[role="dialog"] h3')].map(stile)
    `)
    await closeOverlays(s)
    await impostazioni('Generali')(s)
    await sleep(400)
    const etichetteGenerali = await s.eval(`${STILE}
      const radice = ${SETTINGS_ROOT}
      return [...(radice?.querySelectorAll('h3') ?? [])].map(stile)
    `)
    const riferimento = etichetteGenerali?.[0]
    const stessa = (x) => Boolean(riferimento) && !x.mono && !x.maiuscolo && vicino(x.px, riferimento.px, 0.5) && x.peso === riferimento.peso && x.colore === riferimento.colore
    check(
      `4. pagina del bot in Impostazioni: i gruppi hanno l'etichetta di SettingsGroup, come nelle altre pagine (${tema})`,
      (etichetteBot?.length ?? 0) >= 4 && (etichetteGenerali?.length ?? 0) >= 1 && etichetteBot.every(stessa),
      etichetteBot?.[0]
        ? `n=${etichetteBot.length} («${etichetteBot.map((x) => x.testo).join('», «')}») mono=${etichetteBot[0].mono} maiuscolo=${etichetteBot[0].maiuscolo} px=${etichetteBot[0].px} peso=${etichetteBot[0].peso} colore=${etichetteBot[0].colore} · Generali px=${riferimento?.px} peso=${riferimento?.peso} colore=${riferimento?.colore}`
        : 'gruppi non trovati'
    )
    await closeOverlays(s)

    // INFO (non è un controllo): le etichette di gruppo delle pagine Impostazioni vengono da SettingsGroup, non da Section
    await impostazioni('Generali')(s)
    await sleep(400)
    const info = await s.eval(`${STILE}
      const radice = ${SETTINGS_ROOT}
      const h3 = radice?.querySelector('h3')
      return h3 ? stile(h3) : null
    `)
    log(`INFO Impostazioni › Generali (SettingsGroup, fuori da components/ui): ${info ? `«${info.testo}» mono=${info.mono} maiuscolo=${info.maiuscolo} px=${info.px}` : 'etichetta non trovata'}`)
    await closeOverlays(s)

    // ---- 5 e 8. il dialogo «Nuovo bot» (S3 padding/✕ + S5 stile del titolo) ----
    await OVERLAYS['dialogo-nuovo'](s)
    await sleep(600)
    const dlg = await s.eval(`${STILE}
      const c = [...document.querySelectorAll('[data-slot="dialog-content"]')].find((el) => el.getClientRects().length > 0)
      if (!c) return null
      const cs = getComputedStyle(c)
      const t = c.querySelector('[data-slot="dialog-title"]')
      const x = c.querySelector('[data-slot="dialog-close"]')
      if (!t || !x) return { padding: null, motivo: t ? 'manca il ✕' : 'manca il titolo' }
      const ts = stile(t)
      const tcs = getComputedStyle(t)
      const bodyFont = getComputedStyle(document.body).fontFamily
      const xb = x.getBoundingClientRect()
      return {
        padding: [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft].map(parseFloat),
        titolo: ts.testo, titoloH: Math.round(ts.h * 10) / 10, dy: (xb.top + xb.height / 2) - ts.cy,
        chiudi: Math.round(xb.width) + '×' + Math.round(xb.height),
        fontSize: parseFloat(tcs.fontSize),
        lineHeight: parseFloat(tcs.lineHeight),
        fontFamily: tcs.fontFamily,
        bodyFont
      }
    `)
    const pad = dlg?.padding ?? []
    const paddingOk = pad.length === 4 && [8, 24, 20, 24].every((v, i) => vicino(pad[i], v, 1)) // the thin head with the step takes the first 8
    check(
      `5. dialogo «Nuovo bot» (${tema})`,
      Boolean(dlg && paddingOk && vicino(dlg.dy, 0, 1)),
      dlg?.padding
        ? `padding=[${pad.map(f1).join(',')}] (8 24 20 24 ±1) · titolo «${dlg.titolo}» alto ${dlg.titoloH} · ✕ ${dlg.chiudi} · Δcentro y (✕ − prima riga del titolo)=${f1(dlg.dy)} (±1)`
        : `dialogo non misurato: ${dlg?.motivo ?? 'non aperto'}`
    )
    const titoloFontOk = Boolean(
      dlg && dlg.padding &&
      vicino(dlg.fontSize, 20, 0.5) &&
      vicino(dlg.lineHeight, 28, 0.5) &&
      dlg.fontFamily === dlg.bodyFont &&
      !/bricolage/i.test(dlg.fontFamily) &&
      vicino(dlg.dy, 0, 1)
    )
    check(
      `8. titolo del dialogo «Nuovo» S5 (${tema})`,
      titoloFontOk,
      dlg?.padding
        ? `fontSize=${f1(dlg.fontSize)}px (20) · lineHeight=${f1(dlg.lineHeight)}px (28) · font=body:${dlg.fontFamily === dlg.bodyFont} («${dlg.fontFamily.slice(0, 48)}» vs body «${dlg.bodyFont.slice(0, 48)}») · Δcentro y=${f1(dlg.dy)} (±1)`
        : `dialogo non misurato: ${dlg?.motivo ?? 'non aperto'}`
    )
    await closeOverlays(s)

    // ---- 7. le zone di trascinamento ----
    const zone = await zoneDiTrascinamento(s)
    const violazioni = zone?.violazioni ?? []
    check(`7. zone di trascinamento (${tema})`, violazioni.length === 0, `violazioni=${violazioni.length}${violazioni.length ? ` · ${JSON.stringify(violazioni.slice(0, 2)).slice(0, 200)}` : ''}`)
  }

  log(`fine: ${failed === 0 ? 'VERDE' : `${failed} KO`}`)
  process.exitCode = failed === 0 ? 0 : 1
} finally {
  const esito = await s.fine({ porta }).catch((e) => ({ errore: e.message }))
  modello.chiudi()
  await servizio.chiudi().catch(() => undefined)
  try { serverModelli.close() } catch { /* già chiuso */ }
  if (esito?.errore) log('KO pulizia:', esito.errore)
  if (esito?.tentativiLocali?.length) log('KO I1 (servizi locali veri toccati):', messaggioTentativiLocali(esito.tentativiLocali))
  if (esito?.llamaDellaCorsa?.length) log('KO I2 (llama-server rimasti vivi):', messaggioLlamaServer(esito.llamaDellaCorsa))
}
