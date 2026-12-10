#!/usr/bin/env node
// fase chat-leggera — LE CATTURE della chat intera (finestra 1280×800, chiara
// e scura), PRIMA e DOPO i ritocchi, nello stesso ambiente della galleria
// visiva (scripts/galleria.mjs): l'app VERA da out/, dati di prova nell'HOME
// finta, modello finto su 127.0.0.1, Ollama FINTO, orologio fermo
// all'ISTANTE FERMO, animazioni spente, rendering deterministico, PNG senza
// metadati (magick -strip), solo CDP. Una procedura mia senza questo ambiente
// non coincideva con le approvate (f778fad73): così le catture di questa fase
// si guardano accanto a quelle della galleria.
//
//   node scripts/fase-chat-leggera-catture.mjs --quando prima|dopo [--fonte-ab] [--scene chat,pannello] [--temi chiaro,scuro]
//
// Le scene, per tema (docs/catture/chat-leggera/):
//   <quando>-chat-1280x800-<tema>.png         la chat com'è all'apertura: in FONDO (vi ci porta l'app), con la barra di scorrimento
//   <quando>-chat-1280x800-<tema>-cima.png    la stessa scorrevole in CIMA: la bolla lunga dell'utente e l'inizio della risposta
//   dopo-chat-1280x800-<tema>-hover.png      solo DOPO: il puntatore sul corpo che scorre (RC3: il cursore si vede di più; prima non cambia nulla)
//   <quando>-pannello-1280x800-<tema>.png     la chat col pannello del bot aperto sulla scheda Libreria, che trabocca: la SUA barra di scorrimento
//   con --fonte-ab (RC5), in più:
//   <quando>-carattere-A-1280x800-<tema>.png  Figtree, com'è nell'app
//   <quando>-carattere-B-1280x800-<tema>.png  il carattere di sistema del Mac: --font-sans sovrascritto SOLO QUI, con un
//                                              foglio iniettato nella pagina di prova (il codice dell'app NON cambia)
//
// La conversazione è di PROVA, seminata nel DB dell'app di prova all'ISTANTE
// FERMO (mai dati veri dell'utente, mai i dati di design/lovable), e ha ciò
// che chiede la spec: un messaggio lungo e uno corto dell'utente, una
// risposta con paragrafi, elenco puntato, elenco numerato e blocco di codice,
// tre righe di sistema (la risposta a una domanda, un'approvazione decisa, la
// routine creata) e testo bastevole perché compaia la barra di scorrimento.
// In fondo stampa le MISURE lette nella pagina (una riga «misure <tema> {json}»):
// il contrasto della bolla, le distanze, la barra, l'allineamento delle righe
// di sistema. Finiscono nel REPORT.
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { avviaSonda, ROOT } from './lib/sonda.mjs'
import { INTERRUTTORI_GALLERIA, leggiSpessoreBarra } from './lib/galleria-interruttori.mjs'
import { azzeraFuoco } from './lib/galleria-ferma.mjs'
import { PAGES, preparaDeterministica, closeOverlays, openOverlay, withDb, ISTANTE_FERMO } from './lib/scene.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { ollamaFinto } from './lib/servizio-locale-finto.mjs'

const MAGICK = '/opt/homebrew/bin/magick'
const DEST = join(ROOT, 'docs', 'catture', 'chat-leggera')

const argv = process.argv.slice(2)
const argValue = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined)
const QUANDO = argValue('--quando')
if (QUANDO !== 'prima' && QUANDO !== 'dopo') {
  console.error('uso: node scripts/fase-chat-leggera-catture.mjs --quando prima|dopo [--fonte-ab] [--scene chat,pannello] [--temi chiaro,scuro]')
  process.exit(2)
}
/** RC5: le due catture del carattere (A Figtree · B il carattere di sistema). */
const AB = argv.includes('--fonte-ab')
const SCENE = new Set((argValue('--scene') ?? 'chat,pannello').split(',').map((x) => x.trim()).filter(Boolean))
const TEMI = (argValue('--temi') ?? 'chiaro,scuro').split(',').map((x) => x.trim()).filter(Boolean)
mkdirSync(DEST, { recursive: true })

