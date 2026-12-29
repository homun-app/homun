// The right column of a bot on its own, on the mockups approved on 29 December 2026. What is alive is
// on top and has two lines; what is over is one line. A click enters a job, here, and one still line at
// its foot has the only thing to do now. Files, commands and terminal are in the Computer tab.
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { modelEnvelopeDisplay, parseSubagentBrief } from '../../../shared/agent-message'
import { describeTrigger } from '../../../shared/cron-human'
import { markHiddenCharacters } from '../../../shared/hidden-characters'
import type { GlobalActivityData, LibraryItemInfo, RoutineInfo, ScreenStatus, TranscriptEntry } from '../../../shared/types'
import type { LayoutResult } from '../layout'
import { activityPhrase } from '../lib/activity'
import { activityOutcome, durationWords, elapsedWords } from '../lib/activity-rows'
import { botJobs, jobTalk, jobWork, pageBefore, type BotJob, type JobGroup } from '../lib/bot-jobs'
import { computerCardState, type ComputerCardView } from '../lib/computer-card'
import { jobSign } from '../lib/job-signs'
import { requestText } from '../lib/ui-text'
import { capital, useWhen } from '../lib/use-when'
import { api, useStore } from '../store'
import { AgentSteps } from './AgentSteps'
import { BotRoutines } from './BotRoutines'
import { BotScreen } from './BotScreen'
import { SuggestionsBlock } from './BotSuggestions'
import { ComputerPanel } from './ComputerPanel'
import { ComputerPrepRow } from './ComputerPrepRow'
import { BotMarkdown } from './DocumentMarkdown'
import { ArtifactMenu, ArtifactSheet, ArtifactStrip, type SheetOf } from './PanelArtifacts'
import { KindWord, LibraryPreview } from './LibraryPanel'
import { LiveScreen, useBrowser } from './TeamColumn'
import { Button } from './ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from './ui/dropdown-menu'
import { Ellipsis, File, ListChecks, ListFilter, Monitor, RefreshCw } from './ui/glyphs'
import { Icon } from './ui/icon'
import { JobSign } from './ui/job-sign'
import { PanelTabs, PanelTabsEnd } from './ui/panel-tabs'
import { PanelAlert, PanelAsk, PanelBack, PanelBody, PanelButton, PanelColumn, PanelEmpty, PanelFresh, PanelGroup, PanelIcon, PanelList, PanelMore, PanelRow, PanelSearch, PanelStatus, PanelStep, PanelThumb, PanelTitle, PanelToggle, PanelWaiting } from './ui/side-panel'
import { Text } from './ui/text'

/** What the column reads by itself, for scenes and tests. */
export interface BotColumnInitial {
  items?: LibraryItemInfo[]
  data?: GlobalActivityData
  routines?: RoutineInfo[]
  /** the transcript of the helper that is open */
  entries?: TranscriptEntry[]
}

const BUSY = new Set(['thinking', 'running'])
type Tab = ReturnType<typeof useStore.getState>['panelTab']
type Show = (tab: Tab, more?: object) => void

/** Opens one of the tabs. A computer that was asked for from outside is let go. */
const show: Show = (panelTab, more = {}) => {
  if (panelTab !== 'computer' && useStore.getState().computerPanel.open) useStore.getState().setComputerPanel(false)
  const { panelTabs } = useStore.getState()
  useStore.setState({ panelTab, panelTabs: panelTab === 'activity' || panelTabs.includes(panelTab) ? panelTabs : [...panelTabs, panelTab], ...more })
}

export function BotColumn({ layout, onClose, initial = {} }: { layout: LayoutResult; onClose(): void; initial?: BotColumnInitial }): ReactNode {
  const agent = useStore((s) => s.agents.find((a) => a.id === s.activeId))
  return agent ? <Column key={agent.id} agentId={agent.id} name={agent.name} layout={layout} onClose={onClose} initial={initial} /> : null
}

