// Fase impostazioni (I1): UN solo selettore di modello, per i quattro posti
// che ne avevano uno ciascuno (cervello dei bot, revisore, riserve, pannello
// del bot). La riga chiusa mostra il nome del modello e, piccolo e grigio, il
// provider — niente dimensioni né «vede · ragiona». Il popover ha la ricerca
// in cima (fuoco automatico), i modelli pronti raggruppati per provider con
// le capacità come icone (occhio = vede, lampadina = ragiona), e sotto un
// separatore i provider da COLLEGARE: «Collega» apre il foglio di I2 già sul
// tipo giusto; a collegamento riuscito il popover si riapre sui modelli
// nuovi, col primo adatto evidenziato. Il ragionamento non è un secondo menu
// accanto: sta nel «⋯» della riga chiusa (I1.4), solo quando il modello ha
// livelli. Combobox: aria-expanded, frecce, Invio, Esc.
// G7.1 (fase gerarchia pannello): `trigger` — un trigger ESTERNO al posto della
// riga chiusa (la pillola del modello sulla testata del pannello del bot) apre
// lo STESSO popover, ancorato alla radice: bordo sinistro su quello del
// trigger, 4 sotto. `open`/`onOpenChange`: lo lasciano aprire anche da fuori
// («Cambia modello» del menu «⋯», «Scegli un modello» in chat). Un elenco di
// modelli in un posto solo: questo.
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import { Check, ChevronDown, Eye, Lightbulb, MoreHorizontal, Search } from 'lucide-react'
import { api, useStore } from '../../store'
import type { FallbackRoute, ModelInfo, ProviderKind, ProviderPublic, ThinkingSetting } from '../../../../shared/types'
import { hostOfBaseUrl } from '../../../../shared/network-host'
import { modelEntries, filterModelEntries, connectableKinds, firstSuitableModel, type ModelEntry } from '../../lib/model-select'
import { MODEL_DEFAULTS_BY_KIND } from '../../../../main/agent/model-defaults'
import { THINKING_LABELS } from './ModelPicker'
import { AddProviderSheet, KIND_LABELS, ProviderMark } from '../settings/AddProviderSheet'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from './dropdown-menu'
import { cn } from '../../lib/utils'

/** Lo stato dei modelli di un provider: in carico, guasto o pronto. */
type ProviderModels = { state: 'loading' } | { state: 'error' } | { state: 'ok'; models: ModelInfo[] }

/**
 * R6 (fase ritocchi-beta31): il nome leggibile del gruppo del provider — usa
 * il nome configurato (come nelle Impostazioni); se manca o è il solo host
 * per un tipo noto (es. `api.deepseek.com` per `deepseek`), mostra il nome
 * leggibile del tipo (`DeepSeek`, `Z.ai`, `Ollama`…); in ultimo l'host o l'id.
 */
export function providerGroupLabel(p: Pick<ProviderPublic, 'id' | 'name' | 'kind' | 'baseUrl'>): string {
  const name = (p.name ?? '').trim()
  const host = hostOfBaseUrl(p.baseUrl ?? '') ?? ''
  const known = p.kind !== 'openai-compatible' && p.kind !== 'custom' ? KIND_LABELS[p.kind] : undefined
  if (known && (!name || (host && name.toLowerCase() === host.toLowerCase()))) return known
  return name || host || KIND_LABELS[p.kind] || p.id
}

export interface ModelSelectProps {
  /** la scelta di oggi (providerId + model); null = nessuno / «come gli altri» */
  value: FallbackRoute | null
  onChange(route: FallbackRoute | null): void
  /** revisore (I1.3): prima voce «Nessuno» — salva null */
  visionOnly?: boolean
  allowNone?: boolean
  /** what «no model» means here, when it is not «Nessuno» */
  noneLabel?: string
  /** pannello del bot (I1.3): prima voce «Come gli altri · <modello principale>» */
  allowFollowMain?: boolean
  /** il livello di ragionamento di oggi (I1.4) */
  thinking?: ThinkingSetting | null
  onThinking?(level: ThinkingSetting): void
  /**
   * I1.4/I6: da dove vengono i livelli di ragionamento quando value è vuoto —
   * per «Come gli altri» è il modello PRINCIPALE risolto (il ⋯ resta offerto
   * anche seguendo gli altri, come faceva la select di prima)
   */
  followModel?: FallbackRoute | null
  placeholder?: string
  ariaLabel?: string
  className?: string
  /**
   * RV4 (fase beta.2): apre subito l'elenco al primo render (il foglio del
   * modello del bot ci arriva già col cerca-modello in vista, un clic in meno)
   */
  defaultOpen?: boolean
  /**
   * G7.1: un trigger ESTERNO al posto della riga chiusa. Riceve il clic che
   * apre e chiude e lo stato per gli aid; il popover resta ancorato alla
   * radice (bordo sinistro su quello del trigger, 4 sotto). Il «⋯» del
   * ragionamento, che sta accanto alla riga chiusa, va in fondo al popover.
   */
  trigger?: (props: ModelSelectTriggerProps) => ReactNode
  /** aperto da fuori (lo stato del pannello del bot): con `open` decide chi chiama */
  open?: boolean
  onOpenChange?(open: boolean): void
  /** classi in più sul popover: la larghezza, quando il posto è stretto (di sotto: fino a 26rem) */
  popoverClassName?: string
}

