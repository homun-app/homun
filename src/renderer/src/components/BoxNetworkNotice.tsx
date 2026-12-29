import { Trans } from '@lingui/react/macro'
import { api, useStore } from '../store'
import { PanelAlert, PanelButton } from './ui/side-panel'

/** The network of the bots went down: what is being done about it, in one line, and the yes when it takes one. */
export function BoxNetworkNotice() {
  const network = useStore((s) => s.boxRuntime?.network)
  if (!network) return null
  const others = network.kind === 'consent' ? network.others : undefined
  return (
    <PanelAlert tone={network.kind === 'failed' ? 'bad' : 'care'} testId="box-network-notice"
      end={(network.kind === 'consent' || network.kind === 'failed') && (
        <PanelButton data-testid="box-network-repair" onClick={() => { void api.boxNetworkRepair(others).catch(() => undefined) }}>
          {others ? <Trans>Ferma e ripara</Trans> : <Trans>Riprova</Trans>}
        </PanelButton>
      )}>
      <Trans>La rete dei bot è caduta.</Trans>{' '}
      {network.kind === 'waiting' ? <Trans>La ripristino appena finisce il lavoro in corso.</Trans>
        : network.kind === 'repairing' ? <Trans>La sto ripristinando.</Trans>
          : network.kind === 'failed' ? <Trans>Riprova, o riavvia il Mac.</Trans>
            : <Trans>Per ripararla devo fermare anche {others?.map((n) => `«${n}»`).join(', ')}.</Trans>}
    </PanelAlert>
  )
}