const T0 = Date.now()
const log = (...a) => console.log('[chat-leggera]', `+${((Date.now() - T0) / 1000).toFixed(1)}s`, ...a)
/** Le misure lette nella pagina, per tema. */
const misure = {}

// ---- la conversazione di prova ----
const UTENTE_LUNGO = `Ciao! Sto organizzando un fine settimana a Torino con due amici e mi servirebbe una mano. Arriviamo sabato mattina con il treno delle 9 e ripartiamo domenica sera. Vorremmo vedere il Museo Egizio, fare due passi lungo il Po e trovare un posto dove mangiare qualcosa di tipico senza spendere troppo. Riesci a farmi un piano con gli orari? Se ti sembra troppo per una volta sola, puoi creare un bot apposta che se ne occupa.`
const RISPOSTA = `Ecco un piano per due giorni, con l'essenziale e un margine per gli imprevisti.

### Sabato

- **9:45** · deposito bagagli in stazione, poi metro verso il centro
- **10:30** · Museo Egizio: due ore bastano per il percorso principale
- **13:00** · pranzo in trattoria nel Quadrilatero (il sabato conviene prenotare)
- **15:30** · da Piazza Castello a via Po, fino al fiume

### Domenica

1. Mercato di Porta Palazzo, presto: dopo le 10 è affollato
2. La GAM per chi vuole arte contemporanea, altrimenti il Valentino
3. Aperitivo in collina e cena presto: il treno parte alle 20:10

Una stima delle spese per persona, da correggere coi prezzi veri:

\`\`\`js
const voci = { museo: 15, pranzi: 28, cene: 35, trasporti: 7 }
const totale = Object.values(voci).reduce((a, b) => a + b, 0) * 2
console.log(\`Due giorni: \${totale} € a persona\`)
\`\`\`

Vuoi che crei il bot «Viaggi» e una routine che ti ricorda i biglietti la settimana prima?`
const BOT_BREVE = 'Fatto: il bot **Viaggi** è pronto e la routine nasce in pausa. Premi «Attiva» quando vuoi che ti ricordi i biglietti.'
/**
 * Le routine di prova del bot principale: l'elenco del pannello ne mostra tre e «Tutte ›»;
 * la prima è quella della riga «Routine creata» nella chat.
 */
const ROUTINE_DI_PROVA = [
  ['Prenotare i biglietti del museo', 'Ricorda a Fabio di prenotare i biglietti del Museo Egizio.'],
  ['Riepilogo della settimana', 'Riassumi gli appunti della settimana.'],
  ['Meteo del fine settimana', "Di' che tempo farà sabato e domenica a Torino."],
  ['Spesa del giovedì', "Ricorda la lista della spesa del giovedì."],
  ['Pulizia dei download', 'Elenca i file scaricati più di trenta giorni fa.']
]

/** Il timeline del bot principale, RIFATTO con la conversazione di prova (via quella della galleria: il Riepilogo e i quattro avvisi). */
const seminaConversazione = (s, mainBot, idRoutine) => withDb(s, (db) => {
  db.prepare('DELETE FROM entries WHERE agent_id = ?').run(mainBot.id)
  const ins = db.prepare('INSERT INTO entries (agent_id, kind, role, content, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)')
  let i = 0
  const riga = (kind, role, content, meta) => ins.run(mainBot.id, kind, role, content, JSON.stringify(meta), ISTANTE_FERMO + (++i) * 60_000)
  riga('message', 'user', UTENTE_LUNGO, {})
  riga('message', 'assistant', RISPOSTA, {})
  // le tre righe di sistema: la risposta a una domanda, un'approvazione decisa, la routine creata
  riga('send-message', 'assistant', '', {
    message: { type: 'widget', prompt: 'Creo il bot «Viaggi» e la routine per i biglietti?', options: [{ label: 'Sì, tutti e due', value: 'entrambi' }], allowCustom: true },
    respondedValue: 'Sì, tutti e due'
  })
  riga('approval', 'system', 'Creo il bot «Viaggi» che si occupa dei viaggi.', {
    approvalId: 'approvazione-di-prova-1', status: 'allowed', resolutionMode: 'always', tool: 'create_agent', input: { name: 'Viaggi' }
  })
  riga('event', 'system', `Routine creata (in pausa): ${ROUTINE_DI_PROVA[0][0]}`, {
    automation: { action: 'create', id: idRoutine, name: ROUTINE_DI_PROVA[0][0] },
    ui: { id: 'event.routineCreate', values: { name: ROUTINE_DI_PROVA[0][0] } }
  })
  riga('message', 'assistant', BOT_BREVE, {})
  riga('message', 'user', 'Perfetto, grazie!', {})
})

