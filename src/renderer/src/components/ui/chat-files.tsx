import { useState } from 'react'
import { useLingui } from '@lingui/react/macro'
import {
  Check,
  Ellipsis,
  FileText,
  FileSpreadsheet,
  FileCode,
  Image,
  SlidersHorizontal,
  Plus,
  LockKeyhole,
  Library,
  X
} from 'lucide-react'
import { kindOf } from '../../../../shared/preview-formats'
import { extension } from '../../../../shared/sheets/model'
import { matchesFile, type FileFilter } from '../../lib/file-filter'
import { type FileRow } from '../../lib/chat-files'
import { Button } from './button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './dropdown-menu'
import { Select } from './select'
import { SearchField } from './search-field'

export function FileIcon({ file, className }: { file: Pick<File, 'name'>; className: string }) {
  const kind = kindOf(file)
  const Icon =
    kind === 'sheet'
      ? FileSpreadsheet
      : kind === 'image'
        ? Image
        : kind === 'code' || kind === 'markdown'
          ? FileCode
          : FileText
  const tone =
    kind === 'sheet'
      ? 'text-primary'
      : kind === 'pdf'
        ? 'text-destructive'
        : kind === 'word'
          ? 'text-chart-2'
          : 'text-muted-foreground'
  return <Icon className={className + ' ' + tone} />
}
export type FileAction = 'preview' | 'reuse' | 'message' | 'latest'
export function FileRows({
  rows,
  act,
  selected,
  busy
}: {
  rows: FileRow[]
  act: (row: FileRow, action: FileAction) => void
  selected?: string[]
  busy?: boolean
}) {
  const { t, i18n } = useLingui()
  return (
    <div role="list">
      {rows.map((row) => {
        const checked = selected?.includes(row.key)
        const reuse = checked ? t`In bozza` : t`Riusa nella chat`
        const more = t`Altre azioni`
        return (
          <div key={row.key} role="listitem" className="flex items-start py-1">
            <button
              type="button"
              className="flex min-w-0 flex-1 items-start gap-2 py-1 text-left hover:text-primary"
              disabled={busy}
              onClick={() => act(row, 'preview')}
              title={row.name}
            >
              <span className="grid h-5 shrink-0 place-items-center"><FileIcon file={row} className="size-4" /></span>
              <span className="min-w-0">
                <span className="block truncate text-small font-medium">{row.name}</span>
                <span className="block truncate text-caption text-muted-foreground">
                  v{row.version} · {row.author || t`Tu`} ·{' '}
                  {i18n.date(row.createdAt, { day: 'numeric', month: 'short', year: 'numeric' })}
                </span>
              </span>
            </button>
            <Button
              icon
              size="sm"
              variant="ghost"
              title={reuse}
              aria-label={reuse + ' · ' + row.name}
              disabled={busy || checked}
              onClick={() => act(row, 'reuse')}
            >
              {checked ? <Check className="size-4" /> : <Plus className="size-4" />}
            </Button>
            {!!row.message && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button icon variant="ghost" size="sm" aria-label={more + ' · ' + row.name} title={more}>
                    <Ellipsis className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => act(row, 'message')}>{t`Vai al messaggio`}</DropdownMenuItem>
                  {row.previous && (
                    <DropdownMenuItem
                      disabled={busy}
                      onSelect={() => act(row.previous!, 'preview')}
                    >{t`Apri v${row.previous.version}`}</DropdownMenuItem>
                  )}
                  {row.latest && row.latest.currentVersion > row.version && (
                    <DropdownMenuItem
                      disabled={busy}
                      onSelect={() => act(row, 'latest')}
                    >{t`Apri v${row.latest.currentVersion}`}</DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        )
      })}
    </div>
  )
}
export function ChatFiles({
  library,
  close,
  browse,
  problem,
  ...props
}: Parameters<typeof FileRows>[0] & { library: boolean; close: () => void; browse: () => void; problem?: string }) {
  const { t } = useLingui()
  const [filter, set] = useState<FileFilter>({ query: '', author: 'all', extension: '', date: 'all' })
  const [expanded, toggle] = useState(false)
  const now = Date.now()
  const rows = props.rows.filter((row) => matchesFile(row, filter, now))
  const title = library ? t`Libreria` : t`File della chat`
  return (
    <section
      aria-label={title}
      className={
        library
          ? 'absolute inset-0 z-20 overflow-auto bg-background px-6 pb-6'
          : 'z-20 w-74 max-w-full shrink-0 overflow-auto border-l bg-background px-4 pb-4 max-md:absolute max-md:inset-y-0 max-md:right-0'
      }
    >
      <header className="flex h-col-head items-center justify-between">
        <h2 className="text-body font-semibold">{title}</h2>
        <Button icon size="sm" variant="ghost" onClick={close} aria-label={t`Chiudi`}>
          <X className="size-4" />
        </Button>
      </header>
      <div className="flex items-center border-b">
        <SearchField
          className="min-w-0 flex-1 bg-transparent px-0 text-small"
          value={filter.query}
          onChange={(query) => set({ ...filter, query })}
          placeholder={t`Cerca per nome…`}
          ariaLabel={t`Cerca per nome…`}
        />
        <Button
          size="sm"
          variant="ghost"
          icon
          className={filter.author !== 'all' || filter.date !== 'all' || filter.extension ? 'text-primary' : ''}
          aria-label={t`Filtri`}
          aria-expanded={expanded}
          onClick={() => toggle(!expanded)}
        >
          <SlidersHorizontal className="size-4" />
        </Button>
      </div>
      {expanded && (
        <div className="flex flex-wrap gap-1 py-2">
          <Select
            className="w-auto text-small"
            aria-label={t`Autore`}
            value={filter.author}
            onChange={(e) => set({ ...filter, author: e.target.value as FileFilter['author'] })}
          >
            <option value="all">{t`Tutti i file`}</option>
            <option value="me">{t`Caricati da me`}</option>
            <option value="bots">{t`Creati dai bot`}</option>
          </Select>
          <Select
            className="w-auto text-small"
            aria-label={t`Tipo`}
            value={filter.extension}
            onChange={(e) => set({ ...filter, extension: e.target.value })}
          >
            <option value="">{t`Tutti i tipi`}</option>
            {[...new Set(props.rows.map((r) => extension(r.name)).concat(filter.extension))]
              .filter(Boolean)
              .map((ext) => (
                <option key={ext} value={ext}>
                  {ext.toUpperCase()}
                </option>
              ))}
          </Select>
          <Select
            className="w-auto text-small"
            aria-label={t`Data`}
            value={filter.date}
            onChange={(e) => set({ ...filter, date: e.target.value as FileFilter['date'] })}
          >
            <option value="all">{t`Sempre`}</option>
            <option value="today">{t`Oggi`}</option>
            <option value="yesterday">{t`Ieri`}</option>
            <option value="week">{t`Questa settimana`}</option>
            <option value="month">{t`Questo mese`}</option>
          </Select>
        </div>
      )}
      {problem && (
        <p role="alert" className="text-small text-destructive">
          {problem}
        </p>
      )}
      <FileRows {...props} rows={rows} />
      {!rows.length && !problem && <p className="py-4 text-small text-muted-foreground">{t`Nessun risultato.`}</p>}
      <p className="mt-2 flex items-center gap-2 border-t py-2 text-caption text-muted-foreground">
        <LockKeyhole className="size-4" />
        {t`Solo sul Mac · Accesso riservato`}
      </p>
      {!library && (
        <Button size="sm" variant="ghost" onClick={browse}>
          <Library className="size-4" />
          {t`Libreria`}
        </Button>
      )}
    </section>
  )
}
