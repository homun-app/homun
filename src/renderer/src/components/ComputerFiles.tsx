// The files on the computer of a bot, one thing at a time: a folder, or one file (mockups approved on
// 29 December 2026). Every question and every answer stays in the column, never in a window of its own.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import type { FileEntry, FilesReadResult } from '../../../shared/types'
import { ipcErrorMessage } from '../lib/ipc-error'
import { useComputerSize } from '../lib/use-computer-size'
import { useWhen } from '../lib/use-when'
import { cn } from '../lib/utils'
import { api, useStore } from '../store'
import { Code } from './ui/code'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from './ui/dropdown-menu'
import { ArrowUpFromLine, ChevronLeft, Download, Eye, File, Folder, Link2, RefreshCw } from './ui/glyphs'
import { Icon } from './ui/icon'
import { PanelAlert, PanelBack, PanelBody, PanelButton, PanelDrop, PanelEmpty, PanelIcon, PanelList, PanelNote, PanelRow, PanelToggle, PanelWaiting } from './ui/side-panel'
import { Text } from './ui/text'

const AUTO_REFRESH_MS = 5_000
const PREVIEW_MAX_LINES = 5_000
const SAID_MS = 6_000

const under = (path: string, name: string): string => path === '' ? name : `${path}/${name}`

