import { deliverDirect, newDirectDraft, type DirectDraft } from '../../lib/direct-delivery'
export { newDirectDraft, type DirectDraft }
import { contextUsage } from '../../../../shared/contextUsage'
import { Popover } from 'radix-ui'
import { Paperclip, FolderPlus, Puzzle, Slash, ShieldCheck } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './dropdown-menu'
import { splitDraft, draftExtensions, pictures, fitsDraft, maxText } from '../../../../shared/chat-draft'
import { readDraft } from '../../lib/direct-draft'
import { useStore, useResolvedModel } from '../../store'
import { SavedBotAutonomy } from '../BotAutonomy'
import type { Agent, LibraryItemInfo, ReadingPageRef } from '../../../../shared/types'

import { useStore as useComposer } from 'zustand'
import { newComposer, type Composer } from '../../lib/team-drafts'
import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type DragEvent } from 'react'
import { useLingui } from '@lingui/react/macro'
import {
  ChevronLeft,
  ChevronRight,
  Files,
  Maximize2,
  Minimize2,
  Library,
  LockKeyhole,
  Plus,
  X
} from 'lucide-react'
import { CHAT_MIN } from '../../layout'
import { SIDEBAR_HEAD_PAD } from '../../../../shared/window-frame'
import { extension, MiB, type Issue, type Reply, type SheetRequest } from '../../../../shared/sheets/model'
import { accepted as formats, kindOf, initialView } from '../../../../shared/preview-formats'
import { Button } from './button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './dialog'
import { Input } from './input'
import { Select } from './select'
import { SheetGrid, emptyGrid, type GridState } from './sheet-grid'
import { MediaPreview } from './media-preview'
import { TextPreview } from './text-preview'

import { api } from '../../store'
import type { GroupMessageInfo } from '../../../../shared/types'
import {
  ANALYSIS_BYTES,
  ANALYSIS_FILES,
  CHUNK,
  type LibraryRef,
  type Packet,
  type Evidence
} from '../../../../shared/attachments'

import { FileIcon } from './chat-files'
import { fileKey, type FileSource } from '../../lib/chat-files'
import type { PrivateSource } from '../../../../shared/attachments'

