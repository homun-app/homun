#!/usr/bin/env node
// fase barra-ordine — LE CATTURE della barra laterale (finestra 1280×800,
// chiara e scura), PRIMA e DOPO, nello stesso ambiente deterministico della
// galleria visiva (scripts/galleria.mjs): app VERA da out/, dati di prova
// nell'HOME finta, modello finto su 127.0.0.1, Ollama finto, orologio fermo
// all'ISTANTE FERMO, animazioni spente, PNG senza metadati (magick -strip),
// solo CDP.
//
//   node scripts/fase-barra-ordine-catture.mjs --quando prima|dopo [--scene barra] [--temi chiaro,scuro]
//
// Dati di prova (spec): 2 squadre («Weekend Torino», «Fatture marzo»), 6 bot
// singoli (2 senza sezione, 2 in «Casa», 2 in «Lavoro») e 2 sezioni con nome.
// OGGI le sezioni seguono l'ordine della lista dei bot (created_at crescente:
// la prima sezione che s'incontra è la prima). I bot di «Casa» nascono PRIMA
// di quelli di «Lavoro», così l'ordine di oggi È QUELLO ALFABETICO che la fase
// dà a una sezione che non sta in `sidebar.sectionOrder`: `prima-barra` e
// `dopo-barra-default` (senza impostazioni) sono identiche al pixel.
// Il principale è il bot più VECCHIO: all'avvio la chat aperta è la sua.
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { avviaSonda, ROOT } from './lib/sonda.mjs'
import { INTERRUTTORI_GALLERIA } from './lib/galleria-interruttori.mjs'
import { azzeraFuoco } from './lib/galleria-ferma.mjs'
import { preparaDeterministica, closeOverlays, withDb, ISTANTE_FERMO } from './lib/scene.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { ollamaFinto } from './lib/servizio-locale-finto.mjs'

const MAGICK = '/opt/homebrew/bin/magick'

const argv = process.argv.slice(2)
const argValue = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined)
const QUANDO = argValue('--quando')
if (QUANDO !== 'prima' && QUANDO !== 'dopo') {
  console.error('uso: node scripts/fase-barra-ordine-catture.mjs --quando prima|dopo [--scene barra] [--temi chiaro,scuro]')
  process.exit(2)
}
const DEST = join(ROOT, 'docs', 'catture', 'barra-ordine')
const ALL_DOPO = 'barra-default,barra-fissati,menu-sposta,nuova-sezione,trascina,menu-sezione,chiusa,chiusa-attenzione,chiusa-molti,chiusa-menu,chiusa-900,chiusa-900-scorso,cassetto-900'
const SCENE = new Set((argValue('--scene') ?? (QUANDO === 'prima' ? 'barra' : ALL_DOPO)).split(',').map((x) => x.trim()).filter(Boolean))
const TEMI = (argValue('--temi') ?? 'chiaro,scuro').split(',').map((x) => x.trim()).filter(Boolean)
mkdirSync(DEST, { recursive: true })

const T0 = Date.now()
const log = (...a) => console.log('[barra-ordine]', `+${((Date.now() - T0) / 1000).toFixed(1)}s`, ...a)

const MIN = 60_000

/**
 * Semina i dati di prova della barra nel DB, all'ISTANTE FERMO e senza creare
 * bot via RPC dopo il provider (niente turni di presentazione dal vivo):
 * 2 squadre («Weekend Torino» + «Fatture marzo»), 6 bot singoli (2 senza
 * sezione, 2 in «Casa», 2 in «Lavoro»).
 */
