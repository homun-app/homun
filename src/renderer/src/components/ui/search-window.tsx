// La finestra di ricerca dell'app, sulle misure dei mockup: il campo fa da testata, sotto scorrono i
// gruppi di risultati. Chi la usa porta i gruppi e le righe (ListRow); qui stanno il guscio, i titoli,
// le frasi e la tastiera: le frecce passano dal campo ai risultati e tornano.
import { useRef, type ReactNode } from 'react'
import { useLingui } from '@lingui/react/macro'
import { Button } from './button'
import { Dialog, DialogContent, DialogTitle } from './dialog'
import { X } from './glyphs'
import { Icon } from './icon'
import { SearchField } from './search-field'
import { Text } from './text'

/** Dove va il fuoco con una freccia: `null` se non c'è un altro posto (o se il fuoco è altrove). */
export function nextStop<T>(stops: readonly T[], from: T, key: string): T | null {
  const at = stops.indexOf(from)
  if (at < 0 || (key !== 'ArrowDown' && key !== 'ArrowUp')) return null
  return stops[at + (key === 'ArrowDown' ? 1 : -1)] ?? null
}

export function SearchWindow({ title, placeholder, value, onChange, onEnter, onClose, keepFocus, testId, children }: {
  /** il nome accessibile della finestra e del campo */
  title: string
  placeholder: string
  value: string
  onChange(v: string): void
  onEnter?(): void
  onClose(): void
  /** vero se chi si è aperto si tiene il fuoco: allora non torna al bottone che ha aperto la finestra */
  keepFocus?(): boolean
  testId?: string
  children: ReactNode
}): ReactNode {
  const { t } = useLingui()
  const results = useRef<HTMLDivElement>(null)
  const arrows = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.nativeEvent.isComposing) return
    const stops = [e.currentTarget.querySelector<HTMLElement>('input'), ...(results.current?.querySelectorAll<HTMLElement>('[role=button]') ?? [])]
    const next = nextStop(stops, document.activeElement as HTMLElement | null, e.key)
    if (!next) return
    e.preventDefault()
    next.focus()
  }
  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose() }}>
      <DialogContent showCloseButton={false} aria-describedby={undefined} data-testid={testId} onKeyDown={arrows}
        className="flex w-150 max-w-[calc(100%_-_--spacing(12))] max-h-[calc(100dvh_-_--spacing(12))] flex-col gap-0 overflow-hidden p-0"
        onCloseAutoFocus={(e) => { if (keepFocus?.()) e.preventDefault() }}>
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <div className="flex shrink-0 items-center gap-nav-inset border-b py-2 pl-card-inset pr-2">
          {/* no autoFocus: the window focuses its first field once it guards the focus, so what is closing cannot take it away */}
          <SearchField bare value={value} onChange={onChange} onEnter={onEnter} ariaLabel={title} placeholder={placeholder} testId="search-input" />
          <Button icon size="sm" variant="ghost" aria-label={t`Chiudi`} title={t`Chiudi`} onClick={onClose}><Icon icon={X} /></Button>
        </div>
        <div ref={results} className="flex min-h-0 flex-col gap-4 overflow-y-auto scroll-thin px-2 py-3">{children}</div>
      </DialogContent>
    </Dialog>
  )
}

/** Un gruppo di risultati: il titolo grigio e le righe. `live` fa leggere ad alta voce il titolo quando cambia (il conteggio). */
export function SearchGroup({ title, live, children }: { title: ReactNode; live?: boolean; children?: ReactNode }): ReactNode {
  return (
    <div className="flex shrink-0 flex-col gap-1">
      <Text as="div" size="label" tone="muted" className="px-3" {...(live ? { role: 'status' } : {})}>{title}</Text>
      {children}
    </div>
  )
}

/** Una frase al posto delle righe, o sotto: si cerca ancora, non c'è niente, qualcosa non si è letto. */
export function SearchNote({ children }: { children: ReactNode }): ReactNode {
  return <Text size="body" tone="muted" className="px-3 py-1">{children}</Text>
}
