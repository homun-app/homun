// One selector of a model for every place that needs one: the bots' model, the backups, the
// special tasks, the panel of a bot (mockups approved on 27 December 2026). The closed row looks
// like a select: the mark of the source and the name of the model. The menu has three views:
// the first one (what «no model» means here, the models already in use, the sources), one source
// with its models on two lines, and the results of a search across all the sources. Arrows, Enter
// and the highlight work on ONE list of rows, whatever the view. How much the model reasons is at
// the foot of the menu, only for a model that has levels.
// G7.1: `trigger` — an outside button in place of the closed row (the model pill in the head of the
// bot panel) opens the SAME menu. `open`/`onOpenChange` let it open from elsewhere too.
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { plural } from '@lingui/core/macro'
import { api, useStore } from '../../store'
import type { FallbackRoute, ModelInfo, ProviderKind, ProviderPublic, ThinkingSetting } from '../../../../shared/types'
import { hostOfBaseUrl } from '../../../../shared/network-host'
import {
  modelEntries, filterModelEntries, firstSuitableModel, modelCostSpec, providerPlaceLineSpec, shownEntries, usedRoutes, type ModelEntry
} from '../../lib/model-select'
import { MODEL_DEFAULTS_BY_KIND } from '../../../../main/agent/model-defaults'
import { fmtPrice } from '../../lib/fmt'
import { THINKING_LABELS } from './ModelPicker'
import { AddProviderSheet, KIND_LABELS, ProviderMark } from '../settings/AddProviderSheet'
import { Button } from './button'
import { Check, ChevronDown, ChevronLeft, ChevronRight, Plus, Search } from './glyphs'
import { Icon } from './icon'
import { Segmented } from './segmented'
import { Select } from './select'
import { cn } from '../../lib/utils'

/** Lo stato dei modelli di un provider: in carico, guasto o pronto. */
type ProviderModels = { state: 'loading' } | { state: 'error' } | { state: 'ok'; models: ModelInfo[] }

/** A source with this many models or fewer is read at a glance: no search inside it. */
const SEARCH_FROM = 9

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
  /** pannello del bot (I1.3): prima voce «Come gli altri bot, <modello principale>» */
  allowFollowMain?: boolean
  /** il livello di ragionamento di oggi (I1.4) */
  thinking?: ThinkingSetting | null
  onThinking?(level: ThinkingSetting): void
  /**
   * I1.4/I6: da dove vengono i livelli di ragionamento quando value è vuoto —
   * per «Come gli altri» è il modello PRINCIPALE risolto (la scelta
   * resta offerta anche seguendo gli altri, come faceva la select di prima)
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
   * radice (bordo sinistro su quello del trigger, 4 sotto).
   */
  trigger?: (props: ModelSelectTriggerProps) => ReactNode
  /** aperto da fuori (lo stato del pannello del bot): con `open` decide chi chiama */
  open?: boolean
  onOpenChange?(open: boolean): void
  /** classi in più sul popover: la larghezza, quando il posto è stretto (di sotto: 380 px) */
  popoverClassName?: string
  /** a last line of the panel, for a choice that belongs beside the model */
  foot?: ReactNode
  /** where the menu starts, for scenes and tests: null models = the source does not answer */
  initial?: { models?: Record<string, ModelInfo[] | null>; source?: string; query?: string }
}

/** Ciò che ModelSelect dà al trigger esterno: vanno tutti sul bottone che si apre. */
export interface ModelSelectTriggerProps {
  open: boolean
  onClick(): void
  'aria-haspopup': 'listbox'
  'aria-expanded': boolean
  'aria-controls'?: string
}

/** One row the arrows can reach. */
type Item =
  | { kind: 'empty'; label: string }
  | { kind: 'model'; route: FallbackRoute; entry?: ModelEntry }
  | { kind: 'source'; provider: ProviderPublic }
  | { kind: 'connect' }

const ROW = 'flex min-h-9 w-full shrink-0 cursor-pointer items-center gap-nav-inset rounded-control px-nav-inset text-left text-body'
const HEAD = 'flex h-7 shrink-0 items-center px-nav-inset pt-label-gap text-small text-muted-foreground'