/** Ciò che ModelSelect dà al trigger esterno: vanno tutti sul bottone che si apre. */
export interface ModelSelectTriggerProps {
  open: boolean
  onClick(): void
  'aria-haspopup': 'listbox'
  'aria-expanded': boolean
  'aria-controls'?: string
}

/** I1.4: i livelli del ragionamento — lo stesso elenco accanto alla riga chiusa e in fondo al popover con un trigger esterno. */
function ThinkingLevels({ levels, thinking, onThinking }: { levels: ThinkingSetting[]; thinking?: ThinkingSetting | null; onThinking(level: ThinkingSetting): void }) {
  const { i18n } = useLingui()
  return (
    <DropdownMenuRadioGroup
      value={levels.includes((thinking ?? 'default') as ThinkingSetting) ? (thinking ?? 'default') : 'default'}
      onValueChange={(v) => onThinking(v as ThinkingSetting)}
    >
      {(['default', ...levels] as ThinkingSetting[]).map((l) => (
        <DropdownMenuRadioItem key={l} value={l}>
          {l === 'default' ? i18n.t(msg`Ragionamento: Predefinito`) : i18n.t(THINKING_LABELS[l] ?? msg`${l}`)}
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  )
}

export function ModelSelect({
  value, onChange, visionOnly, allowNone, noneLabel, allowFollowMain, thinking, onThinking, followModel,
  placeholder, ariaLabel, className, defaultOpen, trigger, open: openProp, onOpenChange, popoverClassName
}: ModelSelectProps) {
  const { t } = useLingui()
  const providers = useStore((s) => s.providers)
  const mainModel = useStore((s) => s.mainModel)
  const [openLocal, setOpenLocal] = useState(defaultOpen ?? false)
  // controllabile: con `open` comanda chi chiama (e la chiusura gli torna con
  // onOpenChange), altrimenti il popover si governa da sé
  const open = openProp ?? openLocal
  const setOpen = (next: boolean): void => {
    setOpenLocal(next)
    onOpenChange?.(next)
  }
  const [query, setQuery] = useState('')
  const [hi, setHi] = useState(0)
  const [modelsBy, setModelsBy] = useState<Record<string, ProviderModels>>({})
  // «Collega» (I1.2): il foglio di collegamento, col tipo già scelto
  const [connectKind, setConnectKind] = useState<ProviderKind | null>(null)
  // dopo un collegamento riuscito: il popover si riapre e il PRIMO ADEGUATO
  // del provider nuovo resta evidenziato
  const [highlightProvider, setHighlightProvider] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const listId = useId()

  const active = providers.filter((p) => p.enabled)

  /** scarica i modelli di un provider (una volta per stato noto) */
  const load = (providerId: string): void => {
    setModelsBy((prev) => (prev[providerId] ? prev : { ...prev, [providerId]: { state: 'loading' } }))
    void api.listModels(providerId)
      .then((ms) => setModelsBy((prev) => ({ ...prev, [providerId]: { state: 'ok', models: ms } })))
      .catch(() => setModelsBy((prev) => ({ ...prev, [providerId]: { state: 'error' } })))
  }

  useEffect(() => {
    for (const p of active) load(p.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providers.length, providers.map((p) => p.id).join(',')])

  // chiusura al clic fuori (il foglio di collegamento sta DENTRO rootRef e
  // non chiude il popover: si riapre da solo al salvataggio)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  // Esc chiude il popover anche quando il fuoco non è sulla ricerca: si ascolta
  // il documento, come fanno i popover di Radix. La ricerca lo ha già gestito
  // (defaultPrevented): non si chiude due volte
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !e.defaultPrevented) setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  const entries = useMemo(
    () => modelEntries(active, Object.fromEntries(
      active.map((p) => {
        const st = modelsBy[p.id]
        const list = st && st.state === 'ok' ? st.models : []
        return [p.id, visionOnly ? list.filter(m => m.vision === true) : list]
      })
    ) as Record<string, ModelInfo[]>),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [providers, modelsBy, visionOnly]
  )
  const filtered = useMemo(() => filterModelEntries(entries, query), [entries, query])

  // il modello da cui vengono i livelli del ragionamento: quello scelto, o
  // il principale risolto quando si segue «Come gli altri»
  const levelSource = value && value.model ? value : (followModel && followModel.model ? followModel : null)
  const chosen = levelSource
    ? entries.find((e) => e.providerId === levelSource.providerId && e.model.id === levelSource.model)
    : undefined
  const chosenLabel = value
    ? (chosen?.model.label ?? chosen?.model.id ?? value.model)
    : null
  const chosenProvider = value ? providers.find((p) => p.id === value.providerId) : undefined
  const chosenProviderName = value ? (chosenProvider ? providerGroupLabel(chosenProvider) : value.providerId) : null
  const levels = chosen?.model.thinkingLevels ?? []

  // il popover si apre con il fuoco sulla ricerca e la scelta già evidenziata
  useEffect(() => {
    if (!open) return
    setQuery('')
    const at = filtered.findIndex((e) => value && e.providerId === value.providerId && e.model.id === value.model)
    setHi(at >= 0 ? at : 0)
    requestAnimationFrame(() => searchRef.current?.focus())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // dopo un collegamento riuscito (I1.2): appena i modelli del provider nuovo
  // arrivano, il popover si riapre col primo adatto evidenziato
  useEffect(() => {
    if (!highlightProvider) return
    const st = modelsBy[highlightProvider]
    if (st?.state !== 'ok') return
    const at = filtered.findIndex((e) => e.providerId === highlightProvider)
    if (at >= 0) {
      // il «primo adatto»: il predefinito del tipo quando c'è, altrimenti il
      // primo che dichiara di usare i tool
      const p = providers.find((x) => x.id === highlightProvider)
      const preferred = p ? MODEL_DEFAULTS_BY_KIND[p.kind]?.defaultModel : undefined
      const within = firstSuitableModel(st.models, preferred ?? null)
      const absolute = at + Math.max(0, within)
      setOpen(true)
      setHi(Math.min(absolute, filtered.length - 1))
      // scorre la voce evidenziata in vista
      requestAnimationFrame(() => {
        document.getElementById(`${listId}-${Math.min(absolute, filtered.length - 1)}`)?.scrollIntoView({ block: 'nearest' })
      })
    }
    setHighlightProvider(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlightProvider, modelsBy, filtered])

  const commit = (e: ModelEntry): void => {
    onChange({ providerId: e.providerId, model: e.model.id })
    setOpen(false)
  }

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setHi((i) => Math.min(i + 1, filtered.length - 1))
      document.getElementById(`${listId}-${Math.min(hi + 1, filtered.length - 1)}`)?.scrollIntoView({ block: 'nearest' })
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setHi((i) => Math.max(i - 1, 0))
      document.getElementById(`${listId}-${Math.max(hi - 1, 0)}`)?.scrollIntoView({ block: 'nearest' })
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const target = filtered[hi]
      if (target) commit(target)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      setOpen(false)
    }
  }

  const toConnect = connectableKinds(providers)
  const closedLabel = chosenLabel
    ?? (allowFollowMain && (!value || !value.model)
      ? (mainModel?.model ? t`Come gli altri (${mainModel.model})` : t`Come gli altri`)
      : undefined)
    ?? (allowNone && !value ? noneLabel ?? t`Nessuno` : undefined)
    ?? placeholder
    ?? t`— modello —`

  return (
    <div ref={rootRef} className={cn('relative flex min-w-0 items-center gap-2', className)}>
      {trigger ? (
        trigger({ open, onClick: () => setOpen(!open), 'aria-haspopup': 'listbox', 'aria-expanded': open, 'aria-controls': open ? listId : undefined })
      ) : (
        <>
      <button
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel ?? t`Provider e modello`}
        className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-full bg-muted px-3 text-body outline-none transition hover:bg-muted/70 focus-visible:ring-[3px] focus-visible:ring-ring/50"
        onClick={() => setOpen(!open)}
      >
        <span className="min-w-0 flex-1 truncate text-left">
          {closedLabel}
          {chosenProviderName && (
            <span className="ml-2 text-caption text-muted-foreground">{chosenProviderName}</span>
          )}
        </span>
        <ChevronDown className={`size-4 shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {/* I1.4: il ragionamento nel «⋯» della riga chiusa, solo se il modello ha livelli */}
      {levels.length > 0 && onThinking && (
        <DropdownMenu>
          <DropdownMenuTrigger
            className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground transition hover:bg-muted/70 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
            aria-label={t`Ragionamento`}
          >
            <MoreHorizontal className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <ThinkingLevels levels={levels} thinking={thinking} onThinking={onThinking} />
          </DropdownMenuContent>
        </DropdownMenu>
      )}
        </>
      )}

      {open && (
        // no-drag: un popover con un campo da scrivere non è mai una zona di trascinamento della finestra
        <div
          data-slot="model-select-popover"
          className={cn(
            'no-drag absolute left-0 z-30 flex max-h-80 w-[min(26rem,calc(100vw-96px))] flex-col overflow-hidden rounded-surface border border-border bg-card p-2 shadow-soft',
            // 4 sotto la riga che lo apre: la riga chiusa (36) o il trigger esterno (la sua altezza)
            trigger ? 'top-full mt-1' : 'top-10',
            popoverClassName
          )}
        >
          {/* la ricerca, in cima, col fuoco automatico */}
          <div className="mb-1 flex h-9 shrink-0 items-center gap-2 rounded-full bg-muted px-3">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <input
              ref={searchRef}
              type="text"
              role="combobox"
              aria-expanded
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={filtered[hi] ? `${listId}-${hi}` : undefined}
              className="w-full bg-transparent text-body outline-none"
              placeholder={t`Cerca un modello o un provider`}
              value={query}
              onChange={(e) => { setQuery(e.target.value); setHi(0) }}
              onKeyDown={onSearchKey}
            />
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto scroll-thin" role="listbox" id={listId} aria-label={t`Modelli`}>
            {/* I1.3: le opzioni d'uso stanno SEMPRE in cima (anche con un
                modello già scelto: servono per TORNARE indietro) */}
            {allowFollowMain && (
              <button
                type="button"
                role="option"
                aria-selected={!value || !value.model}
                className="flex h-row-side w-full cursor-pointer items-center gap-2 rounded-control px-row-inset text-left text-body hover:bg-accent"
                onClick={() => { onChange(null); setOpen(false) }}
              >
                <span className="min-w-0 flex-1 truncate">
                  {mainModel?.model ? t`Come gli altri (${mainModel.model})` : t`Come gli altri`}
                </span>
                {(!value || !value.model) && <Check className="size-4 shrink-0" />}
              </button>
            )}
            {allowNone && (
              <button
                type="button"
                role="option"
                aria-selected={!value}
                className="flex h-row-side w-full cursor-pointer items-center gap-2 rounded-control px-row-inset text-left text-body hover:bg-accent"
                onClick={() => { onChange(null); setOpen(false) }}
              >
                <span className="min-w-0 flex-1 truncate">{noneLabel ?? t`Nessuno`}</span>
                {!value && <Check className="size-4 shrink-0" />}
              </button>
            )}

            {/* i modelli pronti, raggruppati per provider */}
            {(() => {
              let renderedGroupIdx = 0
              return active.map((p) => {
                const st = modelsBy[p.id]
                const groupEntries = filtered.filter((e) => e.providerId === p.id)
                const groupLabel = providerGroupLabel(p)
                if (st?.state === 'error' && groupEntries.length === 0) {
                  const idx = renderedGroupIdx++
                  return (
                    <div key={p.id} className={idx > 0 ? 'mt-3' : undefined}>
                      <p role="presentation" className="flex h-6 items-center px-row-inset text-label text-muted-foreground">{groupLabel}</p>
                      <p className="flex h-row-side items-center gap-2 px-row-inset text-small">
                        <span className="text-destructive">{t`Non risponde`}</span>
                        <button
                          type="button"
                          className="rounded-full bg-muted px-3 py-1 text-caption transition hover:bg-accent"
                          onClick={() => { setModelsBy((prev) => ({ ...prev, [p.id]: { state: 'loading' } })); void api.listModels(p.id).then((ms) => setModelsBy((prev) => ({ ...prev, [p.id]: { state: 'ok', models: ms } }))).catch(() => setModelsBy((prev) => ({ ...prev, [p.id]: { state: 'error' } }))) }}
                        >
                          <Trans>Riprova</Trans>
                        </button>
                      </p>
                    </div>
                  )
                }
                if (st?.state === 'loading' && groupEntries.length === 0) {
                  const idx = renderedGroupIdx++
                  return (
                    <div key={p.id} className={idx > 0 ? 'mt-3 flex h-6 items-center gap-1 px-row-inset' : 'flex h-6 items-center gap-1 px-row-inset'}>
                      <span className="text-label text-muted-foreground">{groupLabel}</span>
                      <span className="text-small text-muted-foreground">…</span>
                    </div>
                  )
                }
                if (groupEntries.length === 0) return null
                const idx = renderedGroupIdx++
                const headId = `${listId}-group-${p.id}`
                return (
                  <div key={p.id} role="group" aria-labelledby={headId} className={idx > 0 ? 'mt-3' : undefined}>
                    <p
                      id={headId}
                      role="presentation"
                      className="flex h-6 items-center px-row-inset text-label text-muted-foreground"
                    >
                      {groupLabel}
                    </p>
                    {groupEntries.map((e) => {
                      // l'indice globale dentro `filtered` per aria-activedescendant
                      const abs = filtered.indexOf(e)
                      const selected = !!value && value.providerId === e.providerId && value.model === e.model.id
                      return (
                        <button
                          type="button"
                          key={e.key}
                          id={`${listId}-${abs}`}
                          role="option"
                          aria-selected={selected}
                          className={`flex h-row-side w-full cursor-pointer items-center gap-2 rounded-control px-row-inset text-left text-body ${abs === hi ? 'bg-accent' : ''} ${selected ? 'font-medium' : ''}`}
                          onMouseEnter={() => setHi(abs)}
                          onMouseDown={(ev) => { ev.preventDefault(); commit(e) }}
                          onClick={() => commit(e)}
                        >
                          <span className="min-w-0 flex-1 truncate">{e.model.label ?? e.model.id}</span>
                          {/* I1.2: le capacità come icone col title */}
                          {e.model.vision === true && (
                            <span title={t`vede (immagini)`} className="shrink-0 text-muted-foreground"><Eye className="size-4" /></span>
                          )}
                          {e.model.thinkingLevels.length > 0 && (
                            <span title={t`ragiona`} className="shrink-0 text-muted-foreground"><Lightbulb className="size-4" /></span>
                          )}
                          {selected && <Check className="size-4 shrink-0" />}
                        </button>
                      )
                    })}
                  </div>
                )
              })
            })()}
            {filtered.length === 0 && active.length > 0 && (
              <p className="px-2 py-2 text-small text-muted-foreground"><Trans>Nessun modello trovato.</Trans></p>
            )}

            {/* separatore, poi i provider da collegare (I1.2) */}
            {toConnect.length > 0 && (
              <div className="mt-1 border-t border-border/40 pt-1">
                {toConnect.map(({ kind }) => (
                  <div key={kind} data-testid={`connect-row-${kind}`} className="flex items-center gap-2 rounded-control px-2 py-1">
                    <ProviderMark kind={kind} name={KIND_LABELS[kind] ?? kind} size="sm" />
                    <span className="min-w-0 flex-1 truncate text-body">{KIND_LABELS[kind] ?? kind}</span>
                    <button
                      type="button"
                      className="shrink-0 rounded-full bg-muted px-3 py-1 text-caption transition hover:bg-accent"
                      onClick={() => setConnectKind(kind)}
                    >
                      <Trans>Collega</Trans>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* con un trigger esterno il «⋯» del ragionamento non sta accanto alla pillola (G2: una riga, un ⋯): sta in fondo al popover */}
          {trigger && levels.length > 0 && onThinking && (
            <div className="mt-1 shrink-0 border-t border-border/40 pt-1">
              <DropdownMenu>
                <DropdownMenuTrigger className="flex h-row-side w-full cursor-pointer items-center gap-2 rounded-control px-row-inset text-left text-body outline-none transition hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50">
                  <span className="min-w-0 flex-1 truncate">{t`Ragionamento`}</span>
                  <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <ThinkingLevels levels={levels} thinking={thinking} onThinking={onThinking} />
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}
        </div>
      )}

      {connectKind !== null && (
        <AddProviderSheet
          initialKind={connectKind}
          onClose={() => setConnectKind(null)}
          onSaved={(providerId) => {
            setConnectKind(null)
            setHighlightProvider(providerId)
          }}
        />
      )}
    </div>
  )
}
