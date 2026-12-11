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
// fase chat-carattere (11/12): LO STESSO ambiente, un'altra cartella e tre
// scene in più — il carattere di sistema al posto di Figtree e la chat a 15/24.
//
//   node scripts/fase-chat-leggera-catture.mjs --quando prima|dopo --dest chat-carattere --senza-hover --misure docs/misure/chat-carattere/<quando>.json --scene chat,squadra,documento,impostazioni
//
//   --dest <cartella>   sotto docs/catture/ (default: chat-leggera)
//   --senza-hover      niente cattura del puntatore (chat-carattere non la chiede)
//   --misure <file>    le misure lette nella pagina, anche in un file JSON
// Le scene in più, per tema:
//   <quando>-squadra-1280x800-<tema>.png       la chat di squadra (la squadra di prova della galleria): la domanda dell'utente, il piano del
//                                              coordinatore (con un titolo ##), la risposta di «Ricerche», il riepilogo
//   <quando>-documento-1280x800-<tema>.png     una pagina della Libreria aperta: «Ricette della settimana» (paragrafo, tabella, elenco, codice)
//   <quando>-impostazioni-1280x800-<tema>.png  le Impostazioni › Generali
// Le MISURE DEL CARATTERE, per scena (misure <tema> <scena> {json}): la famiglia
// CALCOLATA (la pila che dichiara --font-sans), taglia e interlinea — su body,
// un messaggio del bot, la bolla dell'utente, i titoli del markdown, un
// paragrafo e il titolo di un documento, l'interfaccia delle Impostazioni — e
// il carattere DISEGNATO davvero, che la pila non dice (con -apple-system e
// ui-sans-serif sceglie il sistema): lo si legge col protocollo del debugger
// (CSS.getPlatformFontsForNode, da una SECONDA connessione CDP alla stessa
// pagina: quella della sonda non si tocca) — i caratteri di piattaforma e
// quanti glifi per ciascuno.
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
import { dirname, join } from 'node:path'
import { apriCdp, avviaSonda, ROOT } from './lib/sonda.mjs'
import { INTERRUTTORI_GALLERIA, leggiSpessoreBarra } from './lib/galleria-interruttori.mjs'
import { azzeraFuoco } from './lib/galleria-ferma.mjs'
import { PAGES, preparaDeterministica, closeOverlays, openOverlay, openPage, withDb, ISTANTE_FERMO } from './lib/scene.mjs'
import { modelloFinto } from './lib/modello-finto.mjs'
import { ollamaFinto } from './lib/servizio-locale-finto.mjs'

const MAGICK = '/opt/homebrew/bin/magick'

const argv = process.argv.slice(2)
const argValue = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined)
const QUANDO = argValue('--quando')
if (QUANDO !== 'prima' && QUANDO !== 'dopo') {
  console.error('uso: node scripts/fase-chat-leggera-catture.mjs --quando prima|dopo [--dest cartella] [--fonte-ab] [--scene chat,pannello,squadra,documento,impostazioni] [--temi chiaro,scuro] [--senza-hover] [--misure file]')
  process.exit(2)
}
/** La cartella sotto docs/catture/: chat-leggera, o quella di una fase dopo (chat-carattere). */
const DEST = join(ROOT, 'docs', 'catture', argValue('--dest') ?? 'chat-leggera')
/** Le misure in un file JSON, oltre che nelle righe «misure …» dell'uscita. */
const MISURE_FILE = argValue('--misure') ? join(ROOT, argValue('--misure')) : null
/** Niente cattura del puntatore (RC3 è di chat-leggera: le scene di una fase dopo non la chiedono). */
const SENZA_HOVER = argv.includes('--senza-hover')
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
 * fase chat-eventi: la conversazione di prova sul modello della segnalazione
 * di Fabio (beta.29) — un messaggio del bot, poi 10 righe di sistema mescolate
 * (4 aperture automatiche, 2 di coda, 2 errori del modello con azione, uno
 * «scartato» e un «non risponde»), un messaggio del bot che chiude il problema,
 * e in fondo un errore del modello SENZA risposta dopo (CE2).
 */
