// Fixed synthetic inputs. Score the whole final reply to reject copied prompts and extra alternatives.
const answer = expected => text => typeof text === 'string' &&
  text.trim().replace(/[*_`]/g, '').replace(/[.!]$/, '').trim().toUpperCase() === expected

export const cases = [
  {
    id: 'mail',
    prompt: 'Email dal fornitore: «Per il vostro ordine AB-781, la consegna prevista per il 12/06 è rinviata al 15/06. La fattura FT-102 non cambia». Estrai codice ordine e nuova data. Rispondi solo nel formato CODICE GG/MM, senza spiegazioni.',
    check: answer('AB-781 15/06')
  },
  {
    id: 'prices',
    prompt: 'Valuta questi prezzi in euro, vecchio e nuovo: M7 da 100 a 105, B4 da 200 a 220, T9 da 50 a 49. Quale articolo è aumentato di oltre il 5%? Rispondi solo con il codice articolo.',
    check: answer('B4')
  },
  {
    id: 'tickets',
    prompt: 'Devi scegliere il prossimo ticket da gestire. Considera solo quelli aperti e scegli la priorità più alta. A13: chiuso, urgente. C08: aperto, bassa. R42: aperto, alta. Rispondi solo con il codice del ticket.',
    check: answer('R42')
  }
]