/**
 * Le routine di prova del bot principale: in pausa (lo si scrive SUBITO, con l'RPC
 * dell'app: una routine attiva partirebbe da sola) e col created_at nel futuro fisso,
 * come quelle della galleria (scene.mjs). Torna l'id della prima.
 */
const seminaRoutine = async (s, mainBot) => {
  let prima = null
  for (const [nome, prompt] of ROUTINE_DI_PROVA) {
    const r = await s.rpc(`createRoutine(${JSON.stringify(mainBot.id)}, ${JSON.stringify(nome)}, ${JSON.stringify(prompt)}, '0 9 * * 1', undefined)`).catch(() => null)
    if (r?.id == null) continue
    if (prima === null) prima = r.id
    await s.rpc(`updateRoutine(${Number(r.id)}, {"enabled": 0})`).catch(() => undefined)
    withDb(s, (db) => db.prepare('UPDATE routines SET created_at = ? WHERE id = ?').run(Date.parse('2027-01-01T00:00:00Z'), r.id))
  }
  return prima ?? 900_001
}

/**
 * Le pagine di prova nella Libreria del bot principale, oltre alle quattro che semina la
 * galleria (di «oggi»): due giorni fa. Con tredici righe la scheda Libreria del pannello
 * TRABOCCA a 1280×800, e la cattura del pannello ha la SUA barra di scorrimento (la
 * scheda Attività, con la sola conversazione, ci sta dentro). Come in scene.mjs: la riga
 * nel DB e il file sul disco dei dati di prova, a date fisse.
 */
const PAGINE_DI_PROVA = [
  [1, ['Biglietti del treno', 'Hotel e check-in', 'Ristoranti nel Quadrilatero', 'Orari dei musei', 'Cose da portare']],
  [3, ['Preventivo del viaggio', 'Metropolitana e tram', 'Mercati di Torino', 'Contatti utili']]
]
const seminaPagine = (s, mainBot) => {
  let k = 0
  for (const [giorniFa, titoli] of PAGINE_DI_PROVA) {
    const at = ISTANTE_FERMO - giorniFa * 86_400_000
    for (const titolo of titoli) {
      const id = `lib_chat_leggera_${String(++k).padStart(2, '0')}`
      const dir = join(s.data, 'data', 'library', id)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'v1.md'), `# ${titolo}\n\nPagina di prova della fase chat-leggera.\n`)
      withDb(s, (db) => {
        db.prepare('INSERT INTO library_items (id, kind, title, author_agent_id, created_at, updated_at, pinned, tainted, current_version, chart_kind, file_name, file_sha256, file_size, file_mime, archived) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
          .run(id, 'document', titolo, mainBot.id, at, at, 0, 0, 1, null, null, null, null, null, 0)
      })
    }
  }
  return k
}

