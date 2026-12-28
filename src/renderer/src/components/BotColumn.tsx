// The right column of a bot on its own, on the mockups approved on 27 December 2026: the same as the
// column of a team, with its jobs in place of the bots. What it made on top, then what waits for you,
// what is going on and what is done. A click enters one of them, here. Its page is in Settings.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { modelEnvelopeDisplay, parseSubagentBrief } from '../../../shared/agent-message'
import { describeTrigger } from '../../../shared/cron-human'
import { markHiddenCharacters } from '../../../shared/hidden-characters'
import type { GlobalActivityData, LibraryItemInfo, RoutineInfo, ScreenStatus, TranscriptEntry } from '../../../shared/types'
import type { LayoutResult } from '../layout'
import { activityPhrase } from '../lib/activity'
import { activityOutcome } from '../lib/activity-rows'
import { botJobs, jobTalk, jobWork, pageBefore, type BotJob, type JobGroup } from '../lib/bot-jobs'
import { computerCardState } from '../lib/computer-card'
import { previewLines } from '../lib/page-view'
import { requestText } from '../lib/ui-text'
import { api, useStore } from '../store'
import { AgentSteps, useElapsed } from './AgentSteps'
import { Portrait } from './BotControls'
import { BotScreen } from './BotScreen'
import { SuggestionsBlock } from './BotSuggestions'
import { ComputerPanel } from './ComputerPanel'
import { ComputerPrepRow } from './ComputerPrepRow'
import { BotMarkdown } from './DocumentMarkdown'
import { LibraryPreview } from './LibraryPanel'
import { capital, LiveScreen, useBrowser, useWhen } from './TeamColumn'
import { Button } from './ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './ui/dropdown-menu'
import { Ellipsis, File, Maximize2, Monitor, PanelRight, Plus, RefreshCw } from './ui/glyphs'
import { Icon } from './ui/icon'
import { PanelAsk, PanelBack, PanelBleed, PanelBody, PanelColumn, PanelDot, PanelEnd, PanelGroup, PanelLink, PanelList, PanelNote, PanelNow, PanelRow, PanelSheet, PanelStrip, PanelThumb } from './ui/side-panel'
import { Text } from './ui/text'
import { UnderlineTabs } from './ui/underline-tabs'

/** What the column reads by itself, for scenes and tests. */
export interface BotColumnInitial {
  items?: LibraryItemInfo[]
  data?: GlobalActivityData
  routines?: RoutineInfo[]
  /** the transcript of the helper that is open */
  entries?: TranscriptEntry[]
}

const BUSY = new Set(['thinking', 'running'])

