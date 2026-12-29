// P6 (fase uso-permessi): IL SEGNO DI STATO condiviso — la barra lo usa dal
// R2 della fase barra-sobria e ora anche gli stati in CHAT parlano come lei:
// card dell'aiutante, card dei task e righe di stato del turno rendono lo
// STESSO componente (lavora / aspetta te / finito / fermo), con gli stessi
// colori, le stesse animazioni («riduci movimento» compreso) e nessuna emoji.
import { useLingui } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import type { RowState } from '../sidebar-utils'

/** Il nome dello stato della riga, per i suggerimenti e gli aria-label (R2). */
export function rowStateName(state: RowState): MessageDescriptor {
  switch (state) {
    case 'lavora':
      return msg`lavora`
    case 'aspetta-te':
      return msg`aspetta te`
    case 'finito':
      return msg`finito`
    default:
      return msg`fermo`
  }
}

/** Il suggerimento di una riga della barra: il nome e, se succede qualcosa, che cosa. */
export function rowStateTip(name: string, state: RowState): MessageDescriptor {
  switch (state) {
    case 'lavora':
      return msg`${name}, al lavoro`
    case 'aspetta-te':
      return msg`${name}, aspetta te`
    case 'finito':
      return msg`${name}, ha finito`
    default:
      return msg`${name}`
  }
}

export type StateSignVariant = 'default' | 'slot'

/**
 * R2 (fase barra-sobria) + A2.3 (fase aspetto): IL SEGNO DI STATO.
 * - `default`: le card in chat e la pillola di attenzione (tre puntini blu,
 *   pallino arancio con onda, arco verde felice);
 * - `slot`: a destra del nome nelle righe della barra, fermo: `aspetta-te` =
 *   punto ambra 7 px; `lavora` = cerchietto grigio 9 px; `finito` = nessun
 *   segno a vista, perché lo dice il nome in evidenza (resta per chi ascolta);
 *   `fermo` = null. `aria-label` col nome dello stato.
 */
export function StateSign({ state, variant = 'default', className, testid }: { state: RowState; variant?: StateSignVariant; className?: string; testid?: string }) {
  const { i18n } = useLingui()
  if (state === 'fermo') return null
  if (variant === 'slot') {
    return (
      <span
        className={state === 'finito' ? 'sr-only' : `side-slot-sign ${className ?? ''}`.trim()}
        data-testid={testid}
        data-state={state}
        role="img"
        aria-label={i18n.t(rowStateName(state))}
      >
        {state === 'lavora' && <span className="state-slot-work" aria-hidden="true" />}
        {state === 'aspetta-te' && <span className="state-slot-dot state-slot-dot--waiting" aria-hidden="true" />}
      </span>
    )
  }
  return (
    <span
      className={`side-sign ${className ?? ''}`}
      data-testid={testid}
      data-state={state}
      role="img"
      aria-label={i18n.t(rowStateName(state))}
    >
      {state === 'lavora' && (
        <span className="side-dots" aria-hidden="true">
          <span className="side-dot" style={{ animationDelay: '0s' }} />
          <span className="side-dot" style={{ animationDelay: '.15s' }} />
          <span className="side-dot" style={{ animationDelay: '.3s' }} />
        </span>
      )}
      {state === 'aspetta-te' && (
        <span className="side-wait" aria-hidden="true">
          <span className="side-wait-wave" />
          <span className="side-wait-dot" />
        </span>
      )}
      {state === 'finito' && (
        <svg className="side-done" width="14" height="10" viewBox="0 0 14 10" aria-hidden="true">
          <path d="M2 2 Q7 8 12 2" stroke="var(--guide-good)" strokeWidth="2.4" strokeLinecap="round" fill="none" />
        </svg>
      )}
    </span>
  )
}