const seminaConversazioneEventi = (s, mainBot) => withDb(s, (db) => {
  db.prepare('DELETE FROM entries WHERE agent_id = ?').run(mainBot.id)
  db.prepare('UPDATE agents SET status = ? WHERE id = ?').run('idle', mainBot.id)
  const ins = db.prepare('INSERT INTO entries (agent_id, kind, role, content, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)')
  let i = 0
  const riga = (kind, role, content, meta) => ins.run(mainBot.id, kind, role, content, JSON.stringify(meta), ISTANTE_FERMO + (++i) * 60_000)
  const wake = (n) => riga('message', 'user', `<comando_finito id="sh${n}">\n$ curl -s feed\nok\n</comando_finito>`, { initiator: 'SHELL_DONE', untrusted: true })
  riga('message', 'assistant', 'Ho controllato i feed della mattina e preparato il riepilogo. Ti scrivo appena arrivano i prossimi aggiornamenti.', {})
  wake(1)
  riga('notice', 'system', 'Agente occupato: messaggio in coda (posizione 1).', { ui: { id: 'notice.agentBusyQueued', values: { position: 1 } } })
  riga('notice', 'system', 'Errore dal modello: Request timed out.', { ui: { id: 'notice.modelError', values: { message: 'Request timed out.' } } })
  wake(2)
  riga('notice', 'system', 'Agente occupato: messaggio in coda (posizione 2).', { ui: { id: 'notice.agentBusyQueued', values: { position: 2 } } })
  riga('notice', 'system', 'Errore dal modello: Request timed out.', { ui: { id: 'notice.modelError', values: { message: 'Request timed out.' } } })
  wake(3)
  riga('notice', 'system', 'Il modello non risponde (no token within 150 s): turno interrotto.', { ui: { id: 'notice.modelNotResponding', values: { why: 'no token within 150 s' } } })
  wake(4)
  riga('notice', 'system', 'Agente occupato: messaggio scartato (la coda vive nella tabella jobs del daemon).', { ui: { id: 'notice.agentBusyDiscard' } })
  riga('message', 'assistant', 'Rieccomi: i collegamenti hanno ripreso a rispondere e ho controllato gli ultimi aggiornamenti. Nessuna urgenza da segnalare.', {})
  riga('notice', 'system', 'Errore dal modello: Request timed out.', { ui: { id: 'notice.modelError', values: { message: 'Request timed out.' } } })
})

/**
 * fase chat-eventi: la chat MENTRE IL BOT LAVORA (gruppo vivo in fondo con
 * più di 6 righe → aperto di default, mostra «+2 prima» e le ultime 6 righe).
 * `status = 'running'` nel DB di prova: nessun turno dal vivo sul modello.
 */