export function BotColumn({ layout, onClose, initial = {} }: { layout: LayoutResult; onClose(): void; initial?: BotColumnInitial }): ReactNode {
  const { t } = useLingui()
  const agent = useStore((s) => s.agents.find((a) => a.id === s.activeId))
  const tab = useStore((s) => s.panelTab)
  const tabs = useStore((s) => s.panelTabs)
  const wide = useStore((s) => s.panelWide)
  const first = useRef<HTMLElement>(null)
  useEffect(() => { first.current?.querySelector<HTMLElement>('button')?.focus() }, [])
  if (!agent) return null
  const show = (panelTab: typeof tab, more: object = {}): void => {
    if (panelTab !== 'computer' && useStore.getState().computerPanel.open) useStore.getState().setComputerPanel(false)
    useStore.setState({ panelTab, ...more })
  }
  const label = { activity: t`Lavori`, library: t`Artefatti`, computer: t`Computer`, routines: t`Routine` }
  const icon = { library: File, computer: Monitor, routines: RefreshCw }
  const more = (['library', 'computer', 'routines'] as const).filter((id) => !tabs.includes(id))
  const resize = wide ? t`Riduci il pannello` : t`Ingrandisci il pannello`
  const home = (): void => show('activity')
  return (
    <PanelColumn ref={first} label={agent.name} overlay={layout.panel === 'overlay'} width={layout.panelWidth} testId="bot-panel" head={<>
      <UnderlineTabs variant="quiet" label={t`Schede`} value={tabs.includes(tab) ? tab : 'activity'} onChange={(id) => show(id, { panelJob: null })}
        onClose={(id) => {
          const panelTabs = tabs.filter((x) => x !== id)
          if (id === tab) show('activity', { panelTabs, panelJob: null })
          else useStore.setState({ panelTabs })
        }}
        tabs={(['activity', ...tabs] as const).map((id) => ({ id, label: <span data-testid={`bot-tab-${id}`}>{label[id]}</span>, close: id === 'activity' ? undefined : t`Chiudi la scheda ${label[id]}` }))} />
      {more.length > 0 && <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="ghost" size="sm" icon className="no-drag" data-testid="bot-tab-add" aria-label={t`Aggiungi una scheda`}><Icon icon={Plus} /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {more.map((id) => <DropdownMenuItem key={id} data-testid={`bot-tab-add-${id}`} onSelect={() => show(id, { panelTabs: [...tabs, id], panelJob: null })}><Icon icon={icon[id]} />{label[id]}</DropdownMenuItem>)}
        </DropdownMenuContent>
      </DropdownMenu>}
      <PanelEnd>
        {layout.panel === 'docked' && <Button variant="ghost" size="sm" icon className="no-drag" aria-label={resize} title={resize} aria-pressed={wide}
          onClick={() => useStore.setState({ panelWide: !wide })}><Icon icon={Maximize2} /></Button>}
        <Button variant="ghost" size="sm" icon className="no-drag" data-testid="bot-panel-close" aria-label={t`Chiudi il pannello`} title={t`Chiudi il pannello`} onClick={onClose}><Icon icon={PanelRight} /></Button>
      </PanelEnd>
    </>}>
      {tab === 'computer' ? <ComputerPanel key={agent.id} agentId={agent.id} embedded onClose={home} status={<ComputerStatus agentId={agent.id} />} />
        : tab === 'routines' ? <BotRoutines key={agent.id} agentId={agent.id} onBack={tabs.includes('routines') ? undefined : home} initial={initial.routines} />
        : <BotWork key={agent.id} agentId={agent.id} list={tab === 'library'} onBack={tabs.includes('library') ? undefined : home} show={show} initial={initial} />}
    </PanelColumn>
  )
}

/** Whether the computer of this bot is on, beside its name. */
function ComputerStatus({ agentId }: { agentId: string }): ReactNode {
  const { i18n } = useLingui()
  const known = useStore((s) => s.screenStatus[agentId]?.browser)
  const boxRuntime = useStore((s) => s.boxRuntime)
  const boxInUse = useStore((s) => s.boxInUse)
  const activity = useStore((s) => s.activity[agentId] ?? null)
  const phase = useStore((s) => s.boxSetup?.phase ?? null)
  const [browser, setBrowser] = useState<ScreenStatus['browser']>('stopped')
  useEffect(() => {
    let live = true
    void api.screenStatus(agentId).then((s) => { if (live) setBrowser(s.browser) }).catch(() => undefined)
    void useStore.getState().readBoxRuntime()
    void useStore.getState().readBoxInUse()
    return () => { live = false }
  }, [agentId])
  const state = computerCardState({ boxRuntime, activity, browser: known ?? browser, boxSetupPhase: phase, boxInUse })
  return <PanelDot testId="bot-computer-status" tone={state.dot} label={i18n.t(state.label)} />
}