function Column({ agentId, name, layout, onClose, initial }: { agentId: string; name: string; layout: LayoutResult; onClose(): void; initial: BotColumnInitial }): ReactNode {
  const { t, i18n } = useLingui()
  const tab = useStore((s) => s.panelTab)
  const tabs = useStore((s) => s.panelTabs)
  const wide = useStore((s) => s.panelWide)
  const work = useBotWork(agentId, initial)
  const computer = useComputerState(agentId)
  const first = useRef<HTMLElement>(null)
  useEffect(() => { first.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus() }, [])
  const label = { activity: t`Lavori`, library: t`Artefatti`, computer: t`Computer`, routines: t`Routine` }
  const icon = { activity: ListChecks, library: File, computer: Monitor, routines: RefreshCw }
  const waiting = work.jobs.filter((j) => j.group === 'waiting').length
  const open = tab === 'activity' || tabs.includes(tab) ? tab : 'activity'
  return (
    <PanelColumn ref={first} label={name} overlay={layout.panel === 'overlay'} width={layout.panelWidth} testId="bot-panel" head={<>
      <PanelTabs label={t`Schede`} value={open} onChange={(id) => show(id, { panelJob: null })}
        onClose={(id) => {
          const panelTabs = tabs.filter((x) => x !== id)
          if (id === tab) show('activity', { panelTabs, panelJob: null })
          else useStore.setState({ panelTabs })
        }}
        tabs={(['activity', ...tabs] as const).map((id) => ({
          id, label: label[id], icon: icon[id], testId: `bot-tab-${id}`, close: id === 'activity' ? undefined : t`Chiudi la scheda ${label[id]}`,
          ...(id === 'activity' ? { count: waiting } : {}), ...(id === 'computer' ? { dot: { tone: computer.dot, label: i18n.t(computer.label) } } : {})
        }))}
        addTestId="bot-tab-add"
        add={(['computer', 'library', 'routines'] as const).filter((id) => !tabs.includes(id)).map((id) => ({ id, label: label[id], icon: icon[id], testId: `bot-tab-add-${id}`, onSelect: () => show(id, { panelJob: null }) }))} />
      <PanelTabsEnd wide={wide} onWide={layout.panel === 'docked' ? () => useStore.setState({ panelWide: !wide }) : undefined} onClose={onClose} />
    </>}>
      {open === 'computer' ? <ComputerPanel agentId={agentId} job={<LatestJob work={work} agentId={agentId} />} />
        : open === 'routines' ? <BotRoutines agentId={agentId} name={name} jobs={work.jobs} onJob={(key) => show('activity', { panelJob: key })} initial={initial.routines} />
        : open === 'library' ? <BotArtifacts name={name} work={work} />
        : <BotWork agentId={agentId} name={name} work={work} initial={initial} />}
    </PanelColumn>
  )
}

/** Whether the computer of this bot is on, as its dot and its name. */
export function useComputerState(agentId: string): ComputerCardView {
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
    void useStore.getState().readBoxSetup()
    void useStore.getState().readBoxInUse()
    return () => { live = false }
  }, [agentId])
  return computerCardState({ boxRuntime, activity, browser: known ?? browser, boxSetupPhase: phase, boxInUse })
}

interface Work {
  jobs: BotJob[]
  made: LibraryItemInfo[]
  sheets: SheetOf[]
  data: GlobalActivityData | null
  itemsRead: boolean
  jobsFailed: boolean
  itemsFailed: boolean
  read(): void
}

/** The jobs of a bot and what came out of them, read again whenever one moves. */
function useBotWork(agentId: string, initial: BotColumnInitial): Work {
  const agents = useStore((s) => s.agents)
  const entries = useStore((s) => s.entries)
  const tasks = useStore((s) => s.tasks)
  const subagents = useStore((s) => s.subagents)
  const [items, setItems] = useState(initial.items ?? null)
  const [data, setData] = useState(initial.data ?? null)
  const [failed, setFailed] = useState({ jobs: false, items: false })
  const [again, setAgain] = useState(0)
  const status = agents.find((a) => a.id === agentId)?.status
  const mine = tasks.filter((x) => x.agentId === agentId).map((x) => x.id + x.status).join()
  useEffect(() => {
    let live = true
    const say = (part: Partial<typeof failed>): void => { if (live) setFailed((f) => ({ ...f, ...part })) }
    void api.libraryList().then((all) => { if (live) { setItems(all); say({ items: false }) } }).catch(() => say({ items: true }))
    void api.activityGlobal(300).then((all) => { if (live) { setData(all); say({ jobs: false }) } }).catch(() => say({ jobs: true }))
    return () => { live = false }
  }, [agentId, status, mine, again])
  const state = status === 'paused-for-approval' ? 'waiting' : BUSY.has(status ?? '') ? 'working' : 'still'
  const jobs = useMemo(() => botJobs({ agentId, entries, tasks, subagents, data, state }), [agentId, entries, tasks, subagents, data, state])
  // its helpers sign with their own name: what they made is here too
  const made = useMemo(() => {
    const authors = new Set([agentId, ...agents.filter((a) => a.parentId === agentId).map((a) => a.id)])
    return (items ?? []).filter((i) => authors.has(i.authorAgentId) && !i.archived).sort((a, b) => b.updatedAt - a.updatedAt)
  }, [items, agents, agentId])
  const sheets = made.map((item): SheetOf => ({ key: item.id, item, name: item.title, at: item.updatedAt, fresh: item.isNew === true, open: () => openItem(item) }))
  return { jobs, made, sheets, data, itemsRead: items !== null, jobsFailed: failed.jobs && data === null, itemsFailed: failed.items && items === null, read: () => setAgain((n) => n + 1) }
}

