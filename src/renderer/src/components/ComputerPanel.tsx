// The computer of a bot in the right column: its screen, its files, its commands and its terminal, on
// the mockups approved on 29 December 2026. What is wrong with it is said once, the same on every page.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { api, useStore, type ComputerTab } from '../store'
import type { EngineStatusInfo } from '../../../shared/types'
import { boxSetupActive } from '../lib/box-setup-rows'
import { computerNotice } from '../lib/computer-notice'
import { engineStateKind } from '../lib/engine-status'
import { BotScreen } from './BotScreen'
import { ComputerTerminal } from './ComputerTerminal'
import { ComputerFiles } from './ComputerFiles'
import { ComputerActivity, type ActivityFilter } from './ComputerActivity'
import { prepPercent } from './ComputerPrepRow'
import { ScreenPlace } from './ui/screen'
import { PanelAlert, PanelBar, PanelBelow, PanelBody, PanelButton, PanelSegments } from './ui/side-panel'
import { Text } from './ui/text'

interface Place { screen: boolean; terminal: boolean }
/** What was read the last time: from the second opening on, the tabs are there at once. */
let lastPlace: Place | null = null

interface Trouble { title: string; description?: string; loading?: boolean; end?: ReactNode }

export function ComputerPanel({ agentId, job, initial }: { agentId: string; /** the job going on, or the last one, under the screen */ job?: ReactNode; initial?: Place }) {
  const { t, i18n } = useLingui()
  const name = useStore((s) => s.agents.find((a) => a.id === agentId)?.name) ?? t`Bot`
  const panel = useStore((s) => s.computerPanel)
  const setPanel = useStore((s) => s.setComputerPanel)
  // null until it is read: the tabs come all together, never one after the other
  const [place, setPlace] = useState(initial ?? lastPlace)
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('all')
  useEffect(() => {
    void api.settingsGet<string>('sandbox.mode', 'host')
      .then(async (mode) => {
        const box = mode === 'box' || mode === 'docker'
        const network = box ? await api.settingsGet<string>('sandbox.network', 'bridge') : null
        lastPlace = { screen: network === 'bridge', terminal: box }
        setPlace(lastPlace)
      })
      .catch(() => setPlace({ screen: false, terminal: false }))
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
  // a download of 1 GB never starts from one click
  const [sure, setSure] = useState(false)
  const runEngine = (what: 'start' | 'kernel'): void => {
    setBusy(true)
    setActionError(null)
    setSure(false)
    void (what === 'start' ? api.boxEngineStart() : api.boxEngineKernelInstall())
      .then((r) => { if (!r.ok) setActionError(r.error ?? t`Operazione non riuscita.`) })
      .catch(() => setActionError(t`Operazione non riuscita.`))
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
  const phase = boxSetup?.phase ?? null
  const preparing = phase !== null && boxSetupActive(phase)
  useEffect(() => { if (phase === 'ready') readEngineStatus() }, [phase])
  // the engine is read when the column opens; a computer that has started since then is on, whatever was read
  const running = useStore((s) => s.boxRuntime?.state === 'running' || s.screenStatus[agentId]?.browser === 'running')
  const wasRunning = useRef(running)
  useEffect(() => {
    if (wasRunning.current && !running && boxMode) readEngineStatus()
    wasRunning.current = running
  }, [running, boxMode])
  const notice = boxMode ? computerNotice(engine, boxSetup?.phase ?? null, running) : null
  const trouble = ((): Trouble | null => {
    if (preparing) {
      if (phase === 'awaiting-installer') return { title: t`Serve la tua password per finire`, end: <PanelButton primary onClick={() => void useStore.getState().boxSetupOpenInstaller()}><Trans>Continua</Trans></PanelButton> }
      const pct = prepPercent(boxSetup)
      return { title: t`Preparo il computer`, description: t`Puoi già scrivere a ${name}.`, loading: true, end: pct !== null && <Text as="span" size="small" tone="muted">{pct}%</Text> }
    }
    if (!notice || notice.kind === 'none' || !engine) return null
    const retry = <PanelButton disabled={busy || reading} data-testid="computer-engine-retry" onClick={() => { setActionError(null); readEngineStatus() }}><Trans>Riprova</Trans></PanelButton>
    if (notice.kind === 'docker') return { title: t`Docker non risponde`, description: t`Aprilo, poi riprova.`, end: <><PanelButton asChild><a href={notice.url} target="_blank" rel="noreferrer">{i18n._(notice.linkLabel)}</a></PanelButton>{retry}</> }
    if (busy) return { title: t`Preparo il computer`, loading: true }
    if (actionError) return { title: t`Il computer non si è acceso`, description: actionError.slice(0, 320), end: <PanelButton data-testid="computer-engine-retry" onClick={() => notice.action === 'start' ? runEngine('start') : (setActionError(null), readEngineStatus())}><Trans>Riprova</Trans></PanelButton> }
    if (notice.action === 'start') return { title: t`Il computer è spento`, end: <PanelButton primary data-testid="computer-engine-start" onClick={() => runEngine('start')}><Trans>Accendi</Trans></PanelButton> }
    if (notice.action === 'kernel') return sure
      ? { title: t`Scarico circa 1 GB?`, description: t`È il sistema Linux consigliato da Apple.`, end: <><PanelButton onClick={() => setSure(false)}><Trans>Annulla</Trans></PanelButton><PanelButton primary data-testid="computer-engine-kernel-yes" onClick={() => runEngine('kernel')}><Trans>Scarica e installa</Trans></PanelButton></> }
      : { title: t`Manca il sistema del computer`, description: t`Circa 1 GB da scaricare.`, end: <PanelButton primary data-testid="computer-engine-kernel" onClick={() => setSure(true)}><Trans>Installa</Trans></PanelButton> }
    if (notice.action === 'install') return { title: t`Il computer è da installare`, description: i18n._(notice.text), end: <PanelButton primary data-testid="computer-engine-install" onClick={install}><Trans>Installa</Trans></PanelButton> }
    return { title: engineStateKind(engine) === 'unsupported' ? t`Qui il computer non può partire` : t`Il computer non è pronto`, description: i18n._(notice.text), end: retry }
  })()

  const available = (tab: ComputerTab): boolean =>
    tab === 'files' || tab === 'activity' || !!(tab === 'screen' ? place?.screen : place?.terminal)
  const tab: ComputerTab = available(panel.tab) ? panel.tab : 'activity'
  const [visited, setVisited] = useState<Set<ComputerTab>>(() => new Set(place ? [tab] : []))
  useEffect(() => {
    if (place) setVisited((v) => (v.has(tab) ? v : new Set(v).add(tab)))
  }, [tab, place])

  const tabs: Array<{ value: ComputerTab; label: string }> = [
    ...(place?.screen ? [{ value: 'screen' as const, label: t`Schermo` }] : []),
    { value: 'files', label: t`File` },
    { value: 'activity', label: t`Comandi` },
    ...(place?.terminal ? [{ value: 'terminal' as const, label: t`Terminale` }] : [])
  ]

  const invalid = boxMode && prefixInvalid && <PanelAlert tone="bad"><Trans>Prefisso di prova non valido: correggi SANDBOT_TEST_BOX_PREFIX (deve partire per «sbtest») o toglierla, poi riavvia.</Trans></PanelAlert>
  const alert = trouble && <PanelAlert testId="computer-engine-notice" sign={trouble.loading ? 'running' : undefined} end={trouble.end}>{trouble.title}</PanelAlert>
  const page = (id: ComputerTab, children: ReactNode): ReactNode => (
    <div className={tab === id ? 'flex h-full flex-col' : 'hidden'} role="tabpanel" hidden={tab !== id}>{visited.has(id) && children}</div>
  )
  return (
    <section data-testid="computer-panel" className="flex min-h-0 flex-1 flex-col">
      <header>
        <PanelBar>{place && <PanelSegments label={t`Computer`} options={tabs} value={tab} onChange={(next) => setPanel(true, next)} />}</PanelBar>
      </header>
      {/* Keep visited sessions mounted across tab changes, never across bots. */}
      <div key={agentId} className="relative min-h-0 flex-1 overflow-hidden">
        {page('screen', <PanelBody reading testId="computer-screen">
          {invalid}
          {trouble ? <ScreenPlace testId="computer-engine-notice" title={trouble.title} description={trouble.description} loading={trouble.loading}>{trouble.end && <span className="flex flex-wrap justify-center gap-2">{trouble.end}</span>}</ScreenPlace>
            : <BotScreen agentId={agentId} active={tab === 'screen'} />}
          {job && <PanelBelow>{job}</PanelBelow>}
        </PanelBody>)}
        {page('files', trouble ? <PanelBody>{alert}</PanelBody> : <ComputerFiles agentId={agentId} active={tab === 'files'} />)}
        {page('activity', <ComputerActivity agentId={agentId} active={tab === 'activity'} notice={alert} filter={activityFilter} onFilter={setActivityFilter} />)}
        {page('terminal', trouble ? <PanelBody>{alert}</PanelBody> : <ComputerTerminal agentId={agentId} />)}
      </div>
    </section>
  )
}
