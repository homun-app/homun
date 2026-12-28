import { Trans } from '@lingui/react/macro'
import type { MemoryOverview } from '../../../shared/types'
import { Notice } from './ui/notice'

export type MemoryNoticeState = 'pending' | 'error' | { kind: 'text'; text: string } | null

export function MemoryNotice({ notice }: { notice: MemoryNoticeState }): React.ReactElement | null {
  if (notice === null) return null
  if (notice === 'pending') {
    return (
      <Notice className="mt-2" fill tone="warning" description={
        <Trans>Alcuni byte restano nel registro delle scritture fino alla prossima scrittura del motore.</Trans>
      }>
        <Trans>Quasi dimenticato.</Trans>
      </Notice>
    )
  }
  return (
    <Notice className="mt-2" fill tone="destructive">
      {notice === 'error' ? <Trans>Operazione non riuscita.</Trans> : notice.text}
    </Notice>
  )
}

// Round up so that freeing the indicated amount is enough.
const gbToFree = (missingBytes: number): number => Math.max(1, Math.ceil(missingBytes / 1_000_000_000))

export function MemoryEngineNotice({ engine }: { engine: MemoryOverview['engine'] }): React.ReactElement | null {
  if (engine.available) return null
  if (engine.reason === 'space') {
    const gb = gbToFree(engine.neededBytes ?? 0)
    return (
      <Notice className="mt-2" fill tone="warning" description={
        <Trans>La memoria resta invariata. Libera {gb} GB per aggiornarla in sicurezza.</Trans>
      }>
        <Trans>Spazio sul disco insufficiente.</Trans>
      </Notice>
    )
  }
  if (engine.reason === 'schema-too-new') {
    return (
      <Notice className="mt-2" fill tone="warning" description={<Trans>La memoria resta invariata. Aggiorna Homun per aprirla.</Trans>}>
        <Trans>Una versione più recente di Engramma ha aggiornato questa memoria.</Trans>
      </Notice>
    )
  }
  const suspended = engine.reason === 'migration-required'
  return (
    <Notice className="mt-2" fill tone="destructive" description={suspended
      ? <Trans>Chiudi Homun e aggiorna il registro dei permessi con Engramma prima di riaprire Homun.</Trans>
      : <Trans>Le memorie non si leggono né si scrivono finché non torna.</Trans>}
    >
      {suspended ? <Trans>La memoria è sospesa.</Trans> : <Trans>Motore della memoria non disponibile.</Trans>}
    </Notice>
  )
}