/** What a source and a model say about themselves, in words. */
function useModelWords(): {
  place(p: ProviderPublic, models?: ModelInfo[]): string
  where(p: ProviderPublic, models?: ModelInfo[]): string
  facts(p: ProviderPublic, m: ModelInfo): string
} {
  const { t, i18n } = useLingui()
  const known = (p: ProviderPublic): boolean => p.kind === 'ollama' || p.kind === 'lmstudio'
  const cost = (p: ProviderPublic, m: ModelInfo): string => {
    const spec = modelCostSpec(p, m)
    switch (spec.kind) {
      case 'free-local': return t`Gratis, resta sul Mac`
      case 'ollama-cloud': return t`Nel cloud di Ollama, a consumo`
      case 'price': return t`${fmtPrice(spec.input, i18n.locale)} e ${fmtPrice(spec.output, i18n.locale)} per milione`
      case 'mac': return t`Sul tuo Mac`
      case 'network': return t`Sulla tua rete`
      case 'unknown': return t`Prezzo non noto`
    }
  }
  return {
    place: (p, models) => {
      const spec = providerPlaceLineSpec(p, models)
      switch (spec.kind) {
        case 'mac-ollama-cloud': return t`Sul tuo Mac e nel cloud`
        // free is said only once the models are known, and only of what runs here for sure
        case 'mac-local': return known(p) && models ? t`Sul tuo Mac, gratis` : t`Sul tuo Mac`
        case 'network': return t`Sulla tua rete`
        case 'api-key': return t`Online, a consumo`
        case 'external': return t`Online`
      }
    },
    where: (p, models) => {
      const spec = providerPlaceLineSpec(p, models)
      switch (spec.kind) {
        case 'mac-ollama-cloud': return t`I dati restano qui, tranne con i modelli nel cloud.`
        case 'mac-local': return known(p) ? t`I dati restano qui.` : t`Il testo che invii va a questo server.`
        case 'network': return t`Il testo che invii va a questo server.`
        default: return t`Il testo che invii esce dal Mac.`
      }
    },
    facts: (p, m) => {
      const thinks = m.thinkingLevels.length > 0
      const can = m.vision === true ? (thinks ? t`Vede le immagini, ragiona` : t`Vede le immagini`)
        : m.vision === null ? (thinks ? t`Immagini: non noto, ragiona` : t`Immagini: non noto`)
          : thinks ? t`Ragiona` : null
      return [cost(p, m), can, m.tools === false ? t`Non usa strumenti: può solo rispondere` : null].filter(Boolean).join('. ')
    }
  }
}