async function encode(blob: Blob) {
  const reader = new FileReader()
  return new Promise<string>((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

export interface Draft {
  library?: LibraryRef
  source?: PrivateSource
  sent?: boolean
  view: ReturnType<typeof initialView>
  file: File
  name: string
  id: number
  tab: number
  separator: string
  positions: Map<number, number[]>
  grids: Map<string, GridState>
}

function useMessages() {
  const { t } = useLingui()
  return {
    invalid: t`File non leggibile. Controlla il formato e la protezione del documento.`,
    limit: t`Limite di lettura superato. Scegli un file più piccolo.`,
    unsupported: t`Formato non supportato.`,
    empty: t`Il file è vuoto.`,
    timeout: t`Lettura interrotta dopo 30 secondi.`,
    encoding: t`Salva il file di testo in UTF-8 o UTF-16.`
  }
}
function problem(file: File): Issue | undefined {
  if (!formats.includes(extension(file.name))) return 'unsupported'
  if (!file.size) return 'empty'
  if (file.size > 512 * MiB) return 'limit'
}
function size(bytes: number) {
  if (bytes < 1024) return bytes + ' B'
  const unit = bytes < MiB ? 1024 : MiB
  return (bytes / unit).toLocaleString(undefined, { maximumFractionDigits: 1 }) + (unit === MiB ? ' MiB' : ' KiB')
}
function Preview({ draft }: { draft: Draft }) {
  const messages = useMessages()
  const kind = kindOf(draft.file)
  if (kind === 'sheet') return <Reader draft={draft} />
  if (kind === 'pdf' || kind === 'image') return <MediaPreview file={draft.file} view={draft.view} />
  return <TextPreview file={draft.file} view={draft.view} messages={messages} />
}
function Reader({ draft }: { draft: Draft }) {
  const { t } = useLingui()
  const messages = useMessages()
  const [reply, setReply] = useState<Reply>()
  const [revision, restart] = useState(0)
  const [jump, setJump] = useState('')
  const worker = useRef<Worker | null>(null)
  const timer = useRef<number>(0)
  const history = draft.positions.get(draft.tab) ?? [1]
  const start = history.at(-1)!
  const key = draft.tab + '-' + start
  function request(data: SheetRequest | 'next') {
    const w = worker.current!
    setReply(undefined)
    const stop = () => {
      clearTimeout(timer.current)
      w.terminate()
      worker.current = null
    }
    timer.current = window.setTimeout(() => {
      stop()
      setReply({ issue: 'timeout' })
    }, 30000)
    w.onerror = () => {
      stop()
      setReply({ issue: 'invalid' })
    }
    w.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (worker.current !== w) return
      clearTimeout(timer.current)
      if ('issue' in data || !data.block.more) stop()
      setReply(data)
    }
    w.postMessage(data)
  }
  useEffect(() => {
    try {
      worker.current = new Worker(new URL('../../lib/sheets/sheet.worker.ts', import.meta.url), { type: 'module' })
      request({ file: draft.file, tab: draft.tab, separator: draft.separator, start })
    } catch {
      setReply({ issue: 'invalid' })
    }
    return () => {
      clearTimeout(timer.current)
      worker.current?.terminate()
      worker.current = null
    }
  }, [draft, revision])
  const reload = () => {
    setReply(undefined)
    setJump('')
    restart((n) => n + 1)
  }
  if (!reply)
    return <p role="status" className="m-auto p-4 text-small text-muted-foreground">{t`Lettura in corso…`}</p>
  if ('issue' in reply)
    return (
      <div className="m-auto p-4 text-small">
        <p role="alert">{messages[reply.issue]}</p>
        <Button
          variant="secondary"
          onClick={() => {
            draft.positions.delete(draft.tab)
            reload()
          }}
        >{t`Riprova`}</Button>
      </div>
    )
  const { block } = reply
  const last = block.rows.at(-1)?.id ?? 0
  function move(n: number, advance = false) {
    if (n === -1) history.pop()
    else if (!Number.isSafeInteger(n) || n < 1 || n === start) return
    else history.push(n)
    if (history.length > 50) history.splice(1, 1)
    draft.positions.set(draft.tab, history)
    setJump('')
    if (advance && worker.current) request('next')
    else reload()
  }
  return (
    <>
      <div className="flex flex-wrap items-center gap-1 px-3 pb-2 text-small">
        {block.names.length > 0 && (
          <Select
            aria-label={t`Foglio`}
            className="h-control-sm max-w-40"
            value={draft.tab}
            onChange={(e) => {
              draft.tab = Number(e.target.value)
              reload()
            }}
          >
            {block.names.map((name, j) => (
              <option key={j} value={j}>
                {name}
              </option>
            ))}
          </Select>
        )}
        {block.partial && (
          <>
            <Button
              size="sm"
              variant="ghost"
              icon
              disabled={history.length === 1}
              aria-label={t`Blocco precedente`}
              onClick={() => move(-1)}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <span>{block.rows[1] ? block.rows[1].id + '–' + last : t`Fine foglio`}</span>
            <Button
              size="sm"
              variant="ghost"
              icon
              disabled={!block.more}
              aria-label={t`Blocco successivo`}
              onClick={() => move(last + 1, true)}
            >
              <ChevronRight className="size-4" />
            </Button>
            <label className="flex items-center gap-2">
              {t`Riga`}
              <Input
                className="h-control-sm w-24"
                inputMode="numeric"
                value={jump}
                onChange={(e) => setJump(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') move(Number(jump))
                }}
              />
            </label>
            <Button size="sm" variant="ghost" onClick={() => move(Number(jump))}>{t`Vai`}</Button>
            <span className="w-full text-caption text-muted-foreground">{t`Ricerca, filtri e ordine si applicano al blocco visibile.`}</span>
          </>
        )}
        {!!block.names.length && (
          <span className="text-caption text-muted-foreground">{t`Valori salvati · Date anche in formato numerico`}</span>
        )}
      </div>
      {!block.width ? (
        <p className="p-4 text-small">{t`Foglio vuoto`}</p>
      ) : (
        <SheetGrid
          key={key}
          block={block}
          initial={draft.grids.get(key) ?? emptyGrid()}
          save={(state) => {
            if (!draft.grids.has(key) && draft.grids.size >= 30)
              draft.grids.delete(draft.grids.keys().next().value!)
            draft.grids.set(key, state)
          }}
          changeSeparator={(sep) => {
            draft.separator = sep
            draft.grids.clear()
            draft.positions.clear()
            reload()
          }}
        />
      )}
    </>
  )
}

function Panel({ draft, show, close }: { draft: Draft; show: () => void; close: () => void }) {
  const { t } = useLingui()
  const panel = useRef<HTMLElement>(null)
  const [full, expand] = useState(false)
  const [width, resize] = useState(53)
  const [space, setSpace] = useState(0)
  const fits = space >= CHAT_MIN + 460
  const maxWidth = Math.max(40, Math.min(65, Math.floor(100 * (1 - (CHAT_MIN + 8) / Math.max(1, space)))))
  const actualWidth = Math.min(maxWidth, width)
  const overlay = full || !fits
  useLayoutEffect(() => {
    const parent = panel.current!.parentElement!
    const observer = new ResizeObserver(() => setSpace(parent.clientWidth))
    observer.observe(parent)
    setSpace(parent.clientWidth)
    panel.current?.focus({ preventScroll: true })
    return () => observer.disconnect()
  }, [draft])
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('[role=dialog]')) return
      if (full) expand(false)
      else close()
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [full, close])
  const adjust = (n: number) => resize(Math.min(maxWidth, Math.max(40, n)))
  return (
    <>
      {!overlay && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={t`Larghezza anteprima`}
          tabIndex={0}
          aria-valuenow={Math.round(actualWidth)}
          aria-valuemin={40}
          aria-valuemax={maxWidth}
          className="w-2 shrink-0 cursor-col-resize touch-none hover:bg-muted focus-visible:bg-muted"
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId))
              adjust((100 * (e.currentTarget.parentElement!.getBoundingClientRect().right - e.clientX)) / space)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
              e.preventDefault()
              adjust(actualWidth + (e.key === 'ArrowRight' ? -3 : 3))
            }
          }}
        />
      )}
      <section
        ref={panel}
        tabIndex={-1}
        aria-label={t`Anteprima locale`}
        data-testid="sheet-preview"
        className={
          'flex min-h-0 min-w-0 flex-col border-l bg-background outline-none ' +
          (overlay ? 'fixed inset-0 z-40' : 'shrink-0')
        }
        style={overlay ? undefined : { width: actualWidth + '%' }}
      >
        <div
          className="no-drag flex items-center gap-1 p-3"
          style={overlay ? { paddingLeft: SIDEBAR_HEAD_PAD } : undefined}
        >
          <FileIcon file={draft.file} className="size-5 shrink-0 text-primary" />
          <div className="min-w-0 flex-1 text-small">
            <p className="truncate font-medium" title={draft.name}>
              {draft.name}
            </p>
            <p className="text-caption text-muted-foreground">{size(draft.file.size)}</p>
          </div>
          {!draft.sent && (
            <Button size="sm" variant="ghost" onClick={show}>
              <Files className="size-4" />
              {t`File`}
            </Button>
          )}
          {fits && (
            <Button
              size="sm"
              variant="ghost"
              icon
              onClick={() => expand(!full)}
              title={full ? t`Riduci` : t`Schermo intero`}
              aria-label={full ? t`Riduci` : t`Schermo intero`}
            >
              {full ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
            </Button>
          )}
          <Button size="sm" variant="ghost" icon aria-label={t`Chiudi anteprima`} onClick={close}>
            <X className="size-4" />
          </Button>
        </div>
        <Preview key={draft.id} draft={draft} />
      </section>
    </>
  )
}