function openItem(item: LibraryItemInfo): void {
  useStore.setState({ panelWide: false })
  if (item.kind === 'document') useStore.getState().openPage(item.id, 'chat')
  else useStore.getState().openLibrary(item.id)
}

/** What a job that is not over is doing, or asks, in words. */
function useJobDetail(agentId: string): (j: BotJob) => string {
  const { t, i18n } = useLingui()
  const approvals = useStore((s) => s.approvalsAll)
  const activity = useStore((s) => s.activity)
  const lang = i18n.locale === 'en' ? 'en' : 'it'
  return (j) => {
    const who = j.helper?.id ?? agentId
    if (j.group === 'waiting') {
      const request = (j.now || j.helper) && approvals.find((r) => r.agentId === who)
      return request ? markHiddenCharacters(requestText(request, lang)) : t`Aspetta una tua risposta`
    }
    if (!j.now) return t`In coda, comincia dopo`
    const doing = capital(i18n.t(activityPhrase(activity[who] ?? null, 'present', lang))).replace(/…$/, '')
    return j.helper ? t`Un aiutante: ${doing}` : doing
  }
}

/** The job going on, or the last one, under the screen: it leads there. */
function LatestJob({ work, agentId }: { work: Work; agentId: string }): ReactNode {
  const { t, i18n } = useLingui()
  const detail = useJobDetail(agentId)
  const when = useWhen()
  const job = work.jobs.find((j) => j.now) ?? work.jobs[0]
  if (!job) return null
  const over = job.group === 'done'
  return <PanelRow testId="computer-job" mark={<JobSign sign={jobSign(job)} />} name={job.title} waiting={job.group === 'waiting'}
    detail={!over ? detail(job) : job.row.status === 'done' ? t`Ultimo lavoro, finito: ${when(job.row.at)}` : t`Ultimo lavoro: ${activityOutcome(job.row, (m) => i18n._(m)).text}`}
    leads onClick={() => show('activity', { panelJob: job.key })} />
}

function BotArtifacts({ name, work }: { name: string; work: Work }): ReactNode {
  const { t } = useLingui()
  const when = useWhen()
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const q = query.trim().toLowerCase()
  const rows = work.made.filter((i) => !q || i.title.toLowerCase().includes(q))
  const pinned = rows.filter((i) => i.pinned)
  const list = (some: readonly LibraryItemInfo[]): ReactNode => <PanelList>
    {some.map((i) => <PanelRow key={i.id} testId="bot-artifact" tall mark={<PanelThumb><LibraryPreview item={i} /></PanelThumb>} name={i.title} detail={<KindWord item={i} />}
      when={i.isNew ? <PanelFresh label={t`Nuovo`}>{when(i.updatedAt)}</PanelFresh> : when(i.updatedAt)}
      onClick={() => openItem(i)} menu={<ArtifactMenu item={i} onOpen={() => openItem(i)} onChanged={() => { setError(''); work.read() }} onError={setError} />} />)}
  </PanelList>
  return <>
    <PanelSearch label={t`Cerca negli artefatti`} value={query} onChange={setQuery} />
    <PanelBody testId="bot-library">
      {error && <PanelAlert tone="bad">{error}</PanelAlert>}
      {work.itemsFailed ? <PanelAlert tone="bad" end={<PanelButton onClick={work.read}><Trans>Riprova</Trans></PanelButton>}><Trans>Non riesco a leggere gli artefatti</Trans></PanelAlert>
        : !work.itemsRead ? <PanelWaiting label={t`Caricamento…`} />
        : work.made.length === 0 ? <PanelEmpty><Trans>Documenti, tabelle, grafici e file fatti da {name} finiscono qui.</Trans></PanelEmpty>
        : rows.length === 0 ? <PanelEmpty end={<PanelButton onClick={() => setQuery('')}><Trans>Cancella la ricerca</Trans></PanelButton>}><Trans>Nessun artefatto con «{query.trim()}».</Trans></PanelEmpty>
        : pinned.length === 0 ? list(rows) : <>
          <section><PanelTitle><Trans>Fissati</Trans></PanelTitle>{list(pinned)}</section>
          {pinned.length < rows.length && <section><PanelTitle><Trans>Recenti</Trans></PanelTitle>{list(rows.filter((i) => !i.pinned))}</section>}
        </>}
    </PanelBody>
  </>
}