const seminaBarra = async (s, ctx) => {
  const extraBots = [
    { id: 'agent_bo_contabile', name: 'Contabile', section: '', color: 'c8', at: ISTANTE_FERMO - 30 * MIN },
    { id: 'agent_bo_appunti', name: 'Appunti', section: '', color: 'c3', at: ISTANTE_FERMO - 18 * MIN },
    { id: 'agent_bo_bollette', name: 'Bollette', section: 'Casa', color: 'c4', at: ISTANTE_FERMO - 42 * MIN },
    { id: 'agent_bo_spesa', name: 'Spesa', section: 'Casa', color: 'c5', at: ISTANTE_FERMO - 55 * MIN },
    { id: 'agent_bo_clienti', name: 'Clienti', section: 'Lavoro', color: 'c6', at: ISTANTE_FERMO - 25 * MIN },
    { id: 'agent_bo_newsletter', name: 'Newsletter', section: 'Lavoro', color: 'c1', at: ISTANTE_FERMO - 12 * MIN }
  ]
  withDb(s, (db) => {
    db.prepare('UPDATE agents SET created_at = ? WHERE id = ?').run(ISTANTE_FERMO - 3 * 86_400_000, ctx.mainBot.id)
    db.prepare('UPDATE agents SET created_at = ? WHERE id = ?').run(ISTANTE_FERMO - 5 * MIN, ctx.others[0].id)
    const ins = db.prepare(
      'INSERT INTO agents(id, name, description, provider_id, model, status, unread, created_at, section, avatar) VALUES(?,?,?,?,?,?,?,?,?,?)'
    )
    for (const b of extraBots) {
      ins.run(b.id, b.name, 'bot di prova della barra', 'finto', 'finto', 'idle', 0, b.at, b.section, JSON.stringify({ family: 'h-creature', color: b.color }))
    }
  })
  const team2 = await s.rpc(
    `groupCreate(${JSON.stringify('Fatture marzo')}, ${JSON.stringify([ctx.mainBot.id, 'agent_bo_contabile'])}, ${JSON.stringify(ctx.mainBot.id)}, ${JSON.stringify('Controllo delle fatture del mese')})`
  )
  withDb(s, (db) => {
    db.prepare('UPDATE groups SET created_at = ? WHERE id = ?').run(ISTANTE_FERMO - 60 * MIN, team2.id)
    const r = db.prepare(
      'INSERT INTO group_messages(group_id, author_kind, author_id, author_name, text, reply_to, root_id, depth, automatic, summary, created_at) VALUES(?,?,?,?,?,NULL,NULL,0,0,0,?)'
    ).run(team2.id, 'agent', 'agent_bo_contabile', 'Contabile', 'Ho controllato le fatture della settimana: tutto in regola.', ISTANTE_FERMO - 12 * MIN)
    const id = Number(r.lastInsertRowid)
    db.prepare('UPDATE group_messages SET root_id = ? WHERE id = ?').run(id, id)
  })
  return { team2 }
}

