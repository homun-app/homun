// The computer of the bots while it is being prepared after the guide: one line above the jobs, only
// while it goes on, waits for your password or did not work. When it is ready there is nothing to say,
// and a computer that is not in use never complains (boxInUse; until it is read, the line stays).
import { Trans, useLingui } from '@lingui/react/macro'
import { useStore } from '../store'
import { boxSetupActive } from '../lib/box-setup-rows'
import { PanelAlert, PanelButton } from './ui/side-panel'

type Setup = ReturnType<typeof useStore.getState>['boxSetup']

/** From the bytes that really came down, or nothing. */
export function prepPercent(setup: Setup): number | null {
  return setup?.phase === 'downloading' && setup.total != null && setup.total > 0 && setup.bytes != null
    ? Math.min(100, Math.round((setup.bytes / setup.total) * 100)) : null
}

export function ComputerPrepRow() {
  const { t } = useLingui()
  const setup = useStore((s) => s.boxSetup)
  const openInstaller = useStore((s) => s.boxSetupOpenInstaller)
  const retry = useStore((s) => s.boxSetupRetry)
  const boxInUse = useStore((s) => s.boxInUse)
  const phase = setup?.phase ?? 'idle'
  if (phase === 'awaiting-installer') return <PanelAlert testId="bot-prep-row" end={<PanelButton data-testid="bot-prep-open-installer" onClick={() => { void openInstaller() }}><Trans>Continua</Trans></PanelButton>}><Trans>Serve la tua password per finire</Trans></PanelAlert>
  if (phase === 'error') return boxInUse !== false && <PanelAlert tone="bad" testId="bot-prep-row" end={<PanelButton data-testid="bot-prep-retry" onClick={() => { void retry() }}><Trans>Riprova</Trans></PanelButton>}>{setup?.error?.message ?? t`Preparazione non riuscita`}</PanelAlert>
  if (!boxSetupActive(phase)) return null
  const pct = prepPercent(setup)
  return <PanelAlert sign="running" testId="bot-prep-row">{pct !== null ? <Trans>Preparo il computer {pct}%</Trans> : <Trans>Preparo il computer</Trans>}</PanelAlert>
}
