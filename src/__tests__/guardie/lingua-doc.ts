// Fase docs-inglese (DI3): il RILEVATORE delle righe italiane in un documento
// markdown. Sta in un modulo a sé perché si possa provare da solo: le frasi
// fisse sono in docs-inglese.test.ts, che è la guardia sui *.md del repo
// (regola in docs/REGOLE.md). Niente librerie nuove (nessun npm install):
// espressioni regolari e un elenco chiuso di parole.
//
// Come decide, riga per riga:
// 1. salta i blocchi di codice recintati (``` e ~~~) e, dove l'eccezione lo
//    dice, le righe di tabella;
// 2. toglie ciò che non è prosa del documento: il codice in linea (`…`), gli
//    URL (anche le destinazioni dei link: un'ancora come #fase-prima-release
//    porta parole italiane che non sono testo) e il testo fra virgolette di
//    ogni tipo («…», “…”, "…", ‘…’): sono le etichette dell'app, che resta in
//    italiano (lingui sourceLocale: 'it') e devono poter stare in un
//    documento inglese. Una citazione scritta a capo riga resta una citazione
//    fino alla sua chiusura, ma non passa il blocco in cui è scritta (riga
//    vuota, titolo, voce di elenco, riga di tabella): una virgoletta lasciata
//    aperta per sbaglio non nasconde il resto del documento;
// 3. conta le parole (minuscole, solo lettere: anche accentate) che stanno in
//    un elenco chiuso di parole funzionali italiane che in inglese non esistono;
// 4. la riga è italiana se ha almeno SOGLIA parole DIVERSE dell'elenco.
//
// Le eccezioni della guardia, chiuse: file che non si controllano affatto,
// ognuno col suo motivo. Se uno sparisce dal repo la guardia fallisce: la
// lista non tiene righe morte.
export const ECCEZIONI: ReadonlyArray<{ file: string; perché: string }> = [
  {
    file: 'REPORT.md',
    perché: 'il registro interno delle fasi, in italiano per scelta: lo scrivono gli agenti, non è un documento del repo'
  },
  {
    file: 'README.it.md',
    perché: 'la versione italiana del README, in italiano per scelta: accanto c\'è README.md in inglese'
  }
]

/** Di CHANGELOG.md si controlla solo la parte SOPRA questo titolo: da lì in giù è storia già pubblicata, in italiano per scelta. */
export const STORICO_CHANGELOG = '## [0.3.1001-beta.26]'
/** L'unico documento di cui si saltano le righe di tabella: la colonna dei termini italiani resta italiana (è il glossario IT→EN). */
export const GLOSSARIO = 'src/renderer/src/locales/GLOSSARY.md'

/**
 * L'ELENCO CHIUSO: parole funzionali italiane che in un testo inglese normale
 * non compaiono. Ogni parola deve essere una che in inglese non esiste.
 * FUORI dall'elenco, di proposito (ognuna farebbe falsi positivi):
 * - `a`, `e`, `i`, `o`, `in`, `di`, `da`, `su`, `ad`, `ed`: sono parole inglesi
 *   (o lettere sole), come dice la spec;
 * - `li`, `al`, `ai`: Li (il litio), «et al.», AI (intelligenza artificiale);
 * - `si`, `ci`, `vi`, `mi`, `ti`: SI (le unità), CI (continuous integration), vi (l'editor);
 * - `se`: «per se»;
 * - `ha`, `ho`: interiezioni inglesi;
 * - `fine`, `fare`, `era`, `verso`, `circa`, `chi`, `sale`, `male`, `pane`, `cane`, `serve`:
 *   parole inglesi (o latine usate in inglese).
 * Dentro l'elenco restano `per`, `non`, `con`, `come`, `solo`, `lo`, che inglesi
 * lo sembrano (o lo sono: «non-», «solo»): misurati sul repo (10/12/2026) nessuna
 * riga inglese porta più di UNA parola dell'elenco, e toglierle farebbe perdere
 * 61 blocchi italiani su 734 (i documenti di prima della traduzione). Con `la`,
 * `le` e le preposizioni articolate di `a` se ne trovano 28 in più: oggi non
 * stanno in nessuna riga inglese del repo. Le parole con l'accento ci stanno
 * anche senza (`perche`, `piu`, `gia`, `cosi`, `puo`): l'apostrofo al posto
 * dell'accento è comune; `è` e `né` no, perché senza accento diventano `e` e `ne`.
 */
