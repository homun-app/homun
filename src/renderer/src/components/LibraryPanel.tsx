import { useComputerSize } from '../lib/use-computer-size'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { Archive, BarChart3, Star, TriangleAlert, Undo2 } from 'lucide-react'
import type { ChatFile } from '../../../shared/attachments'
import type { GlobalActivityData, LibraryItemInfo, LibraryContentInfo, RoutineInfo, SandbotApi } from '../../../shared/types'
import { privateRow } from '../lib/chat-files'
import { formatDate, formatTime } from '../lib/i18n'
import { byDay, jobGroups, matchesJob, type JobFilter, type LibraryGroup, type LibraryJob } from '../lib/library-jobs'
import {
  libraryRows, libraryListArgs, libraryClickIntent, librarySelectionAfter, librarySelectionVisible,
  LIBRARY_SELECTION_EMPTY, type LibraryKindFilter, type LibrarySelection
} from '../lib/library-view'
import { pageBody, pageHeadings, previewLines } from '../lib/page-view'
import { useWhen } from '../lib/use-when'
import { cn } from '../lib/utils'
import { api, useStore, type LibraryTab } from '../store'
import { DocumentBody, InlineChart, svgDataUrl } from './DocumentMarkdown'
import { JobColumn, JobRow, useJobWords, useLibraryJobs } from './LibraryJobs'
import { NoRoutines, RoutineGroups, RoutineLine, RoutineWeek, useLibraryRoutines } from './LibraryRoutines'
import { PageReader } from './PageReader'
import { artifactKind } from './PanelArtifacts'
import { Button } from './ui/button'
import { ComposerLine } from './ui/composer'
import { FileRows } from './ui/chat-files'
import { Checkbox } from './ui/checkbox'
import { DetailColumn } from './ui/detail-column'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub,
  DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger
} from './ui/dropdown-menu'
import { ArrowDownToLine, Calendar, Ellipsis, File, LayoutGrid, List, X } from './ui/glyphs'
import { Icon } from './ui/icon'
import { Input } from './ui/input'
import { Notice } from './ui/notice'
import { Row } from './ui/row'
import { PanelAlert, PanelButton, PanelChoices, PanelHeading, PanelIcon, PanelLine, PanelWaiting } from './ui/side-panel'
import { Stack } from './ui/stack'
import { Text } from './ui/text'
import { PageCard, PageEmpty, PageFilter, PageGrid, PageGroup, PageMark, PageRest, PageRow, PageSearch, PageThumb, PageViews, WidePage } from './ui/wide-page'

const LIBRARY_VIEW_KEY = 'sandbot:library.view'
type LibraryView = 'grid' | 'list'
function readLibraryView(): LibraryView {
  try {
    return localStorage.getItem(LIBRARY_VIEW_KEY) === 'list' ? 'list' : 'grid'
  } catch {
    return 'grid'
  }
}
function writeLibraryView(v: LibraryView): void {
  try {
    localStorage.setItem(LIBRARY_VIEW_KEY, v)
  } catch {
    // Keep the choice in memory when storage is unavailable.
  }
}

export const DOC_CARD = {
  title: 'line-clamp-2 text-body font-medium break-words',
  preview: 'line-clamp-4 whitespace-pre-line text-small text-muted-foreground',
  meta: 'text-caption text-muted-foreground',
  focus: 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring'
} as const

function exportFormatsOf(item: LibraryItemInfo): string[] {
  if (item.kind === 'document') return ['md', 'html', 'pdf']
  if (item.kind === 'chart') return [item.chartKind === 'mermaid' ? 'mmd' : 'svg']
  return ['file']
}

export type LibraryAction = 'archive' | 'restore' | 'delete'

export async function runLibraryAction(
  api: Pick<SandbotApi, 'libraryDelete' | 'libraryArchive'>,
  ids: readonly string[],
  action: LibraryAction
): Promise<Array<{ id: string; error: string }>> {
  const errors: Array<{ id: string; error: string }> = []
  for (const id of ids) {
    try {
      if (action === 'delete') await api.libraryDelete(id)
      else await api.libraryArchive(id, action === 'archive')
    } catch (e) {
      errors.push({ id, error: e instanceof Error ? e.message : String(e) })
    }
  }
  return errors
}

function errorTextOf(errors: readonly { error: string }[]): string | null {
  return errors.length ? errors.map((e) => e.error).join('; ') : null
}

export interface LibraryPanelInitial {
  jobs?: GlobalActivityData
  routines?: RoutineInfo[]
  content?: LibraryContentInfo
  version?: number
  uploads?: ChatFile[]
  query?: string
  items?: LibraryItemInfo[]
  view?: LibraryView
  archived?: boolean
  selected?: string[]
  confirmDeleteId?: string
  confirmDeleteIds?: string[]
  rename?: { id: string; title?: string }
  error?: string
}

export function LibraryPanel({ initial }: { initial?: LibraryPanelInitial }) {
  const id = useStore((s) => s.openLibraryId)
  return id === null ? null : <LibraryList id={id} initial={initial} />
}

interface Look { table?: boolean; text?: string; svg?: string }
type Looked = Pick<LibraryItemInfo, 'id' | 'kind' | 'title' | 'updatedAt'> & Partial<LibraryItemInfo>
/** What was read of each version of an item: the same thing is in sight in more than one place. */
const looks = new Map<string, Promise<Look>>()

function useLook(item: Looked): Look {
  const [look, setLook] = useState<Look>({})
  useEffect(() => {
    if (item.kind !== 'document' && item.chartKind !== 'vega-lite') return
    let live = true
    const key = `${item.id}:${item.updatedAt}:${item.title}`
    const read = looks.get(key) ?? api.libraryGet(item.id).then((content): Look => {
      const md = content.content ?? ''
      return content.kind === 'chart' ? { svg: content.svg ?? undefined } : { table: /^\s*\|?\s*:?-+:?\s*\|\s*:?-+/m.test(md), text: previewLines(md, item.title).join('\n') }
    })
    looks.set(key, read)
    void read.then((found) => { if (live) setLook(found) }).catch(() => { looks.delete(key); if (live) setLook({}) })
    return () => { live = false }
  }, [item.id, item.kind, item.chartKind, item.updatedAt, item.title])
  return look
}

/** What it is, in one word: a page made of a table is a table. */
export function KindWord({ item }: { item: LibraryItemInfo }) {
  const { i18n } = useLingui()
  const look = useLook(item)
  return <>{look.table ? <Trans>Tabella</Trans> : i18n._(artifactKind(item))}</>
}

