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
import { mkdirSync } from 'node:fs'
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
const SCENE = new Set((argValue('--scene') ?? (QUANDO === 'prima' ? 'barra' : 'barra-default')).split(',').map((x) => x.trim()).filter(Boolean))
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

  const scatto = async (nome) => {
    const percorso = join(DEST, `${QUANDO}-${nome}.png`)
    await s.cattura(percorso)
    const r = spawnSync(MAGICK, [percorso, '-strip', percorso])
    if (r.status !== 0) throw new Error('magick -strip è fallito su ' + percorso)
    log('cattura', `${QUANDO}-${nome}.png`)
    return percorso
  }

  for (const tema of TEMI) {
    await s.scena(`barra 1280/${tema}`)
    await s.viewport(1280, 800)
    await s.tema(tema)
    await closeOverlays(s)
    await azzeraFuoco(s)
    await s.attendiRete({ quieta: 300, entro: 8_000 }).catch(() => undefined)
    await s.attendiStabile('aside', { entro: 6_000 }).catch(() => undefined)

    if (SCENE.has('barra') || SCENE.has('barra-default')) {
      const riepilogo = await s.eval(`return (() => {
        const aside = document.querySelector('aside nav')
        if (!aside) return null
        const sezioni = [...aside.querySelectorAll('[data-testid^="sidebar-section"]')].map((e) => e.textContent.trim())
        const bottoni = [...aside.querySelectorAll('button[title]')].map((b) => b.textContent.trim())
        return { sezioni, bottoni }
      })()`)
      log(`stato barra (${tema}):`, JSON.stringify(riepilogo))
      const nome = SCENE.has('barra-default') && QUANDO === 'dopo' ? `barra-default-1280x800-${tema}` : `barra-1280x800-${tema}`
      await scatto(nome)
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
