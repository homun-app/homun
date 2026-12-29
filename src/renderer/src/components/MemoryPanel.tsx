// The memory of a bot, a page of Settings on the mockups approved on 27 December 2026: search, whose
// notes, their state, and one row for each with what you can do. Everything that is not needed
// every day (which notes the bot always has at hand, the search model, the copies) is under Advanced.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import type { MemoryNoteDetail, MemoryNoteInfo, MemoryOverview, MemorySearchHitInfo } from '../../../shared/types'
import { formatDate, i18n as activeI18n } from '../lib/i18n'
import { api, useStore } from '../store'
import { MemoryEngineNotice, MemoryNotice } from './MemoryEngineNotice'
import type { MemoryNoticeState } from './MemoryEngineNotice'
import { SettingsAdvanced } from './settings/SettingsAdvanced'
import { SettingsGroup } from './settings/SettingsGroup'
import { SettingsPage } from './settings/SettingsPage'
import { FIELD_ROW_CLS, SettingsNote, SettingsRow } from './settings/SettingsRow'
import { Button } from './ui/button'
import { Card } from './ui/card'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './ui/dropdown-menu'
import { EmptyState } from './ui/empty-state'
import { Ellipsis } from './ui/glyphs'
import { Icon } from './ui/icon'
import { SearchField } from './ui/search-field'
import { Segmented } from './ui/segmented'
import { Select } from './ui/select'
import { Text } from './ui/text'
import { Textarea } from './ui/textarea'

type Owner = 'all' | 'bot' | 'user'
type Tier = 'all' | 'core' | 'log'
type Status = 'active' | 'quarantined' | 'deleted'
/** A note of the list, or a result of the search, whose body is only an extract. */
type Item = MemoryNoteInfo | MemorySearchHitInfo

const PAGE = 200