export function ModelSelect({
  value, onChange, visionOnly, allowNone, noneLabel, allowFollowMain, thinking, onThinking, followModel,
  placeholder, ariaLabel, className, defaultOpen, trigger, open: openProp, onOpenChange, popoverClassName, foot, initial
}: ModelSelectProps) {
  const { t, i18n } = useLingui()
  const words = useModelWords()
  const providers = useStore((s) => s.providers)
  const agents = useStore((s) => s.agents)
  const mainModel = useStore((s) => s.mainModel)
  const [openLocal, setOpenLocal] = useState(defaultOpen ?? false)
  // controllabile: con `open` comanda chi chiama (e la chiusura gli torna con
  // onOpenChange), altrimenti il popover si governa da sé
  const open = openProp ?? openLocal
  const setOpen = (next: boolean): void => {
    setOpenLocal(next)
    onOpenChange?.(next)
  }
  const [query, setQuery] = useState(initial?.query ?? '')
  /** the source entered, or null on the first view */
  const [source, setSource] = useState<string | null>(initial?.source ?? null)
  const [hi, setHi] = useState(0)
  const [modelsBy, setModelsBy] = useState<Record<string, ProviderModels>>(() =>
    Object.fromEntries(Object.entries(initial?.models ?? {}).map(([id, m]) => [id, m ? { state: 'ok', models: m } : { state: 'error' }])))
  const [connecting, setConnecting] = useState(false)
  // dopo un collegamento riuscito: il menu si apre sulla fonte nuova, col primo adatto evidenziato
  const [highlightProvider, setHighlightProvider] = useState<string | null>(null)
  /** the entry to keep in sight and highlighted when the menu opens on a new source */
  const [wanted, setWanted] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const listId = useId()

  const active = providers.filter((p) => p.enabled)

  const load = (providerId: string, again = false): void => {
    setModelsBy((prev) => (prev[providerId] && !again ? prev : { ...prev, [providerId]: { state: 'loading' } }))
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
    const onKey = (e: globalThis.KeyboardEvent): void => {
      if (e.key === 'Escape' && !e.defaultPrevented) setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  const modelsOf = (id: string): ModelInfo[] | undefined => {
    const st = modelsBy[id]
    return st?.state === 'ok' ? st.models : undefined
  }
  const entries = useMemo(
    () => modelEntries(active, Object.fromEntries(
      active.map((p) => [p.id, (modelsOf(p.id) ?? []).filter((m) => !visionOnly || m.vision === true)])
    )),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [providers, modelsBy, visionOnly]
  )
  const entryOf = (r: FallbackRoute | null | undefined): ModelEntry | undefined =>
    r ? entries.find((e) => e.providerId === r.providerId && e.model.id === r.model) : undefined
  const isChosen = (r: FallbackRoute): boolean => !!value && value.providerId === r.providerId && value.model === r.model

  // il modello da cui vengono i livelli del ragionamento: quello scelto, o
  // il principale risolto quando si segue «Come gli altri»
  const chosen = entryOf(value && value.model ? value : followModel)
  const levels = chosen?.model.thinkingLevels ?? []
  const nameOf = (r: FallbackRoute): string => entryOf(r)?.model.label ?? r.model
  const sourceName = (id: string): string => {
    const p = providers.find((x) => x.id === id)
    return p ? providerGroupLabel(p) : id
  }
  const followLabel = mainModel?.model ? t`Come gli altri bot, ${nameOf(mainModel)}` : t`Come gli altri bot`

  // — the rows of the view —
  const searching = query.trim() !== ''
  const entered = source ? active.find((p) => p.id === source) : undefined
  const pool = entered ? entries.filter((e) => e.providerId === entered.id) : entries
  const found = filterModelEntries(pool, query)
  const shown = shownEntries(found, searching ? null : wanted ?? (value ? `${value.providerId}::${value.model}` : null))
  const home = !entered && !searching
  const used = home
    ? usedRoutes(value, mainModel, agents.filter((a) => !a.archivedAt))
        .filter((r) => active.some((p) => p.id === r.providerId) && (!visionOnly || isChosen(r) || entryOf(r)))
    : []
  const items: Item[] = home
    ? [
        // le opzioni d'uso stanno in cima anche con un modello già scelto: servono per TORNARE indietro
        ...(allowFollowMain ? [{ kind: 'empty' as const, label: followLabel }] : []),
        ...(allowNone ? [{ kind: 'empty' as const, label: noneLabel ?? t`Nessuno` }] : []),
        ...used.map((route) => ({ kind: 'model' as const, route, entry: entryOf(route) })),
        ...active.map((provider) => ({ kind: 'source' as const, provider })),
        { kind: 'connect' as const }
      ]
    : shown.map((entry) => ({ kind: 'model' as const, route: { providerId: entry.providerId, model: entry.model.id }, entry }))
  const chosenAt = (list: Item[]): number =>
    Math.max(0, list.findIndex((x) => x.kind !== 'model' ? x.kind === 'empty' && !value?.model
      : wanted ? x.entry?.key === wanted : isChosen(x.route)))

  // il menu si apre sulla prima vista, con la scelta già evidenziata e il fuoco sulla ricerca
  useEffect(() => {
    if (!open) { setWanted(null); return }
    if (initial || wanted) return
    setQuery('')
    setSource(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  useEffect(() => {
    if (!open) return
    highlight(chosenAt(items))
    requestAnimationFrame(() => (searchRef.current ?? listRef.current)?.focus())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, source, wanted])

  // dopo un collegamento riuscito: appena i modelli della fonte nuova arrivano, il menu si apre lì
  useEffect(() => {
    if (!highlightProvider) return
    const st = modelsBy[highlightProvider]
    if (!st || st.state === 'loading') return
    if (st.state === 'ok') {
      // il «primo adatto»: il predefinito del tipo quando c'è, altrimenti il primo che usa gli strumenti
      const list = st.models.filter((m) => !visionOnly || m.vision === true)
      const preferred = MODEL_DEFAULTS_BY_KIND[providers.find((x) => x.id === highlightProvider)?.kind as ProviderKind]?.defaultModel
      setOpen(true)
      setQuery('')
      setSource(highlightProvider)
      const first = list[firstSuitableModel(list, preferred ?? null)]
      if (first) setWanted(`${highlightProvider}::${first.id}`)
    }
    setHighlightProvider(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlightProvider, modelsBy])

  const highlight = (to: number): void => {
    const next = Math.max(0, Math.min(to, items.length - 1))
    setHi(next)
    requestAnimationFrame(() => document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: 'nearest' }))
  }
  const enter = (id: string): void => { setQuery(''); setSource(id) }
  const back = (): void => { setQuery(''); setSource(null) }
  const pick = (r: FallbackRoute | null): void => { onChange(r); setOpen(false) }
  const act = (item: Item | undefined): void => {
    if (!item) return
    if (item.kind === 'empty') pick(null)
    else if (item.kind === 'model') pick({ providerId: item.route.providerId, model: item.route.model })
    else if (item.kind === 'connect') setConnecting(true)
    else if (modelsBy[item.provider.id]?.state === 'error') load(item.provider.id, true)
    else enter(item.provider.id)
  }

  const onKey = (e: KeyboardEvent<HTMLElement>): void => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      highlight(hi + (e.key === 'ArrowDown' ? 1 : -1))
    } else if (e.key === 'ArrowRight' && !query && items[hi]?.kind === 'source') {
      e.preventDefault()
      act(items[hi])
    } else if (e.key === 'ArrowLeft' && !query && entered) {
      e.preventDefault()
      back()
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (!e.nativeEvent.isComposing) act(items[hi])
    } else if (e.key === 'Escape') {
      e.preventDefault()
      setOpen(false)
    }
  }

  const closedLabel = (value?.model ? nameOf(value) : undefined)
    ?? (allowFollowMain ? followLabel : undefined)
    ?? (allowNone ? noneLabel ?? t`Nessuno` : undefined)
    ?? placeholder
    ?? t`— modello —`
  const mark = (providerId: string): ReactNode => {
    const p = providers.find((x) => x.id === providerId)
    return p ? <span aria-hidden="true" className="shrink-0"><ProviderMark kind={p.kind} name={providerGroupLabel(p)} size="xs" tile /></span> : null
  }

  const row = (at: number, children: ReactNode, opts: { selected?: boolean; tall?: boolean; title?: string; testId?: string } = {}): ReactNode => (
    <button
      type="button"
      key={at}
      id={`${listId}-${at}`}
      role="option"
      aria-selected={opts.selected ?? false}
      title={opts.title}
      {...(opts.testId ? { 'data-testid': opts.testId } : {})}
      className={cn(ROW, opts.tall && 'min-h-13 py-label-gap', opts.selected ? 'bg-secondary' : at === hi && 'bg-accent')}
      onMouseEnter={() => setHi(at)}
      // the focus stays where the arrows work
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => act(items[at])}
    >
      {children}
    </button>
  )
  const check = <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />
  const at = (test: (x: Item) => boolean): number => items.findIndex(test)

  /** a model on two lines: its name, then what it costs and what it can do */
  const longRow = (e: ModelEntry, index: number, withSource: boolean): ReactNode => {
    const p = providers.find((x) => x.id === e.providerId)!
    const selected = isChosen({ providerId: e.providerId, model: e.model.id })
    const name = e.model.label ?? e.model.id
    return row(index, <>
      {withSource && mark(e.providerId)}
      <span className="min-w-0 flex-1">
        <span className="block truncate">{withSource ? `${name}, ${providerGroupLabel(p)}` : name}</span>
        <span className="block text-small text-muted-foreground">{words.facts(p, e.model)}</span>
      </span>
      {selected && check}
    </>, { selected, tall: true, title: e.model.id })
  }
  const rest = found.length - shown.length
  const more = rest > 0 && (
    <p className="shrink-0 px-nav-inset py-label-gap text-small text-muted-foreground">
      <Trans>Altri {rest}. Cerca per nome.</Trans>
    </p>
  )
  const quiet = (children: ReactNode): ReactNode => <p role="status" className="shrink-0 px-nav-inset py-label-gap text-small text-muted-foreground">{children}</p>

  const searchable = !entered || pool.length >= SEARCH_FROM || searching
  const search = searchable && (
    <label className="flex h-row-side shrink-0 items-center gap-2 rounded-field border border-input bg-popover px-nav-inset transition-colors focus-within:border-ring">
      <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <input
        ref={searchRef}
        type="text"
        role="combobox"
        aria-expanded
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={items[hi] ? `${listId}-${hi}` : undefined}
        aria-label={entered ? t`Cerca in ${providerGroupLabel(entered)}` : t`Cerca in tutte le fonti`}
        className="min-w-0 flex-1 bg-transparent text-body outline-none placeholder:text-muted-foreground"
        placeholder={entered ? t`Cerca in ${providerGroupLabel(entered)}` : t`Cerca in tutte le fonti`}
        value={query}
        onChange={(e) => { setQuery(e.target.value); setHi(0) }}
        onKeyDown={onKey}
      />
    </label>
  )

  const homeRows = home && <>
    {items.map((x, i) => x.kind === 'empty' && row(i, <>
      <span className="min-w-0 flex-1 truncate">{x.label}</span>
      {!value?.model && check}
    </>, { selected: !value?.model }))}
    {used.length > 0 && (
      <div role="group" aria-labelledby={`${listId}-used`} className="flex shrink-0 flex-col gap-1">
        <p id={`${listId}-used`} role="presentation" className={HEAD}><Trans>Li usi già</Trans></p>
        {items.map((x, i) => x.kind === 'model' && row(i, <>
          {mark(x.route.providerId)}
          <span className="min-w-0 flex-1 truncate">{nameOf(x.route)}</span>
          <span className="max-w-[45%] shrink-0 truncate text-small text-muted-foreground">{sourceName(x.route.providerId)}</span>
          {isChosen(x.route) && check}
        </>, { selected: isChosen(x.route), title: x.route.model }))}
      </div>
    )}
    <div role="group" aria-labelledby={`${listId}-sources`} className="flex shrink-0 flex-col gap-1">
      {active.length > 0 && <p id={`${listId}-sources`} role="presentation" className={HEAD}><Trans>Tutte le fonti</Trans></p>}
      {active.map((p) => {
        const i = at((x) => x.kind === 'source' && x.provider.id === p.id)
        const st = modelsBy[p.id]
        const name = <>{mark(p.id)}<span className="max-w-[70%] shrink-0 truncate">{providerGroupLabel(p)}</span></>
        if (st?.state === 'error') {
          return (
            <div key={p.id} id={`${listId}-${i}`} data-testid="model-source" className={cn(ROW, 'cursor-default gap-2', i === hi && 'bg-accent')} onMouseEnter={() => setHi(i)}>
              {name}
              <span className="-ml-label-gap min-w-0 flex-1 truncate text-right text-small text-destructive"><Trans>Non risponde</Trans></span>
              <Button variant="secondary" size="sm" onClick={() => load(p.id, true)}><Trans>Riprova</Trans></Button>
            </div>
          )
        }
        return row(i, <>
          {name}
          {/* in a narrow panel the name stays whole: the place shortens first */}
          <span className="-ml-label-gap min-w-0 flex-1 truncate text-right text-small text-muted-foreground">{words.place(p, modelsOf(p.id))}</span>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </>, { testId: 'model-source' })
      })}
      {row(items.length - 1, <>
        <span className="grid size-5 shrink-0 place-items-center"><Plus className="size-4" aria-hidden="true" /></span>
        <span className="min-w-0 flex-1 truncate">{active.length > 0 ? <Trans>Collega un’altra fonte</Trans> : <Trans>Collega una fonte</Trans>}</span>
      </>, { testId: 'connect-source' })}
    </div>
  </>

  const state = entered ? modelsBy[entered.id]?.state : undefined
  const sources = new Set(found.map((e) => e.providerId)).size
  const foundLine = `${plural(found.length, { one: '# risultato', other: '# risultati' })}, ${plural(sources, { one: 'da # fonte', other: 'da # fonti' })}`

  const choices: ThinkingSetting[] = ['default', ...levels]
  const level: ThinkingSetting = thinking && choices.includes(thinking) ? thinking : 'default'
  const levelName = (l: ThinkingSetting): string => l === 'default' ? t`Auto` : THINKING_LABELS[l] ? i18n._(THINKING_LABELS[l]) : l

  return (
    <div ref={rootRef} className={cn('relative flex min-w-0 items-center gap-2', className)}>
      {trigger ? (
        trigger({ open, onClick: () => setOpen(!open), 'aria-haspopup': 'listbox', 'aria-expanded': open, 'aria-controls': open ? listId : undefined })
      ) : (
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-label={ariaLabel ?? t`Provider e modello`}
          title={value?.model ? `${nameOf(value)}, ${sourceName(value.providerId)}` : undefined}
          className="flex h-control min-w-0 flex-1 items-center gap-2 rounded-button border border-input bg-popover px-nav-inset text-body transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          onClick={() => setOpen(!open)}
        >
          {value?.model && mark(value.providerId)}
          <span className="min-w-0 flex-1 truncate text-left">{closedLabel}</span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      )}

      {open && (
        // no-drag: un popover con un campo da scrivere non è mai una zona di trascinamento della finestra
        <div
          data-slot="model-select-popover"
          className={cn(
            'no-drag absolute left-0 z-30 flex max-h-[min(600px,calc(100vh-96px))] w-95 flex-col gap-label-gap overflow-hidden rounded-menu border border-input bg-popover p-2 text-popover-foreground shadow-menu',
            // 4 sotto un trigger esterno, 8 sotto la riga chiusa (32)
            trigger ? 'top-full mt-1' : 'top-10',
            popoverClassName
          )}
        >
          {entered && <>
            <div className="flex shrink-0 items-center gap-1">
              <Button variant="ghost" icon size="sm" aria-label={t`Torna alle fonti`} onClick={back}><Icon icon={ChevronLeft} /></Button>
              {mark(entered.id)}
              <span className="min-w-0 flex-1 truncate pl-label-gap text-body font-medium">{providerGroupLabel(entered)}</span>
              {state === 'ok' && <span className="shrink-0 pr-nav-inset text-small text-muted-foreground">{plural(pool.length, { one: '# modello', other: '# modelli' })}</span>}
            </div>
            <p className="shrink-0 px-nav-inset pb-1 text-small text-muted-foreground">{words.place(entered, modelsOf(entered.id))}. {words.where(entered, modelsOf(entered.id))}</p>
          </>}
          {search}

          <div
            ref={listRef}
            className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto scroll-thin outline-none"
            role="listbox"
            id={listId}
            aria-label={t`Modelli`}
            {...(searchable ? {} : { tabIndex: 0, onKeyDown: (e: KeyboardEvent<HTMLElement>) => { if (e.target === e.currentTarget) onKey(e) }, 'aria-activedescendant': items[hi] ? `${listId}-${hi}` : undefined })}
          >
            {homeRows}
            {!home && !entered && found.length > 0 && <p role="status" className={HEAD}>{foundLine}</p>}
            {!home && shown.map((e, i) => longRow(e, i, !entered))}
            {!home && more}
            {!home && found.length === 0 && quiet(
              state === 'loading' ? <Trans>Carico i modelli…</Trans>
                : state === 'error' ? <Trans>Non risponde</Trans>
                  : visionOnly && !searching ? <Trans>Nessun modello che vede le immagini.</Trans>
                    : <Trans>Nessun modello trovato.</Trans>
            )}
          </div>

          {onThinking && (chosen || allowFollowMain) && (
            <div className="flex shrink-0 flex-col items-start gap-2 border-t px-nav-inset pt-nav-inset pb-1 text-small">
              {chosen && (levels.length > 0
                ? <>
                    <span className="text-muted-foreground"><Trans>Quanto ragiona</Trans></span>
                    {/* four words fit side by side; a model with more levels gets a list */}
                    {choices.length <= 4
                      ? <Segmented label={t`Quanto ragiona`} value={level} onChange={onThinking} options={choices.map((l) => ({ value: l, label: levelName(l) }))} />
                      : <Select aria-label={t`Quanto ragiona`} className="w-auto" value={level} onChange={(e) => onThinking(e.target.value as ThinkingSetting)}>
                          {choices.map((l) => <option key={l} value={l}>{levelName(l)}</option>)}
                        </Select>}
                  </>
                : <span className="text-muted-foreground"><Trans>Questo modello non ha livelli di ragionamento.</Trans></span>)}
              {allowFollowMain && <span className="text-muted-foreground"><Trans>Vale per questo bot, in tutte le sue chat.</Trans></span>}
              {foot}
            </div>
          )}
        </div>
      )}

      {connecting && (
        <AddProviderSheet
          onClose={() => setConnecting(false)}
          onSaved={(providerId) => {
            setConnecting(false)
            setHighlightProvider(providerId)
          }}
        />
      )}
    </div>
  )
}