function BotWork({ agentId, list, onBack, show, initial }: { agentId: string; list: boolean; onBack?(): void; show(tab: 'activity' | 'library' | 'computer', more?: object): void; initial: BotColumnInitial }): ReactNode {
  const { t, i18n } = useLingui()
  const when = useWhen()
  const agents = useStore((s) => s.agents)
  const agent = agents.find((a) => a.id === agentId)
  const entries = useStore((s) => s.entries)
  const tasks = useStore((s) => s.tasks)
  const subagents = useStore((s) => s.subagents)
  const approvals = useStore((s) => s.approvalsAll)
  const activity = useStore((s) => s.activity)
  const opened = useStore((s) => s.panelJob)
  const [items, setItems] = useState(initial.items ?? [])
  const [data, setData] = useState(initial.data ?? null)
  const [closed, setClosed] = useState<Partial<Record<JobGroup, boolean>>>({})
  const status = agent?.status
  const mine = tasks.filter((x) => x.agentId === agentId).map((x) => x.id + x.status).join()
  useEffect(() => {
    let live = true
    void api.libraryList().then((all) => { if (live) setItems(all) }).catch(() => undefined)
    void api.activityGlobal(300).then((all) => { if (live) setData(all) }).catch(() => undefined)
    return () => { live = false }
  }, [agentId, status, mine])
  const state = status === 'paused-for-approval' ? 'waiting' : BUSY.has(status ?? '') ? 'working' : 'still'
  const jobs = useMemo(() => botJobs({ agentId, entries, tasks, subagents, data, state }), [agentId, entries, tasks, subagents, data, state])
  // its helpers sign with their own name: what they made is here too
  const made = useMemo(() => {
    const authors = new Set([agentId, ...agents.filter((a) => a.parentId === agentId).map((a) => a.id)])
    return items.filter((i) => authors.has(i.authorAgentId) && !i.archived).sort((a, b) => b.updatedAt - a.updatedAt)
  }, [items, agents, agentId])
  const asked = entries.findLast((e) => e.kind === 'message' && e.role === 'user' && !e.meta?.initiator && !e.meta?.taskId)?.createdAt ?? Infinity
  const open = (i: LibraryItemInfo): void => {
    useStore.setState({ panelWide: false })
    if (i.kind === 'document') useStore.getState().openPage(i.id, 'chat')
    else useStore.getState().openLibrary(i.id)
  }

  if (list) return (
    <>
      {onBack && <PanelBack name={t`Artefatti`} onBack={onBack} />}
      <PanelBody testId="bot-library">
        {made.length === 0 ? <PanelList><Text tone="muted"><Trans>Le pagine, i grafici e i file di questo bot finiscono qui.</Trans></Text></PanelList>
          : <PanelList start={<Trans>Nome</Trans>} end={<Trans>Ultima modifica</Trans>}>
            {made.map((i) => <PanelRow key={i.id} mark={<PanelThumb><LibraryPreview item={i} /></PanelThumb>} name={i.title} detail={agents.find((a) => a.id === i.authorAgentId)?.name} when={when(i.updatedAt)} onClick={() => open(i)} />)}
          </PanelList>}
      </PanelBody>
    </>
  )

  const job = jobs.find((j) => j.key === opened)
  if (job) return <InsideJob key={job.key} job={job} agentId={agentId} show={show} initial={initial} />

  const lang = i18n.locale === 'en' ? 'en' : 'it'
  const detail = (j: BotJob): string => {
    const who = j.helper?.id ?? agentId
    if (j.group === 'waiting') {
      const asked = (j.now || j.helper) && approvals.find((r) => r.agentId === who)
      return asked ? markHiddenCharacters(requestText(asked, lang)) : t`Aspetta una tua risposta`
    }
    if (j.group === 'working') return j.helper?.status === 'queued' ? t`In coda` : j.now ? capital(i18n.t(activityPhrase(activity[who] ?? null, 'present', lang))) : t`In attesa del suo turno`
    if (j.row.status !== 'done') return activityOutcome(j.row, (m) => i18n._(m)).text
    const said = j.row.summary || jobTalk(j.entries).findLast((e) => e.role !== 'user')?.content
    return said ? previewLines(said, '', 1)[0] ?? t`Completato` : t`Completato`
  }
  const title = { waiting: t`Aspetta te`, working: t`In corso`, done: t`Finiti` }
  return (
    <PanelBody testId="bot-jobs">
      <ComputerPrepRow />
      {made.length > 0 && <PanelGroup testId="bot-produced" title={<Trans>Artefatti</Trans>} onClick={() => show('library')}>
        <PanelStrip count={made.length}>
          {made.slice(0, 12).map((i) => <PanelSheet key={i.id} preview={<LibraryPreview item={i} />} name={i.title} when={when(i.updatedAt)} fresh={i.updatedAt > asked && <Trans>Nuovo</Trans>} onClick={() => open(i)} />)}
        </PanelStrip>
      </PanelGroup>}
      {jobs.length === 0 && <PanelList><PanelNote row><Trans>I lavori di questo bot compaiono qui.</Trans></PanelNote></PanelList>}
      {(['waiting', 'working', 'done'] as const).map((id) => {
        const rows = jobs.filter((j) => j.group === id)
        // what is done is folded under what is not; alone, it is what there is to see
        const folded = closed[id] ?? (id === 'done' && jobs.some((j) => j.group !== 'done'))
        return rows.length > 0 && <PanelGroup key={id} testId={`bot-group-${id}`} title={`${title[id]} · ${rows.length}`} open={!folded} onClick={() => setClosed({ ...closed, [id]: !folded })}>
          <PanelList>
            {rows.map((j) => {
              const who = agents.find((a) => a.id === j.helper?.id) ?? agent
              const enter = (): void => useStore.setState({ panelJob: j.key })
              return <PanelRow key={j.key} testId="bot-job" state={j.row.status} mark={who && <Portrait agent={who} size={24} />} name={j.title} detail={detail(j)} waiting={id === 'waiting'}
                when={id === 'done' ? when(j.row.at) : t`adesso`} onClick={enter} below={id === 'working' && j.now && !j.helper && <LiveScreen id={agentId} onOpen={enter} />} />
            })}
          </PanelList>
        </PanelGroup>
      })}
      <SuggestionsBlock agentId={agentId} />
    </PanelBody>
  )
}

