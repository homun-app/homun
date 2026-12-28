import { useEffect, useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import { ChevronLeft, TriangleAlert, X } from 'lucide-react'
import { api, useStore, type ComputerTab } from '../store'
import type { EngineStatusInfo } from '../../../shared/types'
import { computerNotice } from '../lib/computer-notice'
import { BotScreen } from './BotScreen'
import { ComputerTerminal } from './ComputerTerminal'
import { ComputerFiles } from './ComputerFiles'
import { ComputerActivity, type ActivityFilter } from './ComputerActivity'
import { Button } from './ui/button'
import { FilterChipsInterruttore } from './ui/filter-chips'
import { Row } from './ui/row'
import { Segmented } from './ui/segmented'
import { Notice } from './ui/notice'
import { PageColumn } from './ui/page-shell'
import { cn } from '../lib/utils'
import { Text } from './ui/text'

export function ComputerPanel({ agentId, onClose, embedded = false }: { agentId: string; onClose: () => void; embedded?: boolean }) {
  const { t, i18n } = useLingui()
  const name = useStore((s) => s.agents.find((a) => a.id === agentId)?.name)
  const shared = name && (
    <Text size="small" tone="muted">
      <Trans>Il computer di {name} è uno solo: qui vedi anche file e comandi delle altre sue chat.</Trans>
    </Text>
  )
  const panel = useStore((s) => s.computerPanel)
  const setPanel = useStore((s) => s.setComputerPanel)
  const [hasScreen, setHasScreen] = useState(false)
  const [hasTerminal, setHasTerminal] = useState(false)
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('all')
  const [activityErrors, setActivityErrors] = useState(0)
  useEffect(() => {
    void api.settingsGet<string>('sandbox.mode', 'host')
      .then(async (mode) => {
        const box = mode === 'box' || mode === 'docker'
        setHasTerminal(box)
        if (!box) {
          setHasScreen(false)
          return
        }
        const network = await api.settingsGet<string>('sandbox.network', 'bridge')
        setHasScreen(network === 'bridge')
      })
      .catch(() => {
        setHasScreen(false)
        setHasTerminal(false)
      })
  }, [])

  const [boxMode, setBoxMode] = useState(false)
  const [engine, setEngine] = useState<EngineStatusInfo | null>(null)
  const [reading, setReading] = useState(false)
  const [prefixInvalid, setPrefixInvalid] = useState(false)
  const readEngineStatus = (): void => {
    setReading(true)
    void api.boxEngineStatus()
      .then((st) => {
        setEngine(st)
        setPrefixInvalid(st.testPrefixInvalid)
      })
      .catch(() => undefined)
      .finally(() => setReading(false))
  }
  useEffect(() => {
    void api.settingsGet<string>('sandbox.mode', 'host').then((mode) => {
      if (mode !== 'box' && mode !== 'docker') {
        setBoxMode(false)
        return
      }
      setBoxMode(true)
      readEngineStatus()
    }).catch(() => setBoxMode(false))
  }, [])

  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const boxSetup = useStore((s) => s.boxSetup)
  const boxSetupStart = useStore((s) => s.boxSetupStart)
  const runEngine = (what: 'start' | 'kernel'): void => {
    setBusy(true)
    setActionError(null)
    if (what === 'kernel' && !window.confirm(i18n._(msg`Installare il sistema Linux consigliato da Apple? Verrà scaricato (circa 1 GB).`))) {
      setBusy(false)
      return
    }
    void (what === 'start' ? api.boxEngineStart() : api.boxEngineKernelInstall())
      .then((r) => { if (!r.ok) setActionError(r.error ?? t`Operazione non riuscita.`) })
      .catch(() => undefined)
      .finally(() => {
        setBusy(false)
        readEngineStatus()
      })
  }
  const install = (): void => {
    setBusy(true)
    setActionError(null)
    void boxSetupStart()
      .catch(() => undefined)
      .finally(() => {
        setBusy(false)
        readEngineStatus()
      })
  }
  const notice = boxMode ? computerNotice(engine, boxSetup?.phase ?? null) : null

  const available = (tab: ComputerTab): boolean =>
    tab === 'files' || tab === 'activity' || (tab === 'screen' ? hasScreen : hasTerminal)
  const tab: ComputerTab = available(panel.tab) ? panel.tab : 'activity'
  const [visited, setVisited] = useState<Set<ComputerTab>>(new Set([tab]))
  useEffect(() => {
    setVisited((v) => (v.has(tab) ? v : new Set(v).add(tab)))
  }, [tab])

  const tabs: Array<{ value: ComputerTab; label: string }> = [
    ...(hasScreen ? [{ value: 'screen' as const, label: t`Schermo` }] : []),
    { value: 'files', label: t`File` },
    { value: 'activity', label: t`Comandi` },
    ...(hasTerminal ? [{ value: 'terminal' as const, label: t`Terminale` }] : [])
  ]

  return (
    <section data-testid="computer-panel" className={cn('flex min-h-0 flex-1 flex-col',
      !embedded && 'mx-5 mt-3 max-h-7/10 min-h-105 overflow-hidden rounded-surface border bg-card shadow-soft')}>
      {embedded && (
        <Row gap="tight" className="h-10.5 shrink-0 border-b px-2">
          <Button variant="ghost" icon aria-label={t`Torna indietro`} title={t`Torna indietro`} onClick={onClose}>
            <ChevronLeft className="size-4" aria-hidden="true" />
          </Button>
          <Text size="chat" weight="medium" truncate>{name ? t`Computer di ${name}` : t`Computer del bot`}</Text>
        </Row>
      )}
      <header className="panel-edge flex shrink-0 items-center gap-2 py-3">
        {!embedded && <Text weight="medium"><Trans>Computer del bot</Trans></Text>}
        <div className="flex min-w-0 overflow-x-auto scroll-thin">
          <div className="flex shrink-0">
            <Segmented label={t`Computer`} options={tabs} value={tab} onChange={(next) => setPanel(true, next)} />
          </div>
        </div>
        {tab === 'activity' && activityErrors > 0 && (
          <FilterChipsInterruttore
            variant="quiet"
            className="ml-auto h-row-side"
            active={activityFilter === 'errors'}
            count={activityErrors}
            onToggle={() => setActivityFilter((f) => (f === 'errors' ? 'all' : 'errors'))}
            testId="computer-activity-errors"
          >
            <Trans>Errori</Trans>
          </FilterChipsInterruttore>
        )}
        {!embedded && (
          <Button variant="ghost" size="sm" icon className="-mr-row-inset" aria-label={t`Chiudi`} title={t`Chiudi`} onClick={onClose}>
            <X className="size-4" />
          </Button>
        )}
      </header>

      {notice && notice.kind !== 'none' && (
        <div className="shrink-0 border-b" data-testid="computer-engine-notice">
          <PageColumn inset="panel">
            <Notice
              icon={<TriangleAlert className="size-4" aria-hidden="true" />}
              action={(
                <span className="flex items-center gap-1">
                  {notice.kind === 'engine' && notice.action === 'start' && (
                    <Button size="sm" disabled={busy} data-testid="computer-engine-start" onClick={() => runEngine('start')}>
                      <Trans>Accendi</Trans>
                    </Button>
                  )}
                  {notice.kind === 'engine' && notice.action === 'kernel' && (
                    <Button size="sm" disabled={busy} data-testid="computer-engine-kernel" onClick={() => runEngine('kernel')}>
                      <Trans>Installa il sistema</Trans>
                    </Button>
                  )}
                  {notice.kind === 'engine' && notice.action === 'install' && (
                    <Button size="sm" disabled={busy} data-testid="computer-engine-install" onClick={install}>
                      <Trans>Installa</Trans>
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant={notice.kind === 'engine' && notice.action !== null ? 'secondary' : 'primary'}
                    disabled={busy || reading}
                    data-testid="computer-engine-retry"
                    onClick={readEngineStatus}
                  >
                    <Trans>Riprova</Trans>
                  </Button>
                </span>
              )}
            >
              {notice.kind === 'docker'
                ? (
                  <>
                    {i18n._(notice.text)}{' '}
                    <Button variant="link" asChild><a href={notice.url} target="_blank" rel="noreferrer">{i18n._(notice.linkLabel)}</a></Button>
                  </>
                )
                : i18n._(notice.text)}
            </Notice>
            {actionError && (
              <Notice tone="destructive" testId="computer-engine-error" icon={<TriangleAlert className="size-4" aria-hidden="true" />}>
                {actionError.slice(0, 320)}
              </Notice>
            )}
          </PageColumn>
        </div>
      )}

      {boxMode && prefixInvalid && (
        <div className="shrink-0 border-b">
          <PageColumn inset="panel">
            <Notice tone="destructive" icon={<TriangleAlert className="size-4" aria-hidden="true" />}>
              <Trans>Prefisso di prova non valido: correggi SANDBOT_TEST_BOX_PREFIX (deve partire per «sbtest») o toglierla, poi riavvia.</Trans>
            </Notice>
          </PageColumn>
        </div>
      )}

      {/* Keep visited sessions mounted across tab changes, never across bots. */}
      <div key={agentId} className="relative min-h-0 flex-1 overflow-hidden">
        <div className={`h-full overflow-y-auto scroll-thin ${tab === 'screen' ? '' : 'hidden'}`} role="tabpanel" hidden={tab !== 'screen'}>
          {visited.has('screen') && <BotScreen agentId={agentId} inPanel active={tab === 'screen'} />}
        </div>
        <div className={`h-full overflow-y-auto scroll-thin ${tab === 'terminal' ? '' : 'hidden'}`} role="tabpanel" hidden={tab !== 'terminal'}>
          {visited.has('terminal') && <ComputerTerminal agentId={agentId} footer={shared} />}
        </div>
        <div className={`h-full overflow-y-auto scroll-thin ${tab === 'files' ? '' : 'hidden'}`} role="tabpanel" hidden={tab !== 'files'}>
          {visited.has('files') && <ComputerFiles agentId={agentId} footer={shared} active={tab === 'files'} />}
        </div>
        <div className={`h-full overflow-y-auto scroll-thin ${tab === 'activity' ? '' : 'hidden'}`} role="tabpanel" hidden={tab !== 'activity'}>
          {visited.has('activity') && (
            <ComputerActivity
              agentId={agentId}
              active={tab === 'activity'}
              footer={shared}
              filter={activityFilter}
              onErrorCountChange={setActivityErrors}
            />
          )}
        </div>
      </div>
    </section>
  )
}
