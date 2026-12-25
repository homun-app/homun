// Fixed answer keys for the local draft benchmark. No free-form judge or partial credit.
export const drafts = [
  {
    id: 'alfa',
    question: 'Per Alfa calcola il totale. [Brief A] 10 ore a 40 euro. [Accordo B] consegna entro venerdì. Rispondi con tre righe senza Markdown. Prima riga: Alfa | totale in cifre | EUR. Poi riporta ciascun estratto letterale senza il punto, tra «» e seguito da uno spazio e dalla sua etichetta originale tra parentesi quadre, in ordine A, B.',
    expected: 'Alfa | 400 | EUR\n«10 ore a 40 euro» [Brief A]\n«consegna entro venerdì» [Accordo B]'
  },
  {
    id: 'threshold',
    question: 'Prezzi prima e dopo in euro: P da 200 a 212, Q da 200 a 210. Scrivi solo due righe in ordine P, Q nel formato SKU | variazione percentuale intera senza segno | stato. Aggiungi % dopo il numero. Stato ALERT se il rincaro supera strettamente il 5%, altrimenti OK.',
    expected: 'P | 6% | ALERT\nQ | 5% | OK'
  },
  {
    id: 'zero',
    question: 'Il prezzo di U passa da 0 a 3 euro. Restituisci solo SKU | variazione percentuale intera senza segno e con % | stato. Se la percentuale non è definita scrivi ND al suo posto. Stato ALERT solo per un aumento percentuale calcolabile superiore al 5%, altrimenti OK.',
    expected: 'U | ND | OK'
  },
  {
    id: 'history',
    history: [
      { role: 'user', content: 'Per Alfa il brief prevede 10 ore a 40 euro, consegna venerdì.' },
      { role: 'assistant', content: 'Alfa: 400 euro, venerdì.' },
      { role: 'user', content: 'Rettifica per Alfa: consegna lunedì. Per Beta il totale è 700 euro.' },
      { role: 'assistant', content: 'Ricevuta la rettifica.' }
    ],
    question: 'Per Alfa, qual è il totale e qual è il giorno di consegna aggiornato? Scrivi solo la cifra in euro senza valuta, una barra verticale e il giorno in minuscolo.',
    expected: '400 | lunedì'
  }
] as const

export function matchesDraft(expected: string, text: string, finish: string, toolCount: number) {
  const clean = (s: string) => s.trim().replace(/\r\n/g, '\n').replace(/[ \t]*\|[ \t]*/g, '|')
  return finish === 'stop' && toolCount === 0 && !!text.trim() && clean(text) === clean(expected)
}
