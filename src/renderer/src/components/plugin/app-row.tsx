// A catalog app in the lists of the Plugins page (approved mockups of 27
// December 2026): the mark, the name, the tagline and, on the right,
// «Connetti» — or, while a connection runs, what to do in the browser with
// «Annulla» (B3); when it fails, the reason under the row with «Riprova», or
// «Come si risolve» when the cause is permanent. The click on the row opens
// the app in the column on the right; the click on the button connects. The
// container carries `data-flow` (the state) for the probes.
import { useLingui, Trans } from '@lingui/react/macro'
import type { ReactNode } from 'react'
import type { CatalogRowView } from '../../lib/apps-view'
import type { AppFlowFailure, AppFlowKind, useConnectFlows } from './connect-flows'
import { AppLogo } from '../ui/app-logo'
import { Button } from '../ui/button'
import { ListRow } from '../ui/list-row'
import { Stack } from '../ui/stack'
import { Text } from '../ui/text'

export function AppRow({ row, flow, failure, onConnect, onCancel, onConflictResolve, onOpen }: {
  row: CatalogRowView
  flow: AppFlowKind | null
  /** B3: the reason when `flow` is 'failed' (the other states do not read it) */
  failure?: AppFlowFailure | null
  onConnect(row: CatalogRowView): void
  onCancel(row: CatalogRowView): void
  onConflictResolve(row: CatalogRowView): void
  onOpen(row: CatalogRowView): void
}): ReactNode {
  const { t } = useLingui()
  const stop = (e: { stopPropagation(): void }): void => e.stopPropagation()
  const statusLine =
    flow === 'login' ? t`Accedi a Composio nel browser…`
    : flow === 'app' ? t`Completa il login di ${row.app.name} nel browser…`
    : row.tagline
  const failed = flow === 'failed' ? failure ?? null : null
  return (
    <div data-testid={`app-state-${row.app.id}`} data-flow={flow ?? 'idle'} {...(failed ? { 'data-flow-reason': failed.reason } : {})}>
      <ListRow
        segno={<AppLogo logo={row.app.logo} name={row.app.name} className="size-8 text-body" />}
        titolo={row.app.name}
        sottotitolo={statusLine ?? undefined}
        onClick={() => onOpen(row)}
        testId={`app-row-${row.app.id}`}
        azione={(
          <>
            {flow === null && row.connected === 'reconnect' && (
              <Button variant="secondary" size="sm" data-testid={`app-connect-${row.app.id}`} aria-label={t`Ricollega ${row.app.name}`} onClick={(e) => { stop(e); onConnect(row) }}>
                <Trans>Ricollega</Trans>
              </Button>
            )}
            {flow === null && row.connected === null && (
              <Button variant="secondary" size="sm" data-testid={`app-connect-${row.app.id}`} aria-label={t`Connetti ${row.app.name}`} onClick={(e) => { stop(e); onConnect(row) }}>
                <Trans>Connetti</Trans>
              </Button>
            )}
            {flow === 'starting' && (
              <Text as="span" size="small" tone="muted" shrink={false} data-testid={`app-status-${row.app.id}`}>
                {t`Avvio del collegamento…`}
              </Text>
            )}
            {flow === 'direct' && <Text as="span" size="small" tone="muted" shrink={false}>{t`autorizza nel browser…`}</Text>}
            {(flow === 'login' || flow === 'app') && (
              <Button variant="ghost" size="sm" data-testid={`app-cancel-${row.app.id}`} onClick={(e) => { stop(e); onCancel(row) }}>
                <Trans>Annulla</Trans>
              </Button>
            )}
            {flow === 'failed' && (
              <>
                <Text as="span" size="small" tone="destructive" shrink={false} data-testid={`app-status-${row.app.id}`}>
                  {failed?.reason === 'not-connectable'
                    ? <Trans>Non si può collegare</Trans>
                    : failed?.reason === 'timeout'
                      ? <Trans>Nessuna risposta</Trans>
                      : <Trans>Non riuscito</Trans>}
                </Text>
                {failed?.reason === 'not-connectable' ? (
                  // R6: the cause is PERMANENT (no access configuration on the Composio account) — «Riprova» would change nothing. «Come si risolve» opens the app's column
                  <Button variant="secondary" size="sm" data-testid={`app-howto-${row.app.id}`} onClick={(e) => { stop(e); onOpen(row) }}>
                    <Trans>Come si risolve</Trans>
                  </Button>
                ) : (
                  // the TEMPORARY errors (network, time out) are retried
                  <Button variant="secondary" size="sm" data-testid={`app-retry-${row.app.id}`} aria-label={t`Riprova ${row.app.name}`} onClick={(e) => { stop(e); onConnect(row) }}>
                    <Trans>Riprova</Trans>
                  </Button>
                )}
              </>
            )}
          </>
        )}
        below={failed ? (
          // B3: the reason in full, under the row (the half line truncates: a reason is never cut)
          <Stack gap="none" onClick={stop} testId={`app-error-${row.app.id}`} className="flex-wrap items-baseline gap-y-1">
            <Text size="small" className="min-w-0 flex-1 basis-64">{failed.text}</Text>
            {failed.detail && (
              <Text size="caption" tone="muted" truncate className="flex-1 basis-64" title={failed.detail} data-testid={`app-error-detail-${row.app.id}`}>
                {failed.detail}
              </Text>
            )}
          </Stack>
        ) : flow === 'conflict' ? (
          <Stack gap="tight" onClick={stop} testId={`app-conflict-${row.app.id}`} className="flex-wrap items-center">
            <Text size="small" className="flex-1">
              <Trans>Composio è già attivo con la chiave di progetto (sviluppatori). Le due strade non possono stare insieme: disattivo la chiave e collego con il login?</Trans>
            </Text>
            <Button variant="secondary" size="sm" onClick={() => onConflictResolve(row)}>
              <Trans>Disattiva la chiave e collega</Trans>
            </Button>
            <Button variant="ghost" size="sm" onClick={() => onCancel(row)}>
              <Trans>Annulla</Trans>
            </Button>
          </Stack>
        ) : undefined}
      />
    </div>
  )
}

/** The same row with the flows of the page already wired: what the two lists of the page draw. */
export function CatalogAppRow({ row, flows, onOpen }: {
  row: CatalogRowView
  flows: ReturnType<typeof useConnectFlows>
  onOpen(row: CatalogRowView): void
}): ReactNode {
  return (
    <AppRow
      row={row}
      flow={flows.flowOf(row)}
      failure={flows.failureOf(row)}
      onConnect={(x) => void flows.connect(x)}
      onCancel={(x) => void flows.cancel(x)}
      onConflictResolve={(x) => void flows.onConflictResolve(x)}
      onOpen={onOpen}
    />
  )
}