const seminaConversazioneEventiVivo = (s, mainBot) => withDb(s, (db) => {
  db.prepare('DELETE FROM entries WHERE agent_id = ?').run(mainBot.id)
  db.prepare('UPDATE agents SET status = ? WHERE id = ?').run('running', mainBot.id)
  const ins = db.prepare('INSERT INTO entries (agent_id, kind, role, content, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)')
  let i = 0
  const riga = (kind, role, content, meta) => ins.run(mainBot.id, kind, role, content, JSON.stringify(meta), ISTANTE_FERMO + (++i) * 60_000)
  const wake = (n) => riga('message', 'user', `<comando_finito id="live${n}">\n$ curl -s feed\nok\n</comando_finito>`, { initiator: 'SHELL_DONE', untrusted: true })
  riga('message', 'user', 'Controlla le novità di oggi sui tre feed.', {})
  riga('message', 'assistant', 'Parto subito con il controllo dei feed.', {})
  wake(1)
  riga('notice', 'system', 'Agente occupato: messaggio in coda (posizione 1).', { ui: { id: 'notice.agentBusyQueued', values: { position: 1 } } })
  riga('notice', 'system', 'Il modello principale gpt-5 non risponde (503 Service Unavailable): uso la riserva gpt-5-mini.', { ui: { id: 'notice.modelFallback', values: { model: 'gpt-5', why: '503 Service Unavailable', fallback: 'gpt-5-mini' } } })
  wake(2)
  riga('notice', 'system', 'Agente occupato: messaggio in coda (posizione 2).', { ui: { id: 'notice.agentBusyQueued', values: { position: 2 } } })
  riga('notice', 'system', 'Il modello non risponde (no token within 150 s): turno interrotto.', { ui: { id: 'notice.modelNotResponding', values: { why: 'no token within 150 s' } } })
  wake(3)
  riga('notice', 'system', 'Agente occupato: messaggio scartato (la coda vive nella tabella jobs del daemon).', { ui: { id: 'notice.agentBusyDiscard' } })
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

/**
 * fase chat-carattere: la domanda dell'utente in CIMA alla chat di squadra,
 * prima dei tre messaggi che semina preparaDeterministica (scene.mjs: il
 * piano del coordinatore, la risposta di «Ricerche», il riepilogo). Scritta
 * dritta nel DB dell'app di prova, a tempo FERMO: i turni li scheda l'INVIO,
 * non la lettura, e una conversazione già chiusa non ne apre — il modello
 * finto lo dice a fine corsa (le sue richieste devono essere 0).
 */
const DOMANDA_SQUADRA = 'Facciamo il weekend a Torino, sabato e domenica: che cosa visitiamo, e in che ordine?'
const seminaSquadra = (s, ctx) => withDb(s, (db) => {
  const r = db.prepare('INSERT INTO group_messages(group_id, author_kind, author_id, author_name, text, reply_to, root_id, depth, automatic, summary, created_at) VALUES(?,?,?,?,?,NULL,NULL,0,0,0,?)')
    .run(ctx.group.id, 'user', null, 'utente di prova', DOMANDA_SQUADRA, ISTANTE_FERMO + 5)
  db.prepare('UPDATE group_messages SET root_id = ? WHERE id = ?').run(Number(r.lastInsertRowid), Number(r.lastInsertRowid))
})

/*
 * Le MISURE DEL CARATTERE (fase chat-carattere), per scena: nome → selettore.
 * I selettori non guardano la TAGLIA (text-reading prima, text-chat dopo):
 * la struttura, così la stessa misura si legge prima e dopo.
 */
const SELETTORI_CARATTERE = {
  chat: {
    interfaccia: 'aside',
    colonna: 'main .overflow-y-auto .pt-16',
    messaggioBot: 'main .overflow-y-auto .flex.min-w-0.flex-col.gap-4',
    paragrafoBot: 'main .overflow-y-auto .flex.min-w-0.flex-col.gap-4 p',
    titoloH3: 'main .overflow-y-auto .flex.min-w-0.flex-col.gap-4 h3',
    bollaUtente: 'main .overflow-y-auto .justify-end > div'
  },
  squadra: {
    interfaccia: 'aside',
    colonna: 'main .overflow-y-auto .pt-16',
    messaggioBot: 'main .overflow-y-auto .rounded-surface.bg-muted',
    paragrafoBot: 'main .overflow-y-auto .rounded-surface.bg-muted p',
    titoloH2: 'main .overflow-y-auto .rounded-surface.bg-muted h2',
    riepilogo: 'main .overflow-y-auto [style*="color-mix"] p.mt-1',
    bollaUtente: 'main .overflow-y-auto .justify-end > div'
  },
  documento: {
    interfaccia: 'aside',
    titoloPagina: '[data-testid="page-title"]',
    corpoDocumento: '.page-prose',
    titoloH2: '.page-prose h2',
    paragrafoDocumento: '.page-prose p'
  },
  impostazioni: {
    interfaccia: '[role="dialog"] nav',
    titoloSezione: '[role="dialog"] h2.font-display',
    rigaNavigazione: '[role="dialog"] nav button'
  }
}
/**
 * Nella pagina: per ogni voce la famiglia calcolata, taglia, interlinea e
 * peso; la pila di body (vale per tutto l'interfaccia); i FontFace che la
 * pagina ha caricato. E la FOGLIA di testo di ogni elemento (il primo testo
 * dentro l'elemento) marcata con data-carattere: è lì che il debugger legge
 * il carattere disegnato — le marcature spariscono subito dopo.
 */
const MISURA_CARATTERE = (mappa) => `return (() => {
  const mappa = ${JSON.stringify(mappa)}
  const round = (n) => Math.round(n * 100) / 100
  const misure = {}
  const foglie = {}
  for (const [nome, selettore] of Object.entries(mappa)) {
    const el = document.querySelector(selettore)
    if (!el) continue
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let n, foglia = null
    while ((n = w.nextNode())) { if (n.textContent.trim()) { foglia = n.parentElement; break } }
    if (foglia) { foglia.setAttribute('data-carattere', nome); foglie[nome] = (foglia.textContent ?? '').replace(/\\s+/g, ' ').trim().slice(0, 40) }
    const cs = getComputedStyle(el)
    const r = el.getBoundingClientRect()
    misure[nome] = {
      selettore, tag: el.tagName.toLowerCase(), classe: String(el.className?.baseVal ?? el.className ?? '').slice(0, 80),
      testo: (el.textContent ?? '').replace(/\\s+/g, ' ').trim().slice(0, 48),
      famiglia: cs.fontFamily, taglia: cs.fontSize, interlinea: cs.lineHeight, peso: cs.fontWeight, gap: cs.rowGap,
      w: round(r.width), h: round(r.height)
    }
  }
  const csBody = getComputedStyle(document.body)
  return {
    pila: csBody.fontFamily, tagliaBody: csBody.fontSize, interlineaBody: csBody.lineHeight,
    fontFace: [...document.fonts].map((f) => f.family + ':' + f.status),
    foglie, misure
  }
})()`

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
/** La seconda connessione CDP (il carattere disegnato): si chiude in ogni caso a fine corsa. */
let debugger_ = null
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
  const pagina = await s.avvia()
  /**
   * Il carattere DISEGNATO (fase chat-carattere): una SECONDA connessione CDP
   * alla stessa pagina — la sonda tiene la sua, non si tocca — per
   * CSS.getPlatformFontsForNode. Se non si apre, le misure restano senza il
   * carattere disegnato e lo dice il log: la corsa non muore.
   */
  debugger_ = await (async () => {
    try {
      const lista = await (await fetch(`http://127.0.0.1:${pagina.porta}/json/list`)).json()
      const target = lista.find((t) => t.type === 'page' && t.url === pagina.url) ?? lista.find((t) => t.type === 'page')
      if (!target) throw new Error('nessuna pagina nella lista del debugger')
      const cdp = await apriCdp(target.webSocketDebuggerUrl)
      await cdp.send('DOM.enable')
      await cdp.send('CSS.enable')
      return {
        chiudi: () => { try { cdp.sock.close() } catch { /* già chiusa */ } },
        di: async (selettore) => {
          const { root } = await cdp.send('DOM.getDocument', { depth: 0 })
          const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: selettore })
          if (!nodeId) return null
          const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId })
          return fonts.map((f) => `${f.familyName}${f.isCustomFont ? ' (web)' : ''} ×${f.glyphCount}`)
        }
      }
    } catch (e) {
      log('il carattere disegnato non si legge (seconda connessione CDP):', e?.message ?? e)
      return null
    }
  })()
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
  if (SCENE.has('eventi') && !SCENE.has('chat')) seminaConversazioneEventi(s, ctx.mainBot)
  else seminaConversazione(s, ctx.mainBot, idRoutine)
  if (SCENE.has('squadra')) { seminaSquadra(s, ctx); log('la domanda dell\'utente in cima alla chat di prova della squadra') }
  await s.eval(`location.reload(); return true`)
  await s.attendi(`!!document.querySelector('form textarea')`, { entro: 30_000, motivo: 'la pagina sia tornata dopo il reload (conversazione seminata)' })
  await s.eval(`document.querySelector('button[aria-label="Chiudi il pannello"]')?.click(); return true`)
  await s.attendiStabile('main', { entro: 8_000 }).catch(() => undefined)

  const paginaDi = (id) => PAGES.find((p) => p.id === id)
  const pannello = paginaDi('chat-pannello')
  const squadra = paginaDi('chat-team')
  const documento = paginaDi('documento')
  const impostazioni = paginaDi('impostazioni-generali')
  /** La chat del bot principale, nuda: si riparte da qui dopo ogni scena di una fase dopo (chiude ciò che la scena aveva aperto). */
  const allaChat = () => openPage(s, paginaDi('chat'), ctx)
  /**
   * Le misure del carattere di una scena: nella pagina, poi il carattere disegnato (dal debugger); le marcature
   * spariscono prima dello scatto.
   */
  const misuraCarattere = async (scena, tema) => {
    const letto = await s.eval(MISURA_CARATTERE(SELETTORI_CARATTERE[scena]))
    letto.disegnato = {}
    if (debugger_) {
      for (const nome of Object.keys(letto.foglie)) {
        letto.disegnato[nome] = await debugger_.di(`[data-carattere="${nome}"]`).catch((e) => 'errore: ' + (e?.message ?? e))
      }
    }
    await s.eval(`document.querySelectorAll('[data-carattere]').forEach((e) => e.removeAttribute('data-carattere')); return true`)
    misure[tema] ??= {}
    misure[tema][`carattere ${scena}`] = letto
    console.log(`misure ${tema} carattere ${scena} ${JSON.stringify(letto)}`)
  }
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
    misure[tema] ??= {}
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
      misure[tema].chat = await s.eval(MISURA)
      console.log(`misure ${tema} chat ${JSON.stringify(misure[tema].chat)}`)
      await misuraCarattere('chat', tema)
      await scatto(`chat-1280x800-${tema}`)
      // in CIMA: la bolla lunga e l'inizio della risposta
      await s.eval(`const sc = document.querySelector('main .overflow-y-auto'); if (sc) sc.scrollTop = 0; return true`)
      await s.eval('await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))); return true')
      await s.attendiStabile('main', { entro: 4_000 }).catch(() => undefined)
      await scatto(`chat-1280x800-${tema}-cima`)
      await inFondo(s)
      // RC3, solo DOPO: il puntatore SUL corpo che scorre (nel respiro a sinistra della colonna: sopra niente d'interattivo)
      if (QUANDO === 'dopo' && !SENZA_HOVER) {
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
    // ---- fase chat-carattere: le tre scene in più ----
    if (SCENE.has('squadra') && squadra) {
      await s.scena(`squadra 1280/${tema}`)
      await openPage(s, squadra, ctx)
      await s.attendiRete({ quieta: 300, entro: 8_000 }).catch(() => undefined)
      await s.attendiStabile('main', { entro: 4_000 }).catch(() => undefined)
      // la squadra deve avere i suoi messaggi: se mancano la cattura non è una prova
      const quante = await s.eval(`const col = document.querySelector('main .overflow-y-auto'); if (!col) return null; return {
        messaggiBot: col.querySelectorAll('.rounded-surface.bg-muted').length,
        riepiloghi: col.querySelectorAll('[style*="color-mix"]').length,
        bolleUtente: col.querySelectorAll('.justify-end > div').length,
        gap: col.querySelector('.pt-16') ? getComputedStyle(col.querySelector('.pt-16')).rowGap : null
      }`)
      if (!quante || quante.messaggiBot + quante.riepiloghi + quante.bolleUtente < 3) log('ATTENZIONE: la chat di squadra non ha tre messaggi —', JSON.stringify(quante))
      log('la squadra:', JSON.stringify(quante))
      await misuraCarattere('squadra', tema)
      await scatto(`squadra-1280x800-${tema}`)
      await allaChat()
    }
    if (SCENE.has('documento') && documento) {
      await s.scena(`documento 1280/${tema}`)
      // «Ricette della settimana» (lib_gall_01, il primo dei quattro documenti di prova della galleria): titolo, paragrafo, tabella, titolo ##, elenco, codice
      await openPage(s, documento, { ...ctx, docId: 'lib_gall_01' })
      await s.attendiRete({ quieta: 300, entro: 8_000 }).catch(() => undefined)
      await s.attendiStabile('[data-testid="page-view"]', { entro: 4_000 }).catch(() => undefined)
      const quante = await s.eval(`const p = document.querySelector('.page-prose'); return p ? { titolo: document.querySelectorAll('[data-testid="page-title"]').length, paragrafi: p.querySelectorAll('p').length, h2: p.querySelectorAll('h2').length, tabelle: p.querySelectorAll('table').length } : null`)
      if (!quante || quante.titolo < 1 || quante.paragrafi < 1) log('ATTENZIONE: il documento aperto non ha titolo e paragrafi —', JSON.stringify(quante))
      log('il documento:', JSON.stringify(quante))
      await misuraCarattere('documento', tema)
      await scatto(`documento-1280x800-${tema}`)
      await allaChat()
    }
    if (SCENE.has('impostazioni') && impostazioni) {
      await s.scena(`impostazioni 1280/${tema}`)
      await openOverlay(s, impostazioni)
      // le sezioni ASINCRONE (Spazio su disco, il motore del computer dei bot) si riempiono da una RPC che non passa per la rete del renderer:
      // si aspetta la CONDIZIONE, come la galleria
      await s.attendi(`(() => {
        const d = [...document.querySelectorAll('[role="dialog"]')].find((x) => x.querySelector('nav'))
        if (!d) return false
        const t = d.textContent ?? ''
        if (t.includes('Sto guardando')) return false
        return !!d.querySelector('[data-testid="disk-space-section"]') && t.includes('Spazio libero sul Mac')
      })()`, { entro: 10_000, motivo: 'le sezioni asincrone delle Impostazioni Generali (spazio su disco, motore) siano caricate' }).catch(() => log('ATTENZIONE: le sezioni asincrone delle Impostazioni non sono arrivate — la cattura le mostra com\'erano'))
      await s.attendiStabile('[role="dialog"]', { entro: 4_000 }).catch(() => undefined)
      await misuraCarattere('impostazioni', tema)
      await scatto(`impostazioni-1280x800-${tema}`)
      await closeOverlays(s)
    }
    if (SCENE.has('eventi')) {
      await s.scena(`eventi 1280/${tema}`)
      await inFondo(s)
      const statoEventi = await s.eval(`const sc = document.querySelector('main .overflow-y-auto'); return sc ? {
        notices: sc.querySelectorAll('[data-notice]').length,
        gruppi: sc.querySelectorAll('[data-testid="system-events-group"]').length,
        intestazione: sc.querySelector('[data-testid="system-events-toggle"]')?.textContent?.trim() ?? null,
        azioniModello: sc.querySelectorAll('[data-testid="notice-choose-model"]').length,
        dettagliTecnici: sc.querySelectorAll('[data-testid="notice-tech-details"]').length,
        toni: [...sc.querySelectorAll('[data-notice]')].map((n) => ({ cls: String(n.className).match(/text-(?:muted-foreground|waiting|destructive)/)?.[0] ?? 'altro', testo: (n.textContent ?? '').trim().slice(0, 48) }))
      } : null`)
      log('eventi:', JSON.stringify(statoEventi))
      await scatto(`eventi-1280x800-${tema}`)
      if (QUANDO === 'dopo') {
        const aperto = await s.eval(`const b = document.querySelector('[data-testid="system-events-toggle"]'); if (!b) return false; b.click(); return true`)
        if (aperto) {
          await s.eval('await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))); return true')
          await s.attendiStabile('main', { entro: 4_000 }).catch(() => undefined)
          const apertoStato = await s.eval(`const list = document.querySelector('[data-testid="system-events-list"]'); return list ? { righe: list.children.length, notices: list.querySelectorAll('[data-notice]').length, dettagli: list.querySelectorAll('[data-testid="notice-tech-details"]').length } : null`)
          log('eventi aperto:', JSON.stringify(apertoStato))
          await scatto(`eventi-aperto-1280x800-${tema}`)
          await s.eval(`document.querySelector('[data-testid="system-events-toggle"]')?.click(); return true`)
          await s.attendiStabile('main', { entro: 4_000 }).catch(() => undefined)
        } else {
          log('ATTENZIONE: nessun gruppo di eventi da aprire in dopo')
        }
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
  if (SCENE.has('eventi-vivo')) {
    await s.scena('semina eventi vivo')
    seminaConversazioneEventiVivo(s, ctx.mainBot)
    await s.eval(`location.reload(); return true`)
    await s.attendi(`!!document.querySelector('form textarea')`, { entro: 30_000, motivo: 'la pagina sia tornata dopo il reload (eventi vivo)' })
    await s.eval(`document.querySelector('button[aria-label="Chiudi il pannello"]')?.click(); return true`)
    await s.attendiStabile('main', { entro: 8_000 }).catch(() => undefined)
    for (const tema of TEMI) {
      await s.scena(`eventi-vivo 1280/${tema}`)
      await s.viewport(1280, 800)
      await s.tema(tema)
      await closeOverlays(s)
      await azzeraFuoco(s)
      await s.attendiRete({ quieta: 300, entro: 8_000 }).catch(() => undefined)
      await inFondo(s)
      const vivoStato = await s.eval(`const g = document.querySelector('[data-testid="system-events-group"][data-live="true"]'); const list = g?.querySelector('[data-testid="system-events-list"]'); return {
        vivo: !!g,
        intestazione: g?.querySelector('[data-testid="system-events-toggle"]')?.textContent?.trim() ?? null,
        prima: g?.querySelector('[data-testid="system-group-more"]')?.textContent?.trim() ?? null,
        righe: list ? list.children.length : 0
      }`)
      log('eventi vivo:', JSON.stringify(vivoStato))
      await scatto(`eventi-vivo-1280x800-${tema}`)
    }
    withDb(s, (db) => db.prepare('UPDATE agents SET status = ? WHERE id = ?').run('idle', ctx.mainBot.id))
  }
  // G0, come la galleria: NESSUN TURNO DAL VIVO. Il modello finto registra ogni chiamata: i dati seminati non devono averne fatto partire nessuno
  if (modello.requests.length) { log('ATTENZIONE: turni dal vivo —', modello.requests.length); process.exitCode = 1 }
  if (MISURE_FILE) {
    // con quale CODICE si è letto: il commit, e se il lavoro dell'app era pulito (le «prima» si leggono col codice intatto)
    const git = (...args) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' }).stdout.trim()
    mkdirSync(dirname(MISURE_FILE), { recursive: true })
    writeFileSync(MISURE_FILE, JSON.stringify({
      fase: 'chat-carattere', quando: QUANDO, finestra: '1280x800', istanteFermo: ISTANTE_FERMO,
      head: git('rev-parse', 'HEAD'), "codice dell'app modificato": git('status', '--porcelain', '--', 'src', 'package.json') || '(no)',
      misure
    }, null, 2) + '\n')
    log('misure scritte in', MISURE_FILE)
  }
  log('fine delle catture —', QUANDO)
} catch (e) {
  console.error('[chat-leggera] FATAL:', e?.stack ?? e)
  process.exitCode = 1
} finally {
  debugger_?.chiudi()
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
