import { Trans } from '@lingui/react/macro'
import { api, useStore } from '../store'
import { Button } from './ui/button'
import { Notice } from './ui/notice'
import { PageColumn } from './ui/page-shell'

export function BoxNetworkNotice() {
  const network = useStore((s) => s.boxRuntime?.network)
  if (!network) return null
  const consent = network.kind === 'consent' ? network.others : undefined
  return (
    <PageColumn inset="panel">
      <Notice
        fill
        tone={network.kind === 'failed' ? 'destructive' : 'warning'}
        testId="box-network-notice"
        description={network.kind === 'waiting'
          ? <Trans>C’è un lavoro in corso sul loro computer. Ripristino la rete appena finisce.</Trans>
          : network.kind === 'repairing'
            ? <Trans>La sto ripristinando.</Trans>
            : network.kind === 'failed'
              ? <Trans>Ripristino non riuscito. Puoi riprovare o riavviare il Mac.</Trans>
              : <Trans>Per ripristinarla devo fermare anche {consent?.join(', ')}.</Trans>}
        action={(network.kind === 'consent' || network.kind === 'failed') && (
          <Button variant="secondary" data-testid="box-network-repair" onClick={() => { void api.boxNetworkRepair(consent).catch(() => undefined) }}>
            {consent ? <Trans>Ferma e ripristina</Trans> : <Trans>Ripristina</Trans>}
          </Button>
        )}
      >
        <Trans>La rete dei bot è caduta.</Trans>
      </Notice>
    </PageColumn>
  )
}
