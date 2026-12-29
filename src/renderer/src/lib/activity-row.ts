// Fase comandi leggibili (C3–C7): IL MODELLO DELLA RIGA di un'attività del
// computer. La scheda Comandi (ComputerActivity) e il gruppo Comandi del
// Riepilogo (RightPanel) leggono entrambe queste funzioni, così la riga dice
// le stesse cose nei due posti:
//   · TITOLO — quello che il bot ha fatto, a parole: la descrizione che il
//     modello ha scritto per il comando (C1), altrimenti l'etichetta di ripiego
//     del comando (C2: «curl · subito.it»), per i file «Ha scritto INDICE.md».
//     Mai il comando grezzo e mai in monospazio: quello sta nel dettaglio (C5).
//   · STATO — una parola sola, e NIENTE quando è riuscito (il successo è la
//     norma): «errore» in rosso, «ucciso · perso · scaduto» in grigio.
//   · CHI — il nome dell'aiutante o dell'altro bot, sulla seconda riga.
// Le funzioni sono pure: restituiscono stringhe o messaggi di Lingui (msg),
// che il chiamante traduce con i18n.t(…). Quello che il bot esegue non
// cambia: la descrizione è un'etichetta, non entra nei permessi.
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import { commandLabel } from '../../../shared/command-label'
import type { ActivityItem } from '../../../shared/types'
import { formatDate } from './i18n'

/** Lo stato della riga, lo stesso nei due posti. `ok` non si scrive. */
export type ActivityRowState = 'running' | 'ok' | 'error' | 'killed' | 'lost' | 'expired'

/** Il testo della riga: una stringa già pronta (descrizione, etichetta del comando) o un messaggio da tradurre (le azioni sui file). */
export type ActivityTitle = string | MessageDescriptor

export interface ActivityRowModel {
  title: ActivityTitle
  /** chi l'ha fatto, quando non è il bot del pannello: il nome dell'aiutante o dell'altro bot (seconda riga) */
  by: string | null
  state: ActivityRowState
}

/** Il giorno locale di un timestamp: la stessa chiave dei giorni della Libreria del pannello (RightPanel, dayKeyOf). */
export function dayKeyOf(at: number): number {
  const d = new Date(at)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** Le due etichette fisse dei gruppi per giorno (poi la data formattata): le stesse della Libreria. */
const DAY_TODAY = msg`Oggi`
const DAY_YESTERDAY = msg`Ieri`

export interface ActivityDayGroup<T> {
  key: string
  /** «Oggi», «Ieri», altrimenti la data nel formato della Libreria del pannello */
  label: MessageDescriptor | string
  items: T[]
}

/**
 * Le voci per giorno, dal più recente: «Oggi», «Ieri», poi la data — come i
 * gruppi della Libreria del pannello (stessa chiave, stesse etichette, stesso
 * formato della data). Dentro un giorno l'ordine resta dal più recente.
 */
export function activityDayGroups<T extends { startedAt: number }>(items: T[], now: number = Date.now()): Array<ActivityDayGroup<T>> {
  const byDay = new Map<number, T[]>()
  for (const i of items) {
    const k = dayKeyOf(i.startedAt)
    byDay.set(k, [...(byDay.get(k) ?? []), i])
  }
  const today = dayKeyOf(now)
  const yesterday = dayKeyOf(now - 86_400_000)
  return [...byDay.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([k, its]) => ({
      key: String(k),
      label: k === today ? DAY_TODAY : k === yesterday ? DAY_YESTERDAY : formatDate(k, { day: 'numeric', month: 'long', ...(new Date(k).getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }) }),
      items: its.sort((a, b) => b.startedAt - a.startedAt)
    }))
}

/** Il nome del file (l'ultimo tratto del percorso) per il titolo di un'azione sui file. */
export function fileNameOf(target: string): string {
  return target.split(/[\\/]/).filter(Boolean).at(-1) ?? ''
}

