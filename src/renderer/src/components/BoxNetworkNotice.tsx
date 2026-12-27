// The bots' network is down: why, what Homun is doing, and the button when the
// person has something to decide. Nothing at all when the network is fine.
import { Trans, useLingui } from '@lingui/react/macro'
import { TriangleAlert } from 'lucide-react'
import { api, useStore } from '../store'
import { UI } from '../../../shared/ui-messages'
import { Button } from './ui/button'
import { Notice } from './ui/notice'
import { PageColumn } from './ui/page-shell'

export function BoxNetworkNotice() {
  const { t, i18n } = useLingui()
  const network = useStore((s) => s.boxRuntime?.network)
  if (!network) return null
  const consent = network.kind === 'consent' ? network.others : undefined
  const names = consent?.join(', ')
  return (
    <div role="status">
      <PageColumn inset="panel">
        <Notice
          fill
          tone={network.kind === 'failed' ? 'destructive' : 'warning'}
          testId="box-network-notice"
          icon={<TriangleAlert className="size-4" aria-hidden="true" />}
          action={(network.kind === 'consent' || network.kind === 'failed') && (
            <Button size="sm" data-testid="box-network-repair" onClick={() => { void api.boxNetworkRepair(consent).catch(() => undefined) }}>
              {consent ? <Trans>Ferma e ripristina</Trans> : <Trans>Ripristina</Trans>}
            </Button>
          )}
        >
          {network.kind === 'waiting' ? i18n._(UI.boxNetworkWaiting)
            : network.kind === 'repairing' ? i18n._(UI.boxNetworkRepairing)
              : network.kind === 'failed' ? i18n._(UI.boxNetworkFailed)
                : t`La rete dei bot è caduta. Per ripristinarla devo fermare anche: ${names}.`}
        </Notice>
      </PageColumn>
    </div>
  )
}