export const PAROLE_ITALIANE: ReadonlySet<string> = new Set([
  // articoli e preposizioni articolate
  'il', 'lo', 'la', 'le', 'gli', 'un', 'una', 'uno',
  'del', 'dello', 'della', 'dei', 'degli', 'delle',
  'dal', 'dallo', 'dalla', 'dai', 'dagli', 'dalle',
  'nel', 'nello', 'nella', 'nei', 'negli', 'nelle',
  'sul', 'sullo', 'sulla', 'sui', 'sugli', 'sulle',
  'allo', 'alla', 'agli', 'alle',
  // le forme tronche davanti alla vocale (l'insieme, nell'AST): la vocale da sola non si conta
  'dell', 'nell', 'sull', 'dall',
  // pronomi, congiunzioni, avverbi
  'che', 'cui', 'è', 'né', 'ma', 'anche', 'ogni',
  'questo', 'questa', 'questi', 'queste', 'quello', 'quella', 'quelli', 'quelle',
  'non', 'per', 'con', 'più', 'già', 'così', 'dove', 'quando', 'perché', 'come',
  'sempre', 'solo', 'prima', 'dopo', 'poi', 'quindi', 'invece', 'comunque', 'ancora', 'mentre',
  'senza', 'tra', 'fra', 'fino', 'sopra', 'sotto', 'dentro', 'fuori',
  'stesso', 'stessa', 'stessi', 'stesse', 'tutto', 'tutta', 'tutti', 'tutte',
  'altro', 'altra', 'altri', 'altre', 'molto', 'molta', 'molte', 'molti',
  // verbi d'uso continuo
  'sono', 'essere', 'viene', 'vengono', 'deve', 'devono', 'possono', 'può', 'hanno',
  // gli accenti scritti con l'apostrofo
  'perche', 'piu', 'gia', 'cosi', 'puo'
])

/** Una riga è italiana se ha almeno tante parole DIVERSE dell'elenco. Due non bastano: una riga inglese può portarne una per caso («per», «non-»). */
export const SOGLIA = 3

/** Quanto del testo di una riga si mostra quando la guardia fallisce. */
export const LUNGHEZZA_TESTO = 160

/** Una riga markdown che il rilevatore ha giudicata italiana. */
export interface RigaItaliana {
  /** il numero della riga nel file, da 1 */
  riga: number
  /** le parole DIVERSE dell'elenco che ci sono, nell'ordine in cui compaiono */
  parole: string[]
  /** la riga com'è, troncata a LUNGHEZZA_TESTO */
  testo: string
}

export const tronca = (testo: string): string => (testo.length > LUNGHEZZA_TESTO ? `${testo.slice(0, LUNGHEZZA_TESTO)}…` : testo)

/** Il codice in linea, le destinazioni dei link, un commento HTML e gli URL di una riga: non è prosa del documento. */
export const senzaCodiceELink = (riga: string): string =>
  riga
    .replace(/(`+)[^`]*?\1/g, ' ') // codice in linea, anche fra doppi apici inversi (``llama-server``)
    .replace(/\]\([^)]*\)/g, ']') // la destinazione di un link: [testo](destinazione "titolo")
    .replace(/\]\[[^\]]*\]/g, ']') // idem con un riferimento: [testo][riferimento]
    .replace(/^\s{0,3}\[[^\]]+\]:\s.*$/, ' ') // la definizione di un riferimento: [riferimento]: destinazione
    .replace(/<!--.*?-->/g, ' ') // un commento HTML che sta su una riga
    .replace(/\b(?:https?:\/\/|mailto:|ftp:\/\/)\S+/gi, ' ') // un URL

/** Ogni apertura, con la sua chiusura. Le virgolette dritte si aprono e si chiudono con lo stesso segno. */
const CHIUSURA: Partial<Record<string, string>> = { '«': '»', '“': '”', '"': '"', '‘': '’' }
const SEGNO = /«|»|“|”|"|‘|’/g

/**
 * Il testo di una riga che sta FUORI dalle virgolette. `aperta` è la chiusura
 * della virgoletta aperta su una riga precedente (una citazione scritta a
 * capo riga); il secondo elemento è quella che a fine riga è ancora aperta.
 * Una chiusura senza apertura (l'apostrofo ’) è testo.
 */
