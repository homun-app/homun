import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { Archive, BarChart3, Star, TriangleAlert, Undo2 } from 'lucide-react'
import type { ChatFile } from '../../../shared/attachments'
import type { LibraryItemInfo, LibraryContentInfo, SandbotApi } from '../../../shared/types'
import { privateRow } from '../lib/chat-files'
import { formatDate } from '../lib/i18n'
import {
  libraryRows, libraryListArgs, libraryClickIntent, librarySelectionAfter, librarySelectionVisible,
  LIBRARY_SELECTION_EMPTY, type LibraryKindFilter, type LibrarySelection
} from '../lib/library-view'
import { pageBody, pageHeadings, previewLines } from '../lib/page-view'
import { cn } from '../lib/utils'
import { api, useStore } from '../store'
import { DocumentBody, InlineChart, svgDataUrl } from './DocumentMarkdown'
import { PageReader } from './PageReader'
import { Button } from './ui/button'
import { Card } from './ui/card'
import { FileRows } from './ui/chat-files'
import { Checkbox } from './ui/checkbox'
import { DetailColumn } from './ui/detail-column'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub,
  DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger
} from './ui/dropdown-menu'
import { EmptyState } from './ui/empty-state'
import { ArrowDownToLine, ArrowUp, Ellipsis, X } from './ui/glyphs'
import { Grid } from './ui/grid'
import { Icon } from './ui/icon'
import { Input } from './ui/input'
import { Notice } from './ui/notice'
import { PageHeader } from './ui/page-header'
import { PageShell } from './ui/page-shell'
import { Row } from './ui/row'
import { SearchField } from './ui/search-field'
import { Segmented } from './ui/segmented'
import { Select } from './ui/select'
import { Stack } from './ui/stack'
import { Text } from './ui/text'
import { Textarea } from './ui/textarea'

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

/** What an item looks like, small: also in the right column of a team. */
export function LibraryPreview({ item }: { item: Pick<LibraryItemInfo, 'id' | 'kind' | 'title' | 'updatedAt'> & Partial<LibraryItemInfo> }) {
  const { t } = useLingui()
  const [preview, setPreview] = useState<{ table?: boolean; text?: string; svg?: string }>({})
  useEffect(() => {
    if (item.kind !== 'document' && item.chartKind !== 'vega-lite') return
    let live = true
    void api.libraryGet(item.id).then((content) => {
      if (!live) return
      const md = content.content ?? ''
      setPreview(content.kind === 'chart' ? { svg: content.svg ?? undefined } : {
        table: /^\s*\|?\s*:?-+:?\s*\|\s*:?-+/m.test(md),
        text: previewLines(md, item.title).join('\n')
      })
    }).catch(() => { if (live) setPreview({}) })
    return () => { live = false }
  }, [item.id, item.kind, item.chartKind, item.updatedAt, item.title])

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
      <rect width="140" height="84" fill="var(--muted)" />
      <rect x="24" y="12" width="92" height="80" rx="4" fill="var(--background)" stroke="var(--input)" />
      <rect x="32" y="21" width={table ? 46 : 38} height="5" rx="2" fill="var(--muted-foreground)" />
      {table ? [36, 48, 60, 72].map((y) => (
        <g key={y} fill="var(--muted-foreground)" fillOpacity=".4">
          <path d={`M32 ${y}h76`} stroke="var(--input)" />
          <rect x="32" y={y + 4} width="22" height="3" rx="1.5" />
          <rect x="66" y={y + 4} width="14" height="3" rx="1.5" {...(y === 36 && { fill: 'var(--primary)', fillOpacity: 1 })} />
          <rect x="92" y={y + 4} width="14" height="3" rx="1.5" />
        </g>
      )) : [74, 68, 76, 50, 72, 64].map((width, i) => (
        <rect key={i} x="32" y={34 + i * 8} width={width} height="3" rx="1.5" fill="var(--muted-foreground)" fillOpacity=".32" />
      ))}
    </svg>
  )
}