export function useDraftSheets(
  group: number | null,
  insertText: (value: string) => void,
  recipient?: { agentId: string; name: string },
  composer?: Composer
) {
  const { t } = useLingui()
  const messages = useMessages()
  const [fallback] = useState(newComposer)
  const session = composer ?? fallback
  const { files: drafts, sending, error } = useComposer(session)
  const setDrafts = (files: Draft[]) => session.setState({ files })
  const [active, open] = useState<Draft>()
  const [list, showList] = useState(false)
  const [format, filter] = useState('')
  const [query, search] = useState('')
  const [paste, setPaste] = useState('')
  const [issue, warn] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const serial = useRef(Math.max(0, ...drafts.map(d => d.id)))
  const generation = useRef(0)
  const lock = useRef(false)
  const [loading, working] = useState(false)
  const busy = loading || sending
  const [message, report] = useState('')
  const notice = message || error
  const [browser, browse] = useState<'chat' | 'library'>()
  function progress(value: boolean) {
    lock.current = value
    working(value)
  }
  const origin = (ref?: LibraryRef) => (ref ? t`Libreria · v${ref.version}` : t`Copia privata`)
  async function perform(task: (valid: () => boolean) => Promise<void>, failure: string) {
    if (lock.current) return
    const token = generation.current
    const valid = () => token === generation.current
    progress(true)
    report('')
    try {
      await task(valid)
    } catch {
      if (valid()) report(failure)
    } finally {
      if (valid()) progress(false)
    }
  }
  function load(source: FileSource, link?: Evidence, reuse = false) {
    if (!group || session.getState().sending) return
    if (
      reuse &&
      drafts.some((d) =>
        d.library
          ? fileKey({ id: d.library.id, currentVersion: d.library.version }) === fileKey(source)
          : d.source && fileKey(d.source) === fileKey(source)
      )
    )
      return
    return perform(
      async (valid) => {
        const parts: BlobPart[] = []
        let offset = 0,
          digest: string | undefined
        while (valid()) {
          const reply = await api.groupAttachment(
            'root' in source
              ? { op: 'read', group, ...source, offset }
              : { op: 'library', group, id: source.id, version: source.currentVersion, digest, offset }
          )
          if (!valid()) return
          if (!reply?.data) throw Error()
          const { name, library, size } = reply.file
          digest = library?.digest
          const binary = atob(reply.data)
          const bytes = new Uint8Array(binary.length)
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
          if (bytes.length !== Math.min(CHUNK, size - offset)) throw Error()
          parts.push(bytes)
          offset += bytes.length
          if (offset < size) continue
          const file = new File(parts, name)
          if (reuse) add([file], library, library || !('root' in source) ? undefined : source)
          else {
            const draft: Draft = {
              sent: true,
              file,
              name,
              library,
              id: ++serial.current,
              tab: 0,
              separator: '',
              positions: new Map(),
              grids: new Map(),
              view: initialView()
            }
            if (link && 'page' in link) draft.view.page = link.page
            if (link && 'conditions' in link)
              draft.grids.set('0-1', { ...emptyGrid(), conditions: link.conditions })
            open(draft)
          }
          return
        }
      },
      t`File non disponibile. La versione potrebbe essere stata rimossa dalla Libreria.`
    )
  }
  useLayoutEffect(() => {
    generation.current++
    progress(false)
    report('')
    browse(undefined)
    if (!composer) setDrafts([])
    open(undefined)
    showList(false)
    setPaste('')
    warn(false)
    search('')
    filter('')
    return () => {
      generation.current++
      // Never retain remote copies after leaving a team. Discard decoded grids.
      if (composer) session.setState(state => ({
        files: state.files.filter(d => !d.library && !d.source).map(d => ({
          ...d, grids: new Map(), positions: new Map(), view: initialView(), tab: 0
        }))
      }))
    }
  }, [group, composer, session])
  function add(files: File[], library?: LibraryRef, source?: PrivateSource) {
    if (session.getState().sending || (lock.current && !library && !source)) return
    report('')
    const next = [...drafts]
    const names = new Set(next.map((d) => d.name))
    let bytes = next.reduce((n, d) => n + d.file.size, 0)
    warn(false)
    for (const file of files) {
      if (next.length >= 100 || bytes + file.size > 2048 * MiB) {
        warn(true)
        break
      }
      bytes += file.size
      let name = file.name,
        k = 1
      while (names.has(name)) name = file.name + ' (' + ++k + ')'
      names.add(name)
      const draft = {
        library,
        source,
        view: initialView(),
        file,
        name,
        id: ++serial.current,
        tab: 0,
        separator: '',
        positions: new Map(),
        grids: new Map()
      }
      next.push(draft)
    }
    setDrafts(next)
  }
  function show() {
    filter('')
    search('')
    showList(true)
  }
  function close() {
    open(undefined)
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
  }
  const filtered = drafts.filter(
    (d) => (!format || extension(d.file.name) === format) && d.name.toLowerCase().includes(query.toLowerCase())
  )
  function item(d: Draft, detail = false) {
    const error = problem(d.file)
    const remove = t`Rimuovi ${d.name}`
    return (
      <div
        key={d.id}
        className={
          'flex min-w-0 items-center rounded-control ' +
          (detail ? 'w-full hover:bg-muted' : 'max-w-48 border') +
          (active === d ? ' border-primary bg-muted' : '')
        }
      >
        <button
          type="button"
          className="flex h-control-sm min-w-0 flex-1 items-center gap-1 pl-2 text-left text-small"
          disabled={busy || !!error}
          title={error ? messages[error] : d.name}
          aria-pressed={active === d}
          onClick={() => {
            showList(false)
            open(d)
          }}
        >
          <span className={error ? 'text-destructive' : 'text-primary'}>
            <FileIcon file={d.file} className="size-4 shrink-0" />
          </span>
          <span className="flex min-w-0 flex-1 items-center gap-1">
            <span className="truncate">{d.name}</span>
            {d.library && <span className="shrink-0 text-caption text-muted-foreground">v{d.library.version}</span>}
          </span>
          {detail && (
            <span className="text-caption text-muted-foreground">
              {error ? messages[error] : size(d.file.size)}
            </span>
          )}
        </button>
        <Button
          type="button"
          size="sm"
          icon
          variant="ghost"
          disabled={busy}
          aria-label={remove}
          onClick={() => {
            report('')
            if (active === d) close()
            setDrafts(drafts.filter((item) => item !== d))
            if (drafts.length === 1) showList(false)
            warn(false)
          }}
        >
          <X className="size-4" />
        </Button>
      </div>
    )
  }
  const short = drafts.length <= 3 ? drafts : drafts.slice(0, 2)
  if (active && !active.sent && !short.includes(active)) short[1] = active
  const count = drafts.length
  const invalid = drafts.find((d) => problem(d.file))
  const disabled = busy || !!invalid || !!(count && !recipient)
  return {
    close,
    load,
    browser,
    browse,
    notice,
    selected: drafts.flatMap((d) =>
      d.library
        ? [fileKey({ id: d.library.id, currentVersion: d.library.version })]
        : d.source
          ? [fileKey(d.source)]
          : []
    ),
    busy,
    count,
    disabled,
    sendLabel: count ? t`Invia con ${count} file` : t`Invia`,
    send(text: string, done: () => void) {
      if (disabled || lock.current || session.getState().sending || !group || !recipient || !count) return
      session.setState({ sending: true, error: '' })
      return perform(
        async (valid) => {
          const batch = crypto.randomUUID()
          try {
            for (const [index, d] of drafts.entries()) {
              if (d.library || d.source) continue
              for (let offset = 0; offset < d.file.size; offset += CHUNK) {
                if (!valid()) return
                const data = await encode(d.file.slice(offset, offset + CHUNK))
                if (!valid()) return
                await api.groupAttachment({
                  op: 'write',
                  group,
                  batch,
                  recipient: recipient.agentId,
                  index,
                  offset,
                  data
                })
              }
            }
            if (!valid()) return
            await api.groupSendUser(group, text, {
              batch,
              recipient: recipient.agentId,
              files: drafts.map((d) => ({
                name: d.file.name,
                size: d.file.size,
                library: d.library,
                source: d.source
              }))
            })
            setDrafts([])
            done()
            if (valid()) {
              open(undefined)
              warn(false)
            }
          } finally {
            await api.groupAttachment({ op: 'discard', group, batch }).catch(() => undefined)
          }
        },
        t`Invio non riuscito. Controlla i file e indirizza il messaggio solo al coordinatore.`
      ).finally(() => session.setState({ sending: false }))
    },
    sent(root: number, packet: Packet) {
      return (
        <div className="flex max-w-full flex-col items-end gap-1">
          <div className="flex flex-wrap justify-end gap-1">
            {packet.files.map((file, index) => (
              <Button
                key={index}
                variant="ghost"
                size="sm"
                type="button"
                className="border"
                disabled={busy}
                title={file.name}
                onClick={() => load({ root, index })}
              >
                <FileIcon file={file} className="size-4" />
                <span className="max-w-60 truncate text-left">
                  {file.name}
                  <span className="ml-1 text-caption text-muted-foreground">
                    {origin(file.library)} · {size(file.size)}
                  </span>
                </span>
              </Button>
            ))}
          </div>
          <p className="flex items-center gap-1 text-caption text-muted-foreground">
            <LockKeyhole className="size-4" />
            {t`Allegati per ${packet.name} soltanto · Sul Mac`}
            <Button size="sm" variant="link" onClick={() => browse('library')}>{t`In Libreria`}</Button>
          </p>
          {packet.status !== 'answered' && (
            <p className="text-caption text-muted-foreground">
              {packet.status === 'pending'
                ? t`Analisi locale in attesa…`
                : packet.status === 'unavailable'
                  ? t`File salvati. Analisi non disponibile con il modello attuale o il limite di utilizzo raggiunto.`
                  : t`File salvati. Analisi locale non completata.`}
            </p>
          )}
        </div>
      )
    },
    links(post?: GroupMessageInfo) {
      return post?.packet?.evidence?.map((link, i) => (
        <Button
          key={i}
          size="sm"
          variant="secondary"
          disabled={busy}
          title={'page' in link ? link.quote : post.packet?.files[link.index].name}
          onClick={() => load({ root: post.id, index: link.index }, link)}
        >
          {'page' in link
            ? t`${post.packet?.files[link.index].name} · Pagina ${link.page}`
            : t`Vedi le righe · ${link.count}`}
        </Button>
      ))
    },
    events: {
      onDragOver: (e: DragEvent) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault()
      },
      onDrop: (e: DragEvent) => {
        if (e.dataTransfer.files.length) {
          e.preventDefault()
          add([...e.dataTransfer.files])
        }
      }
    },
    onPaste: (e: ClipboardEvent) => {
      if (e.clipboardData.files.length) {
        e.preventDefault()
        add([...e.clipboardData.files])
        return
      }
      const plain = e.clipboardData.getData('text/plain')
      if (plain.includes('\t') || (/\r?\n/.test(plain) && /[;,]/.test(plain))) {
        e.preventDefault()
        setPaste(plain)
      }
    },
    picker: (
      <>
        <input
          type="file"
          ref={input}
          hidden
          multiple
          accept={formats.map((ext) => '.' + ext).join(',')}
          onChange={(e) => {
            add(Array.from(e.target.files ?? []))
            e.target.value = ''
          }}
        />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button disabled={busy} ref={trigger} type="button" variant="ghost" size="sm" icon aria-label={t`Aggiungi file o immagini`} title={t`Aggiungi file o immagini`}>
              <Plus className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start">
            <DropdownMenuItem onSelect={() => input.current?.click()}><Paperclip className="size-4" />{t`Apri file locali`}</DropdownMenuItem>
            {recipient && <DropdownMenuItem onSelect={() => browse('library')}><Library className="size-4" />{t`Allega dalla Libreria`}</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      </>
    ),
    tray: (
      <>
        {busy && count > 0 && <p role="status" className="text-caption">{t`Preparazione dei file…`}</p>}
        {notice && (
          <p role="alert" className="text-small text-destructive">
            {notice}
          </p>
        )}
        {paste && !busy && (
          <div className="flex flex-wrap items-center gap-1 text-small">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                const ext = paste.includes('\t') ? 'tsv' : 'csv'
                add([new File([paste], t`Tabella incollata` + '.' + ext)])
                setPaste('')
              }}
            >{t`Apri come tabella`}</Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                insertText(paste)
                setPaste('')
              }}
            >{t`Incolla come testo`}</Button>
            <Button size="sm" variant="ghost" onClick={() => setPaste('')}>{t`Annulla`}</Button>
          </div>
        )}
        {issue && (
          <p
            role="alert"
            className="text-caption text-destructive"
          >{t`Selezione parziale. Massimo 100 file e 2 GiB complessivi.`}</p>
        )}
        {invalid && (
          <p role="alert" className="text-caption text-destructive">
            {invalid.name} · {messages[problem(invalid.file)!]}
          </p>
        )}
        {count > 0 && (
          <>
            <div className="mb-1 flex min-w-0 items-center gap-1">
              {short.map((d) => item(d))}
              <Button size="sm" variant="secondary" onClick={show} aria-label={t`Tutti gli allegati`}>
                {count > 3 ? t`+${count - 2} altri` : <Files className="size-4" />}
              </Button>
            </div>
            <p className="mb-1 flex items-center gap-1 text-caption text-muted-foreground">
              <LockKeyhole className="size-4" />
              {recipient
                ? drafts.some((d) => d.library)
                  ? t`Invio solo a ${recipient.name} sul Mac. I permessi della Libreria restano invariati.`
                  : count === 1
                    ? t`Con l’invio, solo ${recipient.name} potrà leggere il file completo sul Mac.`
                    : t`Con l’invio, solo ${recipient.name} potrà leggere i ${count} file completi sul Mac.`
                : t`Per inviare i file serve un coordinatore.`}
            </p>
            {(count > ANALYSIS_FILES || drafts.reduce((sum, d) => sum + d.file.size, 0) > ANALYSIS_BYTES) && (
              <p className="text-caption text-muted-foreground">{t`I file saranno salvati senza analisi. Per analizzarli invia fino a 10 file e 32 MiB alla volta.`}</p>
            )}
          </>
        )}
        <Dialog open={list} onOpenChange={showList}>
          <DialogContent
            onCloseAutoFocus={(e) => {
              e.preventDefault()
              if (!active) trigger.current?.focus()
            }}
          >
            <DialogHeader>
              <DialogTitle>
                {t`Allegati`} · {count}
              </DialogTitle>
              <DialogDescription>
                {t`Anteprima locale`} · {size(drafts.reduce((n, d) => n + d.file.size, 0))}
              </DialogDescription>
            </DialogHeader>
            <div className="flex gap-2">
              <Input
                type="search"
                aria-label={t`Cerca per nome`}
                placeholder={t`Cerca per nome`}
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <Select
                className="max-w-40"
                aria-label={t`Formato`}
                value={format}
                onChange={(e) => filter(e.target.value)}
              >
                <option value="">{t`Tutti i formati`}</option>
                {formats.map((ext) => (
                  <option key={ext} value={ext}>
                    {ext.toUpperCase()}
                  </option>
                ))}
              </Select>
            </div>
            <div className="min-w-0 overflow-auto" style={{ maxHeight: '52vh' }}>
              {filtered.map((d) => item(d, true))}
              {!filtered.length && <p>{t`Nessun risultato.`}</p>}
            </div>
          </DialogContent>
        </Dialog>
      </>
    ),
    panel: active ? <Panel key={active.id} draft={active} show={show} close={close} /> : null
  }
}