/** What an item looks like, small: also in the right column of a team. */
export function LibraryPreview({ item }: { item: Looked }) {
  const { t } = useLingui()
  const preview = useLook(item)

  if (item.kind === 'chart') {
    return (
      <Text as="span" tone="muted" aria-hidden="true" className="relative grid aspect-5/3 w-full place-items-center bg-muted">
        {preview.svg
          ? <img className="absolute inset-0 h-full w-full object-contain" src={svgDataUrl(preview.svg)} alt="" />
          : <BarChart3 className="size-4" aria-hidden="true" />}
      </Text>
    )
  }
  const ext = item.kind === 'file' && item.fileName?.includes('.') && item.fileName.split('.').pop()?.toLowerCase()
  const sheet = !!ext && ['xlsx', 'xls', 'ods', 'numbers', 'csv'].includes(ext)
  if (item.kind === 'file' && !sheet) {
    return (
      <Text as="span" tone="muted" weight="medium" className="grid aspect-5/3 w-full place-items-center overflow-hidden bg-muted" aria-hidden="true">
        {ext ? t`.${ext}` : <Trans>File</Trans>}
      </Text>
    )
  }
  const table = preview.table || sheet
  return (
    <svg viewBox="0 0 140 84" className="block h-auto! w-full!" aria-hidden="true">
      {preview.text && <title>{preview.text}</title>}
      <rect width="140" height="84" fill="var(--sheet-desk)" />
      <rect x="24" y="12" width="92" height="80" rx="4" fill="var(--sheet)" stroke="var(--sheet-line)" />
      <rect x="32" y="21" width={table ? 46 : 38} height="5" rx="2" fill="var(--sheet-title)" />
      {table ? [36, 48, 60, 72].map((y) => (
        <g key={y} fill="var(--sheet-cell)">
          <path d={`M32 ${y}h76`} stroke="var(--sheet-line)" />
          <rect x="32" y={y + 4} width="22" height="3" rx="1.5" />
          <rect x="66" y={y + 4} width="14" height="3" rx="1.5" {...(y === 36 && { fill: 'var(--sheet-mark)' })} />
          <rect x="92" y={y + 4} width="14" height="3" rx="1.5" />
        </g>
      )) : [74, 68, 76, 50, 72, 64].map((width, i) => (
        <rect key={i} x="32" y={34 + i * 8} width={width} height="3" rx="1.5" fill="var(--sheet-text)" />
      ))}
    </svg>
  )
}

const inKind = (item: LibraryItemInfo, kind: LibraryKindFilter): boolean => !kind || item.kind === kind
/** How many rows a long list shows before you reach its end. */
const PAGE = 60

