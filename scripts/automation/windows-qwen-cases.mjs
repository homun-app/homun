// Italian chat cases for the local Qwen model (Electron, Windows runner).
//
// Three short deterministic tasks on synthetic data, no tools. `check(text)` accepts the
// correct answer while tolerating formatting (case, markdown, separators, date format) and
// rejects wrong, empty or copied answers: any run of COPY_RUN consecutive words taken
// verbatim from the prompt is removed before the answer is verified, so an echoed prompt
// or email cannot pass on its own.

// Consecutive words identical to the prompt that make a stretch a copy.
const COPY_RUN = 10

function normalize(text) {
  return text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/[*_`~]/g, '')
}

// Words of the normalized text, each followed by the separators that come after it.
function chunks(text) {
  return normalize(text).match(/[a-z0-9]+[^a-z0-9]*/g) ?? []
}

const word = chunk => chunk.replace(/[^a-z0-9]+$/, '')

function ngrams(words, n) {
  const out = new Set()
  for (let i = 0; i + n <= words.length; i++) out.add(words.slice(i, i + n).join(' '))
  return out
}

// The answer without the stretches copied from the prompt.
function uncopied(ref, text) {
  const parts = chunks(text)
  const copied = parts.map(() => false)
  for (let i = 0; i + COPY_RUN <= parts.length; i++) {
    if (ref.has(parts.slice(i, i + COPY_RUN).map(word).join(' '))) {
      for (let j = i; j < i + COPY_RUN; j++) copied[j] = true
    }
  }
  return parts.filter((_, i) => !copied[i]).join('')
}

function define(id, prompt, answerOk) {
  const ref = ngrams(chunks(prompt).map(word), COPY_RUN)
  return {
    id,
    prompt,
    check(text) {
      if (typeof text !== 'string' || text.trim() === '') return false
      return answerOk(uncopied(ref, text))
    },
  }
}

// 1. Code and date from an email: the customer code is a distractor.
const CODICE = /\bsb[- ]?4821k\b/
const DATA =
  /\b(?:2026[-/.]03[-/.]14|14[-/.]03[-/.](?:20)?26|14\s+mar(?:zo)?\.?\s+(?:20)?26)\b/

const mail = define(
  'mail-codice-data',
  `Estrai da questa email il codice dell'ordine e la data di consegna.

Da: vendite@esempio.it
Oggetto: Conferma ordine
Gentile cliente,
le confermiamo l'ordine SB-4821K. La consegna è prevista il 14 marzo 2026 presso il suo indirizzo.
Per il pagamento mediante bonifico, indicare come causale il codice cliente 88213.
Cordiali saluti,
Ufficio vendite

Rispondi in una sola riga nel formato CODICE | AAAA-MM-GG, senza altro testo.`,
  text => CODICE.test(text) && DATA.test(text),
)

// 2. Price comparison: the cheapest shop must be named, the other two must not.
// Shop names are split into parts so that "TecnoPoint" and "Tecno Point" both match.
const mentions = (text, ...parts) =>
  new RegExp(`(^|[^a-z0-9])${parts.join('\\s*')}([^a-z0-9]|$)`).test(text)

const ALTRI = [['mondo', 'computer'], ['elettro', 'gamma']]

const prezzo = define(
  'prezzo-piu-basso',
  `Devo comprare un robot da cucina e ho trovato lo stesso modello in tre negozi, prezzi con spedizione inclusa:
- Mondo Computer: 249,90 €
- TecnoPoint: 239,00 €
- ElettroGamma: 259,00 €
Quale negozio ha il prezzo più basso? Rispondi solo con il nome del negozio.`,
  text => mentions(text, 'tecno', 'point') && !ALTRI.some(parts => mentions(text, ...parts)),
)

// 3. Ticket priority: the IDs in the required order, most urgent first.
const ORDINE = ['38', '27', '41']
const ID_TICKET = /\bt[- ]?(\d+)\b/g

const ticket = define(
  'priorita-ticket',
  `Tre ticket aperti:
- T-41: cliente Standard, un utente non riesce a stampare.
- T-38: cliente Premium, il portale non si apre per nessun utente.
- T-27: cliente Premium, un utente non riceve le notifiche email.
Regole di priorità: prima i clienti Premium, poi i clienti Standard; a parità di contratto, prima il guasto che blocca più utenti.
In che ordine li gestisci, dal più urgente al meno urgente? Rispondi solo con gli ID separati da virgola.`,
  text => {
    const ids = []
    for (const m of text.matchAll(ID_TICKET)) if (!ids.includes(m[1])) ids.push(m[1])
    return ids.length === ORDINE.length && ids.every((id, i) => id === ORDINE[i])
  },
)

export const cases = [mail, prezzo, ticket]