export function PromptAccess({ agent }: { agent: Agent }) {
  const { t } = useLingui()
  const mode = agent.approvalMode ?? agent.defaultApprovalMode ?? 'ask'
  const label = mode === 'ask' ? t`Richiedi approvazione` : mode === 'auto' ? t`Approva per me` : t`Accesso completo`
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const [offset, setOffset] = useState(10)
  return <Popover.Root open={open} onOpenChange={next => {
    const button = trigger.current
    const form = button?.closest('form')
    if (next && button && form) {
      const top = form.getBoundingClientRect().top
      setOffset(top > 320 ? button.getBoundingClientRect().top - top + 8 : 10)
    }
    setOpen(next)
  }}>
    <Popover.Trigger asChild>
      <Button ref={trigger} variant="ghost" size="sm" data-prompt-hint={t`Modifica autorizzazioni`} aria-label={label} data-access={mode} className="min-w-0 max-w-44 gap-1 px-2">
        <ShieldCheck className="hidden size-4 shrink-0 @max-pill:block" /><span className="truncate @max-pill:hidden">{label}</span>
      </Button>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content side="top" align="start" sideOffset={offset} collisionPadding={12}
        className="z-50 w-[min(30rem,calc(100vw-2rem))] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto rounded-surface border border-border bg-card p-2 shadow-soft">
        <SavedBotAutonomy key={agent.id} agent={agent} onSaved={() => setOpen(false)} />
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
}