function LibraryList({ id, initial }: { id: string; initial?: LibraryPanelInitial }) {
  const { t, i18n } = useLingui()
  const when = useWhen()
  const agents = useStore((s) => s.agents)
  const tab = useStore((s) => s.libraryTab)
  const setTab = useStore((s) => s.setLibraryTab)
  const openLibrary = useStore((s) => s.openLibrary)
  const openGroup = useStore((s) => s.openGroup)
  const currentGroup = useStore((s) => s.openGroupId)
  const mainAgent = useStore((s) => s.agents.find((a) => a.id === s.mainAgentId) ?? s.agents.find((a) => !a.parentId && !a.archivedAt && !a.deletedAt))
  const [view, setView] = useState<LibraryView>(initial?.view ?? readLibraryView)
  const [week, setWeek] = useState(false)
  const [kind, setKind] = useState<LibraryKindFilter>('')
  const [jobFilter, setJobFilter] = useState<JobFilter>('all')
  const [author, setAuthor] = useState('')
  const [q, setQ] = useState(initial?.query ?? '')
  const [many, setMany] = useState(PAGE)
  const [openJob, setOpenJob] = useState<string | null>(null)
  const [archived, setArchived] = useState(initial?.archived ?? false)
  const [items, setItems] = useState<LibraryItemInfo[]>(initial?.items ?? [])
  const [loading, setLoading] = useState(!initial?.items)
  const [loadedQuery, setLoadedQuery] = useState(q)
  const [failed, setFailed] = useState(false)
  const [warn, setWarn] = useState(false)
  const [uploads, setUploads] = useState<ChatFile[] | null>(initial?.uploads ?? (initial?.items ? [] : null))
  const [uploadError, setUploadError] = useState(false)
  const [retryUploads, setRetryUploads] = useState(0)
  const work = useLibraryJobs(initial?.jobs)
  const routines = useLibraryRoutines(initial?.routines)
  const { line } = useJobWords()
  useEffect(() => {
    let live = true
    if (typeof api.chatFiles !== 'function') { setUploads([]); return }
    void api.chatFiles().then((rows) => {
      if (live) setUploads(rows ?? [])
    }).catch(() => {
      if (live) setUploadError(true)
    })
    return () => { live = false }
  }, [retryUploads])

  const request = useRef(0)
  const filters = useRef({ q, archived })
  const refresh = useCallback(async () => {
    const current = ++request.current
    const args = filters.current
    setLoading(true)
    try {
      const rows = await api.libraryList(...libraryListArgs(args.q, args.archived))
      if (current !== request.current) return
      setItems(rows)
      setLoadedQuery(args.q)
      setFailed(false)
    } catch {
      if (current === request.current) setFailed(true)
    } finally {
      if (current === request.current) setLoading(false)
    }
    const stats = await api.libraryStats().catch(() => null)
    if (current === request.current) setWarn(!!stats?.warn)
  }, [])
  useEffect(() => {
    filters.current = { q, archived }
    void refresh()
    return () => { request.current++ }
  }, [q, archived, refresh])

  // a helper signs with its own name: here its work is of the bot it helps
  const ownerOf = (key: string): string => agents.find((a) => a.id === key)?.parentId ?? key
  const nameOf = (key: string): string => agents.find((a) => a.id === ownerOf(key))?.name ?? t`Bot eliminato`
  const word = q.trim().toLowerCase()
  const privateFiles = archived || author || (kind && kind !== 'file') ? [] :
    (uploads ?? []).filter((item) => item.file.name.toLowerCase().includes(word))
  const made = useMemo(() => {
    const mine = items.filter((i) => !author || (agents.find((a) => a.id === i.authorAgentId)?.parentId ?? i.authorAgentId) === author)
    return libraryRows(mine, '', '', archived)
  }, [items, agents, author, archived])
  const shown = useMemo(() => made.filter((i) => inKind(i, kind)), [made, kind])
  const jobs = work.jobs.filter((j) => (!author || j.agentId === author) && (!word || `${j.title} ${line(j)}`.toLowerCase().includes(word)))
  const jobRows = jobs.filter((j) => matchesJob(j, jobFilter))
  const routineRows = (routines.rows ?? []).filter((r) => (!author || r.agent_id === author) && (!word || r.title.toLowerCase().includes(word)))
  const prepared = routines.prepared.filter((d) => (!author || d.agentId === author) && (!word || d.value.title.toLowerCase().includes(word)))

  const living = agents.filter((a) => !a.parentId && !a.archivedAt && !a.deletedAt).map((a) => a.id)
  const authors = [...new Set([...living, ...items.map((i) => ownerOf(i.authorAgentId)), ...(author ? [author] : [])])]
  const filtered = Boolean(word || author || (tab === 'artifacts' && kind) || (tab === 'jobs' && jobFilter !== 'all'))
  const clear = (): void => { setQ(''); setAuthor(''); setKind(''); setJobFilter('all') }
  const reading = !failed && ((loading && !items.length) || loadedQuery !== q)
  const [revision, setRevision] = useState(0)
  const changed = () => {
    setRevision((n) => n + 1)
    void refresh()
  }

  const [selection, setSelection] = useState<LibrarySelection>(() => {
    const s = initial?.selected ?? []
    return s.length ? { selected: new Set(s), anchor: null } : LIBRARY_SELECTION_EMPTY
  })
  const [bulkConfirm, setBulkConfirm] = useState<{ ids: string[] } | null>(() => {
    const ids = initial?.confirmDeleteIds ?? []
    return ids.length ? { ids } : null
  })
  const [actionError, setActionError] = useState<string | null>(initial?.error ?? null)
  const live = useMemo(() => librarySelectionVisible(selection, shown.map((i) => i.id)), [selection, shown])
  useEffect(() => {
    if (live.selected.size !== selection.selected.size || live.anchor !== selection.anchor) setSelection(live)
  }, [live, selection])

  const bulkIds = useMemo(() => shown.filter((i) => live.selected.has(i.id)).map((i) => i.id), [shown, live])
  const clearSelection = (): void => setSelection(LIBRARY_SELECTION_EMPTY)
  const applyClick = (id: string, intent: 'toggle' | 'range'): void => {
    setSelection(librarySelectionAfter(shown.map((i) => i.id), live, id, intent))
  }

  // another tab starts from everything, as in a page that has just been opened
  const seen = useRef(tab)
  useEffect(() => {
    if (seen.current === tab) return
    seen.current = tab
    clear(); clearSelection(); setArchived(false); setActionError(null); setOpenJob(null); setMany(PAGE)
  }, [tab])

  const origin = useRef<string | null>(id ? 'library-search' : null)
  // PageView opens the library directly on the version history.
  const [historyEntry, setHistoryEntry] = useState(id)
  const open = (itemId: string, fromMenu = false) => {
    setHistoryEntry('')
    setOpenJob(null)
    origin.current = fromMenu ? `library-menu-${view}-${itemId}` : `library-open-${itemId}`
    openLibrary(itemId === id && !fromMenu ? '' : itemId)
  }
  const close = useCallback(() => openLibrary(''), [openLibrary])
  const deleted = (ids: string[]) => {
    const current = useStore.getState().openLibraryId
    if (current && ids.includes(current)) close()
    void refresh()
  }
  const job = openJob === null ? undefined : work.jobs.find((j) => j.key === openJob)
  const enter = (j: LibraryJob): void => { if (id) close(); setOpenJob(j.key === openJob ? null : j.key) }
  useLayoutEffect(() => {
    if (id) {
      document.querySelector<HTMLElement>('[data-testid="library-panel"] [data-col-head="colonna"] > button')?.focus()
    } else if (origin.current) {
      const button = document.querySelector<HTMLElement>(`[data-testid="${CSS.escape(origin.current)}"]`)
      const search = document.querySelector<HTMLElement>('[data-testid="library-search"]')
      const target = button ?? search ?? document.querySelector<HTMLElement>('[data-testid="library-panel"] button')
      target?.focus({ preventScroll: true })
      target?.scrollIntoView({ block: 'nearest' })
      origin.current = null
    }
  }, [id])
  const onItemOpen = (e: React.MouseEvent, i: LibraryItemInfo) => {
    const intent = tab === 'artifacts' ? libraryClickIntent(e) : 'open'
    if (intent === 'open') open(i.id)
    else applyClick(i.id, intent)
  }
  const aside = !!id || !!job
  useEffect(() => {
    if (!aside && !live.selected.size) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return
      if (e.target instanceof Element && e.target.closest('[role="menu"], [role="dialog"], [data-radix-popper-content-wrapper]')) return
      e.preventDefault()
      if (id) close()
      else if (job) setOpenJob(null)
      else clearSelection()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [aside, id, job, live.selected.size, close])

  const runBulk = async (action: LibraryAction, ids: string[] = bulkIds) => {
    setBulkConfirm(null)
    const errors = await runLibraryAction(api, ids, action)
    setActionError(errorTextOf(errors))
    clearSelection()
    if (action === 'delete') deleted(ids.filter((key) => !errors.some((error) => error.id === key)))
    else changed()
  }
  const toggleArchived = () => {
    setArchived((a) => !a)
    setActionError(null)
    clearSelection()
  }

  const nameWith = (i: LibraryItemInfo): React.ReactNode => <>
    {i.pinned && <Star className="mr-1 inline size-4 fill-current align-[-3px] text-muted-foreground" aria-label={t`Fissato`} />}
    {i.title}
    {i.tainted && <TriangleAlert className="ml-1 inline size-4 align-[-3px] text-destructive" aria-label={t`Proveniente da dati esterni`} />}
  </>
  const hintOf = (i: LibraryItemInfo): string => i.kind === 'document' ? t`${i.title}, versione ${i.currentVersion}` : i.kind === 'file' ? t`${i.title}, ${i.fileName} (${i.fileSize} byte)` : i.title
  const menuOf = (i: LibraryItemInfo, where: LibraryView): React.ReactNode => (
    <LibraryItemMenu
      item={i} where={where} onOpen={() => open(i.id, true)}
      onChanged={changed} onDeleted={() => deleted([i.id])} onError={setActionError}
      initialConfirmDelete={initial?.confirmDeleteId === i.id}
      initialRename={initial?.rename?.id === i.id ? initial.rename.title ?? i.title : undefined}
    />
  )
  const tick = (i: LibraryItemInfo): React.ReactNode => (
    <Checkbox className="size-4.5" checked={live.selected.has(i.id)} aria-label={t`Seleziona ${i.title}`} data-testid={`library-select-${i.id}`}
      onChange={(e) => applyClick(i.id, (e.nativeEvent as MouseEvent).shiftKey ? 'range' : 'toggle')} />
  )
  const choosing = live.selected.size > 0
  const card = (i: LibraryItemInfo): React.ReactNode => (
    <PageCard key={i.id} testId="library-card" dataId={i.id} openTestId={`library-open-${i.id}`} picture={<LibraryPreview item={i} />} name={nameWith(i)} hint={hintOf(i)}
      detail={`${nameOf(i.authorAgentId)} · ${when(i.updatedAt)}`} on={id === i.id} chosen={live.selected.has(i.id)} tick={tick(i)} choosing={choosing} corner={menuOf(i, 'grid')}
      onClick={(e) => onItemOpen(e, i)} onMouseDown={(e) => { if (libraryClickIntent(e) !== 'open') e.preventDefault() }} />
  )
  const row = (i: LibraryItemInfo): React.ReactNode => (
    <PageRow key={i.id} testId="library-row" dataId={i.id} openTestId={`library-open-${i.id}`} lead={tick(i)} choosing={choosing} mark={<PageThumb><LibraryPreview item={i} /></PageThumb>} name={nameWith(i)} hint={hintOf(i)}
      detail={<><KindWord item={i} /> · {nameOf(i.authorAgentId)}</>} when={when(i.updatedAt)} on={id === i.id || live.selected.has(i.id)}
      onClick={(e) => onItemOpen(e, i)} onMouseDown={(e) => { if (libraryClickIntent(e) !== 'open') e.preventDefault() }}
      {...(archived ? { end: <PanelButton data-testid={`library-restore-${i.id}`} onClick={() => void runBulk('restore', [i.id])}><Trans>Ripristina</Trans></PanelButton>, menu: menuOf(i, 'list') } : { menu: menuOf(i, 'list') })} />
  )
  /** The same thing among the recent ones, where the time is that of the day it stands under. */
  const recent = (i: LibraryItemInfo, at: string): React.ReactNode => (
    <PageRow key={i.id} testId="library-recent" dataId={i.id} openTestId={`library-open-${i.id}`} mark={<PageMark icon={File} />} name={nameWith(i)} hint={hintOf(i)} detail={<><KindWord item={i} /> · {nameOf(i.authorAgentId)}</>}
      picture={<PageThumb><LibraryPreview item={i} /></PageThumb>} when={at} on={id === i.id} onClick={(e) => onItemOpen(e, i)} />
  )
  const jobRow = (j: LibraryJob): React.ReactNode => <JobRow key={j.key} job={j} on={j.key === openJob} onClick={() => enter(j)} />
  const label = (l: LibraryGroup<unknown>['label']): string => typeof l === 'string' ? l : i18n._(l)

  const nothing = <PageEmpty testId="library-nothing" title={word ? t`Niente per «${q.trim()}»` : t`Niente con questi filtri`} end={<PanelButton data-testid="library-clear" onClick={clear}><Trans>Togli ricerca e filtri</Trans></PanelButton>}><Trans>Prova con altre parole, o togli i filtri.</Trans></PageEmpty>
  const write = mainAgent && <PanelButton onClick={() => { void useStore.getState().select(mainAgent.id).then(() => document.querySelector<HTMLElement>('[data-composer-input]')?.focus()) }}>{/^a/i.test(mainAgent.name) ? <Trans>Scrivi ad {mainAgent.name}</Trans> : <Trans>Scrivi a {mainAgent.name}</Trans>}</PanelButton>
  const itemsFailed = failed && <PanelAlert tone="bad" testId="library-failed" end={<PanelButton onClick={() => void refresh()}><Trans>Riprova</Trans></PanelButton>}><Trans>Non riesco a leggere gli artefatti</Trans></PanelAlert>
  const jobsFailed = work.failed && <PanelAlert tone="bad" testId="library-jobs-failed" end={<PanelButton onClick={work.again}><Trans>Riprova</Trans></PanelButton>}><Trans>Non riesco a leggere i lavori</Trans></PanelAlert>
  const routinesFailed = routines.failed && <PanelAlert tone="bad" end={<PanelButton onClick={() => void routines.again()}><Trans>Riprova</Trans></PanelButton>}><Trans>Non riesco a leggere le routine</Trans></PanelAlert>
  const waiting = <PanelWaiting label={t`Caricamento…`} />
  const problem = actionError !== null && <PanelAlert tone="bad" testId="library-error">{actionError}</PanelAlert>

  const recents = (): React.ReactNode => {
    if ((!work.read && !work.failed) || reading) return waiting
    const alive = jobs.filter((j) => j.group !== 'done')
    // a job that left something is already there as what it left
    const left = (j: LibraryJob): boolean => j.row.status === 'done' && made.some((i) => ownerOf(i.authorAgentId) === j.agentId && i.updatedAt >= j.row.startedAt && i.updatedAt <= j.row.at + 60_000)
    const over = [...made.map((item) => ({ at: item.updatedAt, item, job: null })), ...jobs.filter((j) => j.group === 'done' && !left(j)).map((job) => ({ at: job.row.at, item: null, job }))]
    if (word) {
      if (!made.length && !jobs.length && !routineRows.length) return nothing
      return <>
        {made.length > 0 && <PageGroup title={t`Artefatti`}>{made.slice(0, many).map((i) => recent(i, when(i.updatedAt)))}</PageGroup>}
        {jobs.length > 0 && <PageGroup title={t`Lavori`}>{jobs.slice(0, many).map(jobRow)}</PageGroup>}
        {routineRows.length > 0 && <PageGroup title={t`Routine`}>{routineRows.map((r) => <RoutineLine key={r.id} routine={r} bot={nameOf(r.agent_id)} again={routines.again} />)}</PageGroup>}
      </>
    }
    if (!alive.length && !over.length) return filtered ? nothing : failed || work.failed ? null
      : <PageEmpty testId="library-first" title={t`Qui trovi quello che fanno i bot`} end={write}><Trans>Lavori, documenti e tabelle arrivano da soli.</Trans></PageEmpty>
    over.sort((a, b) => b.at - a.at)
    return <>
      {alive.length > 0 && <PageGroup title={t`Adesso`} testId="library-now">{alive.map(jobRow)}</PageGroup>}
      {byDay(over.slice(0, many), (x) => x.at).map((g) => <PageGroup key={g.key} title={label(g.label)}>{g.items.map((x) => x.item ? recent(x.item, formatTime(x.at)) : jobRow(x.job!))}</PageGroup>)}
      {over.length > many && <PageRest onMore={() => setMany((n) => n + PAGE)} />}
    </>
  }

  const artifacts = (): React.ReactNode => {
    const empty = !failed && !uploadError && !reading && uploads !== null && !shown.length && !privateFiles.length
    return <>
      {archived && <PanelAlert testId="library-archived" end={<PanelButton data-testid="library-archived-back" onClick={toggleArchived}><Trans>Torna agli altri</Trans></PanelButton>}><Trans>Stai guardando gli archiviati</Trans></PanelAlert>}
      {bulkIds.length >= 2 && (
        <PanelAlert testId="library-bulk-bar" end={<>
          <PanelButton data-testid={archived ? 'library-bulk-restore' : 'library-bulk-archive'} onClick={() => void runBulk(archived ? 'restore' : 'archive')}>
            {archived ? <Trans>Ripristina</Trans> : <Trans>Archivia</Trans>}
          </PanelButton>
          <PanelButton danger data-testid="library-bulk-delete" onClick={() => setBulkConfirm({ ids: bulkIds })}><Trans>Elimina</Trans></PanelButton>
          <PanelIcon icon={X} label={t`Esci dalla selezione`} testId="library-selection-clear" onClick={clearSelection} />
        </>}><Text as="span" weight="medium"><Trans>{bulkIds.length} selezionati</Trans></Text></PanelAlert>
      )}
      {warn && <PanelAlert tone="care" testId="library-heavy"><Trans>La Libreria supera 2 GB. Puoi cancellare quello che non serve.</Trans></PanelAlert>}
      {itemsFailed}
      {uploadError && <PanelAlert tone="bad" end={<PanelButton onClick={() => { setUploadError(false); setRetryUploads((n) => n + 1) }}><Trans>Riprova</Trans></PanelButton>}><Trans>Non riesco a leggere i file della chat.</Trans></PanelAlert>}
      {!failed && !shown.length && (reading || (uploads === null && !uploadError)) && waiting}
      {empty && (filtered ? nothing
        : archived ? <PageEmpty testId="library-no-archived" title={t`Niente di archiviato`}><Trans>Quello che archivi si ritrova qui.</Trans></PageEmpty>
          : <PageEmpty testId="library-empty" title={t`Ancora nessun artefatto`}><Trans>Quello che i bot scrivono per te arriva qui.</Trans></PageEmpty>)}
      {shown.length > 0 && (view === 'grid' ? <PageGrid>{shown.slice(0, many).map(card)}</PageGrid> : <section>{shown.slice(0, many).map(row)}</section>)}
      {shown.length > many && <PageRest onMore={() => setMany((n) => n + PAGE)} />}
      {privateFiles.length > 0 && (
        <PageGroup title={t`File della chat`} testId="library-uploads">
          <FileRows rows={privateFiles.map(privateRow)} act={(row, action) => {
            const file = privateFiles.find((f) => f.root === row.message && 'index' in row.source && row.source.index === f.index)
            if (!file) return
            if (action === 'message') {
              openGroup(file.group, file.root)
              return
            }
            if (currentGroup !== file.group) openGroup(file.group)
            else openLibrary(null)
            useStore.setState({ fileIntent: { file, action } })
          }} />
        </PageGroup>
      )}
    </>
  }

  const jobList = (): React.ReactNode => !work.read ? (work.failed ? null : waiting)
    : !work.jobs.length ? <PageEmpty testId="library-no-jobs" title={t`Ancora nessun lavoro`} end={write}><Trans>Chiedi qualcosa a un bot: il lavoro compare qui, anche quando è finito.</Trans></PageEmpty>
    : !jobRows.length ? nothing
    : <>
      {jobGroups(jobRows.slice(0, many)).map((g) => <PageGroup key={g.key} title={label(g.label)} testId={`library-jobs-${g.key}`}>{g.items.map(jobRow)}</PageGroup>)}
      {jobRows.length > many && <PageRest onMore={() => setMany((n) => n + PAGE)} />}
    </>

  const noRoutines = routines.rows?.length === 0 && !routines.prepared.length
  const routineList = (): React.ReactNode => routines.rows === null ? (routines.failed ? null : waiting)
    : noRoutines ? <NoRoutines />
    : week ? <RoutineWeek rows={routineRows} />
    : !routineRows.length && !prepared.length ? nothing
    : <RoutineGroups rows={routineRows} prepared={prepared} nameOf={nameOf} again={routines.again} />

  const botFilter = <PageFilter label={t`Bot`} testId="library-filter-bot" value={author} onChange={setAuthor} options={[{ value: '', label: t`Tutti i bot` }, ...authors.map((a) => ({ value: a, label: nameOf(a) }))]} />
  const more = (items: React.ReactNode, testId: string): React.ReactNode => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><PanelIcon icon={Ellipsis} label={t`Altre azioni`} testId={testId} /></DropdownMenuTrigger>
      <DropdownMenuContent align="end">{items}</DropdownMenuContent>
    </DropdownMenu>
  )
  const bare = { recent: !filtered && work.read && !reading && !work.jobs.length && !made.length, artifacts: !filtered && !archived && !reading && !loading && !items.length && !privateFiles.length, jobs: work.read && !work.jobs.length, routines: noRoutines }[tab]
  const ends: Record<LibraryTab, React.ReactNode> = {
    recent: !bare && botFilter,
    // with nothing in sight the archive is still a click away
    artifacts: <>
      {!bare && <>
        <PageFilter<LibraryKindFilter> label={t`Tipo`} testId="library-filter-kind" value={kind} onChange={setKind} options={[{ value: '', label: t`Ogni tipo` }, { value: 'document', label: t`Pagine` }, { value: 'chart', label: t`Grafici` }, { value: 'file', label: t`File` }]} />
        {botFilter}
        <PageViews<LibraryView> label={t`Vista`} value={view} onChange={(v) => { setView(v); writeLibraryView(v) }} options={[{ value: 'grid', label: t`Griglia`, icon: LayoutGrid, testId: 'library-grid' }, { value: 'list', label: t`Elenco`, icon: List, testId: 'library-list' }]} />
      </>}
      {more(<DropdownMenuItem data-testid="library-filter-archived" onSelect={toggleArchived}>{archived ? <Trans>Torna agli altri</Trans> : <Trans>Mostra gli archiviati</Trans>}</DropdownMenuItem>, 'library-more')}
    </>,
    jobs: !bare && <>
      <PageFilter<JobFilter> label={t`Lavori`} testId="library-filter-jobs" value={jobFilter} onChange={setJobFilter} options={[
        { value: 'all', label: t`Tutti i lavori` }, { value: 'waiting', label: t`Aspettano te` }, { value: 'running', label: t`In corso` }, { value: 'failed', label: t`Non riusciti` }, { value: 'mine', label: t`Chiesti da te` }, { value: 'routines', label: t`Dalle routine` }
      ]} />
      {botFilter}
    </>,
    routines: !bare && routines.rows !== null && <>
      {botFilter}
      <PageViews<'list' | 'week'> label={t`Vista`} value={week ? 'week' : 'list'} onChange={(v) => setWeek(v === 'week')} options={[{ value: 'list', label: t`Elenco`, icon: List }, { value: 'week', label: t`Calendario`, icon: Calendar, testId: 'library-routines-week' }]} />
      {more(<DropdownMenuItem data-testid="library-routines-suggest" onSelect={() => useStore.getState().editRoutine('suggest')}><Trans>Suggerisci dalle chat</Trans></DropdownMenuItem>, 'library-routines-more')}
      <PanelButton primary className="ml-label-gap" data-testid="library-routine-new" onClick={() => useStore.getState().editRoutine('new')}><Trans>Nuova routine</Trans></PanelButton>
    </>
  }

  return (
    <WidePage<LibraryTab> title={t`Libreria`} testId="library-panel" value={tab} onChange={setTab} tabTestId={(x) => `library-tab-${x}`}
      tabs={[{ id: 'recent', label: t`Recenti` }, { id: 'artifacts', label: t`Artefatti` }, { id: 'jobs', label: t`Lavori` }, { id: 'routines', label: t`Routine` }]}
      search={<PageSearch label={t`Cerca nella Libreria`} value={q} onChange={setQ} testId="library-search" />} end={ends[tab]}
      detail={id ? (
        <LibraryItemView
          key={id} id={id} initial={initial} revision={revision} showHistory={historyEntry === id}
          onClose={close} onDeleted={() => deleted([id])} onChanged={() => void refresh()}
        />
      ) : job && <JobColumn key={job.key} job={job} onClose={() => setOpenJob(null)} />}>
      {problem}
      {tab === 'recent' ? <>{itemsFailed}{jobsFailed}{recents()}</>
        : tab === 'artifacts' ? artifacts()
        : tab === 'jobs' ? <>{jobsFailed}{jobList()}</>
        : <>{routinesFailed}{routineList()}</>}
      {bulkConfirm && (
        <LibraryDeleteDialog
          ids={bulkConfirm.ids}
          title={null}
          onConfirm={() => void runBulk('delete', bulkConfirm.ids)}
          onClose={() => setBulkConfirm(null)}
        />
      )}
    </WidePage>
  )
}