const modello = modelloFinto()
const servizio = ollamaFinto()
let s = null
try {
  const porta = await modello.avvia()
  const urlServizio = await servizio.avvia()
  log('servizio locale finto: Ollama su', urlServizio, '· modello finto su 127.0.0.1:' + porta)
  s = await avviaSonda({
    prefix: 'sandbot-barra-ordine-catture',
    envExtra: { SANDBOT_TEST_LOCAL_LLM_URLS: `ollama=${urlServizio}` },
    orologioFermo: new Date(ISTANTE_FERMO).toISOString(),
    interruttoriChromium: INTERRUTTORI_GALLERIA,
    foglioGalleria: true,
    log
  })
  await s.avvia()

  await s.scena('setup deterministico')
  await s.viewport(1280, 800)
  const { ctx } = await preparaDeterministica(s, { providerPort: porta })
  await s.scena('semina barra')
  await seminaBarra(s, ctx)
  await s.eval(`location.reload(); return true`)
  await s.attendi(`!!document.querySelector('form textarea')`, { entro: 30_000, motivo: 'la pagina sia tornata dopo il reload (barra seminata)' })
  await s.eval(`document.querySelector('button[aria-label="Chiudi il pannello"]')?.click(); return true`)
  await s.attendiStabile('aside', { entro: 8_000 }).catch(() => undefined)
  // la chat aperta è quella del principale, come nelle scene della galleria
  await s.clicRigaBarra(ctx.mainName).catch(() => undefined)
  await s.attendiRete({ quieta: 250, entro: 4_000 }).catch(() => undefined)

  // BC7: guardia di luminanza prima di OGNI scatto (colore calcolato di
  // document.body + pixel (5,5) del PNG prima di scrivere su disco). Se il
  // tema non corrisponde (scuro >= 0.25 o chiaro <= 0.75), lo script FALLISCE
  // con il nome della cattura senza scrivere un file sbagliato.
  const verificaTemaPrimaDiScrivere = async (fileNome, tema, pngBuf) => {
    const bodyLum = await s.eval(`return (() => {
      const bg = getComputedStyle(document.body).backgroundColor
      const c = document.createElement('canvas')
      c.width = 1; c.height = 1
      const ctx = c.getContext('2d')
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, 1, 1)
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
      return { bg, r, g, b, lum: (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 }
    })()`)
    const tmpPng = join(s.tmp, 'guardia-tema.png')
    writeFileSync(tmpPng, pngBuf)
    const px = spawnSync(MAGICK, [tmpPng, '-crop', '1x1+5+5', '+repage', '-format', '%[fx:luminance]', 'info:'], { encoding: 'utf8' })
    if (px.status !== 0) throw new Error(`BC7 guardia magick fallita su ${fileNome}: ${px.stderr}`)
    const pxLum = Number.parseFloat((px.stdout ?? '').trim())
    if (!Number.isFinite(pxLum)) throw new Error(`BC7 guardia luminanza non valida su ${fileNome}: ${px.stdout}`)
    const ok = tema === 'scuro'
      ? (bodyLum.lum < 0.25 && pxLum < 0.25)
      : (bodyLum.lum > 0.75 && pxLum > 0.75)
    if (!ok) {
      throw new Error(`BC7 guardia tema FALLITA su ${fileNome} (atteso ${tema}): bodyLum=${bodyLum.lum.toFixed(3)} (${bodyLum.bg}), px(5,5)Lum=${pxLum.toFixed(3)}`)
    }
    return { bodyLum: bodyLum.lum, pxLum }
  }

  const scatto = async (nome, tema, { neutro = true } = {}) => {
    const fileNome = `${QUANDO}-${nome}.png`
    const percorso = join(DEST, fileNome)
    await s.eval(`await document.fonts.ready; return true`)
    await s.assesta()
    if (neutro) await s.puntatoreNeutro()
    const buf = await s.screenshotRaw()
    const g = await verificaTemaPrimaDiScrivere(fileNome, tema, buf)
    writeFileSync(percorso, buf)
    const r = spawnSync(MAGICK, [percorso, '-strip', percorso])
    if (r.status !== 0) throw new Error('magick -strip è fallito su ' + percorso)
    log('cattura', fileNome, `guardia[${tema}]: bodyLum=${g.bodyLum.toFixed(3)} px55Lum=${g.pxLum.toFixed(3)} OK`)
    return percorso
  }

  // Passata 1: default (senza sidebar.pins né sidebar.sectionOrder — deve essere identica a prima-barra)
  if (SCENE.has('barra') || SCENE.has('barra-default')) {
    for (const tema of TEMI) {
      await s.scena(`barra 1280/${tema}`)
      await s.viewport(1280, 800)
      await s.tema(tema)
      await closeOverlays(s)
      await azzeraFuoco(s)
      await s.attendiRete({ quieta: 300, entro: 8_000 }).catch(() => undefined)
      await s.attendiStabile('aside', { entro: 6_000 }).catch(() => undefined)
      const riepilogo = await s.eval(`return (() => {
        const aside = document.querySelector('aside nav')
        if (!aside) return null
        const sezioni = [...aside.querySelectorAll('[data-testid^="sidebar-section"]')].map((e) => e.textContent.trim())
        const bottoni = [...aside.querySelectorAll('button[title]')].map((b) => b.textContent.trim())
        return { sezioni, bottoni }
      })()`)
      log(`stato barra (${tema}):`, JSON.stringify(riepilogo))
      const nome = SCENE.has('barra-default') && QUANDO === 'dopo' ? `barra-default-1280x800-${tema}` : `barra-1280x800-${tema}`
      await scatto(nome, tema)
    }
  }

  // Passata 2 (solo DOPO): 3 fissati (principale, squadra, bot), ordine sezioni scelto a mano, menu, nuova sezione, trascinamento, barra stretta
  const needDopo = ['barra-fissati', 'trascina', 'menu-sposta', 'nuova-sezione', 'menu-sezione', 'chiusa', 'chiusa-attenzione', 'chiusa-molti', 'chiusa-menu', 'chiusa-900', 'chiusa-900-scorso', 'cassetto-900'].some((x) => SCENE.has(x))
  if (QUANDO === 'dopo' && needDopo) {
    const pins = [`a:${ctx.mainBot.id}`, `g:${ctx.group.id}`, 'a:agent_bo_bollette']
    const order = ['s:Lavoro', 'teams', 'bots', 's:Casa']
    await s.rpc(`settingsSet('sidebar.pins', ${JSON.stringify(pins)})`)
    await s.rpc(`settingsSet('sidebar.sectionOrder', ${JSON.stringify(order)})`)
    await s.eval(`location.reload(); return true`)
    await s.attendi(`!!document.querySelector('[data-testid="sidebar-section-pins"]') && !!document.querySelector('[data-section="teams"]')`, { entro: 20_000, motivo: 'barra con fissati e sezioni riordinate dopo reload' })
    await s.eval(`document.querySelector('button[aria-label="Chiudi il pannello"]')?.click(); return true`)
    await s.clicRigaBarra(ctx.mainName).catch(() => undefined)
    await s.attendiStabile('aside', { entro: 6_000 }).catch(() => undefined)

    const apriMenu = async (sel) => {
      const pt = await s.eval(`return (() => {
        const el = document.querySelector(${JSON.stringify(sel)})
        if (!el) return null
        el.scrollIntoView({ block: 'nearest' })
        const r = el.getBoundingClientRect()
        return { x: Math.round(r.left + Math.min(80, r.width / 2)), y: Math.round(r.top + r.height / 2) }
      })()`)
      if (!pt) throw new Error(`elemento non trovato per menu: ${sel}`)
      await s.mouse({ type: 'mouseMoved', x: pt.x, y: pt.y })
      await s.mouse({ type: 'mousePressed', x: pt.x, y: pt.y, button: 'right', buttons: 2, clickCount: 1 })
      await s.mouse({ type: 'mouseReleased', x: pt.x, y: pt.y, button: 'right', buttons: 0, clickCount: 1 })
      await s.attendi(`!!document.querySelector('[role="menu"]')`, { entro: 5_000, motivo: `menu aperto su ${sel}` })
    }

    const premiEsc = async () => {
      await s.tasto({ type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
      await s.tasto({ type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    }

    for (const tema of TEMI) {
      await s.viewport(1280, 800)
      await s.tema(tema)
      await closeOverlays(s)
      await azzeraFuoco(s)
      await s.attendiStabile('aside', { entro: 6_000 }).catch(() => undefined)

      if (SCENE.has('barra-fissati')) {
        await s.scena(`barra-fissati 1280/${tema}`)
        await scatto(`barra-fissati-1280x800-${tema}`, tema)
      }

      if (SCENE.has('trascina')) {
        await s.scena(`trascina 1280/${tema}`)
        // Trascinamento HTML5 simulato via DragEvent + DataTransfer (senza blocco del drag nativo macOS): linea 2 px bg-primary visibile prima di «Weekend Torino»
        const okLine = await s.eval(`return await (async () => {
          const src = document.querySelector('[data-agent="agent_bo_bollette"][data-pinned="true"]')
          const dst = document.querySelector('[data-group="${ctx.group.id}"][data-pinned="true"]')
          if (!src || !dst) return null
          const rect = dst.getBoundingClientRect()
          const dt = new DataTransfer()
          src.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: rect.left + 40, clientY: rect.top + 8 }))
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
          dst.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: rect.left + 40, clientY: rect.top + 6 }))
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
          const line = document.querySelector('[data-testid="sidebar-drop-line"]')
          if (!line) return null
          const lr = line.getBoundingClientRect()
          return { side: line.getAttribute('data-drop-side'), h: Math.round(lr.height), w: Math.round(lr.width) }
        })()`)
        log(`stato trascina (${tema}):`, JSON.stringify(okLine))
        if (!okLine || okLine.h < 1 || okLine.w < 20) throw new Error('linea di inserimento non visibile per dopo-trascina')
        await scatto(`trascina-1280x800-${tema}`, tema)
        await s.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true`)
        await s.attendi(`!document.querySelector('[data-testid="sidebar-drop-line"]')`, { entro: 3_000, motivo: 'linea rimossa con Esc' })
      }

      if (SCENE.has('menu-sposta') || SCENE.has('nuova-sezione')) {
        await apriMenu('[data-agent="agent_bo_appunti"]')
        const subPt = await s.eval(`return (() => {
          const el = [...document.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent.trim().startsWith('Sposta in'))
          if (!el) return null
          const r = el.getBoundingClientRect()
          return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
        })()`)
        if (!subPt) throw new Error('voce «Sposta in» non trovata')
        await s.mouse({ type: 'mouseMoved', x: subPt.x, y: subPt.y })
        await s.attendi(`[...document.querySelectorAll('[role="menuitem"]')].some((e) => e.textContent.trim() === 'Nuova sezione…')`, { entro: 5_000, motivo: 'sottomenu Sposta in aperto' })
        await s.attendiStabile('[role="menu"]', { entro: 3_000 }).catch(() => undefined)
        if (SCENE.has('menu-sposta')) {
          await s.scena(`menu-sposta 1280/${tema}`)
          // il puntatore resta su «Sposta in ›»: spostarlo al punto neutro chiuderebbe il sottomenu di Radix
          await scatto(`menu-sposta-1280x800-${tema}`, tema, { neutro: false })
        }
        if (SCENE.has('nuova-sezione')) {
          await s.scena(`nuova-sezione 1280/${tema}`)
          await s.eval(`[...document.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent.trim() === 'Nuova sezione…')?.click(); return true`)
          await s.attendi(`!!document.querySelector('input[data-testid="bot-new-section"]')`, { entro: 5_000, motivo: 'campo Nuova sezione aperto' })
          await s.attendiStabile('aside', { entro: 3_000 }).catch(() => undefined)
          await scatto(`nuova-sezione-1280x800-${tema}`, tema)
          await premiEsc()
          await s.attendi(`!document.querySelector('input[data-testid="bot-new-section"]')`, { entro: 4_000, motivo: 'campo Nuova sezione chiuso' })
        } else {
          await premiEsc()
          await s.attendi(`!document.querySelector('[role="menu"]')`, { entro: 4_000, motivo: 'menu Sposta in chiuso' })
        }
      }

      if (SCENE.has('menu-sezione')) {
        await s.scena(`menu-sezione 1280/${tema}`)
        await apriMenu('[data-section-head="s:Lavoro"]')
        await s.attendi(`[...document.querySelectorAll('[role="menuitem"]')].some((e) => e.textContent.trim().startsWith('Elimina sezione'))`, { entro: 4_000, motivo: 'menu sezione Lavoro aperto' })
        await s.attendiStabile('[role="menu"]', { entro: 3_000 }).catch(() => undefined)
        await scatto(`menu-sezione-1280x800-${tema}`, tema)
        await premiEsc()
        await s.attendi(`!document.querySelector('[role="menu"]')`, { entro: 4_000, motivo: 'menu sezione chiuso' })
      }

      if (SCENE.has('chiusa')) {
        await s.scena(`chiusa 1280/${tema}`)
        await azzeraFuoco(s)
        await s.eval(`document.querySelector('[data-testid="sidebar-toggle"]')?.click(); return true`)
        await s.attendi(`!document.querySelector('aside nav') && !!document.querySelector('[data-testid="top-search"]')`, { entro: 5_000, motivo: 'barra chiusa 1280' })
        await azzeraFuoco(s)
        await s.attendiStabile('main', { entro: 4_000 }).catch(() => undefined)
        await scatto(`chiusa-1280x800-${tema}`, tema)
        await s.eval(`document.querySelector('[data-testid="sidebar-toggle"]')?.click(); return true`)
        await s.attendi(`!!document.querySelector('aside nav')`, { entro: 5_000, motivo: 'barra larga ripristinata' })
      }

      if (SCENE.has('chiusa-attenzione')) {
        await s.scena(`chiusa-attenzione 1280/${tema}`)
        withDb(s, (db) => {
          db.prepare(`UPDATE agents SET status = 'paused-for-approval' WHERE id = 'agent_bo_bollette'`).run()
          db.prepare(`UPDATE agents SET status = 'running' WHERE id = 'agent_bo_spesa'`).run()
          const insE = db.prepare(`INSERT INTO entries(agent_id, kind, role, content, meta, created_at) VALUES(?,?,?,?,?,?)`)
          const insA = db.prepare(`INSERT OR REPLACE INTO approvals(id, agent_id, tool, input, status, created_at, entry_id) VALUES(?,?,?,?,?,?,?)`)
          const e1 = insE.run('agent_bo_bollette', 'approval', 'system', 'Conferma pagamento bolletta', JSON.stringify({ approvalId: 'bo-cap-appr-1', tool: 'scrivi_file', input: {}, status: 'pending' }), ISTANTE_FERMO - 60_000)
          insA.run('bo-cap-appr-1', 'agent_bo_bollette', 'scrivi_file', '{}', 'pending', ISTANTE_FERMO - 60_000, Number(e1.lastInsertRowid))
          const e2 = insE.run('agent_bo_spesa', 'approval', 'system', 'Conferma ordine spesa', JSON.stringify({ approvalId: 'bo-cap-appr-2', tool: 'comando_mac', input: {}, status: 'pending' }), ISTANTE_FERMO - 30_000)
          insA.run('bo-cap-appr-2', 'agent_bo_spesa', 'comando_mac', '{}', 'pending', ISTANTE_FERMO - 30_000, Number(e2.lastInsertRowid))
        })
        await s.eval(`location.reload(); return true`)
        await s.attendi(`!!document.querySelector('[data-testid="sidebar-approvals"]')`, { entro: 15_000, motivo: 'barra ricaricata' })
        await s.tema(tema)
        await s.eval(`document.querySelector('[data-testid="sidebar-approvals"]')?.click(); return true`)
        await s.attendi(`!!document.querySelector('[data-testid="approvals-center"]')`, { entro: 8_000, motivo: 'centro approvazioni aperto per caricare approvalsAll' })
        await s.eval(`document.querySelector('[data-testid="approvals-center-close"]')?.click(); return true`)
        await s.attendi(`!document.querySelector('[data-testid="approvals-center"]')`, { entro: 5_000, motivo: 'centro approvazioni chiuso' })
        await s.eval(`document.querySelector('[data-testid="sidebar-toggle"]')?.click(); return true`)
        await s.attendi(`!document.querySelector('aside nav') && (document.querySelector('[data-testid="attention-pill-waiting"]')?.textContent ?? '').trim() === '1' && (document.querySelector('[data-testid="attention-pill-working"]')?.textContent ?? '').trim() === '1'`, { entro: 10_000, motivo: 'chiusa-attenzione pronta' })
        await azzeraFuoco(s)
        await s.attendiStabile('main', { entro: 4_000 }).catch(() => undefined)
        await scatto(`chiusa-attenzione-1280x800-${tema}`, tema)
        withDb(s, (db) => {
          db.prepare(`UPDATE agents SET status = 'idle' WHERE id IN ('agent_bo_bollette','agent_bo_spesa')`).run()
          db.prepare(`DELETE FROM approvals WHERE id LIKE 'bo-cap-appr-%'`).run()
          db.prepare(`DELETE FROM entries WHERE kind = 'approval' AND meta LIKE '%bo-cap-appr-%'`).run()
        })
        await s.eval(`document.querySelector('[data-testid="sidebar-toggle"]')?.click(); return true`)
        await s.eval(`location.reload(); return true`)
        await s.attendi(`!!document.querySelector('aside nav')`, { entro: 15_000, motivo: 'barra larga ripristinata' })
        await s.tema(tema)
      }

      if (SCENE.has('chiusa-molti') || SCENE.has('chiusa-menu')) {
        const EXTRA_15 = Array.from({ length: 15 }, (_, i) => `agent_bo_cap_extra_${String(i + 1).padStart(2, '0')}`)
        withDb(s, (db) => {
          const colors = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7']
          const ins = db.prepare(
            'INSERT OR REPLACE INTO agents(id, name, description, provider_id, model, status, unread, created_at, section, avatar) VALUES(?,?,?,?,?,?,?,?,?,?)'
          )
          // 20 voci: 12 aspetta-te (bollette, squadra Fatture marzo via contabile, clienti + 9 extra) e 8 lavora (spesa, newsletter + 6 extra)
          for (const id of ['agent_bo_bollette', 'agent_bo_contabile', 'agent_bo_clienti']) {
            db.prepare(`UPDATE agents SET status = 'paused-for-approval' WHERE id = ?`).run(id)
          }
          for (const id of ['agent_bo_spesa', 'agent_bo_newsletter']) {
            db.prepare(`UPDATE agents SET status = 'running' WHERE id = ?`).run(id)
          }
          EXTRA_15.forEach((id, i) => {
            const st = i < 9 ? 'paused-for-approval' : 'running'
            ins.run(id, `Pratica ${String(i + 1).padStart(2, '0')}`, 'bot di prova 20 voci', 'finto', 'finto', st, 0, ISTANTE_FERMO - (100 + i) * MIN, 'Pratiche', JSON.stringify({ family: 'h-creature', color: colors[i % colors.length] }))
          })
          const insE = db.prepare(`INSERT INTO entries(agent_id, kind, role, content, meta, created_at) VALUES(?,?,?,?,?,?)`)
          const insA = db.prepare(`INSERT OR REPLACE INTO approvals(id, agent_id, tool, input, status, created_at, entry_id) VALUES(?,?,?,?,?,?,?)`)
          const e1 = insE.run('agent_bo_bollette', 'approval', 'system', 'Conferma pagamento bolletta', JSON.stringify({ approvalId: 'bo-cap-appr-1', tool: 'scrivi_file', input: {}, status: 'pending' }), ISTANTE_FERMO - 60_000)
          insA.run('bo-cap-appr-1', 'agent_bo_bollette', 'scrivi_file', '{}', 'pending', ISTANTE_FERMO - 60_000, Number(e1.lastInsertRowid))
          const e2 = insE.run('agent_bo_contabile', 'approval', 'system', 'Conferma invio fattura', JSON.stringify({ approvalId: 'bo-cap-appr-2', tool: 'comando_mac', input: {}, status: 'pending' }), ISTANTE_FERMO - 30_000)
          insA.run('bo-cap-appr-2', 'agent_bo_contabile', 'comando_mac', '{}', 'pending', ISTANTE_FERMO - 30_000, Number(e2.lastInsertRowid))
        })
        await s.eval(`location.reload(); return true`)
        await s.attendi(`!!document.querySelector('[data-testid="sidebar-approvals"]')`, { entro: 15_000, motivo: 'barra ricaricata per 20 voci' })
        await s.tema(tema)
        await s.eval(`document.querySelector('[data-testid="sidebar-approvals"]')?.click(); return true`)
        await s.attendi(`!!document.querySelector('[data-testid="approvals-center"]')`, { entro: 8_000, motivo: 'approvalsAll caricato per 20 voci' })
        await s.eval(`document.querySelector('[data-testid="approvals-center-close"]')?.click(); return true`)
        await s.attendi(`!document.querySelector('[data-testid="approvals-center"]')`, { entro: 5_000, motivo: 'centro chiuso' })
        await s.eval(`document.querySelector('[data-testid="sidebar-toggle"]')?.click(); return true`)
        await s.attendi(`!document.querySelector('aside nav') && (document.querySelector('[data-testid="attention-pill-waiting"]')?.textContent ?? '').trim() === '12' && (document.querySelector('[data-testid="attention-pill-working"]')?.textContent ?? '').trim() === '8'`, { entro: 15_000, motivo: 'chiusa-molti pronta (12 waiting, 8 working)' })
        if (SCENE.has('chiusa-molti')) {
          await s.scena(`chiusa-molti 1280/${tema}`)
          await azzeraFuoco(s)
          await s.attendiStabile('main', { entro: 4_000 }).catch(() => undefined)
          await scatto(`chiusa-molti-1280x800-${tema}`, tema)
        }
        if (SCENE.has('chiusa-menu')) {
          await s.scena(`chiusa-menu 1280/${tema}`)
          const pt = await s.eval(`const r = document.querySelector('[data-testid="attention-pill"]')?.getBoundingClientRect(); return r && r.width > 0 ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null`)
          if (!pt) throw new Error('chiusa-menu: attention-pill non visibile')
          await s.mouse({ type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', clickCount: 1 })
          await s.mouse({ type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', clickCount: 1 })
          await s.attendi(`!!document.querySelector('[data-testid="attention-menu"]') && !!document.querySelector('[data-testid="attention-menu-approvals"]') && document.querySelectorAll('[data-testid="attention-menu-item"]').length === 20`, { entro: 8_000, motivo: 'chiusa-menu pronto con 20 voci e Da approvare' })
          await s.eval(`await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return true`)
          await scatto(`chiusa-menu-1280x800-${tema}`, tema)
          await s.tasto({ type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
          await s.tasto({ type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
          await s.attendi(`!document.querySelector('[data-testid="attention-menu"]')`, { entro: 5_000, motivo: 'menu chiuso' })
        }
        withDb(s, (db) => {
          for (const id of EXTRA_15) db.prepare('DELETE FROM agents WHERE id = ?').run(id)
          db.prepare(`UPDATE agents SET status = 'idle' WHERE status IN ('paused-for-approval', 'running')`).run()
          db.prepare(`DELETE FROM approvals WHERE id LIKE 'bo-cap-appr-%'`).run()
          db.prepare(`DELETE FROM entries WHERE kind = 'approval' AND meta LIKE '%bo-cap-appr-%'`).run()
        })
        await s.eval(`document.querySelector('[data-testid="sidebar-toggle"]')?.click(); return true`)
        await s.eval(`location.reload(); return true`)
        await s.attendi(`!!document.querySelector('aside nav')`, { entro: 15_000, motivo: 'barra larga ripristinata' })
        await s.tema(tema)
      }

      if (SCENE.has('chiusa-900') || SCENE.has('chiusa-900-scorso') || SCENE.has('cassetto-900')) {
        withDb(s, (db) => {
          db.prepare(`UPDATE agents SET status = 'paused-for-approval' WHERE id = 'agent_bo_bollette'`).run()
        })
        await s.viewport(900, 640)
        await s.eval(`location.reload(); return true`)
        await s.attendi(`window.innerWidth === 900 && !document.querySelector('aside nav') && (document.querySelector('[data-testid="attention-pill-waiting"]')?.textContent ?? '').trim() === '1'`, { entro: 15_000, motivo: 'chiusa-900 pronta' })
        await s.tema(tema)
        if (SCENE.has('chiusa-900')) {
          await s.scena(`chiusa 900/${tema}`)
          await azzeraFuoco(s)
          await s.attendiStabile('main', { entro: 4_000 }).catch(() => undefined)
          await scatto(`chiusa-900x640-${tema}`, tema)
        }
        if (SCENE.has('chiusa-900-scorso')) {
          await s.scena(`chiusa-scorso 900/${tema}`)
          const pos = await s.eval(`return (() => {
            const sc = document.querySelector('main .overflow-y-auto')
            if (!sc) return null
            const prev = sc.scrollTop
            const target = sc.querySelector('table tbody tr') ?? sc.querySelector('p')
            if (!target) return null
            const sr = sc.getBoundingClientRect()
            const tr = target.getBoundingClientRect()
            sc.scrollTop = Math.max(0, sc.scrollTop + (tr.top - sr.top) - 20)
            const tr2 = target.getBoundingClientRect()
            return { prev: Math.round(prev), scrollTop: Math.round(sc.scrollTop), top: Math.round(tr2.top), bottom: Math.round(tr2.bottom), text: (target.textContent ?? '').trim().slice(0, 60) }
          })()`)
          log(`chiusa-900-scorso (${tema}):`, JSON.stringify(pos))
          await azzeraFuoco(s)
          await s.attendiStabile('main', { entro: 4_000 }).catch(() => undefined)
          await scatto(`chiusa-900x640-scorso-${tema}`, tema)
          if (pos) await s.eval(`const sc = document.querySelector('main .overflow-y-auto'); if (sc) sc.scrollTop = ${pos.prev}; return true`)
        }
        if (SCENE.has('cassetto-900')) {
          await s.scena(`cassetto 900/${tema}`)
          await s.eval(`document.querySelector('[data-testid="sidebar-toggle"]')?.click(); return true`)
          await s.attendi(`!!document.querySelector('[data-testid="sidebar-drawer"]')`, { entro: 5_000, motivo: 'cassetto-900 aperto' })
          await azzeraFuoco(s)
          await s.attendiStabile('[data-testid="sidebar-drawer"]', { entro: 4_000 }).catch(() => undefined)
          await scatto(`cassetto-900x640-${tema}`, tema)
        }
        withDb(s, (db) => {
          db.prepare(`UPDATE agents SET status = 'idle' WHERE id = 'agent_bo_bollette'`).run()
        })
        await s.viewport(1280, 800)
        await s.eval(`location.reload(); return true`)
        await s.attendi(`window.innerWidth === 1280 && !!document.querySelector('aside nav')`, { entro: 15_000, motivo: 'viewport 1280 ripristinato' })
        await s.tema(tema)
      }
    }
  }

  if (modello.requests.length) {
    log('ATTENZIONE: turni dal vivo —', modello.requests.length)
    process.exitCode = 1
  }
  log('fine delle catture —', QUANDO)
} catch (e) {
  console.error('[barra-ordine] FATAL:', e?.stack ?? e)
  process.exitCode = 1
} finally {
  modello.chiudi()
  await servizio.chiudi().catch(() => undefined)
  if (s) {
    const fine = await s.fine()
    if (fine.cartelleRimaste.length) { console.error('[barra-ordine] ERRORE DI PULIZIA:', fine.cartelleRimaste.join(', ')); process.exitCode = 1 }
    if (fine.tentativiLocali.length) { console.error('[barra-ordine] ✗ I1: servizi locali veri toccati —', JSON.stringify(fine.tentativiLocali).slice(0, 400)); process.exitCode = 1 }
    if (fine.llamaDellaCorsa.length) { console.error('[barra-ordine] ✗ I2: llama-server rimasti vivi'); process.exitCode = 1 }
    log('pulizia:', fine.cartelleRimaste.length === 0 ? 'nessuna cartella rimasta' : fine.cartelleRimaste.join(', '))
  }
}
process.exit(process.exitCode ?? 0)