export function useDirectDraft(id: string | null, drafts?: Map<string, DirectDraft>) {
  const { t } = useLingui()
  const [session] = useState(() => {
    const draft = (id && drafts?.get(id)) || newDirectDraft(id)
    if (id && drafts) drafts.set(id, draft)
    return draft
  })
  const { files, busy, issue, text, edit } = useComposer(session)
  const [review, show] = useState(false)
  const [library, list] = useState<LibraryItemInfo[]>()
  const input = useRef<HTMLInputElement>(null)
  const route = useStore(s => s.agents.find(a => a.id === id))
  const resolved = useResolvedModel(id)
  const model = resolved?.model
  const name = route?.name
  const provider = resolved?.providerId
  async function add(items: File[]) {
    if (!items.length || session.getState().busy) return
    const next = [...session.getState().files]
    session.setState({ busy: true, issue: undefined })
    let fileName = ''
    try {
      if (!fitsDraft([...next, ...items])) {
        session.setState({ issue: t`Massimo 8 file non vuoti, 5 MB ciascuno e 10 MB in totale.` })
        return
      }
      for (const file of items) {
        fileName = file.name
        next.push(await readDraft(file))
      }
      if (next.reduce((n, d) => n + ('text' in d ? d.text.length : 0), 0) > maxText) throw Error()
      session.getState().replaceFiles(next)
    } catch {
      session.setState({ issue: t`Selezione non aggiunta. Controlla ${fileName}. Servono testo leggibile, un solo foglio e massimo 24.000 caratteri in totale.` })
    } finally { session.setState({ busy: false }) }
  }
  async function browse() {
    try { list((await api.libraryList()).filter(x => x.kind === 'document' && !x.archived && !x.tainted)) }
    catch { session.setState({ issue: t`Libreria non disponibile` }) }
  }
  async function choose(item: LibraryItemInfo) {
    list(undefined)
    try {
      const row = await api.libraryGet(item.id, item.currentVersion)
      if (!row.content || row.kind !== 'document') throw Error()
      await add([new File([row.content], item.title + ' v' + item.currentVersion + '.md')])
    } catch { session.setState({ issue: t`Documento non disponibile` }) }
  }
  async function deliver(page: ReadingPageRef | undefined, send: Parameters<typeof deliverDirect>[2], confirmed = false) {
    const current = session.getState()
    if (!id || current.busy || useStore.getState().activeId !== id || !text.trim() ||
        current.text !== text || current.files !== files) return false
    if (!confirmed && files.some(f => 'text' in f)) { show(true); return false }
    const outcome = await deliverDirect(session, page, send, nonce => api.chatReceipt(id, nonce))
    show(false)
    if (outcome === 'accepted') return !session.getState().text
    if (session.getState().revision === current.revision) {
      session.setState({ issue: outcome === 'refused' ? t`Invio non riuscito. Riprova.`
        : t`Invio non confermato. Controlla la chat prima di riprovare.` })
    }
    return false
  }
  return {
    text, setText: edit, busy, add, deliver, count: files.length,
    input: <input ref={input} hidden type="file" multiple accept={[...pictures, ...draftExtensions].map(e => '.' + e).join(',')}
      onChange={e => { void add(Array.from(e.target.files ?? [])); e.target.value = '' }} />,
    menu: (command?: () => void) => <DropdownMenuContent side="top" align="start" className="w-72">
      <DropdownMenuItem onSelect={() => input.current?.click()}><Paperclip className="size-4" />{t`Aggiungi file o immagini`}</DropdownMenuItem>
      <DropdownMenuItem onSelect={browse}><Library className="size-4" />{t`Dalla Libreria`}</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => useStore.getState().openBotSheet('folders')}><FolderPlus className="size-4" />{t`Collega una cartella`}</DropdownMenuItem>
      {command && <DropdownMenuItem onSelect={command}><Slash className="size-4" />{t`Comandi`}</DropdownMenuItem>}
      <DropdownMenuItem onSelect={() => useStore.getState().openPlugin()}><Puzzle className="size-4" />{t`Plugin`}</DropdownMenuItem>
    </DropdownMenuContent>,
    tray: (prompt: string, confirm: () => void) => <>
      {(files.length > 0 || busy || issue) && <div className="order-first flex min-w-0 basis-full flex-wrap items-center gap-2">
        {files.map((f, i) => <Button key={i} size="sm" disabled={busy} variant="secondary" className="max-w-48"
          title={f.name} aria-label={t`Rimuovi ${f.name}`} onClick={() => session.getState().replaceFiles(files.filter((_, n) => n !== i))}>
          {'image' in f ? <img alt="" className="size-6 rounded-control object-cover" src={'data:image/png;base64,' + f.image} /> : <Paperclip className="size-4" />}
          <span className="truncate">{f.name}</span><X className="size-4 shrink-0" />
        </Button>)}
        {!!files.length && <span className="basis-full text-caption text-muted-foreground">{t`Destinatario · ${name}. Gli allegati restano in memoria fino all’invio o alla chiusura.`}</span>}
        {busy && <span role="status">{t`Attendi…`}</span>}
        {issue && <span role="alert" className="break-all text-small text-destructive">{issue}</span>}
      </div>}
      <Dialog open={!!library} onOpenChange={open => { if (!open) list(undefined) }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t`Dalla Libreria`}</DialogTitle><DialogDescription>{t`Aggiungi il testo di un documento alla bozza.`}</DialogDescription></DialogHeader>
          <div className="max-h-64 overflow-auto">
            {library?.length === 0 && t`Nessun documento disponibile`}
            {library?.map(item => <Button key={item.id} variant="ghost" className="w-full justify-start" onClick={() => choose(item)}>
              <span className="truncate">{item.title}</span> v{item.currentVersion}
            </Button>)}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={review} onOpenChange={show}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t`Invia a ${name}`}</DialogTitle>
            <DialogDescription>{t`Il contenuto qui sotto entrerà nella chat. Il modello può usare strumenti secondo i permessi del bot. Verifica dati e istruzioni prima di inviare.`}</DialogDescription>
          </DialogHeader>
          <div className="break-all text-small">{provider} · {model}</div>
          <div className="max-h-64 overflow-auto text-small whitespace-pre-wrap wrap-anywhere">
            {prompt}
            {files.map((f, index) => <div key={index} className="mt-3">
              <strong>{f.name}</strong>
              {'text' in f ? <div>{f.text}</div> : <img alt={f.name} className="max-h-32" src={'data:image/png;base64,' + f.image} />}
            </div>)}
          </div>
          <Button disabled={busy || !model} onClick={confirm}>{t`Conferma invio`}</Button>
        </DialogContent>
      </Dialog>
    </>
  }
}