export function ComputerFiles({ agentId, active }: { agentId: string; active: boolean }): ReactNode {
  const { t } = useLingui()
  const name = useStore((s) => s.agents.find((a) => a.id === agentId)?.name) ?? t`Bot`
  const [path, setPath] = useState('')
  const [home, setHome] = useState<string | null>(null)
  // null until the first answer: an empty list would read as «no files»
  const [entries, setEntries] = useState<FileEntry[] | null>(null)
  const [truncated, setTruncated] = useState(false)
  const [failed, setFailed] = useState(false)
  const [hidden, setHidden] = useState(false)
  const [file, setFile] = useState<string | null>(null)
  const [busy, setBusy] = useState('')
  const [said, setSaid] = useState('')
  const [wrong, setWrong] = useState<{ text: string; again?: () => void } | null>(null)
  const [question, setQuestion] = useState<{ name: string; answer(yes: boolean): void } | null>(null)
  const [over, setOver] = useState(false)
  const owner = useRef<string | null>(null)
  const pathRef = useRef(path)
  pathRef.current = path

  const load = useCallback(async (target: string) => {
    try {
      const r = await api.filesList(agentId, target)
      if (target !== pathRef.current) return r
      setFailed(false)
      setEntries(r.entries)
      setTruncated(r.truncated)
      return r
    } catch {
      if (target === pathRef.current) setFailed(true)
      return null
    }
  }, [agentId])
  const go = (next: string): void => {
    pathRef.current = next
    setPath(next); setEntries(null); setFile(null); setWrong(null)
    void load(next)
  }
  // the first answer says where the folder of this bot is: it opens there
  const start = useCallback(async () => {
    const root = await load('')
    if (root?.home === undefined) return
    owner.current = root.home.startsWith('home/') ? root.home.slice(5) : null
    setHome(root.home); setPath(root.home)
    pathRef.current = root.home
    await load(root.home)
  }, [load])
  useEffect(() => { void start() }, [start])

  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => void load(pathRef.current), AUTO_REFRESH_MS)
    const off = api.onEvent((e) => {
      if (e.type === 'computer-activity' && owner.current !== null && e.ownerId === owner.current) void load(pathRef.current)
    })
    return () => { clearInterval(timer); off() }
  }, [active, load])
  useEffect(() => {
    if (!said) return
    const timer = setTimeout(() => setSaid(''), SAID_MS)
    return () => clearTimeout(timer)
  }, [said])

  const during = async (what: string, run: () => Promise<void>, again?: () => void): Promise<void> => {
    setBusy(what); setSaid(''); setWrong(null)
    try { await run() } catch (e) { setWrong({ text: ipcErrorMessage(e), again }) } finally { setBusy('') }
  }
  const loaded = (ok: number, skipped: number): string => {
    const files = ok === 1 ? t`1 file caricato` : t`${ok} file caricati`
    return skipped === 0 ? files : skipped === 1 ? t`${files}, 1 saltato` : t`${files}, ${skipped} saltati`
  }
  const upload = (): void => void during(t`Carico i file`, async () => {
    const results = await api.filesUpload(agentId, path)
    const ok = results.filter((r) => r.ok).length
    if (ok) setSaid(loaded(ok, results.filter((r) => r.skipped).length))
    else if (results.length) setWrong({ text: t`Nessun file caricato`, again: upload })
    await load(pathRef.current)
  }, upload)
  const drop = (files: File[]): void => void during(files.length === 1 ? t`Carico 1 file` : t`Carico ${files.length} file`, async () => {
    let ok = 0, skipped = 0
    for (const one of files) {
      let r = await api.filesImportDropped(agentId, path, one)
      if (!r.ok && r.reason === 'exists') {
        const yes = await new Promise<boolean>((answer) => setQuestion({ name: one.name, answer }))
        setQuestion(null)
        if (yes) r = await api.filesImportDropped(agentId, path, one, true)
      }
      if (r.ok) ok++; else skipped++
    }
    if (ok || skipped) setSaid(loaded(ok, skipped))
    await load(pathRef.current)
  })
  const download = (one: string): void => void during(t`Scarico il file`, async () => {
    const r = await api.filesDownload(agentId, under(path, one))
    if (r?.ok) setSaid(t`«${r.name ?? one}» scaricato sul Mac`)
  }, () => download(one))

  const news = <>
    {question && <PanelAlert tone="care" testId="computer-files-replace" end={<>
      <PanelButton onClick={() => question.answer(false)}><Trans>Tieni quello che c’è</Trans></PanelButton>
      <PanelButton onClick={() => question.answer(true)}><Trans>Sostituisci</Trans></PanelButton>
    </>}><Trans>«{question.name}» c’è già. Vuoi sostituirlo?</Trans></PanelAlert>}
    {!question && busy && <PanelAlert sign="running">{busy}</PanelAlert>}
    {wrong && <PanelAlert tone="bad" end={wrong.again && <PanelButton onClick={wrong.again}><Trans>Riprova</Trans></PanelButton>}>{wrong.text}</PanelAlert>}
    {!busy && said && <PanelAlert sign="done">{said}</PanelAlert>}
  </>

  if (file !== null) return <FileView key={file} agentId={agentId} path={under(path, file)} name={file} onBack={() => setFile(null)} onDownload={() => download(file)} busy={!!busy}>{news}</FileView>

  const top = path === (home ?? '')
  const places = [{ path: home ?? '', label: t`Cartella principale` }, ...(home?.startsWith('home/') ? [{ path: 'home', label: t`Utenti` }] : []), ...(home ? [{ path: '', label: t`Tutto il computer` }] : [])]
  const title = places.find((p) => p.path === path)?.label ?? path.split('/').at(-1)!
  const shown = (entries ?? []).filter((e) => hidden || !e.name.startsWith('.'))
  return (
    <div className="relative flex h-full flex-col"
      onDragOver={(e) => { e.preventDefault(); setOver(true) }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) }}
      onDrop={(e) => { e.preventDefault(); setOver(false); const files = Array.from(e.dataTransfer?.files ?? []); if (files.length) drop(files) }}>
      <PanelBody testId="computer-files" tight>
        {news}
        <div className="flex h-control items-center gap-hair">
          {!top && path !== '' && <PanelIcon icon={ChevronLeft} label={t`Torna su`} onClick={() => go(path.split('/').slice(0, -1).join('/'))} />}
          <div className="min-w-0 flex-1">
            {places.length > 1 && places.some((p) => p.path === path) ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <PanelToggle caret testId="computer-files-place" aria-label={t`Percorso`}>{title}</PanelToggle>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuRadioGroup value={path} onValueChange={go}>
                    {places.map((p) => <DropdownMenuRadioItem key={p.path} value={p.path}>{p.label}</DropdownMenuRadioItem>)}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : <Text size={top ? 'small' : 'body'} weight={top ? undefined : 'medium'} tone={top ? 'muted' : undefined} truncate title={path} className={top ? 'px-row-inset' : 'px-1'}>{title}</Text>}
          </div>
          <PanelIcon icon={Eye} label={hidden ? t`Nascondi i file nascosti` : t`Mostra i file nascosti`} aria-pressed={hidden} on={hidden} onClick={() => setHidden(!hidden)} />
          <PanelIcon icon={RefreshCw} label={t`Aggiorna`} onClick={() => void (entries || home ? load(path) : start())} />
          <PanelIcon icon={ArrowUpFromLine} label={t`Carica un file qui`} disabled={!!busy} onClick={upload} />
        </div>
        {failed ? <PanelAlert tone="bad" end={<PanelButton onClick={() => void (home === null ? start() : load(path))}><Trans>Riprova</Trans></PanelButton>}><Trans>Non riesco a leggere la cartella</Trans></PanelAlert>
          : entries === null ? <PanelWaiting label={t`Caricamento…`} />
          : shown.length === 0 ? <PanelEmpty><Trans>Cartella vuota. Trascina qui un file, o premi la freccia in alto.</Trans></PanelEmpty>
          : <PanelList>{shown.map((e) => <ComputerFileRow key={e.name} entry={e} onClick={() => e.kind === 'dir' ? go(under(path, e.name)) : (setWrong(null), setFile(e.name))} />)}</PanelList>}
        {truncated && !failed && <PanelNote row><Trans>Vedi i primi {entries?.length ?? 0}. Gli altri sono nel terminale.</Trans></PanelNote>}
        {top && !truncated && shown.length > 0 && <PanelNote row><Trans>Un solo computer per tutte le chat di {name}.</Trans></PanelNote>}
      </PanelBody>
      {over && <PanelDrop><Trans>Lascia qui per caricare</Trans></PanelDrop>}
    </div>
  )
}