type Filter = 'all' | 'failed' | 'routines'
/** How many finished jobs are in sight before «Mostra altri». */
const DONE = 5

function BotWork({ agentId, name, work, initial }: { agentId: string; name: string; work: Work; initial: BotColumnInitial }): ReactNode {
  const { t, i18n } = useLingui()
  const when = useWhen()
  const detail = useJobDetail(agentId)
  const opened = useStore((s) => s.panelJob)
  const [closed, setClosed] = useState<Partial<Record<JobGroup, boolean>>>({})
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [all, setAll] = useState(false)
  const { jobs } = work
  const job = jobs.find((j) => j.key === opened)
  if (job) return <InsideJob key={job.key} job={job} agentId={agentId} work={work} initial={initial} />

  const filters: Record<Filter, string> = { all: t`Tutti i lavori`, failed: t`Solo non riusciti`, routines: t`Solo dalle routine` }
  const q = query.trim().toLowerCase()
  const rows = jobs.filter((j) => (!q || j.title.toLowerCase().includes(q)) && (filter === 'all' || (filter === 'failed' ? j.row.status === 'failed' : j.from.kind === 'routine')))
  const whole = filter === 'all' && !q
  const title = { waiting: t`Aspetta te`, working: t`In corso`, done: t`Finiti` }
  const now = Date.now()
  const row = (j: BotJob): ReactNode => {
    const enter = (): void => useStore.setState({ panelJob: j.key })
    const sign = jobSign(j)
    if (j.group !== 'done') return <PanelRow key={j.key} testId="bot-job" state={j.row.status} mark={<JobSign sign={sign} />} name={j.title} detail={detail(j)} waiting={j.group === 'waiting'} hint={j.title}
      when={j.row.startedAt > 0 && (j.now || j.group === 'waiting') ? elapsedWords(now - j.row.startedAt, (m) => i18n._(m)) : undefined} onClick={enter} below={j.group === 'working' && j.now && !j.helper && <LiveScreen id={agentId} onOpen={enter} />} />
    const wrong = sign === 'failed'
    return <PanelRow key={j.key} testId="bot-job" state={j.row.status} mark={<JobSign sign={sign} />} name={j.title} bad={wrong}
      hint={`${j.title}, ${activityOutcome(j.row, (m) => i18n._(m)).text.toLowerCase()}, ${when(j.row.at)}`}
      when={wrong ? t`Non riuscito` : sign === 'cancelled' ? t`Annullato` : sign === 'unsure' ? t`Da controllare` : when(j.row.at)} onClick={enter} />
  }
  return <>
    <PanelSearch label={t`Cerca nei lavori`} value={query} onChange={setQuery} testId="bot-jobs-search">
      <DropdownMenu>
        <DropdownMenuTrigger asChild><PanelIcon icon={ListFilter} testId="bot-jobs-filter" on={filter !== 'all'} label={filter === 'all' ? t`Filtra i lavori` : filters[filter]} /></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuRadioGroup value={filter} onValueChange={(v) => setFilter(v as Filter)}>
            {(['all', 'failed', 'routines'] as const).map((id) => <DropdownMenuRadioItem key={id} value={id}>{filters[id]}</DropdownMenuRadioItem>)}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </PanelSearch>
    <PanelBody testId="bot-jobs">
      <ComputerPrepRow />
      {work.jobsFailed && <PanelAlert tone="bad" testId="bot-jobs-failed" end={<PanelButton onClick={work.read}><Trans>Riprova</Trans></PanelButton>}><Trans>Non riesco a leggere i lavori</Trans></PanelAlert>}
      {whole && work.sheets.length > 0 && <ArtifactStrip testId="bot-produced" sheets={work.sheets} onAll={() => show('library')} />}
      {jobs.length === 0 && !work.jobsFailed && (work.data === null ? <PanelWaiting label={t`Caricamento…`} />
        : <PanelEmpty testId="bot-jobs-empty"><Trans>Qui trovi i lavori di {name}: quelli in corso, quelli che aspettano te e quelli finiti.</Trans></PanelEmpty>)}
      {jobs.length > 0 && rows.length === 0 && (q ? <PanelEmpty end={<PanelButton onClick={() => setQuery('')}><Trans>Cancella la ricerca</Trans></PanelButton>}><Trans>Nessun lavoro con «{query.trim()}».</Trans></PanelEmpty>
        : <PanelEmpty end={<PanelButton onClick={() => setFilter('all')}><Trans>Togli il filtro</Trans></PanelButton>}><Trans>Nessun lavoro con questo filtro.</Trans></PanelEmpty>)}
      {filter !== 'all' && rows.length > 0 && <section>
        <PanelTitle end={<PanelToggle onClick={() => setFilter('all')}><Trans>Togli</Trans></PanelToggle>}>{filters[filter]} · {rows.length}</PanelTitle>
        <PanelList>{rows.map(row)}</PanelList>
      </section>}
      {filter === 'all' && (['waiting', 'working', 'done'] as const).map((id) => {
        const some = rows.filter((j) => j.group === id)
        const cut = id === 'done' && !q && some.length > DONE
        return some.length > 0 && <PanelGroup key={id} testId={`bot-group-${id}`} title={`${title[id]} · ${some.length}`} open={!closed[id]} onClick={() => setClosed({ ...closed, [id]: !closed[id] })}>
          <PanelList>
            {(cut && !all ? some.slice(0, DONE) : some).map(row)}
            {cut && <PanelMore open={all} onClick={() => setAll(!all)}>{all ? t`Mostra meno` : some.length - DONE === 1 ? t`Mostra un altro` : t`Mostra altri ${some.length - DONE}`}</PanelMore>}
          </PanelList>
        </PanelGroup>
      })}
      {whole && <SuggestionsBlock agentId={agentId} />}
    </PanelBody>
  </>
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

/** One job: what was asked, how it went, and at the foot what you can do now. */
function InsideJob({ job, agentId, work, initial }: { job: BotJob; agentId: string; work: Work; initial: BotColumnInitial }): ReactNode {
  const { t, i18n } = useLingui()
  const when = useWhen()
  const detail = useJobDetail(agentId)
  const { helper, row } = job
  const who = helper?.id ?? agentId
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
    const clock = setInterval(() => setNow(Date.now()), 10_000)
    return () => clearInterval(clock)
  }, [open])
  const talk = jobTalk(entries)
  const all = useStore((s) => s.entries)
  // every request of the same job has its own steps, under its own words
  const parts = useMemo(() => {
    const cuts = [0, ...talk.filter((e) => e.role === 'user' && e !== entries[0]).map((e) => entries.indexOf(e)).filter((i) => i > 0)]
    return cuts.map((from, i) => {
      const some = entries.slice(from, cuts[i + 1])
      const last = i === cuts.length - 1
      return { talk: jobTalk(some).filter((e) => talk.includes(e)), work: jobWork(`${job.key}:${i}`, some, open && last, helper ? null : pageBefore(all, some)), last }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, all, open, job.key])
  const steps = parts.at(-1)!.work
  const lang = i18n.locale === 'en' ? 'en' : 'it'
  const opening = talk[0]?.role === 'user' ? talk[0] : undefined
  const ask = routine?.prompt ?? (opening ? parseSubagentBrief(opening.content)?.body ?? modelEnvelopeDisplay(opening.content) : job.title)
  const own = job.from.kind === 'chat' || job.from.kind === 'task'
  const from = job.from.kind === 'routine' ? (routine ? t`Routine, ${describeTrigger(routine.trigger ?? null, routine.schedule, lang)}` : t`Routine`)
    : job.from.kind === 'bot' ? t`Da ${job.from.name}` : job.from.kind === 'helper' ? t`Compito affidato a un aiutante` : undefined
  const said = talk.filter((e) => e !== opening)
  const summary = !open && row.summary && !said.some((e) => e.content.trim() === row.summary!.trim()) ? row.summary : null
  const outcome = activityOutcome(row, (m) => i18n._(m))
  const sign = jobSign(job)
  const began = entries[0]?.createdAt ?? row.startedAt
  const made = open ? [] : work.sheets.filter((s) => s.at >= began && s.at <= row.at + 60_000 && (!helper || s.item.authorAgentId === helper.id))
  const inChat = helper ? () => useStore.getState().openSubagent(helper.id) : row.taskId !== null ? () => useStore.getState().openTask(row.taskId) : undefined
  const stop = !open ? undefined : helper ? () => useStore.getState().stopSubagent(helper.id) : row.taskId !== null ? () => useStore.getState().cancelTask(row.taskId!)
    : job.now ? () => void api.interrupt(agentId).catch(() => undefined) : undefined
  const before = work.jobs.find((j) => j.now && j !== job)
  const going = durationWords(now - (steps.startedAt ?? row.startedAt), (m) => i18n._(m))
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [talk.length])
  return (
    <>
      <PanelBack name={job.title} label={t`Torna all’elenco`} onBack={() => useStore.setState({ panelJob: null })}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="sm" icon className="size-chip" data-testid="bot-job-menu" aria-label={t`Altre azioni su ${job.title}`} title={t`Altre azioni`}><Icon icon={Ellipsis} /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {inChat && <DropdownMenuItem data-testid="bot-job-open" onSelect={inChat}><Trans>Apri al centro</Trans></DropdownMenuItem>}
            <DropdownMenuItem data-testid="bot-job-computer" onSelect={() => show('computer')}><Trans>Apri il computer</Trans></DropdownMenuItem>
            {stop && <><DropdownMenuSeparator /><DropdownMenuItem onSelect={stop}><Trans>Interrompi</Trans></DropdownMenuItem></>}
          </DropdownMenuContent>
        </DropdownMenu>
      </PanelBack>
      <PanelBody reading testId="bot-job-inside">
        <PanelAsk own={own} from={from}>{ask}</PanelAsk>
        {sign === 'failed' && <PanelAlert tone="bad" testId="bot-job-failed">{outcome.text}</PanelAlert>}
        {sign === 'unsure' && <PanelAlert tone="care" testId="bot-job-failed"><Trans>L’azione potrebbe essere già avvenuta. Controlla prima di ripeterla.</Trans></PanelAlert>}
        {sign === 'cancelled' && <Text tone="muted">{outcome.text}</Text>}
        {parts.map((part, i) => <Fragment key={i}>
          {part.talk.filter((e) => e !== opening && e.role === 'user').map((e) => <PanelAsk key={e.id} own>{modelEnvelopeDisplay(e.content)}</PanelAsk>)}
          {!(open && part.last) && <AgentSteps work={part.work} />}
          {part.talk.filter((e) => e.role !== 'user').map((e) => <div key={e.id}><BotMarkdown text={e.content} /></div>)}
        </Fragment>)}
        {summary && <div><BotMarkdown text={summary} /></div>}
        {made.length > 0 && <div className="flex flex-wrap gap-2">{made.map((s) => <ArtifactSheet key={s.key} sheet={s} when={when(s.at)} />)}</div>}
        {screen && <BotScreen agentId={agentId} />}
        {open && (steps.steps.length > 0 ? <AgentSteps work={steps} waiting={job.group === 'waiting'} />
          : job.now && job.group === 'working' && <PanelStep sign="running" said={t`In corso`}>{detail(job)}</PanelStep>)}
        <div ref={end} />
      </PanelBody>
      {job.group === 'waiting' && <PanelStatus waiting testId="bot-job-status" end={request
        ? <PanelButton primary onClick={() => useStore.getState().setApprovalsOpen(true, request.approvalId)}><Trans>Rivedi</Trans></PanelButton>
        : <PanelButton primary data-testid="bot-job-answer" onClick={inChat ?? (() => document.querySelector<HTMLElement>('[data-composer-input]')?.focus())}><Trans>Rispondi</Trans></PanelButton>}>{detail(job)}</PanelStatus>}
      {job.group === 'working' && <PanelStatus testId="bot-job-status" end={stop && <PanelButton onClick={stop}>{job.now ? <Trans>Ferma</Trans> : <Trans>Annulla</Trans>}</PanelButton>}>
        {job.now ? (going ? t`Al lavoro da ${going}` : t`Al lavoro da poco`) : before ? t`Comincia dopo «${before.title}»` : t`In coda`}
      </PanelStatus>}
    </>
  )
}