export function SentDocuments({ value }: { value: NonNullable<ReturnType<typeof splitDraft>> }) {
  return <div>{value.prompt}{value.docs.map((d, index) => <details className="mt-2 text-small" key={index}>
    <summary className="cursor-pointer">{d.name}</summary>
    <div className="max-h-64 overflow-auto">{d.text}</div>
  </details>)}</div>
}

export function PromptContext({ agentId }: { agentId: string }) {
  const { t, i18n } = useLingui()
  const model = useResolvedModel(agentId)
  const last = useStore(s => s.promptContexts[agentId])
  if (!last?.input || last.model !== model?.model || last.providerId !== model.providerId) return null
  const usage = contextUsage(last.input, last.limit)
  const used = last.input.toLocaleString(i18n.locale)
  const limit = last.limit?.toLocaleString(i18n.locale)
  const percent = usage?.percent
  const remaining = usage?.remainingPercent
  const label = usage
    ? t`Contesto dell’ultima richiesta: ${used} di ${limit} token (${percent}% utilizzato, ${remaining}% libero)`
    : t`Ultima richiesta: ${used} token in ingresso. Capacità non disponibile.`
  return <button type="button" aria-label={label} data-testid="prompt-context" data-prompt-hint={label}
    className="grid size-control-sm shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring">
    <svg viewBox="0 0 20 20" className="size-4 -rotate-90" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
      <circle cx="10" cy="10" r="7" opacity=".3" />
      {usage ? <circle cx="10" cy="10" r="7" pathLength={100} strokeDasharray={usage.percent + ' 100'} />
        : <circle cx="10" cy="10" r="2" fill="currentColor" stroke="none" />}
    </svg>
  </button>
}