/** Le MISURE lette nella pagina: la bolla, le distanze, la barra, le righe di sistema. */
const MISURA = `return (() => {
  const round = (n) => Math.round(n * 100) / 100
  const srgb = (css) => {
    const c = document.createElement('canvas'); c.width = c.height = 1
    const x = c.getContext('2d', { colorSpace: 'srgb' })
    x.fillStyle = css; x.fillRect(0, 0, 1, 1)
    const d = x.getImageData(0, 0, 1, 1).data
    return [d[0], d[1], d[2], d[3]]
  }
  const lum = ([r, g, b]) => { const f = (v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4) }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
  const contrasto = (a, b) => { const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x); return round((l1 + 0.05) / (l2 + 0.05)) }
  const cs = (el) => getComputedStyle(el)
  const sc = document.querySelector('main .overflow-y-auto')
  if (!sc) return { errore: 'il corpo che scorre non c\\'è' }
  const colonna = sc.firstElementChild
  const bolla = sc.querySelector('.justify-end > div')
  const csB = bolla ? cs(bolla) : null
  const md = sc.querySelector('.text-reading.flex-col')
  const li = md ? md.querySelector('li') : null
  const paragrafi = md ? [...md.children].filter((e) => e.tagName === 'P') : []
  const righe = [...sc.querySelectorAll('[data-notice], button[aria-expanded]')].map((r) => {
    const rr = r.getBoundingClientRect()
    return {
      testo: (r.textContent ?? '').trim().slice(0, 48),
      classe: (r.className ?? '').slice(0, 90),
      h: round(rr.height),
      // i pezzi della riga: dove cominciano e quanto sono larghi, e la loro taglia
      pezzi: [...r.children].map((p) => { const q = p.getBoundingClientRect(); const c = cs(p); return { sx: round(q.left - rr.left), w: round(q.width), taglia: c.fontSize, testo: (p.textContent ?? '').trim().slice(0, 20) } })
    }
  })
  const bufs = bolla ? bolla.getBoundingClientRect() : null
  const mdcs = md ? cs(md) : null
  const blocchi = md ? [...md.children].map((e) => ({ tag: e.tagName, h: round(e.getBoundingClientRect().height), mt: cs(e).marginTop, mb: cs(e).marginBottom })) : []
  return {
    dark: document.documentElement.classList.contains('dark'),
    barra: {
      spessoreTotale: sc.offsetWidth - sc.clientWidth,
      gutter: cs(sc).scrollbarGutter,
      scrollbarWidth: cs(sc).scrollbarWidth,
      scrollbarColor: cs(sc).scrollbarColor,
      sborda: sc.scrollHeight > sc.clientHeight,
      altezzaContenuto: sc.scrollHeight,
      altezzaVisibile: sc.clientHeight
    },
    colonna: colonna ? { gap: cs(colonna).rowGap, w: round(colonna.getBoundingClientRect().width) } : null,
    bolla: csB ? {
      sfondo: csB.backgroundColor, sfondoSrgb: srgb(csB.backgroundColor), testo: csB.color, testoSrgb: srgb(csB.color),
      contrasto: contrasto(srgb(csB.color), srgb(csB.backgroundColor)),
      raggio: csB.borderRadius, padding: csB.padding, interlinea: csB.lineHeight, taglia: csB.fontSize, carattere: csB.fontFamily.slice(0, 40),
      w: round(bufs.width), h: round(bufs.height)
    } : null,
    markdown: mdcs ? { gap: mdcs.rowGap, li: li ? { mt: cs(li).marginTop, mb: cs(li).marginBottom } : null, interlinea: mdcs.lineHeight } : null,
    blocchi,
    righeSistema: righe
  }
})()`

/** Lo stato della chat prima di ogni scatto: il corpo in FONDO (lo stato a cui l'app converge), fermo. */
const inFondo = async (s) => {
  await s.eval(`const sc = document.querySelector('main .overflow-y-auto'); if (sc) sc.scrollTop = sc.scrollHeight; return true`)
  await s.attendiStabile('main', { entro: 4_000 }).catch(() => undefined)
}