function fmtBytes(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)} GB`
  if (n >= 1_000_000) return `${Math.round(n / 1_000_000)} MB`
  return `${Math.round(n / 1000)} kB`
}

/** «oggi», «ieri», «12 dicembre», with the year when it is another one. */
function dayOf(iso: string): string {
  const at = new Date(iso)
  const now = new Date()
  const start = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const ago = Math.round((start(now) - start(at)) / 86_400_000)
  if (ago === 0) return activeI18n._(msg`oggi`)
  if (ago === 1) return activeI18n._(msg`ieri`)
  return formatDate(at, { day: 'numeric', month: 'long', ...(at.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) })
}

/** The engine of the memory may answer with the end of an id only. */
const same = (id: string, wanted: string): boolean => id.endsWith(wanted) || wanted.endsWith(id)

/** Where the page starts, for scenes and tests. */
export interface MemoryInitial {
  overview?: MemoryOverview
  notes?: MemoryNoteInfo[]
  hits?: MemorySearchHitInfo[]
  query?: string
  status?: Status
  detail?: MemoryNoteDetail & { id: string }
  purging?: string
  editing?: { id: string; tier: 'core' | 'log'; body: string }
  advanced?: boolean
}

export function MemoryPanel({ agentId, onClose, initial }: {
  agentId: string
  /** closes Settings, to show a conversation */
  onClose(): void
  initial?: MemoryInitial
}): ReactNode {
  const { t } = useLingui()
  const memoryProgress = useStore((s) => s.memoryProgress)
  const memoryFocusId = useStore((s) => s.memoryFocusId)
  const [overview, setOverview] = useState<MemoryOverview | null>(initial?.overview ?? null)
  const [owner, setOwner] = useState<Owner>('all')
  const [tier, setTier] = useState<Tier>('all')
  const [status, setStatus] = useState<Status>(initial?.status ?? (memoryFocusId ? 'quarantined' : 'active'))
  const [limit, setLimit] = useState(PAGE)
  /** null while they load, false when they cannot be read */
  const [notes, setNotes] = useState<MemoryNoteInfo[] | null | false>(initial?.notes ?? null)
  const [more, setMore] = useState(false)
  const [query, setQuery] = useState(initial?.query ?? '')
  const [hits, setHits] = useState<MemorySearchHitInfo[] | null | false>(initial?.hits ?? null)
  const [detailId, setDetailId] = useState<string | null>(initial?.detail?.id ?? null)
  const [detail, setDetail] = useState<MemoryNoteDetail | null | false>(initial?.detail ?? null)
  const [purging, setPurging] = useState<string | null>(initial?.purging ?? null)
  const [editing, setEditing] = useState(initial?.editing ?? null)
  const [notice, setNotice] = useState<MemoryNoticeState>(null)
  // only the last request of each kind may write on the page
  const listing = useRef(0)
  const searching = useRef(0)
  const opening = useRef(0)
  const term = query.trim()

  const reloadOverview = () => {
    void api.memoryOverview(agentId).then(setOverview).catch(() => setOverview(null))
  }
  const reload = () => {
    const turn = ++listing.current
    const owners = owner === 'all' ? (['bot', 'user'] as const) : [owner]
    void Promise.all(owners.map((o) => api.memoryList(agentId, { owner: o, ...(tier !== 'all' ? { tier } : {}), status, limit }))).then((all) => {
      if (turn !== listing.current) return
      setNotes(all.flatMap((r) => r.notes).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)))
      setMore(all.some((r) => r.more))
    }).catch(() => { if (turn === listing.current) setNotes(false) })
    reloadOverview()
  }
  const search = () => {
    const turn = ++searching.current
    if (!term) return setHits(null)
    void api.memorySearch(agentId, term, { explain: true })
      .then((r) => { if (turn === searching.current) setHits(r) })
      .catch(() => { if (turn === searching.current) setHits(false) })
  }
  useEffect(reload, [agentId, owner, tier, status, limit])
  useEffect(() => {
    if (!term) { search(); return }
    const wait = setTimeout(search, 250)
    return () => clearTimeout(wait)
  }, [agentId, term])

  // opened on one note, from the line of a chat: it waits for a confirmation
  useEffect(() => {
    if (memoryFocusId) setStatus('quarantined')
  }, [memoryFocusId])
  useEffect(() => {
    if (!memoryFocusId || !notes) return
    const row = [...document.querySelectorAll('[data-memory-id]')].find((n) => same(n.getAttribute('data-memory-id')!, memoryFocusId))
    row?.scrollIntoView({ block: 'center' })
  }, [memoryFocusId, notes])

  useEffect(() => {
    if (memoryProgress && 'finished' in memoryProgress && memoryProgress.finished) reloadOverview()
  }, [memoryProgress])

  const openDetail = (id: string) => {
    const turn = ++opening.current
    setDetailId(id)
    setDetail(null)
    void api.memoryNote(agentId, id)
      .then((d) => { if (turn === opening.current) setDetail(d) })
      .catch(() => { if (turn === opening.current) setDetail(false) })
  }
  const closeDetail = () => {
    opening.current++
    setDetailId(null)
    setDetail(null)
  }

  const after = () => {
    reload()
    if (term) search()
    if (detailId) openDetail(detailId)
  }

  /** Every action on the memory goes through here: it reloads, and a refusal is shown in the words of the app. */
  const run = <T,>(p: Promise<T>, done?: (r: T) => void) => {
    void p.then(
      (r) => { setNotice(null); done?.(r); after() },
      (e: unknown) => { setNotice(e instanceof Error && e.message ? { kind: 'text', text: e.message } : 'error'); after() }
    )
  }

  const save = () => {
    if (!editing) return
    run(api.memorySave(agentId, editing), () => setEditing(null))
  }
  /** From a result of the search the whole note is read first: saving the extract would cut it. */
  const edit = (item: Item) => {
    setNotice(null)
    if ('status' in item) return setEditing({ id: item.id, tier: item.tier, body: item.body })
    void api.memoryNote(agentId, item.id)
      .then((d) => { if (d.note) setEditing({ id: item.id, tier: d.note.tier, body: d.note.body }); else setNotice('error') })
      .catch(() => setNotice('error'))
  }
  const purge = (id: string) => {
    setPurging(null)
    run(api.memoryPurge(agentId, id), (r) => {
      closeDetail()
      if (!r.scrubbed) setNotice('pending')
    })
  }

  const about = (item: Item): ReactNode => {
    const day = dayOf(item.updatedAt)
    const shared = item.owner === 'user'
    if (!('confidence' in item)) return shared ? <Trans>Vale per tutti i bot, {day}</Trans> : <Trans>Di questo bot, {day}</Trans>
    const origin = item.confidence === 'stated' ? t`Detto da te` : item.confidence === 'external' ? t`Da un contenuto esterno` : t`Dedotto dal bot`
    return shared ? <Trans>{origin}, vale per tutti i bot</Trans> : <>{origin}, {day}</>
  }

  const row = (item: Item): ReactNode => {
    const { id } = item
    const state: Status = 'status' in item ? item.status as Status : 'active'
    if (editing?.id === id) return (
      <div key={id} data-memory-id={id} className="flex flex-col gap-nav-inset py-3">
        <Textarea aria-label={t`Testo della memoria`} autoFocus rows={3} value={editing.body} onChange={(e) => setEditing({ ...editing, body: e.target.value })} />
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" disabled={!editing.body.trim()} data-testid="memory-save" onClick={save}><Trans>Salva</Trans></Button>
          <Button size="sm" variant="ghost" onClick={() => setEditing(null)}><Trans>Annulla</Trans></Button>
        </div>
      </div>
    )
    const forget = <Button size="sm" variant="destructive" onClick={() => setPurging(id)}><Trans>Dimentica per sempre</Trans></Button>
    return (
      <div key={id} data-memory-id={id} aria-current={memoryFocusId && same(id, memoryFocusId) ? true : undefined}>
        <SettingsRow title={item.body} description={about(item)} control={<>
          {state === 'quarantined' ? <>
            <Button size="sm" variant="secondary" onClick={() => run(api.memoryConfirm(agentId, id))}><Trans>Conferma</Trans></Button>
            <Button size="sm" variant="secondary" onClick={() => run(api.memoryDiscard(agentId, id))}><Trans>Scarta</Trans></Button>
          </> : state === 'deleted' ? <>
            <Button size="sm" variant="secondary" onClick={() => run(api.memoryRestore(agentId, id))}><Trans>Ripristina</Trans></Button>
            {forget}
          </> : <>
            <Button size="sm" variant="secondary" onClick={() => edit(item)}><Trans>Modifica</Trans></Button>
            <Button size="sm" variant="destructive" onClick={() => run(api.memoryDelete(agentId, id))}><Trans>Elimina</Trans></Button>
          </>}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" icon variant="ghost" aria-label={t`Altre azioni`}><Icon icon={Ellipsis} /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => openDetail(id)}><Trans>Perché lo so?</Trans></DropdownMenuItem>
              {state === 'active' && <DropdownMenuItem variant="destructive" onClick={() => setPurging(id)}><Trans>Dimentica per sempre</Trans></DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        </>} />
        {purging === id && <Card className="mb-3 flex flex-col gap-3">
          <Text size="small" tone="destructive" shrink={false} role="alert">
            <Trans>Dimenticare per sempre questa memoria? Il testo sparisce del tutto e non si torna indietro (l'eliminazione normale, invece, si può annullare).</Trans>
          </Text>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" autoFocus onClick={() => setPurging(null)}><Trans>Annulla</Trans></Button>
            <Button size="sm" variant="destructive" data-testid="memory-purge" onClick={() => purge(id)}><Trans>Dimentica per sempre</Trans></Button>
          </div>
        </Card>}
        {detailId === id && <Why detail={detail} onClose={closeDetail} onConversation={(bot) => { onClose(); void useStore.getState().select(bot) }} />}
      </div>
    )
  }

  const counts = overview?.counts
  const active = !counts ? null : owner === 'bot' ? counts.own : owner === 'user' ? counts.shared : counts.own + counts.shared
  const pending = counts?.pending || null
  const found = hits ? hits.filter((h) => owner === 'all' || h.owner === owner) : hits
  const unreadable = (retry: () => void) => (
    <SettingsRow title={<Trans>La memoria non si legge</Trans>} control={<Button size="sm" variant="secondary" onClick={retry}><Trans>Riprova</Trans></Button>} />
  )

  if (overview?.engine.reason === 'migration-required') return <MemoryEngineNotice engine={overview.engine} />
  return (
    <SettingsPage>
      {overview && !overview.engine.available && <MemoryEngineNotice engine={overview.engine} />}
      <div className="flex flex-wrap items-center gap-nav-inset">
        <SearchField className="min-w-50 flex-1" value={query} onChange={setQuery} onEnter={search}
          placeholder={t`Cerca nella memoria`} ariaLabel={t`Cerca nella memoria`} testId="memory-search" />
        <Select className="w-auto" aria-label={t`Di chi`} value={owner} onChange={(e) => setOwner(e.target.value as Owner)}>
          <option value="all">{t`Tutte`}</option>
          <option value="bot">{t`Di questo bot`}</option>
          <option value="user">{t`Condivise`}</option>
        </Select>
      </div>
      {!term && <div>
        <Segmented label={t`Stato`} value={status} onChange={(next) => { setStatus(next); setNotes(null); setLimit(PAGE) }} options={[
          { value: 'active', label: active === null ? <Trans>Attive</Trans> : <Trans>Attive, {active}</Trans> },
          { value: 'quarantined', label: pending === null ? <Trans>Da confermare</Trans> : <Trans>Da confermare, {pending}</Trans> },
          { value: 'deleted', label: <Trans>Eliminate</Trans>, testId: 'memory-deleted' }
        ]} />
      </div>}
      {notice && <MemoryNotice notice={notice} />}
      {!term && status === 'quarantined' && !!notes && notes.length > 0 && <Text size="small" tone="muted" shrink={false}>
        <Trans>Ciò che il bot impara leggendo il web arriva qui, finché non lo confermi.</Trans>
      </Text>}
      {term ? <SettingsGroup>
        {found === null ? <SettingsNote><Trans>Cerco…</Trans></SettingsNote>
          : found === false ? unreadable(search)
          : found.length === 0 ? <EmptyState titolo={<Trans>Nessun risultato</Trans>} frase={<Trans>Prova con altre parole.</Trans>} />
          : found.map(row)}
      </SettingsGroup> : <SettingsGroup>
        {notes === null ? <SettingsNote>…</SettingsNote>
          : notes === false ? unreadable(reload)
          : notes.length > 0 ? notes.map(row)
          : status === 'quarantined' ? <EmptyState titolo={<Trans>Niente da confermare</Trans>} frase={<Trans>Ciò che il bot impara leggendo il web arriva qui, finché non lo confermi.</Trans>} />
          : status === 'deleted' ? <EmptyState titolo={<Trans>Niente di eliminato</Trans>} frase={<Trans>Quelle che elimini restano qui finché non le dimentichi per sempre.</Trans>} />
          : <EmptyState titolo={<Trans>Nessuna memoria</Trans>} frase={<Trans>Chiedi al bot di ricordare una preferenza.</Trans>} />}
        {!!notes && more && <div className="my-3"><Button size="sm" variant="secondary" onClick={() => setLimit(limit + PAGE)}><Trans>Mostra altre</Trans></Button></div>}
      </SettingsGroup>}
      <Text size="small" tone="muted" shrink={false}><Trans>Prima di un aggiornamento Homun copia la memoria. Le copie restano sul Mac: le ultime cinque sono elencate in Avanzate.</Trans></Text>
      <SettingsAdvanced defaultOpen={initial?.advanced}>
        <SettingsGroup>
          <SettingsRow title={<Trans>Quali mostrare</Trans>} description={<Trans>Alcune il bot le ha sempre presenti, le altre le cerca quando servono.</Trans>}
            control={<Select className={FIELD_ROW_CLS} aria-label={t`Quali mostrare`} value={tier} onChange={(e) => setTier(e.target.value as Tier)}>
              <option value="all">{t`Tutte`}</option>
              <option value="core">{t`Sempre presenti`}</option>
              <option value="log">{t`Cercate quando servono`}</option>
            </Select>} />
          {overview?.engine.available && <SearchModel overview={overview} />}
          {overview?.backups === null && <SettingsRow title={<Trans>Copie della memoria</Trans>} description={<Trans>Elenco delle copie non disponibile.</Trans>} />}
          {!!overview?.backups?.length && <SettingsRow testId="memory-backups" title={<Trans>Copie della memoria</Trans>}
            description={<Trans>Non si ripristinano da qui: potrebbero riattivare permessi revocati.</Trans>} />}
          {overview?.backups?.map((copy, i) => <SettingsRow key={i} title={copy.date} description={<>
            <Trans>Schema {copy.schema}</Trans>{', '}
            {copy.state === 'registry' ? <Trans>include permessi precedenti</Trans>
              : copy.state === 'incomplete' ? <Trans>copia incompleta o illeggibile</Trans> : <Trans>compatibilità sconosciuta</Trans>}
          </>} />)}
        </SettingsGroup>
      </SettingsAdvanced>
    </SettingsPage>
  )
}

/** The model that finds a note also with other words, and what the engine is doing now. */
function SearchModel({ overview }: { overview: MemoryOverview }): ReactNode {
  const progress = useStore((s) => s.memoryProgress)
  const size = fmtBytes(overview.model.bytes ?? 0)
  const version = overview.engine.version
  const pulling = progress?.phase === 'model-pull' && !progress.finished
  const failed = progress?.phase === 'model-pull' && progress.finished && progress.error
  const percent = progress ? Math.round((progress.done / Math.max(1, progress.total)) * 100) : 0
  return <>
    <SettingsRow title={<Trans>Ricerca per significato</Trans>}
      description={overview.model.present ? <Trans>Attiva, il modello occupa {size}.</Trans>
        : pulling ? <Trans>Scarico il modello, {percent}%</Trans>
        : failed ? <Text as="span" size="small" tone="destructive" role="alert"><Trans>Download non riuscito: {failed}</Trans></Text>
        : <Trans>Trova una nota anche se usi altre parole. Il modello pesa circa 400 MB.</Trans>}
      control={overview.model.present || pulling ? undefined
        : <Button size="sm" variant="secondary" onClick={() => void api.memoryModelPull().catch(() => undefined)}><Trans>Scarica</Trans></Button>} />
    {!overview.storyIndexed && progress?.phase === 'story-backfill' && !progress.finished && <SettingsRow
      title={<Trans>Preparo la ricerca nelle conversazioni</Trans>} description={<Trans>{progress.done} di {progress.total}</Trans>} />}
    <SettingsRow title={<Trans>Motore della memoria</Trans>} description={<Trans>Versione {version}</Trans>} />
  </>
}

/** Where a note comes from, and what it said before. */
function Why({ detail, onClose, onConversation }: {
  detail: MemoryNoteDetail | null | false
  onClose(): void
  onConversation(agentId: string): void
}): ReactNode {
  const note = detail ? detail.note : null
  const created = note && dayOf(note.createdAt)
  const updated = note && dayOf(note.updatedAt)
  return (
    <Card className="mb-3 flex flex-col gap-2" testId="memory-why">
      <Text weight="medium"><Trans>Perché lo so?</Trans></Text>
      {detail === null && <Text size="small" tone="muted" role="status">…</Text>}
      {detail === false && <Text size="small" tone="destructive" role="alert"><Trans>Il dettaglio non si legge. Chiudi e riprova.</Trans></Text>}
      {note && <>
        <Text size="small" shrink={false}><Trans>Fonte: {note.source}</Trans></Text>
        <Text size="small" shrink={false}><Trans>Versione {note.version}, creata {created}, aggiornata {updated}</Trans></Text>
        {(note.validFrom || note.validTo) && <Text size="small" shrink={false}>
          <Trans>Vale da {note.validFrom ? dayOf(note.validFrom) : '…'} a {note.validTo ? dayOf(note.validTo) : '…'}</Trans>
        </Text>}
      </>}
      {!!detail && detail.history.length > 0 && <>
        <Text size="small" weight="medium"><Trans>Versioni precedenti</Trans></Text>
        {detail.history.slice().reverse().map((v) => <Text key={v.version} size="small" tone="muted" shrink={false} className="wrap-break-word">
          {v.version}, {dayOf(v.note.updatedAt)}: {v.note.body}
        </Text>)}
      </>}
      <div className="flex justify-end gap-2">
        {note?.agentId && note.entryId !== null && <Button size="sm" variant="secondary" onClick={() => onConversation(note.agentId!)}><Trans>Apri la conversazione</Trans></Button>}
        <Button size="sm" variant="ghost" onClick={onClose}><Trans>Chiudi</Trans></Button>
      </div>
    </Card>
  )
}