export function LibraryItemMenu({
  item, where, onChanged, onError, onDeleted, displayedVersion,
  onOpen, showOpen = true, showExport = true, className = '',
  initialConfirmDelete = false, initialRename
}: {
  item: LibraryItemInfo
  displayedVersion?: number
  where: 'grid' | 'list' | 'view' | 'page'
  onChanged(): void
  onError?(message: string): void
  onDeleted?(): void
  onOpen?(): void
  showOpen?: boolean
  showExport?: boolean
  className?: string
  initialConfirmDelete?: boolean
  initialRename?: string
}) {
  const { t } = useLingui()
  const [confirmDelete, setConfirmDelete] = useState(initialConfirmDelete)
  const [rename, setRename] = useState<string | null>(initialRename ?? null)
  const id = item.id
  const formats = exportFormatsOf(item)

  const f = formats.length === 1 ? formats[0]! : null

  const run = async (fn: () => Promise<unknown>): Promise<void> => {
    try {
      await fn()
      onChanged()
    } catch (e) {
      onError?.(e instanceof Error ? e.message : String(e))
    }
  }
  const saveRename = (): void => {
    const title = (rename ?? '').trim()
    setRename(null)

    if (!title || title === item.title) return
    void run(() => api.libraryRename(item.id, title))
  }
  const doDelete = async (): Promise<void> => {
    setConfirmDelete(false)
    const errors = await runLibraryAction(api, [item.id], 'delete')
    if (errors.length) { onError?.(errors[0]!.error); return }
    if (onDeleted) onDeleted()
    else onChanged()
  }

  return (
    <>
      <span className={className}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              icon
              size="sm"
              className="no-drag"
              aria-label={t`Altre azioni`}
              title={t`Altre azioni`}
              aria-haspopup="menu"
              data-testid={`library-menu-${where}-${id}`}
              data-id={id}
            >
              <Ellipsis className="size-4" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" data-testid={`library-menu-content-${where}-${id}`}>
            {showOpen && (
              <DropdownMenuItem data-testid={`library-menu-open-${id}`} onClick={onOpen}><Trans>Apri</Trans></DropdownMenuItem>
            )}
            <DropdownMenuItem data-testid={`library-menu-rename-${id}`} onClick={() => setRename(item.title)}><Trans>Rinomina</Trans></DropdownMenuItem>
            <DropdownMenuItem data-testid={`library-menu-pin-${id}`} onClick={() => void run(() => api.libraryPin(item.id, !item.pinned))}>
              {item.pinned ? <Trans>Sblocca</Trans> : <Trans>Fissa</Trans>}
            </DropdownMenuItem>
            {showExport && (formats.length > 1 ? (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger data-testid={`library-menu-export-${id}`}><Trans>Esporta</Trans></DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  {formats.map((f) => (
                    <DropdownMenuItem
                      key={f}
                      data-testid={`library-export-${f}-${id}`}
                      onClick={() => void api.libraryExport(item.id, f, displayedVersion ?? item.currentVersion).catch((e: unknown) => onError?.(e instanceof Error ? e.message : String(e)))}
                    >
                      {f}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            ) : (
              <DropdownMenuItem
                data-testid={`library-menu-export-${id}`}
                title={f === null ? undefined : t`Esporta in ~/Downloads/Homun (${f})`}
                onClick={() => void api.libraryExport(item.id, formats[0]!).catch((e: unknown) => onError?.(e instanceof Error ? e.message : String(e)))}
              >
                <Trans>Esporta</Trans>
              </DropdownMenuItem>
            ))}
            <DropdownMenuItem
              data-testid={item.archived === true ? `library-menu-restore-${id}` : `library-menu-archive-${id}`}
              onClick={() => void run(() => api.libraryArchive(item.id, item.archived !== true))}
            >
              {item.archived === true ? <Trans>Ripristina</Trans> : <Trans>Archivia</Trans>}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" data-testid={`library-menu-delete-${id}`} onClick={() => setConfirmDelete(true)}>
              <Trans>Elimina</Trans>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </span>
      {rename !== null && (
        <LibraryRenameDialog title={rename} onTitle={setRename} onConfirm={saveRename} onClose={() => setRename(null)} />
      )}
      {confirmDelete && (
        <LibraryDeleteDialog ids={[id]} title={item.title} onConfirm={() => void doDelete()} onClose={() => setConfirmDelete(false)} />
      )}
    </>
  )
}

function LibraryDeleteDialog({ ids, title, onConfirm, onClose }: {
  ids: string[]
  title: string | null
  onConfirm(): void
  onClose(): void
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent data-testid="library-delete-confirm">
        <DialogHeader>
          <DialogTitle>
            {title !== null ? <Trans>Eliminare «{title}»?</Trans> : <Trans>Eliminare {ids.length} voci?</Trans>}
          </DialogTitle>
          <DialogDescription className="text-left text-small">
            <Trans>Non si può annullare.</Trans>
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="secondary" data-testid="library-delete-confirm-cancel" onClick={onClose}>
            <Trans>Annulla</Trans>
          </Button>
          <Button variant="destructive" data-testid="library-delete-confirm-ok" onClick={onConfirm}>
            <Trans>Elimina</Trans>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function LibraryRenameDialog({ title, onTitle, onConfirm, onClose }: {
  title: string
  onTitle(title: string): void
  onConfirm(): void
  onClose(): void
}) {
  const { t } = useLingui()
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent data-testid="library-rename-dialog">
        <DialogHeader>
          <DialogTitle><Trans>Rinomina</Trans></DialogTitle>
        </DialogHeader>
        <Input
          aria-label={t`Nuovo titolo`}
          data-testid="library-rename-input"
          value={title}
          autoFocus
          onChange={(e) => onTitle(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onConfirm() } }}
        />
        <DialogFooter>
          <Button variant="secondary" data-testid="library-rename-cancel" onClick={onClose}>
            <Trans>Annulla</Trans>
          </Button>
          <Button data-testid="library-rename-save" onClick={onConfirm}>
            <Trans>Salva</Trans>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function LibraryItemView({ id, initial, revision, onClose, onChanged, onDeleted, showHistory }: {
  id: string
  initial?: LibraryPanelInitial
  revision: number
  onClose(): void
  onChanged(): void
  onDeleted(): void
  showHistory?: boolean
}) {
  const { t } = useLingui()
  const openLibrary = useStore((s) => s.openLibrary)
  const [item, setItem] = useState(initial?.items?.find((i) => i.id === id))
  const [content, setContent] = useState(initial?.content)
  const [version, setVersion] = useState(initial?.version ?? initial?.content?.versions.at(-1))
  const [history, setHistory] = useState(!!showHistory)
  const [docIds, setDocIds] = useState<Set<string>>(new Set())
  const [error, setError] = useState('')
  const [readError, setReadError] = useState('')
  const [receipt, setReceipt] = useState('')
  const [busy, setBusy] = useState(false)
  const [reading, setReading] = useState(!initial?.content)
  const [expanded, setExpanded] = useState(false)
  const reader = useRef<HTMLDivElement>(null)
  const request = useRef(0)
  const displayed = useRef<number | undefined>(version)
  const refresh = useCallback(async (v?: number) => {
    const current = ++request.current
    displayed.current = v
    setReading(true)
    setError('')
    setReceipt('')
    try {
      const rows = await api.libraryList(undefined, undefined, 'all')
      if (current !== request.current) return
      const it = rows.find((row) => row.id === id)
      setItem(it)
      if (!it) {
        setReadError(t`Documento non trovato.`)
        return
      }
      const result = await api.libraryGet(id, v)
      if (current !== request.current) return
      const number = v ?? Math.max(...result.versions)
      displayed.current = number
      setReadError('')
      setContent(result)
      setVersion(number)
      setDocIds(new Set(rows.map((row) => row.id)))
      void api.librarySeen(id, number).catch(() => undefined)
    } catch (e) {
      if (current === request.current) setReadError(e instanceof Error ? e.message : String(e))
    } finally {
      if (current === request.current) setReading(false)
    }
  }, [id, t])
  useEffect(() => {
    void refresh(displayed.current)
    return () => { request.current++ }
  }, [refresh, revision])
  const changed = () => {
    onChanged()
    void refresh(version)
  }
  const exportItem = async (format: string) => {
    if (busy || !item || !content) return
    const current = request.current
    setBusy(true)
    setReceipt('')
    setError('')
    try {
      const result = await api.libraryExport(id, format, item.kind === 'document' ? version : undefined)
      if (!result.ok) throw new Error()
      if (request.current === current) setReceipt(result.path)
    } catch {
      if (request.current === current) setError(t`Esportazione non riuscita. Riprova.`)
    } finally {
      setBusy(false)
    }
  }
  const restore = async () => {
    if (busy || !version) return
    setBusy(true)
    try {
      await api.libraryRestoreVersion(id, version)
      onChanged()
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const markdown = content?.content ?? ''
  const headings = useMemo(() => pageHeadings(markdown), [markdown])
  const title = item?.title ?? id
  const formats = item ? exportFormatsOf(item) : []
  const sizeOf = useComputerSize()
  const upTo = (at: number): string => {
    const day = new Date(at).toDateString()
    if (day === new Date().toDateString()) return t`oggi`
    if (day === new Date(Date.now() - 86_400_000).toDateString()) return t`ieri`
    const date = formatDate(at, { day: 'numeric', month: 'long' })
    return t`il ${date}`
  }
  const exportButton = (
    <Button
      variant="ghost" size="sm" icon className="no-drag" disabled={!content || busy || reading || !!readError}
      aria-label={t`Esporta`} title={t`Esporta`} data-testid="page-export"
      onClick={formats.length === 1 ? () => void exportItem(formats[0]!) : undefined}
    >
      <Icon icon={ArrowDownToLine} />
    </Button>
  )
  return (
    <DetailColumn
      testId="page-view" chiudi={t`Chiudi la colonna`} onClose={onClose}
      foot={!readError && item && version != null && content?.kind === 'document' && <AskBot key={version} item={item} version={version} />}
      titolo={
        <span className="flex items-center gap-1">
          {item?.pinned && <Star className="size-4 shrink-0 fill-current text-muted-foreground" aria-label={t`Fissato`} />}
          <Text as="span" truncate className="flex-1" title={title} testId="page-title-pill">{title}</Text>
          {item && (
            <>
              {formats.length === 1 ? exportButton : (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>{exportButton}</DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {formats.map((format) => (
                      <DropdownMenuItem key={format} data-testid={`library-view-export-${format}`} onClick={() => void exportItem(format)}>{format}</DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <LibraryItemMenu item={item} where="view" showOpen={false} showExport={false}
                onChanged={changed} onError={setError} onDeleted={onDeleted} />
            </>
          )}
        </span>
      }
    >
      {readError ? (
        <PanelAlert tone="bad" end={<PanelButton disabled={reading} onClick={() => void refresh(displayed.current)}><Trans>Riprova</Trans></PanelButton>}>{readError}</PanelAlert>
      ) : !item || !content || version == null ? (
        <PanelWaiting label={t`Caricamento…`} />
      ) : (
        <>
          {item.archived && (
            <PanelAlert icon={Archive} testId="page-archived-notice" end={
              <PanelButton data-testid="page-restore"
                onClick={() => void api.libraryArchive(id, false).then(changed).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))}>
                <Trans>Ripristina</Trans>
              </PanelButton>
            }>
              <Trans>Archiviato: non compare in Libreria</Trans>
            </PanelAlert>
          )}
          {item.tainted && <PanelAlert tone="care" testId="page-tainted"><Trans>Contiene testo preso da fuori</Trans></PanelAlert>}
          {error && <PanelAlert tone="bad">{error}</PanelAlert>}
          {receipt && <PanelAlert sign="done" testId="page-export-path">{receipt}</PanelAlert>}
          <PanelHeading title={title} hint={id} testId="page-title">
            {content.kind === 'document' ? (
              <PanelLine testId="page-version" expanded={history} disabled={busy || reading} onClick={() => setHistory(!history)}>
                {version === item.currentVersion
                  ? <Trans>Versione {version}, aggiornata {upTo(item.updatedAt)} da {content.authorName}</Trans>
                  : <Trans>Versione {version} di {content.authorName}</Trans>}
              </PanelLine>
            ) : content.kind === 'file' && item.fileName ? `${item.fileName}, ${sizeOf(item.fileSize ?? 0)}` : content.authorName}
          </PanelHeading>
          {reading && <Text role="status" tone="muted"><Trans>Caricamento…</Trans></Text>}
          {history && content.kind === 'document' && (
            <PanelChoices label={t`Versioni`} value={version} disabled={busy || reading} onChange={(v) => void refresh(v)}
              options={content.versions.map((v) => ({ value: v, label: `v${v}` }))}
              end={version < Math.max(...content.versions) && (
                <PanelButton disabled={busy || reading} title={t`Diventa una versione nuova: le altre restano`} onClick={() => void restore()}><Trans>Ripristina v{version}</Trans></PanelButton>
              )} />
          )}
          {content.kind === 'document' && (
            <>
              {headings.length >= 4 && (
                <nav aria-label={t`In questa pagina`} data-testid="page-toc">
                  <Row wrap>
                    <Text size="small" tone="muted"><Trans>In questa pagina</Trans></Text>
                    {headings.length > 12 && !expanded && (
                      <Button variant="ghost" data-testid="page-toc-all" onClick={() => setExpanded(true)}>
                        <Trans>Mostra tutti ({headings.length})</Trans>
                      </Button>
                    )}
                  </Row>
                  <Stack gap="none">
                    {(expanded ? headings : headings.slice(0, 12)).map((h) => (
                      <Button key={h.id} variant="ghost" data-testid="page-toc-item"
                        className={cn('justify-start px-2', h.level === 3 && 'pl-4')}
                        onClick={() => reader.current?.querySelector(`#${CSS.escape(h.id)}`)?.scrollIntoView({ block: 'start' })}>
                        <Text as="span" truncate>{h.text}</Text>
                      </Button>
                    ))}
                  </Stack>
                </nav>
              )}
              <div ref={reader}>
                <Stack className="[&>details]:order-last [&>details]:text-muted-foreground [&_th]:text-body [&_th]:py-item-pad [&_td]:min-w-0 [&_td]:ps-0 [&_td]:pe-btn-inset [&_th]:ps-0 [&_th]:pe-btn-inset">
                  <PageReader key={version} id={id} version={version}>
                    <DocumentBody markdown={pageBody(markdown, title)} typography="page" headingIds={headings.map((h) => h.id)}
                      onOpenDoc={openLibrary} docExists={(key) => docIds.has(key)} />
                  </PageReader>
                </Stack>
              </div>
            </>
          )}
          {content.kind === 'chart' && <ChartBody content={content} />}
          {content.kind === 'file' && (content.fileBase64
            ? <img className="max-w-full" src={`data:${content.fileMime};base64,${content.fileBase64}`} alt={title} />
            : (
              <>
                <Text tone="muted"><Trans>Esportalo per vederlo.</Trans></Text>
                <PanelButton className="self-start" disabled={busy} onClick={() => void exportItem(formats[0]!)}><Trans>Esporta</Trans></PanelButton>
              </>
            ))}
        </>
      )}
    </DetailColumn>
  )
}

function AskBot({ item, version }: { item: LibraryItemInfo; version: number }) {
  const { t } = useLingui()
  const bot = useStore((s) => {
    const author = s.agents.find((a) => a.id === item.authorAgentId)
    return (author?.parentId ? s.agents.find((a) => a.id === author.parentId) : author) ?? s.agents[0]
  })
  const send = useStore((s) => s.send)
  const select = useStore((s) => s.select)
  const [text, setText] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle')
  if (!bot) return null
  const submit = async () => {
    if (!text.trim() || state === 'sending') return
    setState('sending')
    try {
      await send(bot.id, text, undefined, { id: item.id, version })
      setText('')
      setState('sent')
    } catch {
      setState('failed')
    }
  }
  return (
    <Stack gap="tight" className="px-3 pt-2 pb-side-group">
      {state === 'failed' && <Text tone="destructive" role="alert"><Trans>Invio non riuscito. Riprova.</Trans></Text>}
      {state === 'sent' && (
        <Row role="status">
          <Text tone="muted"><Trans>Messaggio inviato a {bot.name}.</Trans></Text>
          <Button variant="ghost" onClick={() => void select(bot.id)}><Trans>Apri la chat</Trans></Button>
        </Row>
      )}
      <ComposerLine aria-label={t`Chiedi a ${bot.name}`} placeholder={t`Chiedi a ${bot.name} di cambiarlo`}
        value={text} disabled={state === 'sending'} data-testid="library-request"
        onChange={(e) => { setText(e.target.value); setState('idle') }}
        onSend={() => void submit()}
        send={{ label: t`Invia`, disabled: state === 'sending' || !text.trim(), testId: 'library-send' }} />
    </Stack>
  )
}

function ChartBody({ content }: { content: LibraryContentInfo }) {
  const { t } = useLingui()
  if (content.svg) return <img className="max-w-full" src={svgDataUrl(content.svg)} alt={t`grafico`} />
  return <InlineChart lang="mermaid" source={content.content ?? ''} />
}