/**
 * Lo stato della riga. Un comando finito è riuscito solo con exit 0: un
 * codice mancante non è un successo («errore», come ha sempre fatto la scheda
 * Comandi); le azioni sui file hanno `error` quando qualcosa è andato storto.
 */
export function activityRowState(item: ActivityItem): ActivityRowState {
  if (item.status === 'running') return 'running'
  if (item.status === 'done') return item.exitCode === 0 ? 'ok' : 'error'
  if (item.status === 'killed' || item.status === 'lost' || item.status === 'expired') return item.status
  return item.status === 'error' ? 'error' : 'ok'
}

/** La voce è fallita (exit ≠ 0 o `error`): è quello che conta il filtro «Errori». */
export function isActivityError(item: ActivityItem): boolean {
  return activityRowState(item) === 'error'
}

/** Il titolo della riga: quello che il bot ha fatto, a parole — mai il comando grezzo. */
export function activityTitle(item: ActivityItem): ActivityTitle {
  if (item.source === 'shell') {
    // la descrizione (testo del modello, mostrato come testo semplice), altrimenti
    // l'etichetta di ripiego; se anche quella è vuota resta il comando così com'è
    return item.description || commandLabel(item.text) || item.text.trim() || msg`(comando)`
  }
  const name = fileNameOf(item.text)
  switch (item.kind) {
    case 'write_file':
      return name ? msg`Ha scritto ${name}` : msg`Ha scritto file`
    case 'copy_in':
      return name ? msg`Copiato dal Mac ${name}` : msg`Copiato dal Mac`
    case 'copy_out':
      return name ? msg`Copiato sul Mac ${name}` : msg`Copiato sul Mac`
    case 'upload':
      return name ? msg`Hai caricato ${name}` : msg`Hai caricato`
    case 'download':
      return name ? msg`Hai scaricato ${name}` : msg`Hai scaricato`
    default:
      return name
  }
}

/** Chi l'ha fatto: il nome dell'aiutante o dell'altro bot quando la voce non è del bot del pannello. */
export function activityBy(item: ActivityItem, agentId: string): string | null {
  return item.agentId !== agentId && item.agentName ? item.agentName : null
}

/** Il modello della riga, lo stesso per la scheda Comandi e per il Riepilogo. */
export function activityRowModel(item: ActivityItem, agentId: string): ActivityRowModel {
  return { title: activityTitle(item), by: activityBy(item, agentId), state: activityRowState(item) }
}

/** Il titolo pronto da scrivere: le stringhe restano, i messaggi si traducono. */
export function activityTitleText(title: ActivityTitle, translate: (m: MessageDescriptor) => string): string {
  return typeof title === 'string' ? title : translate(title)
}

/** La parola dello stato a destra: `error` dice «errore», gli altri finiti male la loro parola; in corso e riuscito niente. */
export function activityStateLabel(state: ActivityRowState): MessageDescriptor | null {
  switch (state) {
    case 'error':
      return msg`errore`
    case 'killed':
      return msg`ucciso`
    case 'lost':
      return msg`perso`
    case 'expired':
      return msg`scaduto`
    default:
      return null
  }
}

export interface ActivityStateWord {
  label: MessageDescriptor
  tone: 'destructive' | 'muted'
}

/**
 * La parola dello stato con il suo tono — lo STATO a destra della riga, uguale
 * nella scheda Comandi e nel Riepilogo. Null per in corso (lo spinner lo
 * disegna il chiamante) e per riuscito (non si scrive niente).
 */
export function activityStateWord(state: ActivityRowState): ActivityStateWord | null {
  const label = activityStateLabel(state)
  const tone = activityStateTone(state)
  return label && tone ? { label, tone } : null
}

/** Il tono della parola dello stato: rosso per «errore», grigio per gli altri. */
export function activityStateTone(state: ActivityRowState): 'destructive' | 'muted' | null {
  if (state === 'error') return 'destructive'
  return state === 'killed' || state === 'lost' || state === 'expired' ? 'muted' : null
}
