// Four routines already written, for who has none (mockups approved on 29 December 2026). An idea opens
// the form with its words and its time: it starts only once you have read it and saved it.
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import type { PollDraft, ScheduleTrigger } from '../../../shared/types/routines'

type Every = Extract<ScheduleTrigger, { kind: 'every' }>
export interface RoutineIdea { title: string; prompt: string; trigger: Every }

/** What the page of the routines is asked to open. */
export type RoutineAsk = number | 'new' | 'suggest' | { draft: { agentId: string; value: PollDraft } } | { idea: RoutineIdea; agentId?: string }

export const ROUTINE_IDEAS: ReadonlyArray<{ id: string; title: MessageDescriptor; detail: MessageDescriptor; prompt: MessageDescriptor; trigger: Every }> = [
  { id: 'mail', title: msg`Riepilogo della posta`, detail: msg`Ogni mattina, quello che aspetta te`,
    prompt: msg`Leggi la posta arrivata da ieri e scrivimi un riepilogo breve: prima i messaggi che aspettano una mia risposta, poi gli altri, una riga ciascuno. Non rispondere a nessuno.`,
    trigger: { type: 'schedule', kind: 'every', mode: 'at', every: 'day', at: '08:30' } },
  { id: 'prices', title: msg`Prezzi dei fornitori`, detail: msg`Una volta la settimana, con le differenze`,
    prompt: msg`Controlla i prezzi dei miei fornitori e mettili in una tabella, con le differenze rispetto alla volta prima. Se non sai quali fornitori o prodotti guardare, chiedimelo. Non ordinare niente.`,
    trigger: { type: 'schedule', kind: 'every', mode: 'at', every: 'week', weekday: 1, at: '09:00' } },
  { id: 'invoices', title: msg`Fatture in scadenza`, detail: msg`Il lunedì, quelle da pagare`,
    prompt: msg`Cerca le fatture da pagare che scadono nei prossimi 14 giorni e scrivimi fornitore, importo e scadenza, dalla più vicina. Se non sai dove trovarle, chiedimelo. Non pagare niente.`,
    trigger: { type: 'schedule', kind: 'every', mode: 'at', every: 'week', weekday: 1, at: '08:30' } },
  { id: 'news', title: msg`Notizie del settore`, detail: msg`Il venerdì, in dieci righe`,
    prompt: msg`Cerca le notizie della settimana sul mio settore e riassumi le più utili in dieci righe, con il collegamento a ogni fonte. Se non sai qual è il mio settore, chiedimelo.`,
    trigger: { type: 'schedule', kind: 'every', mode: 'at', every: 'week', weekday: 5, at: '17:00' } }
]