export function testoFuoriVirgolette(riga: string, aperta: string | null = null): [fuori: string, restaAperta: string | null] {
  const s = senzaCodiceELink(riga)
  let fuori = ''
  let da = 0
  for (const m of s.matchAll(SEGNO)) {
    const fine = (m.index ?? 0) + m[0].length
    if (aperta === null) {
      const chiusura = CHIUSURA[m[0]]
      if (chiusura === undefined) continue
      fuori += s.slice(da, m.index)
      da = fine
      aperta = chiusura
    } else if (m[0] === aperta) {
      da = fine
      aperta = null
    }
  }
  return aperta === null ? [fuori + s.slice(da), null] : [fuori, aperta]
}

/** Il testo di UNA riga senza codice, link, URL e virgolette (la riga si guarda da sola: una citazione aperta qui si chiude qui o non si guarda più). */
export const senzaCodiceEVirgolette = (riga: string): string => testoFuoriVirgolette(riga)[0]

/** Le parole dell'elenco che stanno in un testo, una volta per parola DIVERSA (il testo è già senza codice né virgolette). Solo lettere, di qualsiasi alfabeto: è, più, perché sono parole. */
export const paroleItaliane = (testo: string): string[] => [
  ...new Set((testo.normalize('NFC').match(/\p{L}+/gu) ?? []).map((p) => p.toLowerCase()).filter((p) => PAROLE_ITALIANE.has(p)))
]

/** La riga è italiana, guardata da sola? Si tolgono codice, URL e virgolette e si contano le parole DIVERSE dell'elenco. */
export const èItaliana = (riga: string): boolean => paroleItaliane(senzaCodiceEVirgolette(riga)).length >= SOGLIA

/** Il recinto che apre o chiude una riga: ``` o ~~~, almeno tre, con ciò che segue (il linguaggio o niente). */
const RECINTO = /^[ \t]*(`{3,}|~{3,})(.*)$/
/** Una riga che inizia un blocco nuovo: una citazione non lo attraversa. */
const NUOVO_BLOCCO = /^\s{0,3}(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|\|)/

/**
 * Le righe italiane di un documento markdown, col loro numero. I blocchi di
 * codice recintati non si guardano; le righe di tabella (`|…`) si saltano solo
 * se `saltaTabelle` lo dice.
 */
export function righeItaliane(testo: string, { saltaTabelle = false } = {}): RigaItaliana[] {
  const trovate: RigaItaliana[] = []
  let recinto: { segno: string; lunghezza: number } | null = null
  let aperta: string | null = null
  testo.split('\n').forEach((riga, i) => {
    const segno = RECINTO.exec(riga)
    if (recinto !== null) {
      // dentro il blocco la riga non si guarda; lo chiude lo stesso segno, lungo almeno quanto l'apertura (dopo ``` non ci deve essere niente)
      if (segno && segno[1]![0] === recinto.segno && segno[1]!.length >= recinto.lunghezza && (recinto.segno === '~' || segno[2]!.trim() === '')) recinto = null
      return
    }
    if (segno) {
      recinto = { segno: segno[1]![0]!, lunghezza: segno[1]!.length }
      aperta = null
      return
    }
    // una citazione finisce con il blocco in cui è scritta
    if (riga.trim() === '' || NUOVO_BLOCCO.test(riga)) aperta = null
    if (riga.trim() === '') return
    if (saltaTabelle && /^\s*\|/.test(riga)) return
    const [fuori, restaAperta] = testoFuoriVirgolette(riga, aperta)
    aperta = restaAperta
    const parole = paroleItaliane(fuori)
    if (parole.length >= SOGLIA) trovate.push({ riga: i + 1, parole, testo: tronca(riga.trim()) })
  })
  return trovate
}

/** Quale parte di un file si controlla. */
export interface ParteDaControllare {
  /** il testo da passare a righeItaliane: si taglia solo la coda, così i numeri di riga restano quelli del file */
  testo: string
  /** saltare le righe di tabella */
  saltaTabelle: boolean
}

/**
 * Cosa si controlla di un documento del repo: tutto, tranne i casi chiusi qui.
 */
export function documentoDaControllare(rel: string, testo: string): ParteDaControllare | null {
  if (ECCEZIONI.some((e) => e.file === rel)) return null
  if (rel === 'CHANGELOG.md') {
    const fine = testo.indexOf(STORICO_CHANGELOG)
    // il titolo mancato vuol dire che qualcuno ha cambiato la storia pubblicata: si ferma qui, non si indovina
    if (fine < 0) throw new Error(`CHANGELOG.md: manca il titolo «${STORICO_CHANGELOG}» che chiude la parte in inglese`)
    return { testo: testo.slice(0, fine), saltaTabelle: false }
  }
  return { testo, saltaTabelle: rel === GLOSSARIO }
}