export function ComputerFileRow({ entry, onClick }: { entry: FileEntry; onClick(): void }): ReactNode {
  const formatSize = useComputerSize()
  const when = useWhen()
  const icon = entry.kind === 'dir' ? Folder : entry.kind === 'link' ? Link2 : File
  return (
    <div className={cn(entry.name.startsWith('.') && 'opacity-60')}>
      <PanelRow testId="computer-file" mark={<Icon icon={icon} className="size-4 text-muted-foreground" />} name={entry.name} hint={entry.name} onClick={onClick}
        when={<span className="flex gap-nav-inset tabular-nums">{entry.kind !== 'dir' && <span>{formatSize(entry.size)}</span>}<span className="min-w-12 text-right">{entry.mtime > 0 && when(entry.mtime)}</span></span>} />
    </div>
  )
}

/** One file: what is in it when it can be read here, and the way to have it on the Mac. */
function FileView({ agentId, path, name, onBack, onDownload, busy, children }: { agentId: string; path: string; name: string; onBack(): void; onDownload(): void; busy: boolean; children: ReactNode }): ReactNode {
  const { t } = useLingui()
  const formatSize = useComputerSize()
  const [result, setResult] = useState<FilesReadResult | null>(null)
  const [failed, setFailed] = useState(false)
  const [again, setAgain] = useState(0)
  useEffect(() => {
    let live = true
    setFailed(false)
    void api.filesRead(agentId, path).then((r) => { if (live) setResult(r) }).catch(() => { if (live) setFailed(true) })
    return () => { live = false }
  }, [agentId, path, again])
  const lines = result?.kind === 'text' ? result.content.split('\n') : []
  const save = <PanelButton disabled={busy} onClick={onDownload}><Trans>Scarica sul Mac</Trans></PanelButton>
  return (
    <div className="flex h-full flex-col">
      <PanelBack name={name} label={t`Torna ai file`} onBack={onBack}><PanelIcon icon={Download} label={t`Scarica sul Mac`} disabled={busy} onClick={onDownload} /></PanelBack>
      <PanelBody reading testId="computer-file-view">
        {children}
        {failed ? <PanelAlert tone="bad" end={<PanelButton onClick={() => setAgain(again + 1)}><Trans>Riprova</Trans></PanelButton>}><Trans>Non riesco a leggere il file</Trans></PanelAlert>
          : result === null ? <PanelWaiting label={t`Caricamento…`} />
          : result.kind === 'text' ? <Code aCapo className="border-0 bg-transparent p-0">
            {lines.slice(0, PREVIEW_MAX_LINES).map((line, i) => <div key={i} className="flex gap-row-gap"><Text as="span" size="inherit" tone="muted" shrink={false} className="w-6 select-none text-right">{i + 1}</Text><span className="min-w-0 flex-1">{line || ' '}</span></div>)}
            {lines.length > PREVIEW_MAX_LINES && '…'}
          </Code>
          : result.kind === 'image' ? <img src={`data:${result.mime};base64,${result.base64}`} alt={name} className="w-full rounded-field border border-border object-contain" />
          : result.kind === 'binary' ? <PanelEmpty end={save}><Trans>Questo file non si può leggere qui. {formatSize(result.size)}.</Trans></PanelEmpty>
          : <PanelEmpty end={save}><Trans>Troppo grande per l’anteprima. {formatSize(result.size)}.</Trans></PanelEmpty>}
      </PanelBody>
    </div>
  )
}
