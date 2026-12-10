// Fase docs-inglese (DI3): GUARDIA — i documenti del repo sono solo in inglese.
// Decisione di Fabio (7/12 e 10/12/2026): il repo è pubblico e i documenti li
// leggono contribuenti che non leggono l'italiano. La regola finora stava solo
// nei vincoli di GLM, e le regole scritte non bastano (docs/FATTO.md,
// docs/REGOLE.md): il 10/12 i documenti sono stati tradotti a mano, ma senza
// una guardia la prossima riga italiana torna. L'app resta in italiano (lingui
// sourceLocale: 'it'): le sue etichette si possono citare fra virgolette.
//
// Cosa si controlla: tutti i *.md tracciati da git (git ls-files '*.md'), tranne
// le ECCEZIONI, chiuse in lingua-doc.ts con il motivo di ognuna. Di
// CHANGELOG.md solo la parte sopra «## [0.3.1001-beta.26]»: da lì in giù è
// storia già pubblicata, in italiano per scelta. Di GLOSSARY.md si saltano le
// righe di tabella: la colonna dei termini italiani resta italiana.
// Come decide il rilevatore: lingua-doc.ts, provato qui sotto con frasi fisse.
import { describe, it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { RADICE } from './sorgenti'
import {
  ECCEZIONI,
  GLOSSARIO,
  PAROLE_ITALIANE,
  SOGLIA,
  STORICO_CHANGELOG,
  documentoDaControllare,
  èItaliana,
  paroleItaliane,
  righeItaliane,
  senzaCodiceEVirgolette,
  testoFuoriVirgolette
} from './lingua-doc'

/** I *.md tracciati da git: un documento si controlla dal suo primo commit, uno cancellato non si cerca più. */
const mdTracciati = (): string[] => execFileSync('git', ['ls-files', '-z', '*.md'], { cwd: RADICE, encoding: 'utf8' }).split('\0').filter((f) => f.endsWith('.md')).sort()

describe('i documenti del repo sono solo in inglese', () => {
  it('nessuna riga italiana nei *.md tracciati, fuori le eccezioni', () => {
    const righe: string[] = []
    for (const rel of mdTracciati()) {
      const parte = documentoDaControllare(rel, readFileSync(join(RADICE, rel), 'utf8'))
      if (!parte) continue
      for (const r of righeItaliane(parte.testo, { saltaTabelle: parte.saltaTabelle })) righe.push(`${rel}:${r.riga} — ${r.testo}`)
    }
    expect(righe, 'righe italiane: si traducono. Le etichette dell\'app si citano fra virgolette, il codice in linea e i comandi fra apici inversi (docs/REGOLE.md)').toEqual([])
  })

  it('la guardia legge davvero i documenti: i file noti ci sono, e ogni eccezione è un file tracciato', () => {
    const files = mdTracciati()
    expect(files).toEqual(expect.arrayContaining(['README.md', 'CHANGELOG.md', 'CONTRIBUTING.md', 'THIRD_PARTY_NOTICES.md', 'docs/REGOLE.md', GLOSSARIO]))
    // un\'eccezione il cui file non c\'è più è una riga morta: la lista resta chiusa e vera
    expect(ECCEZIONI.map((e) => e.file).filter((f) => !files.includes(f))).toEqual([])
  })
})

describe('il rilevatore provato da solo (frasi fisse)', () => {
  const ITALIANA = 'La mappa viene rigenerata con lo script quando cambia il tetto della pagina.'
  const ETICHETTA = 'il file non è nella libreria quando manca'
  // la citazione vera di docs/PROVA-INSTALLAZIONE.md, scritta a capo riga: l'etichetta dell'app e, accanto, la sua inglese
  const A_CAPO = ['      “Per il computer dei bot serve Docker Desktop: installalo e aprilo,', '      poi Riprova” (“The bots\' computer needs Docker Desktop: install it and open', '      it, then Retry”) with the link; NO technical error.']

  it('una frase italiana normale è italiana', () => {
    expect(èItaliana(ITALIANA)).toBe(true)
    expect(righeItaliane(['# Titolo', '', ITALIANA].join('\n'))).toEqual([{ riga: 3, parole: ['la', 'viene', 'con', 'lo', 'quando', 'il', 'della'], testo: ITALIANA }])
  })

  it('una frase inglese con un\'etichetta italiana fra «» NON è italiana', () => {
    expect(èItaliana('The «Impostazioni» window opens from the «Generali» row of the settings.')).toBe(false)
    // l'etichetta da sola, fra virgolette, non fa italiana la riga: è così che si cita l'app
    expect(èItaliana(`The row shows «${ETICHETTA}» when the folder is missing.`)).toBe(false)
  })

  it('una frase inglese con codice in linea in italiano NON è italiana', () => {
    expect(èItaliana(`The row shows \`${ETICHETTA}\` when the folder is missing.`)).toBe(false)
    expect(èItaliana('Run ``mappa.mjs --scrivi`` to regenerate the page.')).toBe(false)
  })

  it('un blocco recintato in italiano è ignorato (e fuori dal blocco la stessa riga si trova)', () => {
    const doc = ['The page is generated.', '', '```text', ITALIANA, '```', '', 'Nothing else.'].join('\n')
    expect(righeItaliane(doc)).toEqual([])
    const senzaRecinto = doc.replace('```text\n', '').replace('```\n', '')
    expect(righeItaliane(senzaRecinto)).toEqual([{ riga: 3, parole: expect.any(Array), testo: ITALIANA }])
  })

  it('una frase inglese normale NON è italiana', () => {
    for (const inglese of [
      'The repository documents are written in English only; the application stays in Italian.',
      'The ceiling can only go down, per file and in total.',
      'A non-exclusive, no-charge license: the user does not come here to grant it.',
      'It is a layout class, and so is the other one.',
      'The ✕ makes it disappear forever (it does not come back at the next launch).',
      'It costs 2 €, déjà vu: the café is résumé-ready.'
    ]) {
      expect(èItaliana(inglese), inglese).toBe(false)
    }
  })

  it('le lettere accentate sono parole (è, più, già, perché, così): si scrivano com\'esse siano', () => {
    expect(paroleItaliane('è più già perché così può né')).toEqual(['è', 'più', 'già', 'perché', 'così', 'può', 'né'])
    // con l'apostrofo al posto dell'accento, e con la vocale maiuscola
    expect(paroleItaliane('perche piu gia cosi È Più')).toEqual(['perche', 'piu', 'gia', 'cosi', 'è', 'più'])
    // decomposte (e + accento separato): la stessa parola
    expect(paroleItaliane('piu\u0300 perche\u0301')).toEqual(['più', 'perché'])
    expect(èItaliana('La memoria è stata aggiornata da una versione più recente.')).toBe(true)
  })

  it('una citazione che va a capo resta una citazione, di ogni tipo; non passa il blocco in cui è scritta', () => {
    // la riga di PROVA-INSTALLAZIONE.md: l'etichetta italiana si apre su una riga e si chiude sulla successiva
    expect(righeItaliane(A_CAPO.join('\n'))).toEqual([])
    const guillemets = ['The memory is unavailable («Serve spazio sul disco', '  per aggiornare la memoria in sicurezza: liberane N GB» — “You need disk space', '  to update the memory safely: free N GB”) and the rest works.', '', 'La riga dopo il blocco non si nasconde: il file non è nella cartella.'].join('\n')
    expect(righeItaliane(guillemets).map((r) => r.riga)).toEqual([5])
    // una virgoletta mai chiusa nasconde fino alla fine del suo blocco: la riga vuota, oppure una voce di elenco che inizia subito
    const maiChiusa = ['The memory is unavailable («Serve spazio sul disco', '  Il testo qua dentro non si guarda: il file non è nella cartella.', '', 'Il paragrafo dopo una riga vuota nemmeno: il file non c\'è.'].join('\n')
    expect(righeItaliane(maiChiusa).map((r) => r.riga)).toEqual([4])
    expect(righeItaliane(['The memory is unavailable («Serve spazio sul disco', '- La voce di elenco subito dopo nemmeno: il file non c\'è.'].join('\n')).map((r) => r.riga)).toEqual([2])
    // le virgolette dritte si aprono e si chiudono col loro segno
    expect(testoFuoriVirgolette('The "il file non è nella libreria" row and "another one" stay.')).toEqual(['The  row and  stay.', null])
    expect(testoFuoriVirgolette('The "il file non è nella libreria row', null)).toEqual(['The ', '"'])
    expect(testoFuoriVirgolette('non è nella libreria" and the rest.', '"')).toEqual([' and the rest.', null])
    // l'apostrofo curvo è testo, non apre né chiude
    expect(testoFuoriVirgolette('Homun’s «Impostazioni» e l’etichetta ‘doppia’ restano.')).toEqual(['Homun’s  e l’etichetta  restano.', null])
  })

  it('un recinto si chiude solo con lo stesso segno, lungo almeno quanto l\'apertura e senza niente dopo', () => {
    const dentro = ['~~~~', ITALIANA, '```', ITALIANA, '~~~~~~', ITALIANA].join('\n')
    expect(righeItaliane(dentro)).toEqual([{ riga: 6, parole: expect.any(Array), testo: ITALIANA }])
    const lungo = ['````', '```', ITALIANA, '````', ITALIANA].join('\n')
    expect(righeItaliane(lungo)).toEqual([{ riga: 5, parole: expect.any(Array), testo: ITALIANA }])
    // un recinto mai chiuso: da lì in giù non si guarda niente
    expect(righeItaliane(['```', ITALIANA, ITALIANA].join('\n'))).toEqual([])
  })

  it('gli URL e le destinazioni dei link non sono prosa', () => {
    expect(èItaliana('See https://example.com/il-file-non-è-nella-libreria for the details.')).toBe(false)
    expect(èItaliana('See <https://example.com/>, then the [first release](#prima-release-della-fase) notes.')).toBe(false)
    expect(èItaliana('[riferimento]: https://example.com/il-file-non-è-nella-libreria')).toBe(false)
    expect(èItaliana('<!-- il file non è nella libreria quando manca --> The row stays.')).toBe(false)
    // fuori dalle virgolette le parole si contano: una frase italiana non si nasconde dietro un'etichetta
    expect(èItaliana(`La finestra «${ETICHETTA}» non si apre se il file non è nella cartella.`)).toBe(true)
  })

  it('si contano le parole DIVERSE: una sola parola, quante volte sia, non basta', () => {
    expect(SOGLIA).toBe(3)
    expect(paroleItaliane('che che che, che')).toEqual(['che'])
    expect(èItaliana('che che che, che')).toBe(false)
    expect(paroleItaliane('Il catalogo non viene letto: manca il file.')).toEqual(['il', 'non', 'viene'])
    expect(èItaliana('Il catalogo non viene letto: manca il file.')).toBe(true)
    expect(èItaliana('Il catalogo non è letto.')).toBe(true)
    expect(èItaliana('Il file `manca`.')).toBe(false)
  })

  it('le maiuscole non contano; le forme tronche si contano, la vocale da sola no', () => {
    expect(paroleItaliane('Il Catalogo Non Viene Letto')).toEqual(['il', 'non', 'viene'])
    expect(paroleItaliane("l'insieme dell'AST e nell'elenco")).toEqual(['dell', 'nell'])
    // i numeri e l'underscore non sono lettere: spezzano le parole, le lettere attorno restano parole
    expect(paroleItaliane('il2file non_valido')).toEqual(['il', 'non'])
  })

  it('una riga lunga si mostra troncata, col suo numero', () => {
    const lunga = `${ITALIANA} ${'parola '.repeat(60)}`
    const trovate = righeItaliane(['# Titolo', '', lunga].join('\n'))
    expect(trovate).toHaveLength(1)
    expect(trovate[0]!.riga).toBe(3)
    expect(trovate[0]!.testo).toHaveLength(161)
    expect(trovate[0]!.testo.endsWith('…')).toBe(true)
  })

  it('le righe di tabella si saltano solo quando lo dice l\'eccezione', () => {
    const doc = ['| Italian | English |', '|---|---|', `| ${ETICHETTA} | the file is not in the library |`, 'Il file non è nella libreria quando manca.'].join('\n')
    expect(righeItaliane(doc).map((r) => r.riga)).toEqual([3, 4])
    expect(righeItaliane(doc, { saltaTabelle: true }).map((r) => r.riga)).toEqual([4])
    expect(senzaCodiceEVirgolette('| a `b` | [c](d "e f") |')).toBe('| a   | [c] |')
  })

  it('CHANGELOG.md: solo la parte sopra il titolo della storia, coi numeri di riga del file; senza il titolo la guardia si ferma', () => {
    const changelog = ['## [0.3.1001-beta.27] — 2026-12-07', '', 'The file non è nella libreria quando manca.', '', STORICO_CHANGELOG, '', 'Il file non è nella libreria quando manca.', ''].join('\n')
    const parte = documentoDaControllare('CHANGELOG.md', changelog)!
    expect(parte).toEqual({ testo: changelog.slice(0, changelog.indexOf(STORICO_CHANGELOG)), saltaTabelle: false })
    expect(righeItaliane(parte.testo).map((r) => r.riga)).toEqual([3])
    expect(() => documentoDaControllare('CHANGELOG.md', '## [0.3.1001-beta.25]\n')).toThrow(STORICO_CHANGELOG)
  })

  it('le eccezioni: i due documenti italiani per scelta non si controllano, il glossario salta le tabelle, ogni altro file si controlla tutto', () => {
    expect(documentoDaControllare('REPORT.md', ETICHETTA)).toBeNull()
    expect(documentoDaControllare('README.it.md', ETICHETTA)).toBeNull()
    expect(documentoDaControllare(GLOSSARIO, 'x')).toEqual({ testo: 'x', saltaTabelle: true })
    expect(documentoDaControllare('docs/REGOLE.md', 'x')).toEqual({ testo: 'x', saltaTabelle: false })
    expect(ECCEZIONI.map((e) => e.file)).toEqual(['REPORT.md', 'README.it.md'])
    // ogni eccezione dice il perché
    for (const e of ECCEZIONI) expect(e.perché.length, e.file).toBeGreaterThan(30)
  })

  it('l\'elenco è chiuso: parole di sole lettere minuscole, quelle della spec ci sono, le parole inglesi no', () => {
    for (const p of PAROLE_ITALIANE) expect(p, p).toMatch(/^[a-zàèéìòù]+$/)
    for (const p of ['il', 'lo', 'la', 'le', 'gli', 'allo', 'alla', 'agli', 'alle', 'della', 'delle', 'dello', 'degli', 'dei', 'nella', 'nelle', 'nel', 'sono', 'perché', 'quando', 'questo', 'questa', 'anche', 'ogni', 'viene', 'deve', 'non', 'che', 'una', 'uno', 'per', 'con', 'più', 'già', 'dove', 'come', 'sempre', 'solo', 'prima', 'dopo']) {
      expect(PAROLE_ITALIANE.has(p), p).toBe(true)
    }
    // parole che in inglese esistono (o sono lettere sole): mai nell'elenco
    for (const p of ['a', 'e', 'i', 'o', 'in', 'di', 'da', 'su', 'ad', 'ed', 'li', 'al', 'ai', 'si', 'ci', 'vi', 'mi', 'ti', 'se', 'ha', 'ho', 'fine', 'fare', 'era', 'verso', 'circa', 'chi', 'all', 'serve']) {
      expect(PAROLE_ITALIANE.has(p), p).toBe(false)
    }
  })
})