function LibraryList({ id, initial }: { id: string; initial?: LibraryPanelInitial }) {
  const { t } = useLingui()
  const agents = useStore((s) => s.agents)
  const openLibrary = useStore((s) => s.openLibrary)
  const openGroup = useStore((s) => s.openGroup)
  const currentGroup = useStore((s) => s.openGroupId)
  const [view, setView] = useState<LibraryView>(initial?.view ?? readLibraryView)
  const [kind, setKind] = useState<LibraryKindFilter>('')
  const [author, setAuthor] = useState('')
  const [q, setQ] = useState(initial?.query ?? '')
  const [archived, setArchived] = useState(initial?.archived ?? false)
  const [items, setItems] = useState<LibraryItemInfo[]>(initial?.items ?? [])
  const [loading, setLoading] = useState(!initial?.items)
  const [loadedQuery, setLoadedQuery] = useState(q)
  const [failed, setFailed] = useState(false)
  const [warn, setWarn] = useState(false)
  const [uploads, setUploads] = useState<ChatFile[] | null>(initial?.uploads ?? (initial?.items ? [] : null))
  const [uploadError, setUploadError] = useState(false)
  const [retryUploads, setRetryUploads] = useState(0)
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
  const privateFiles = archived || author || (kind && kind !== 'file') ? [] :
    (uploads ?? []).filter((item) => item.file.name.toLowerCase().includes(q.trim().toLowerCase()))
  const shown = useMemo(() => libraryRows(items, author, kind, archived), [items, author, kind, archived])
  const authors = new Set(items.filter((i) => !!i.archived === archived).map((i) => i.authorAgentId))
  if (author) authors.add(author)
  const nameOf = (key: string) => agents.find((a) => a.id === key)?.name ?? key
  const filtered = Boolean(q.trim() || author || kind)
  const empty = !failed && !uploadError && !loading && uploads !== null && !shown.length && !privateFiles.length
  const firstUse = empty && loadedQuery === q && !archived && !filtered && !id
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

  const origin = useRef<string | null>(id ? 'library-search' : null)
  // PageView opens the library directly on the version history.
  const [historyEntry, setHistoryEntry] = useState(id)
  const open = (itemId: string, fromMenu = false) => {
    setHistoryEntry('')
    origin.current = fromMenu ? `library-menu-${view}-${itemId}` : `library-open-${itemId}`
    openLibrary(itemId)
  }
  const close = useCallback(() => openLibrary(''), [openLibrary])
  const deleted = (ids: string[]) => {
    const current = useStore.getState().openLibraryId
    if (current && ids.includes(current)) close()
    void refresh()
  }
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
    const intent = libraryClickIntent(e)
    if (intent === 'open') open(i.id)
    else applyClick(i.id, intent)
  }
  useEffect(() => {
    if (!id && !live.selected.size) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return
      if (e.target instanceof Element && e.target.closest('[role="menu"], [role="dialog"], [data-radix-popper-content-wrapper]')) return
      e.preventDefault()
      if (id) close()
      else clearSelection()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [id, live.selected.size, close])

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

  const grid = view === 'grid'
  const today = new Date().toDateString()
  const entries = shown.map((i) => {
    const selected = live.selected.has(i.id)
    const date = new Date(i.updatedAt).toDateString() === today
      ? t`oggi` : formatDate(i.updatedAt, { day: 'numeric', month: 'short' })
    const bot = nameOf(i.authorAgentId)
    const information = i.kind === 'document'
      ? t`Pagina, versione ${i.currentVersion}`
      : i.kind === 'chart' ? t`Grafico` : t`File: ${i.fileName} (${i.fileSize} byte)`
    const reveal = 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100'
    return (
      <Stack
        key={i.id} gap="none" testId={grid ? 'library-card' : 'library-row'} data-id={i.id}
        className={cn('group relative', grid ? 'rounded-menu' : 'rounded-field', selected && 'ring-2 ring-primary')}
      >
        <Button
          variant="ghost"
          className={cn('h-auto w-full justify-start whitespace-normal text-start', DOC_CARD.focus, grid
            ? 'flex-col items-stretch gap-0 overflow-hidden rounded-menu border-input p-0'
            : 'gap-row-gap rounded-field border-0 px-3 py-item-pad')}
          data-testid={`library-open-${i.id}`}
          aria-expanded={id === i.id}
          title={information}
          onClick={(e) => onItemOpen(e, i)}
          onMouseDown={(e) => { if (libraryClickIntent(e) !== 'open') e.preventDefault() }}
        >
          <Text as="span" className={grid ? 'block w-full' : 'w-12 shrink-0 overflow-hidden rounded-control border border-input'}>
            <LibraryPreview item={i} />
          </Text>
          <Text as="span" className={grid ? 'block border-t border-border px-3 py-item-pad' : 'flex-1'}>
            <Text as="span" size={grid ? 'body' : 'chat'} weight="medium" className="flex items-center gap-1">
              {i.pinned && <Star className="size-4 shrink-0 fill-current text-muted-foreground" aria-label={t`Fissato`} />}
              <Text as="span" size="inherit" truncate title={i.title}>{i.title}</Text>
              {i.tainted && (
                <Text as="span" size="small" tone="destructive" className="flex shrink-0 items-center gap-1" title={t`Proveniente da dati esterni`}>
                  <TriangleAlert className="size-4" aria-hidden="true" />
                  <Trans>esterno</Trans>
                </Text>
              )}
            </Text>
            <Text as="span" size={grid ? 'small' : 'body'} tone="muted" truncate className="block">
              {grid ? <Trans>{bot}, {date}</Trans> : bot}
            </Text>
          </Text>
          {!grid && (
            <Text as="span" size="small" tone="muted" title={formatDate(i.updatedAt)} className="shrink-0 group-hover:mr-10 group-focus-within:mr-10 [@media(hover:none)]:mr-10">
              {date}
            </Text>
          )}
        </Button>
        {!grid && (
          <Checkbox
            className={cn('absolute top-1/2 left-4 size-4 -translate-y-1/2', !live.selected.size && reveal)}
            checked={selected}
            aria-label={t`Seleziona ${i.title}`}
            data-testid={`library-select-${i.id}`}
            onChange={(e) => applyClick(i.id, (e.nativeEvent as MouseEvent).shiftKey ? 'range' : 'toggle')}
          />
        )}
        <LibraryItemMenu
          item={i} where={view} onOpen={() => open(i.id, true)}
          className={cn('absolute right-2', grid ? 'top-2' : 'top-1/2 -translate-y-1/2', reveal)}
          onChanged={changed} onDeleted={() => deleted([i.id])} onError={setActionError}
          initialConfirmDelete={initial?.confirmDeleteId === i.id}
          initialRename={initial?.rename?.id === i.id ? initial.rename.title ?? i.title : undefined}
        />
      </Stack>
    )
  })

  return (
    <PageShell
      width="wide" testId="library-panel" contentClassName="flex flex-col gap-5"
      header={
        <PageHeader
          back={{ onClick: () => openLibrary(null), label: t`Torna alla chat`, testId: 'library-back' }}
          title={<Trans>Libreria</Trans>}
          actions={
            <Button
              variant="ghost" className="no-drag aria-pressed:bg-secondary" aria-pressed={archived}
              data-testid="library-filter-archived" onClick={toggleArchived}
            >
              <Trans>Archiviati</Trans>
            </Button>
          }
        />
      }
      // A stable area keeps scroll position and the original focus target when the column closes.
      panel={id ? (
        <LibraryItemView
          key={id} id={id} initial={initial} revision={revision} showHistory={historyEntry === id}
          onClose={close} onDeleted={() => deleted([id])} onChanged={() => void refresh()}
        />
      ) : null}
    >
      {!firstUse && (
        <Row wrap gap="tight">
          <SearchField value={q} onChange={setQ} placeholder={t`Cerca per titolo`} ariaLabel={t`Cerca per titolo`}
            testId="library-search" className="min-w-45 flex-1" />
          <Select aria-label={t`Bot`} value={author} onChange={(e) => setAuthor(e.target.value)}
            data-testid="library-filter-bot" className="w-auto max-w-full shrink-0">
            <option value="">{t`Tutti i bot`}</option>
            {[...authors].map((a) => <option key={a} value={a}>{nameOf(a)}</option>)}
          </Select>
          <Select aria-label={t`Tipo`} value={kind} onChange={(e) => setKind(e.target.value as LibraryKindFilter)}
            data-testid="library-filter-kind" className="w-auto max-w-full shrink-0">
            <option value="">{t`Tutti i tipi`}</option>
            <option value="document">{t`Pagine`}</option>
            <option value="chart">{t`Grafici`}</option>
            <option value="file">{t`File`}</option>
          </Select>
          <Segmented<LibraryView>
            label={t`Vista`} options={[
              { value: 'grid', label: t`Griglia`, testId: 'library-grid' },
              { value: 'list', label: t`Elenco`, testId: 'library-list' }
            ]}
            value={view} onChange={(v) => { setView(v); writeLibraryView(v) }}
          />
        </Row>
      )}
      {bulkIds.length >= 2 && (
        <Row wrap
          role="region"
          aria-label={t`Azioni sulle voci selezionate`}
          data-testid="library-bulk-bar"
          className="rounded-menu border border-input px-3 py-2"
        >
          <Text as="span" weight="medium" shrink={false}><Trans>{bulkIds.length} selezionati</Trans></Text>
          <span className="min-w-2 flex-1" />
          <Button
            variant="secondary"
            size="sm"
            data-testid={archived ? 'library-bulk-restore' : 'library-bulk-archive'}
            onClick={() => void runBulk(archived ? 'restore' : 'archive')}
          >
            {archived ? <Trans>Ripristina</Trans> : <Trans>Archivia</Trans>}
          </Button>
          <Button variant="destructive" size="sm" data-testid="library-bulk-delete" onClick={() => setBulkConfirm({ ids: bulkIds })}>
            <Trans>Elimina</Trans>
          </Button>
          <Button
            variant="ghost"
            icon
            size="sm"
            aria-label={t`Esci dalla selezione`}
            title={t`Esci dalla selezione`}
            data-testid="library-selection-clear"
            onClick={clearSelection}
          >
            <X className="size-4" aria-hidden="true" />
          </Button>
        </Row>
      )}
      {actionError !== null && <Text role="alert" tone="destructive" testId="library-error">{actionError}</Text>}
      {warn && (
        <Notice tone="destructive" fill icon={<TriangleAlert className="size-4" aria-hidden="true" />}>
          <Trans>La libreria supera 2 GB: valuta cosa cancellare (nessun blocco automatico).</Trans>
        </Notice>
      )}
      {failed && (
        <Row wrap role="alert">
          <Text tone="destructive"><Trans>Non riesco a leggere la libreria</Trans></Text>
          <Button variant="secondary" onClick={() => void refresh()}><Trans>Riprova</Trans></Button>
        </Row>
      )}
      {uploadError && (
        <Row wrap role="alert">
          <Text tone="destructive"><Trans>Non riesco a leggere i file della chat.</Trans></Text>
          <Button variant="secondary" onClick={() => { setUploadError(false); setRetryUploads((n) => n + 1) }}>
            <Trans>Riprova</Trans>
          </Button>
        </Row>
      )}
      {((!failed && loading) || (uploads === null && !uploadError)) && !shown.length && (
        <Text role="status" tone="muted"><Trans>Caricamento…</Trans></Text>
      )}
      {empty && (filtered
        ? <EmptyState titolo={t`Nessun risultato`} frase={t`Prova a cambiare la ricerca o i filtri.`} />
        : archived
          ? <EmptyState titolo={t`Nessun documento archiviato.`} />
          : <EmptyState titolo={t`Ancora nessun documento`} frase={t`Quello che i bot scrivono per te arriva qui.`} />
      )}
      {entries.length > 0 && (grid
        ? <Grid className="grid-cols-[repeat(auto-fill,minmax(min(100%,calc(var(--spacing)*50)),1fr))] gap-side-group">{entries}</Grid>
        : <Stack gap="none" className="gap-1">{entries}</Stack>
      )}
      {privateFiles.length > 0 && (
        <section aria-label={t`File della chat`}>
          <Text as="h2" tone="muted"><Trans>File della chat</Trans></Text>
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
        </section>
      )}
      {bulkConfirm && (
        <LibraryDeleteDialog
          ids={bulkConfirm.ids}
          title={null}
          onConfirm={() => void runBulk('delete', bulkConfirm.ids)}
          onClose={() => setBulkConfirm(null)}
        />
      )}
    </PageShell>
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
            <DropdownMenuSeparator />
            <DropdownMenuItem
              data-testid={item.archived === true ? `library-menu-restore-${id}` : `library-menu-archive-${id}`}
              onClick={() => void run(() => api.libraryArchive(item.id, item.archived !== true))}
            >
              {item.archived === true ? <Trans>Ripristina</Trans> : <Trans>Archivia</Trans>}
            </DropdownMenuItem>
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
      testId="page-view" chiudi={t`Chiudi il pannello`} onClose={onClose}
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
        <Stack role="alert">
          <Text tone="destructive">{readError}</Text>
          <Row gap="tight">
            <Button variant="secondary" disabled={reading} onClick={() => void refresh(displayed.current)}><Trans>Riprova</Trans></Button>
            <Button variant="ghost" onClick={onClose}><Trans>Torna alla lista</Trans></Button>
          </Row>
        </Stack>
      ) : !item || !content || version == null ? (
        <Text tone="muted" role="status"><Trans>Caricamento…</Trans></Text>
      ) : (
        <Stack className={cn('px-1 pt-1', content.kind === 'document' && 'min-h-[calc(100dvh-var(--spacing-col-head)-var(--spacing)*4)] -mb-6')}>
          <Text as="h2" size="title" weight="semibold" className="wrap-anywhere" title={id} testId="page-title">{title}</Text>
          {reading && <Text role="status" tone="muted"><Trans>Caricamento…</Trans></Text>}
          {content.kind === 'document' ? (
            <Button
              variant="ghost" data-testid="page-version" aria-expanded={history} disabled={busy || reading}
              className="h-auto self-start border-0 p-0 text-start whitespace-normal" onClick={() => setHistory(!history)}
            >
              <Text as="span" size="small" tone="muted">
                {version === item.currentVersion
                  ? <Trans>Versione {version}, aggiornata il {formatDate(item.updatedAt, { day: 'numeric', month: 'long' })} da {content.authorName}</Trans>
                  : <Trans>Versione {version} di {content.authorName}</Trans>}
              </Text>
            </Button>
          ) : <Text tone="muted" size="small">{content.authorName}</Text>}
          {history && content.kind === 'document' && (
            <Row wrap gap="tight">
              <Text size="small" tone="muted"><Trans>Versioni</Trans></Text>
              {content.versions.map((v) => (
                <Button key={v} variant="ghost" aria-pressed={version === v} disabled={busy || reading}
                  className="px-2 aria-pressed:bg-secondary" onClick={() => void refresh(v)}>
                  <Trans>v{v}</Trans>
                </Button>
              ))}
              {version < Math.max(...content.versions) && (
                <Button variant="secondary" disabled={busy || reading} onClick={() => void restore()}>
                  <Undo2 className="size-4" aria-hidden="true" />
                  <Trans>Ripristina v{version} come nuova versione</Trans>
                </Button>
              )}
            </Row>
          )}
          {receipt && <Text role="status" size="small" className="break-all" testId="page-export-path">{receipt}</Text>}
          {error && <Text role="alert" tone="destructive">{error}</Text>}
          {item.tainted && (
            <Notice tone="destructive" fill icon={<TriangleAlert className="size-4" aria-hidden="true" />} testId="page-tainted">
              <Trans>Proveniente da dati esterni</Trans>
            </Notice>
          )}
          {item.archived && (
            <Notice fill icon={<Archive className="size-4" aria-hidden="true" />} testId="page-archived-notice" action={
              <Button variant="secondary" data-testid="page-restore"
                onClick={() => void api.libraryArchive(id, false).then(changed).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))}>
                <Trans>Ripristina</Trans>
              </Button>
            }>
              <Trans>Archiviata: non compare in Libreria finché non la ripristini.</Trans>
            </Notice>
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
              <AskBot key={version} item={item} version={version} />
            </>
          )}
          {content.kind === 'chart' && <ChartBody content={content} />}
          {content.kind === 'file' && (
            <>
              <Text tone="muted" size="small">
                <Trans>File: {item.fileName} ({item.fileSize} byte)</Trans>
              </Text>
              {content.fileBase64
                ? <img className="max-w-full" src={`data:${content.fileMime};base64,${content.fileBase64}`} alt={title} />
                : <Text><Trans>Esportalo per vederlo.</Trans></Text>}
            </>
          )}
        </Stack>
      )}
    </DetailColumn>
  )
}