/** The transcript of a helper, read again while it works. */
function useHelperEntries(id: string | undefined, running: boolean, initial: TranscriptEntry[] = []): TranscriptEntry[] {
  const [entries, setEntries] = useState(initial)
  useEffect(() => {
    if (!id) return
    let live = true
    const read = (): void => void api.getEntries(id).then((all) => { if (live) setEntries(all) }).catch(() => undefined)
    read()
    const again = running ? setInterval(read, 3000) : undefined
    return () => { live = false; clearInterval(again) }
  }, [id, running])
  return entries
}

/** One job: what was asked, what the bot says, its screen and its steps. */
function InsideJob({ job, agentId, show, initial }: { job: BotJob; agentId: string; show(tab: 'computer'): void; initial: BotColumnInitial }): ReactNode {
  const { t, i18n } = useLingui()
  const { helper, row } = job
  const who = helper?.id ?? agentId
  const agent = useStore((s) => s.agents.find((a) => a.id === who) ?? s.agents.find((a) => a.id === agentId))
  const activity = useStore((s) => s.activity[who] ?? null)
  const request = useStore((s) => s.approvalsAll.find((r) => r.agentId === who))
  const open = job.group !== 'done'
  const theirs = useHelperEntries(helper?.id, open, initial.entries)
  const entries = helper ? theirs : job.entries
  const running = useBrowser(agentId) && job.now && !helper
  // a screen that closes stays with its last picture until you leave
  const [screen, keepScreen] = useState(running)
  useEffect(() => { if (running) keepScreen(true) }, [running])
  const routineId = job.from.kind === 'routine' ? job.from.id : undefined
  const [routine, setRoutine] = useState(initial.routines?.find((r) => r.id === routineId))
  useEffect(() => {
    if (routineId === undefined) return
    let live = true
    void api.listRoutines(agentId).then((all) => { if (live) setRoutine(all.find((r) => r.id === routineId)) }).catch(() => undefined)
    return () => { live = false }
  }, [agentId, routineId])
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!open) return
    const clock = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(clock)
  }, [open])
  const elapsed = useElapsed()
  const talk = jobTalk(entries)
  const all = useStore((s) => s.entries)
  const work = jobWork(job.key, entries, open, helper ? null : pageBefore(all, entries))
  const lang = i18n.locale === 'en' ? 'en' : 'it'
  const opening = talk[0]?.role === 'user' ? talk[0] : undefined
  const ask = routine?.prompt ?? (opening ? parseSubagentBrief(opening.content)?.body ?? modelEnvelopeDisplay(opening.content) : job.title)
  const from = job.from.kind === 'routine' ? (routine ? t`Routine, ${describeTrigger(routine.trigger ?? null, routine.schedule, lang)}` : t`Routine`)
    : job.from.kind === 'bot' ? t`Da ${job.from.name}` : job.from.kind === 'helper' ? t`Compito affidato a un aiutante` : job.from.kind === 'task' ? t`Attività creata da te` : t`Dalla chat`
  const said = talk.filter((e) => e !== opening)
  const summary = !open && row.summary && !said.some((e) => e.content.trim() === row.summary!.trim()) ? row.summary : null
  const outcome = activityOutcome(row, (m) => i18n._(m))
  const inChat = helper ? () => useStore.getState().openSubagent(helper.id) : row.taskId !== null ? () => useStore.getState().openTask(row.taskId) : undefined
  const stop = !open ? undefined : helper ? () => useStore.getState().stopSubagent(helper.id) : row.taskId !== null ? () => useStore.getState().cancelTask(row.taskId!) : undefined
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [talk.length])
  return (
    <>
      <PanelBack name={job.title} mark={agent && <Portrait agent={agent} size={20} />} onBack={() => useStore.setState({ panelJob: null })}>
        {(inChat || stop) && <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="sm" icon aria-label={t`Altre azioni su ${job.title}`}><Icon icon={Ellipsis} /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {inChat && <DropdownMenuItem data-testid="bot-job-open" onSelect={inChat}><Trans>Apri al centro</Trans></DropdownMenuItem>}
            {stop && <DropdownMenuItem onSelect={stop}><Trans>Interrompi</Trans></DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>}
      </PanelBack>
      <PanelBody reading testId="bot-job-inside">
        <PanelAsk own={job.from.kind === 'chat' || job.from.kind === 'task'} from={from}>{ask}</PanelAsk>
        {!open && <AgentSteps work={work} />}
        {said.map((e) => e.role === 'user' ? <PanelAsk key={e.id} own>{modelEnvelopeDisplay(e.content)}</PanelAsk> : <div key={e.id}><BotMarkdown text={e.content} /></div>)}
        {summary && <div><BotMarkdown text={summary} /></div>}
        {!open && row.status !== 'done' && <PanelNote error={outcome.tone === 'destructive'}>{outcome.text}</PanelNote>}
        {screen && <PanelBleed><BotScreen agentId={agentId} inPanel /></PanelBleed>}
        <PanelLink onClick={() => show('computer')}><Trans>File, comandi e terminale</Trans></PanelLink>
        {open && <AgentSteps work={work} waiting={job.group === 'waiting'} />}
        {job.group === 'waiting' && (request ? <PanelNow waiting end={<Button variant="secondary" size="sm" onClick={() => useStore.getState().setApprovalsOpen(true, request.approvalId)}><Trans>Rivedi</Trans></Button>}>{markHiddenCharacters(requestText(request, i18n.locale === 'en' ? 'en' : 'it'))}</PanelNow>
          : <PanelNow waiting end={inChat && <Button variant="secondary" size="sm" data-testid="bot-job-answer" onClick={inChat}><Trans>Rispondi</Trans></Button>}><Trans>Aspetta una tua risposta</Trans></PanelNow>)}
        {job.group === 'working' && <PanelNow working={job.now} end={job.now && <Text as="span" size="small" tone="muted" shrink={false}>{elapsed(work.startedAt ?? row.startedAt, now)}</Text>}>
          {helper?.status === 'queued' ? t`In coda` : job.now ? capital(i18n.t(activityPhrase(activity, 'present', lang))) : t`In attesa del suo turno`}
        </PanelNow>}
        <div ref={end} />
      </PanelBody>
    </>
  )
}

