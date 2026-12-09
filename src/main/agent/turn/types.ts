// I tipi delle fasi del turno, ricavati da ciò che ogni fase restituisce:
// niente interfacce scritte a mano da tenere allineate al codice.
import type { openTurnContext } from './context'
import type { createTurnHelpers } from './helpers'
import type { prepareTurn } from './prepare'

type Open = Extract<ReturnType<typeof openTurnContext>, { kind: 'open' }>

/** Lo stato MUTABILE del turno (contatori, flag, serie): vive per tutto il turno. */
export type TurnState = Open['st']

/** Ciò che l'apertura del turno consegna alle fasi successive (mai riassegnato). */
export type TurnBase = Open['base']

/** Il contesto delle fasi: la base più le chiusure del turno. */
export type TurnCtx = TurnBase & ReturnType<typeof createTurnHelpers>

/** Ciò che la preparazione consegna ai passi e alla chiusura (lo stato mutabile
 *  del turno preparato più i suoi prodotti di sola lettura). */
export type Prepared = Exclude<Awaited<ReturnType<typeof prepareTurn>>, 'exit'>
