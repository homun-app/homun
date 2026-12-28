import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { Download, RefreshCw, ArrowUp, Eye, EyeOff, Folder, FileText, Link2, AlertCircle } from 'lucide-react'
import { api, useStore } from '../store'
import { useComputerSize } from '../lib/use-computer-size'
import { ipcErrorMessage } from '../lib/ipc-error'
import { cn } from '../lib/utils'
import { Button } from './ui/button'
import { Notice } from './ui/notice'
import { PageColumn } from './ui/page-shell'
import { ListGroup } from './ui/list-group'
import { ListRow } from './ui/list-row'
import { Code } from './ui/code'
import { Icon } from './ui/icon'
import type { FileEntry, FilesListResult, FilesReadResult } from '../../../shared/types'
import { Text } from './ui/text'

const AUTO_REFRESH_MS = 5_000

const PREVIEW_MAX_LINES = 5_000

export function ComputerFiles({ agentId, active, footer }: { agentId: string; active: boolean; footer?: React.ReactNode }) {
  const { t } = useLingui()
  const formatSize = useComputerSize()
  const name = useStore((s) => s.agents.find((a) => a.id === agentId)?.name)
  const [path, setPath] = useState('')
  const [home, setHome] = useState<string | null>(null)
  const [entries, setEntries] = useState<FileEntry[]>([])
  // until the first answer nothing is known: an empty list would read as «no files»
  const [listed, setListed] = useState(false)
  const [truncated, setTruncated] = useState(false)
  const [error, setError] = useState('')
  const [showHidden, setShowHidden] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [preview, setPreview] = useState<{ name: string; result: FilesReadResult } | null>(null)
  const [previewError, setPreviewError] = useState('')
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState('')
  const [narrow, setNarrow] = useState(false)
  const holder = useRef<HTMLDivElement | null>(null)
  const owner = useRef<string | null>(null)
  const pathRef = useRef(path)
  pathRef.current = path
  const selectedRef = useRef(selected)
  selectedRef.current = selected

  const load = useCallback(
    async (target: string) => {
      try {
        const r: FilesListResult = await api.filesList(agentId, target)
        setError('')
        setEntries(r.entries)
        setListed(true)
        setTruncated(r.truncated)
        if (r.home !== undefined && home === null) {
          setHome(r.home)
          owner.current = r.home.startsWith('home/') ? r.home.slice(5) : null
        }
        const keep = selectedRef.current
        if (keep && !r.entries.some((e) => e.name === keep)) {
          setSelected(null)
          setPreview(null)
        }
        return r
      } catch (e) {
        setError(ipcErrorMessage(e))
        return null
      }
    },
    [agentId, home]
  )

  useEffect(() => {
    void (async () => {
      const root = await load('')
      if (root?.home) {
        setPath(root.home)
        await load(root.home)
      }
    })()
  }, [agentId])

  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => void load(pathRef.current), AUTO_REFRESH_MS)
    const off = api.onEvent((e) => {
      if (e.type === 'computer-activity' && owner.current !== null && e.ownerId === owner.current) {
        void load(pathRef.current)
      }
    })
    return () => {
      clearInterval(timer)
      off()
    }
  }, [active, load])

  useEffect(() => {
    const el = holder.current
    if (!el) return
    const ro = new ResizeObserver(() => setNarrow(el.offsetWidth < 620))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const crumbs = useMemo(() => (path === '' ? [] : path.split('/')), [path])

  const inHome = home && (path === home || path.startsWith(`${home}/`))
  const openDir = (next: string) => {
    setPreviewError('')
    setPath(next)
    setSelected(null)
    setPreview(null)
    void load(next)
  }

  const openFile = async (entry: FileEntry) => {
    setSelected(entry.name)
    setPreview(null)
    setPreviewError('')
    const p = path === '' ? entry.name : `${path}/${entry.name}`
    try {
      const result = await api.filesRead(agentId, p)
      setPreview({ name: entry.name, result })
    } catch (e) {
      setPreviewError(ipcErrorMessage(e))
    }
  }

  const download = async () => {
    if (!selected) return
    setBusy(true)
    setToast('')
    try {
      const p = path === '' ? selected : `${path}/${selected}`
      const r = await api.filesDownload(agentId, p)
      if (r?.ok) setToast(t`Scaricato: ${r.name ?? selected}`)
    } catch (e) {
      setToast(ipcErrorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const upload = async () => {
    setBusy(true)
    setToast('')
    try {
      const results = await api.filesUpload(agentId, path)
      const ok = results.filter((r) => r.ok).length
      const skipped = results.filter((r) => r.skipped).length
      if (ok) setToast(skipped > 0 ? t`Caricati ${ok} file, ${skipped} saltati.` : t`Caricati ${ok} file.`)
      else if (results.length) setToast(t`Nessun file caricato.`)
      await load(pathRef.current)
    } catch (e) {
      setToast(ipcErrorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault()
    const dropped = Array.from(e.dataTransfer?.files ?? [])
    if (!dropped.length) return
    setBusy(true)
    setToast('')
    try {
      for (const file of dropped) {
        const name = file.name
        let r = await api.filesImportDropped(agentId, path, file)
        if (!r.ok && r.reason === 'exists') {
          if (window.confirm(t`Sostituire «${name}»?`)) {
            r = await api.filesImportDropped(agentId, path, file, true)
          } else {
            continue
          }
        }
        if (r.ok) setToast(t`Caricato: ${r.name}`)
      }
      await load(pathRef.current)
    } catch (err) {
      setToast(ipcErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const visible = entries.filter((e) => showHidden || !e.name.startsWith('.'))

  const previewPane = (
    <div className={cn('flex min-h-0 flex-col', narrow ? 'h-2/5 border-t' : 'w-1/2 border-l')}>
      <div className="shrink-0 border-b">
        <PageColumn inset="panel" className="flex min-h-10 items-center gap-1">
          <Text weight="medium" truncate className="flex-1">{preview?.name ?? selected ?? <Trans>Anteprima</Trans>}</Text>
          <Button variant="ghost" size="sm" icon aria-label={t`Scarica sul Mac`} title={t`Scarica sul Mac`} disabled={!selected || busy} onClick={() => void download()}>
            <Download className="size-4" />
          </Button>
        </PageColumn>
      </div>
      <div className="min-h-0 flex-1 overflow-auto scroll-thin [scrollbar-gutter:stable]">
        <PageColumn inset="panel-scroll" className="py-2">
          {previewError && <Notice tone="destructive">{previewError}</Notice>}
          {!previewError && preview === null && (
            <Notice>
              <Trans>Caricamento…</Trans>
            </Notice>
          )}
          {preview?.result.kind === 'text' && (
            <Code aCapo>
              {preview.result.content
                .split('\n')
                .slice(0, PREVIEW_MAX_LINES)
                .map((line, i) => (
                  <div key={i} className="whitespace-pre-wrap">
                    <Text as="span" size="inherit" tone="muted" className="mr-2 inline-block w-8 select-none text-right">{i + 1}</Text>
                    {line || ' '}
                  </div>
                ))}
              {preview.result.content.split('\n').length > PREVIEW_MAX_LINES && (
                <Text as="div" size="inherit" tone="muted" shrink={false}><Trans>…</Trans></Text>
              )}
            </Code>
          )}
          {preview?.result.kind === 'image' && (
            <div className="flex items-center justify-center p-3">
              <img src={`data:${preview.result.mime};base64,${preview.result.base64}`} alt={preview.name} className="max-h-full max-w-full object-contain" />
            </div>
          )}
          {preview?.result.kind === 'binary' && (
            <Notice>
              <Trans>File binario ({formatSize(preview.result.size)})</Trans>
            </Notice>
          )}
          {preview?.result.kind === 'too-large' && (
            <Notice>
              <Trans>Troppo grande per l'anteprima ({formatSize(preview.result.size)})</Trans>
            </Notice>
          )}
        </PageColumn>
      </div>
    </div>
  )

  return (
    <div
      className="flex h-full flex-col gap-3"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => void onDrop(e)}
    >
      <div className="shrink-0">
        <PageColumn inset="panel" className="flex items-center gap-1">
          <nav aria-label={t`Percorso`} className="flex min-w-0 flex-1 items-center overflow-x-auto scroll-thin">
            <Button variant="ghost" className="border-0 px-0 text-muted-foreground" title={t`Cartella principale`} onClick={() => openDir('')}>
              {name ? t`Computer di ${name}` : t`Computer del bot`}
            </Button>
            {crumbs.map((crumb, i) => {
              if (inHome && i === 0) return null
              const next = crumbs.slice(0, i + 1).join('/')
              const label = next === home ? t`Lavoro` : crumb
              return (
                <Button key={next} variant="ghost" className="border-0 px-0 text-muted-foreground"
                  title={next} onClick={() => openDir(next)}>
                  <Text as="span" truncate className="max-w-40">{t`, ${label}`}</Text>
                </Button>
              )
            })}
          </nav>
          <div className="flex shrink-0 items-center gap-1">
            {inHome && (
              <Button variant="ghost" size="sm" icon aria-label={t`Vai alla cartella home`} title={t`Vai alla cartella home`} onClick={() => openDir('home')}>
                <ArrowUp className="size-4" />
              </Button>
            )}
            <Button
              variant={showHidden ? 'secondary' : 'ghost'}
              size="sm"
              icon aria-label={showHidden ? t`Nascondi i file nascosti` : t`Mostra i file nascosti`}
              title={showHidden ? t`Nascondi i file nascosti` : t`Mostra i file nascosti`}
              onClick={() => setShowHidden(!showHidden)}
            >
              {showHidden ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </Button>
            <Button variant="ghost" size="sm" icon aria-label={t`Aggiorna`} title={t`Aggiorna`} onClick={() => void load(path)}>
              <RefreshCw className="size-4" />
            </Button>
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => void upload()}>
              <Trans>Carica qui</Trans>
            </Button>
          </div>
        </PageColumn>
      </div>

      {error && (
        <div className="shrink-0 border-b">
          <PageColumn inset="panel">
            <Notice
              tone="destructive"
              icon={<AlertCircle className="size-4" aria-hidden="true" />}
              action={<Button variant="secondary" onClick={() => void load(path)}><Trans>Riprova</Trans></Button>}
            >
              {error}
            </Notice>
          </PageColumn>
        </div>
      )}
      {toast && (
        <div className="shrink-0 border-b py-1">
          <PageColumn inset="panel">
            <Notice>{toast}</Notice>
          </PageColumn>
        </div>
      )}
      {truncated && (
        <div className="shrink-0 border-b py-1">
          <PageColumn inset="panel">
            <Notice>
              <Trans>Sono mostrate solo le prime {entries.length} voci.</Trans>
            </Notice>
          </PageColumn>
        </div>
      )}

      <div ref={holder} className={cn('flex min-h-0 flex-1', narrow ? 'flex-col' : 'flex-row')}>
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto scroll-thin [scrollbar-gutter:stable]">
          <PageColumn inset="panel-scroll" className="flex flex-col gap-3 pb-5">
            {visible.length === 0 && !error && (
              <Text size="small" tone="muted" className="py-6 text-center">
                {listed ? <Trans>Cartella vuota.</Trans> : <Trans>Caricamento…</Trans>}
              </Text>
            )}
            <ListGroup>
              {visible.map((e) => (
                <ComputerFileRow key={e.name} entry={e} selected={selected === e.name}
                  onClick={() => e.kind === 'dir' ? openDir(path ? `${path}/${e.name}` : e.name) : void openFile(e)} />
              ))}
            </ListGroup>
            {footer}
          </PageColumn>
        </div>
        {(selected !== null || preview !== null || previewError !== '') && previewPane}
      </div>
    </div>
  )
}

export function ComputerFileRow({ entry, selected, onClick }: { entry: FileEntry; selected: boolean; onClick(): void }) {
  const { i18n } = useLingui()
  const formatSize = useComputerSize()
  const icon = entry.kind === 'dir' ? Folder : entry.kind === 'link' ? Link2 : FileText
  return (
    <ListRow
      className={selected ? 'bg-muted' : undefined}
      onClick={onClick}
      segno={<Icon icon={icon} className="text-muted-foreground" />}
      titolo={(
        <Text as="span" size="chat" className="block truncate font-normal"
          title={entry.mtime ? new Date(entry.mtime).toLocaleString(i18n.locale) : undefined}>{entry.name}</Text>
      )}
      metadato={entry.kind === 'dir' ? undefined : <Text as="span" size="small" className="tabular-nums">{formatSize(entry.size)}</Text>}
    />
  )
}