/** Its routines: when they start, on or in pause. They are written in Settings. */
function BotRoutines({ agentId, onBack, initial }: { agentId: string; onBack?(): void; initial?: RoutineInfo[] }): ReactNode {
  const { t, i18n } = useLingui()
  const [rows, setRows] = useState(initial ?? null)
  const [failed, setFailed] = useState<'read' | 'save' | null>(null)
  const read = (): void => void api.listRoutines(agentId).then((all) => { setRows(all); setFailed(null) }).catch(() => setFailed('read'))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(read, [agentId])
  const all = (): void => { useStore.getState().setSettingsTab('routine'); useStore.getState().setSettingsOpen(true) }
  const lang = i18n.locale === 'en' ? 'en' : 'it'
  return (
    <>
      {onBack && <PanelBack name={t`Routine`} onBack={onBack} />}
      <PanelBody testId="bot-routines">
        <PanelList>
          {failed && <PanelNote error>{failed === 'read' ? t`Non riesco a leggere le routine.` : t`Salvataggio non riuscito. Riprova.`}</PanelNote>}
          {rows?.map((r) => <PanelRow key={r.id} testId="bot-routine" mark={<Icon icon={RefreshCw} />} name={r.title} onClick={all}
            detail={[capital(describeTrigger(r.trigger ?? null, r.schedule, lang)), r.enabled ? '' : t`in pausa`].filter(Boolean).join(', ')}
            menu={<Button variant="secondary" size="sm" aria-label={r.enabled ? t`Metti in pausa ${r.title}` : t`Riprendi ${r.title}`}
              onClick={() => void api.updateRoutine(r.id, { enabled: r.enabled ? 0 : 1 }).then(read).catch(() => setFailed('save'))}>
              {r.enabled ? <Trans>Metti in pausa</Trans> : <Trans>Riprendi</Trans>}
            </Button>} />)}
          {rows?.length === 0 && <PanelNote row><Trans>Nessuna routine.</Trans></PanelNote>}
          <PanelRow mark={<Icon icon={Plus} />} name={t`Nuova routine`} onClick={all} />
        </PanelList>
      </PanelBody>
    </>
  )
}