function AskBot({ item, version }: { item: LibraryItemInfo; version: number }) {
  const { t } = useLingui()
  const bot = useStore((s) => s.agents.find((a) => a.id === (s.openGroupId || !s.activeId ? item.authorAgentId : s.activeId)))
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
    <Stack gap="tight" className="sticky bottom-0 -mx-2 mt-auto bg-background pt-2 pb-5">
      {state === 'failed' && <Text tone="destructive" role="alert"><Trans>Invio non riuscito. Riprova.</Trans></Text>}
      {state === 'sent' && (
        <Row role="status">
          <Text tone="muted"><Trans>Messaggio inviato a {bot.name}.</Trans></Text>
          <Button variant="ghost" onClick={() => void select(bot.id)}><Trans>Apri la chat</Trans></Button>
        </Row>
      )}
      <Card padding="none" className="flex items-center gap-2 bg-popover p-2 pl-4 focus-within:border-ring">
        <Textarea rows={1} aria-label={t`Chiedi a ${bot.name}`} placeholder={t`Chiedi a ${bot.name} di cambiarlo`}
          className="min-h-0 flex-1 resize-none border-0 p-0" value={text} disabled={state === 'sending'}
          data-testid="library-request"
          onChange={(e) => { setText(e.target.value); setState('idle') }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void submit()
            }
          }}
        />
        <Button icon disabled={state === 'sending'} aria-label={t`Invia`} data-testid="library-send" onClick={() => void submit()}>
          <Icon icon={ArrowUp} />
        </Button>
      </Card>
    </Stack>
  )
}

function ChartBody({ content }: { content: LibraryContentInfo }) {
  const { t } = useLingui()
  if (content.svg) return <img className="max-w-full" src={svgDataUrl(content.svg)} alt={t`grafico`} />
  return <InlineChart lang="mermaid" source={content.content ?? ''} />
}
