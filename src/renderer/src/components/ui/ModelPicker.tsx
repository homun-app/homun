// Fase 18b (H5.3): il selettore del modello — combobox con ricerca che
// sostituisce le <select> dei modelli nelle Impostazioni (bot, predefiniti,
// auto-review, catena delle riserve, routine). Ogni riga mostra id, finestra
// di contesto, le etichette visione/ragionamento/niente tool e il prezzo
// $/M (o «locale»/«—»); si può anche scrivere un id libero (modello nuovo non
// ancora nel catalogo) e confermarlo con Invio. Stile e token delle
// Impostazioni attuali, testi con le macro Lingui (17a).
import { useEffect, useId, useRef, useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import { ChevronRight } from 'lucide-react'
import { Slider } from 'radix-ui'
import { DropdownMenuItem } from './dropdown-menu'
import type { ModelInfo, ThinkingSetting } from '../../../../shared/types'
import { isLocalModel } from '../../../../main/agent/live-models'

/** Fase 18b (H3): le etichette dei livelli di ragionamento (descriptor Lingui). */
export const THINKING_LABELS: Record<string, MessageDescriptor> = {
  default: msg`Predefinito`,
  off: msg`Spento`,
  minimal: msg`Minimo`,
  low: msg`Basso`,
  medium: msg`Medio`,
  high: msg`Alto`,
  xhigh: msg`Molto alto`,
  max: msg`Massimo`
}

/** Il prezzo «$0,30 / $1,20 per M» (ingresso/uscita), virgola decimale come nel resto della UI. */
function fmtUsd(n: number): string {
  return '$' + (n >= 1 ? n.toFixed(2) : n.toFixed(3)).replace('.', ',')
}

/** La finestra di contesto «128k» (arrotondata ai k). */
function fmtContext(w: number): string {
  return `${Math.max(1, Math.round(w / 1024))}k`
}

export interface ModelPickerProps {
  /** l'elenco (unione catalogo + vivo) dell'api listModels */
  models: ModelInfo[]
  /** l'id scelto (stringa vuota/null = nessuno) */
  value: string | null | undefined
  onChange(id: string | null): void
  /** testo del campo quando non c'è valore (es. «predefinito…») */
  placeholder?: string
  disabled?: boolean
  className?: string
  /**
   * M8 (fase 0.3.1001): 'md' porta il campo a h-9 con text-sm, gemello della
   * <select> comune (ui/select) — sulla stessa riga, stessa altezza e baseline.
   * Default 'sm': l'aspetto compatto di sempre.
   */
  size?: 'sm' | 'md'
  /**
   * GC2 (fase guida-correzioni): invece del campo di testo, il trigger è una
   * PILLOLA (il testo la passa il chiamante, per esempio «Altri modelli…»)
   * che apre l'elenco — il VALORE SCELTO non si mostra mai nel trigger: lo
   * stato scelto vive nelle pillole attorno, come nella guida.
   */
  pillTrigger?: { label: string }
  /** C1 (fase linguaggio): aperto in partenza — lo stato APERTO ha la sua scena nella pagina dei componenti (come il dialogo e il menu); il default è chiuso */
  defaultOpen?: boolean
}

export function ModelPicker({ models, value, onChange, placeholder, disabled, className, size = 'sm', pillTrigger, defaultOpen }: ModelPickerProps) {
  const { t } = useLingui()
  const [open, setOpen] = useState(defaultOpen ?? false)
  // null = il campo mostra il valore scelto; stringa = l'utente sta cercando
  const [query, setQuery] = useState<string | null>(null)
  const [hi, setHi] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const listId = useId()

  const text = query ?? value ?? ''
  const q = query?.toLowerCase().trim() ?? ''
  const filtered = q
    ? models.filter((m) => m.id.toLowerCase().includes(q) || (m.label ?? '').toLowerCase().includes(q))
    : models

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false)
        setQuery(null)
      }
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const commit = (id: string): void => {
    onChange(id || null)
    setOpen(false)
    setQuery(null)
  }

  const priceOf = (m: ModelInfo): string =>
    m.cost ? t`${fmtUsd(m.cost.input)} / ${fmtUsd(m.cost.output)} per M` : (m.local && isLocalModel('ollama', m.id)) ? t`locale` : '—'

  return (
    <div ref={rootRef} className={`relative ${className ?? ''}`}>
      {pillTrigger ? (
        // GC2: pillola che apre l'elenco — mai il valore scelto nel trigger
        <button
          type="button"
          data-testid="model-picker-pill"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listId}
          disabled={disabled}
          onClick={() => { setOpen(!open); setHi(0) }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setOpen(true)
              setHi((i) => Math.min(i + 1, filtered.length - 1))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setHi((i) => Math.max(i - 1, 0))
            } else if (e.key === 'Escape') {
              if (open) e.preventDefault()
              setOpen(false)
              setQuery(null)
            }
          }}
        >
          {pillTrigger.label}
        </button>
      ) : (
      <input
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && filtered[hi] ? `${listId}-${hi}` : undefined}
        className={
          size === 'md'
            ? // M8: gemello della <select> comune (ui/select) — h-9, text-sm
              'h-9 w-full rounded-control border border-input bg-transparent px-3 py-1 text-body shadow-xs outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] disabled:opacity-50'
            : 'w-full rounded-control bg-muted px-2 py-2 text-caption outline-none disabled:opacity-40'
        }
        disabled={disabled}
        placeholder={placeholder}
        value={text}
        onFocus={() => { setOpen(true); setHi(0) }}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); setHi(0) }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setOpen(true)
            setHi((i) => Math.min(i + 1, filtered.length - 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setHi((i) => Math.max(i - 1, 0))
          } else if (e.key === 'Enter') {
            e.preventDefault()
            // la riga evidenziata, oppure il testo libero (modello nuovo non
            // ancora nel catalogo): si può scrivere e confermare
            commit(filtered[hi]?.id ?? text.trim())
          } else if (e.key === 'Escape') {
            if (open) e.preventDefault()
            setOpen(false)
            setQuery(null)
          }
        }}
      />
      )}
      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto scroll-thin rounded-control border border-border bg-card p-1 shadow-soft"
        >
          {filtered.length === 0 && (
            <li className="px-2 py-2 text-caption text-muted-foreground">
              <Trans>nessun modello in elenco: scrivi l'id e premi Invio</Trans>
            </li>
          )}
          {filtered.map((m, i) => (
            <li
              key={m.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={m.id === value}
              className={`flex cursor-pointer items-center gap-2 rounded-control px-2 py-2 text-caption ${i === hi ? 'bg-accent' : ''} ${m.id === value ? 'font-medium' : ''}`}
              onMouseEnter={() => setHi(i)}
              onMouseDown={(e) => { e.preventDefault(); commit(m.id) }}
            >
              <span className="min-w-0 flex-1 truncate font-mono">{m.id}</span>
              {m.contextWindow !== undefined && (
                <span className="shrink-0 text-caption text-muted-foreground">{fmtContext(m.contextWindow)}</span>
              )}
              {m.vision === true && <span className="shrink-0 text-caption text-muted-foreground">{t`visione`}</span>}
              {m.thinkingLevels.length > 0 && <span className="shrink-0 text-caption text-muted-foreground">{t`ragionamento`}</span>}
              {m.tools === false && <span className="shrink-0 text-caption text-destructive">{t`niente tool`}</span>}
              <span className="shrink-0 text-caption text-muted-foreground">{priceOf(m)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function PromptLevels({ value, options, apply, model, selectModel }: {
  selectModel?: () => void
  value: ThinkingSetting
  options: ThinkingSetting[]
  apply(level: ThinkingSetting): void
  model?: string
}) {
  const { t, i18n } = useLingui()
  const choices = [...new Set<ThinkingSetting>(['default', ...options])]
  const [preview, change] = useState<number>()
  const index = preview ?? choices.indexOf(value)
  const label = (l: ThinkingSetting) => i18n._(THINKING_LABELS[l])
  return <div className="w-64 max-w-full p-1">
    {selectModel ? <DropdownMenuItem className="gap-1 px-2" onSelect={selectModel} aria-label={t`Seleziona modello`}>
      <span className="min-w-0 truncate">{model}</span>
      {choices.length > 1 && <span className="shrink-0 text-muted-foreground">{label(choices[index] ?? value)}</span>}
      <ChevronRight className="ml-auto size-4" />
    </DropdownMenuItem> : <div className="flex items-center justify-between gap-2 px-2 py-1 text-small">
      <span className="truncate">{model}</span>
      <span className="shrink-0 text-muted-foreground">{label(choices[index] ?? value)}</span>
    </div>}
    {choices.length > 1 && index >= 0 && <Slider.Root min={0} max={choices.length - 1} step={1} value={[index]}
      className="relative mx-2 flex h-8 touch-none items-center select-none"
      onKeyDown={e => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'ArrowUp', 'ArrowDown'].includes(e.key)) e.stopPropagation() }}
      onValueChange={([n]) => change(n)} onValueCommit={([n]) => { if (choices[n]) apply(choices[n]); change(undefined) }}>
      <Slider.Track className="relative h-5 grow rounded-full bg-muted">
        <Slider.Range className="absolute h-full rounded-full bg-primary" />
        <span aria-hidden="true" className="absolute inset-0 flex items-center justify-between px-2">
          {choices.map((choice, n) => <span key={choice} className={n <= index
            ? 'size-1 rounded-full bg-primary-foreground/70' : 'size-1 rounded-full bg-muted-foreground/60'} />)}
        </span>
      </Slider.Track>
      <Slider.Thumb aria-label={t`Livello di ragionamento`} aria-valuetext={label(choices[index] ?? value)}
        className="block size-5 rounded-full border border-border bg-primary-foreground shadow-soft focus-visible:ring-2 focus-visible:ring-ring" />
    </Slider.Root>}
    {(!selectModel || (choices.length > 1 && index < 0)) && <div className="flex flex-wrap justify-between">
      {choices.map(l => <DropdownMenuItem key={l} className="px-1 text-caption" onSelect={() => apply(l)}>
        {label(l)}{value === l && ' ✓'}
      </DropdownMenuItem>)}
    </div>}
  </div>
}