const modello = modelloFinto()
const servizio = ollamaFinto()
let s = null
try {
  const porta = await modello.avvia()
  const urlServizio = await servizio.avvia()
  log('servizio locale finto: Ollama su', urlServizio, '· modello finto su 127.0.0.1:' + porta)
  s = await avviaSonda({
    prefix: 'sandbot-chat-leggera',
    envExtra: { SANDBOT_TEST_LOCAL_LLM_URLS: `ollama=${urlServizio}` },
    orologioFermo: new Date(ISTANTE_FERMO).toISOString(),
    interruttoriChromium: INTERRUTTORI_GALLERIA,
    foglioGalleria: true,
    log
  })
  await s.avvia()
  // la premessa della galleria: le barre CLASSICHE. Quanto occupa nel layout lo dice l'app (scrollbar-width): si STAMPA, non si pretende un numero
  const spessore = await leggiSpessoreBarra(s)
  log('barre di scorrimento classiche: una barra vera occupa', spessore, 'px nel layout')

  await s.scena('setup deterministico')
  await s.viewport(1280, 800)
  const { ctx } = await preparaDeterministica(s, { providerPort: porta })
  log('setup deterministico fatto; semino la conversazione di prova')
  await s.scena('semina la conversazione')
  const idRoutine = await seminaRoutine(s, ctx.mainBot)
  log('routine di prova nel pannello del bot; la prima ha id', idRoutine)
  log('pagine di prova nella Libreria del bot:', seminaPagine(s, ctx.mainBot))
  seminaConversazione(s, ctx.mainBot, idRoutine)
  await s.eval(`location.reload(); return true`)
  await s.attendi(`!!document.querySelector('form textarea')`, { entro: 30_000, motivo: 'la pagina sia tornata dopo il reload (conversazione seminata)' })
  await s.eval(`document.querySelector('button[aria-label="Chiudi il pannello"]')?.click(); return true`)
  await s.attendiStabile('main', { entro: 8_000 }).catch(() => undefined)

  const pannello = PAGES.find((p) => p.id === 'chat-pannello')
  const scatto = async (nome) => {
    const percorso = join(DEST, `${QUANDO}-${nome}.png`)
    await s.cattura(percorso)
    const r = spawnSync(MAGICK, [percorso, '-strip', percorso])
    if (r.status !== 0) throw new Error('magick -strip è fallito su ' + percorso)
    log('cattura', `${QUANDO}-${nome}.png`)
    return percorso
  }
  /** Lo scatto col puntatore DOVE lo si mette (s.cattura lo rimanda al punto neutro). */
  const scattoPuntatore = async (nome, { x, y }) => {
    const percorso = join(DEST, `${QUANDO}-${nome}.png`)
    await s.eval(`await document.fonts.ready; return true`)
    await s.assesta()
    await s.mouse({ type: 'mouseMoved', x, y, button: 'none', buttons: 0 })
    await s.eval('await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))); return true')
    // quel che la pagina dice del puntatore: cosa c'è sotto, e il cursore della barra di chi lo contiene
    log('puntatore:', JSON.stringify(await s.eval(`const el = document.elementFromPoint(${x}, ${y}); const sc = el ? el.closest('.overflow-y-auto') : null; return { sotto: el ? (el.className?.toString() ?? el.tagName).slice(0, 50) : null, corpoHover: sc ? sc.matches(':hover') : null, cursore: sc ? getComputedStyle(sc, '::-webkit-scrollbar-thumb').backgroundColor : null }`)))
    writeFileSync(percorso, await s.screenshotRaw())
    const r = spawnSync(MAGICK, [percorso, '-strip', percorso])
    if (r.status !== 0) throw new Error('magick -strip è fallito su ' + percorso)
    log('cattura', `${QUANDO}-${nome}.png`, `puntatore su ${x},${y}`)
    await s.puntatoreNeutro()
    return percorso
  }

  for (const tema of TEMI) {
    await s.scena(`chat 1280/${tema}`)
    await s.viewport(1280, 800)
    await s.tema(tema)
    await closeOverlays(s)
    await azzeraFuoco(s)
    await s.attendiRete({ quieta: 300, entro: 8_000 }).catch(() => undefined)
    if (SCENE.has('chat')) {
      await inFondo(s)
      // la conversazione deve esserci TUTTA: se manca un pezzo la cattura non è una prova
      const quante = await s.eval(`const sc = document.querySelector('main .overflow-y-auto'); return {
        bolle: sc.querySelectorAll('.justify-end > div').length,
        righeSistema: sc.querySelectorAll('[data-notice], button[aria-expanded]').length,
        puntato: sc.querySelectorAll('ul li').length,
        numerato: sc.querySelectorAll('ol li').length,
        codice: sc.querySelectorAll('pre').length,
        sborda: sc.scrollHeight > sc.clientHeight
      }`)
      if (quante.bolle < 2 || quante.righeSistema < 3 || quante.puntato < 1 || quante.numerato < 1 || quante.codice < 1 || !quante.sborda) log('ATTENZIONE: la chat non ha ciò che serve —', JSON.stringify(quante))
      log('la chat:', JSON.stringify(quante))
      misure[tema] = await s.eval(MISURA)
      console.log(`misure ${tema} ${JSON.stringify(misure[tema])}`)
      await scatto(`chat-1280x800-${tema}`)
      // in CIMA: la bolla lunga e l'inizio della risposta
      await s.eval(`const sc = document.querySelector('main .overflow-y-auto'); if (sc) sc.scrollTop = 0; return true`)
      await s.eval('await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))); return true')
      await s.attendiStabile('main', { entro: 4_000 }).catch(() => undefined)
      await scatto(`chat-1280x800-${tema}-cima`)
      await inFondo(s)
      // RC3, solo DOPO: il puntatore SUL corpo che scorre (nel respiro a sinistra della colonna: sopra niente d'interattivo)
      if (QUANDO === 'dopo') {
        const punto = await s.eval(`const r = document.querySelector('main .overflow-y-auto').getBoundingClientRect(); return { x: Math.round(r.left + 6), y: Math.round(r.top + r.height / 2) }`)
        await scattoPuntatore(`chat-1280x800-${tema}-hover`, punto)
      }
      if (AB) {
        await scatto(`carattere-A-1280x800-${tema}`)
        await s.eval(`(() => { const st = document.createElement('style'); st.id = 'chat-leggera-fonte-b'; st.textContent = ':root, .dark { --font-sans: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif; }'; document.head.appendChild(st); return true })()`)
        await s.eval(`await document.fonts.ready; return true`)
        await s.attendiStabile('main', { entro: 4_000 }).catch(() => undefined)
        const carattere = await s.eval(`return getComputedStyle(document.querySelector('body')).fontFamily`)
        log('carattere B in pagina:', carattere)
        await scatto(`carattere-B-1280x800-${tema}`)
        await s.eval(`document.getElementById('chat-leggera-fonte-b')?.remove(); return true`)
        await s.eval(`await document.fonts.ready; return true`)
      }
    }
    if (SCENE.has('pannello') && pannello) {
      await openOverlay(s, { ...pannello, overlay: 'pannello-libreria' })
      await s.attendiStabile('[data-testid="bot-panel"]', { entro: 4_000 }).catch(() => undefined)
      // la lettura DOPO un frame: il pannello si apre con una transizione di larghezza
      await s.eval('await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))); return true')
      const barra = await s.eval(`const p = document.querySelector('[data-testid="bot-panel"]'); if (!p) return null; const scorrono = [p, ...p.querySelectorAll('*')].filter((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1); return { pannello: !!p, scorrono: scorrono.map((e) => ({ testid: e.dataset.testid ?? '', classe: (e.className ?? '').toString().slice(0, 70), contenuto: e.scrollHeight, visibile: e.clientHeight, spessore: e.offsetWidth - e.clientWidth, scrollbarWidth: getComputedStyle(e).scrollbarWidth })) }`)
      console.log(`misure ${tema} pannello ${JSON.stringify(barra)}`)
      if (!barra?.scorrono.length) log('ATTENZIONE: nel pannello del bot non c\'è niente che scorre — la cattura non ha la sua barra')
      await scatto(`pannello-1280x800-${tema}`)
      await closeOverlays(s)
    }
  }
  log('fine delle catture —', QUANDO)
} catch (e) {
  console.error('[chat-leggera] FATAL:', e?.stack ?? e)
  process.exitCode = 1
} finally {
  modello.chiudi()
  await servizio.chiudi().catch(() => undefined)
  if (s) {
    const fine = await s.fine()
    if (fine.cartelleRimaste.length) { console.error('[chat-leggera] ERRORE DI PULIZIA:', fine.cartelleRimaste.join(', ')); process.exitCode = 1 }
    if (fine.tentativiLocali.length) { console.error('[chat-leggera] ✗ I1: servizi locali veri toccati —', JSON.stringify(fine.tentativiLocali).slice(0, 400)); process.exitCode = 1 }
    if (fine.llamaDellaCorsa.length) { console.error('[chat-leggera] ✗ I2: llama-server rimasti vivi'); process.exitCode = 1 }
    log('pulizia:', fine.cartelleRimaste.length === 0 ? 'nessuna cartella rimasta' : fine.cartelleRimaste.join(', '))
  }
}
process.exit(process.exitCode ?? 0)
