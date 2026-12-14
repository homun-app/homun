// Pannello destro (fase 16b, S4 → fase pagine G3): il pannello del BOT a Due
// schede — Attività · Libreria (catture 12 e 13). In cima la mascotte grande
// SOSPESA e il nome: cliccandoli si apre il foglio «Impostazioni del bot» con
// le sezioni di oggi (Profilo, Routine come elenco completo, Avanzate) —
// Profilo e Avanzate non spariscono. Attività, dall'alto: i Suggerimenti
// proattivi (G4, da regole e mai dal modello), il Computer del bot (card con
// anteprima e stato, clic = la scheda di oggi a 560 px), le prossime 3
// routine e gli Ultimi lavori di oggi. Libreria: quello che QUESTO bot (e i
// suoi sottoagenti) ha prodotto, con le pillole Tutti / Pagine / Media,
// raggruppato per giorno e «Mostra altro». Le larghezze restano quelle della
// 16b-correzioni-2 (pannello 340, Computer 560, layoutFor); con una SQUADRA
// aperta il pannello mostra «Membri» come prima.
//
// Fase design (DS4): il pannello è una COLONNA del sistema, con lo schema di
// PageShell (components/ui/page-shell) dentro un <aside>:
//   - la radice è un contenitore (@container): il margine laterale dipende
//     dall'AREA del pannello (24 px sotto i 900: qui lo è sempre), non dalla
//     finestra;
//   - ciò che sta FERMO sopra lo scorrimento (mascotte, modello, schede) e
//     il corpo portano lo stesso margine laterale (px-side-pad: vedi «Fase
//     aspetto (A3)» qui sotto);
//   - il corpo che scorre è un figlio diretto della radice, LARGO QUANTO IL
//     PANNELLO: la barra sta sul suo bordo destro. Lo scorrimento riserva il
//     gutter della barra SOLO a destra (scrollbar-gutter: stable — non
//     both-edges come nelle pagine: il gutter a sinistra sposterebbe tutto
//     il contenuto di 7 px fuori dal bordo dei 20, misurato dalla sonda) e il
//     margine sta DENTRO — gli stessi 12 px per lato della testa ferma: così
//     schede e corpo sono sullo stesso bordo.
// La scheda Computer non ha lo scorrimento di colonna: il suo pannello è un
// figlio diretto della radice e riempie lo spazio che resta (le sue aree che
// scorrono sono larghe quanto il pannello, col margine dentro: ComputerPanel).
// I pezzi del sistema: UnderlineTabs per le schede, FlatList/FlatRow per le
// righe, Section per i titoli di gruppo, Button per le azioni.
//
// Fase aspetto (A3): il pannello è una COLONNA LATERALE come la barra. Tutto
// il contenuto sta sul bordo dei 20 px (px-side-pad + px-row-inset, i token
// di A1), non più nella PageColumn da 24. Intestazione SENZA nome (resta
// come aria-label del pannello): mascotte ferma a 16 · pillola intera ·
// spazio · ⋯ · ✕. Schede «quiet»: l'attiva in primary, senza sottolineatura.
// Riquadro di stato senza bordo, in due righe. Le sezioni hanno UNA anatomia:
// titolo `label` alto 32; vuota = il riassunto sulla riga del titolo; con
// righe = la freccetta DOPO il titolo. Lo spazio sopra un titolo lo decide la
// regola dei data-side-block (styles.css), come nella barra. Righe a 32
// (FlatRow compact). Il pannello della squadra (Membri) usa le stesse righe
// e gli stessi titoli.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import { formatDate, phraseIn } from '../lib/i18n'
import { X, Plus, Link2, Repeat, PencilLine, Monitor, MoreHorizontal, ChevronDown, ChevronRight, Terminal as TerminalIcon, Loader2, Check, XCircle, AlertCircle } from 'lucide-react'
import { api, useStore, useResolvedModel, type SummaryGroupId } from '../store'
import { Bot } from '../bot/Bot'
import { useBotInfo } from '../bot/use-bot'
import { avatarOf } from '../../../shared/avatar'
// fase pagine (G4): i suggerimenti, da regole e non dal modello
import { botSuggestions, type BotSuggestion } from '../lib/bot-suggestions'
// CC3 (fase computer-card): lo stato della card «Computer» dai TRE fatti (PURa)
import { computerCardState } from '../lib/computer-card'
// fase catalogo app: l'elenco unico per la regola «Collega <App>»
import { loadAppCatalog } from '../../../shared/app-catalog'
import type { ActivityItem, GroupInfo, LibraryItemInfo, ModelInfo, RoutineInfo, SubagentInfo, ThinkingSetting, Agent, AgentAvatar, ScreenStatus } from '../../../shared/types'
import { ChangeAvatarDialog } from './BotDialogs'
// fase 16b correzioni 2 (Q1): il risultato di layoutFor
import type { LayoutResult } from '../layout'
// fase 19b (T1) → fase 16b (S4): il pannello «Computer» vive QUI come scheda
import { ComputerPanel } from './ComputerPanel'
import { ComputerPrepRow } from './ComputerPrepRow'
// fase cartelle-mac (CM1): la sezione «Cartelle» del foglio «Impostazioni del bot»
import { BotFolders } from './BotFolders'
// Q1 (fase squadra): la schermata Autonomia della squadra (tavola 3 del disegno)
import { TeamAutonomySheet, autonomyShortLabel, autonomyBlurb } from './TeamAutonomySheet'
// Q5 (fase squadra): la vista del team (tavola 1) — stati, contatori, prodotto
import { activityPhrase } from '../lib/activity'
import { ModelSelect, providerGroupLabel } from './ui/ModelSelect'
import { THINKING_LABELS } from './ui/ModelPicker'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from './ui/dropdown-menu'
import { Dialog, DialogContent, DialogTitle } from './ui/dialog'
// fase design (DS2): i pezzi del sistema
import { Button } from './ui/button'
import { BotDot } from './ui/bot-dot'
import { Section } from './ui/section'
import { FlatList, FlatRow } from './ui/flat-list'
import { FilterChipsRow, FilterChipsScelta } from './ui/filter-chips'
import { UnderlineTabs } from './ui/underline-tabs'
import { cn } from '../lib/utils'
import { Text } from './ui/text'

/**
 * Lo scorrimento di colonna del pannello (il corpo di Attività e Libreria, e
 * dei Membri): figlio diretto della radice, largo quanto il pannello. Le
 * stesse classi del corpo di PageShell, meno il gutter a sinistra (fase
 * aspetto A3.3: `stable`, non `both-edges`) — il perché sta nel commento in
 * cima.
 */
const PANEL_SCROLL = 'scroll-thin min-h-0 flex-1 overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable]'

/** Il campo di testo (textarea, input, select) dei fogli e dei Membri: 36 px, il raggio dei campi, l'anello solo da tastiera. */
const FIELD = 'w-full rounded-control bg-muted px-3 py-2 text-body outline-none focus-visible:ring-2 focus-visible:ring-ring'

/** L3/G1: il bottone-riga del pannello — hover rientrato di 8 px (`px-row-inset`), angoli `rounded-control` (dentro FlatList bleed sporge di 8 px fuori da L e R) */
const PANEL_ROW_BUTTON = 'my-px block w-full cursor-pointer rounded-control px-row-inset text-left transition hover:bg-muted/50'
/** G1/G3: il corpo del pannello — L = 20 px, R = −20 px; Riepilogo 16 px sotto le schede (pt-4), Libreria 12 px prima delle pillole (pt-3) */
const PANEL_BODY_SUMMARY = 'flex flex-col panel-edge-scroll pt-4 pb-6'
const PANEL_BODY_LIBRARY = 'flex flex-col panel-edge-scroll pt-3 pb-6'
/** G1: le schede sotto la testata — larghe quanto la colonna dentro panel-edge (il nome della prima scheda sta su L = 20 px) */
const PANEL_TABS = 'w-full'
/** Il corpo del pannello della squadra (Membri): comincia sotto la testata da 48 px (pt-12) */
const MEMBERS_BODY = 'flex flex-col panel-edge-scroll pt-12 pb-6'

/** L'etichetta ✕ del pannello, sulla riga comune (fase 16b correzioni 2, Q3 · G1: -mr-row-inset così il glifo ✕ sta su R = −20 px). */
function PanelClose({ onClose }: { onClose(): void }) {
  const { i18n } = useLingui()
  return (
    <Button
      variant="ghost"
      size="sm"
      icon
      className="no-drag -mr-row-inset shrink-0"
      data-testid="bot-panel-close"
      aria-label={i18n.t(msg`Chiudi il pannello`)}
      title={i18n.t(msg`Chiudi il pannello`)}
      onClick={onClose}
    >
      <X className="size-4" />
    </Button>
  )
}

/** La fascia alta del pannello: trascinamento della finestra + controlli sulla riga unica (CD1/CD4 · G1: panel-edge per L/R = 20 px).
 * R2 (b20-ritocchi): il velo dichiara --col-head-velo-bg: var(--card). */
function PanelTopBand({ children, onClose }: { children?: React.ReactNode; onClose(): void }) {
  return (
    <div
      data-col-head="pannello"
      className="col-head-velo drag-region absolute inset-x-0 top-0 z-10 flex h-12"
      style={{ '--col-head-velo-bg': 'var(--card)' } as React.CSSProperties}
    >
      <div className={cn('flex h-full w-full items-center gap-1 panel-edge', !children && 'justify-end')}>
        {children}
        <PanelClose onClose={onClose} />
      </div>
    </div>
  )
}

/**
 * A3.1 / G2: la mascotte FERMA del pannello — 20 px (avatar del pannello),
 * ferma davvero (.bot-ferma spegne le animazioni CSS, pauseAnimations lo SMIL).
 */
function MascotteFerma({ avatar, dimmed }: { avatar: AgentAvatar; dimmed: boolean }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const svg = ref.current?.querySelector('svg') as (SVGSVGElement & { pauseAnimations?: () => void }) | null
    svg?.pauseAnimations?.()
  }, [avatar.family])
  return (
    <span ref={ref} className="bot-ferma panel-mascot inline-flex">
      <Bot family={avatar.family} color={avatar.color} state="idle" size={20} track={false} dimmed={dimmed} />
    </span>
  )
}

const TASK_LABEL: Record<string, MessageDescriptor> = {
  working: msg`in corso`,
  needs_input: msg`attende te`,
  done: msg`completato`,
  failed: msg`non riuscito`,
  cancelled: msg`annullato`
}

/** CD2 (fase colonna-destra): una sola fila di schede — Riepilogo · Computer · Libreria. */
type PanelTab = 'activity' | 'computer' | 'library'

const TAB_ORDER: ReadonlyArray<PanelTab> = ['activity', 'computer', 'library']

const TAB_LABEL: Record<PanelTab, MessageDescriptor> = {
  activity: msg`Riepilogo`,
  computer: msg`Computer`,
  library: msg`Libreria`
}

/**
 * Fase design (DS4) + fase allineamenti (L3): una riga a filo che è un VERO
 * <button> (la sonda di fase pagine cerca un «button» col titolo del
 * documento). L'involucro `<div>` porta il filetto di FlatList (`divide-y`),
 * il `<button>` dentro porta l'hover rientrato di 8 px (`px-row-inset`), gli
 * angoli `rounded-control` e 1 px di stacco (`my-px`) così il passaggio non
 * copre mai la linea della riga accanto.
 */
function RowButton({ onClick, children }: { onClick(): void; children: React.ReactNode }) {
  return (
    <div>
      <button type="button" className={PANEL_ROW_BUTTON} onClick={onClick}>
        {children}
      </button>
    </div>
  )
}

/** Riga chiave/valore senza bordi, come il mockup (S4). */
function KvRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2 text-body">
      <Text as="span" size="inherit" tone="muted" shrink={false} className="shrink-0">{label}</Text>
      <span className="min-w-0 truncate text-right text-foreground">{children}</span>
    </div>
  )
}

/** Profilo: descrizione, righe chiave/valore, Cambia aspetto, Ultimi lavori. */
function ProfileTab({ onAvatar }: { onAvatar(): void }) {
  const { i18n } = useLingui()
  const activeId = useStore((s) => s.activeId)
  const agents = useStore((s) => s.agents)
  const providers = useStore((s) => s.providers)
  const mainAgentId = useStore((s) => s.mainAgentId)
  const mainModel = useStore((s) => s.mainModel)
  const groups = useStore((s) => s.groups)
  const tasks = useStore((s) => s.tasks)
  const openTask = useStore((s) => s.openTask)
  const setMemoryOpen = useStore((s) => s.setMemoryOpen)
  const setSkillsFilterAgent = useStore((s) => s.setSkillsFilterAgent)
  // PL1 (fase plugin): la riga «Skill» apre la pagina Plugin sul segmento
  const openPlugin = useStore((s) => s.openPlugin)
  const [memories, setMemories] = useState<number | null>(null)
  const [skills, setSkills] = useState<number | null>(null)
  const agent = agents.find((a) => a.id === activeId)
  useEffect(() => {
    setMemories(null)
    setSkills(null)
    if (!activeId) return
    // fase memoria-engramma (M6): il conteggio dal motore (bot + condivise)
    void api.memoryOverview(activeId).then((o) => setMemories(o.counts.own + o.counts.shared)).catch(() => setMemories(0))
    // fase skill (S2): il conteggio viene dalla libreria unica (una chiamata)
    void api.skillsLibrary()
      .then((r) => setSkills(r.library.filter((sk) => sk.enabledFor.includes('*') || sk.enabledFor.includes(activeId)).length))
      .catch(() => setSkills(0))
  }, [activeId])
  // fase 16c correzioni (R4): il modello risolto passa dal selettore UNICO
  const resolved = useResolvedModel(agent?.id ?? null)
  if (!agent) return null
  const effectiveMain = mainAgentId ?? agents[0]?.id ?? null
  const coordinates = groups.filter((g) => g.coordinatorId === agent.id)
  const recent = tasks.filter((tk) => tk.agentId === agent.id).slice(-5).reverse()
  return (
    <div className="flex flex-col gap-4">
      <p className="text-body text-foreground/80">{agent.description || <Trans>Nessuna descrizione.</Trans>}</p>
      <div>
        <KvRow label={i18n.t(msg`Modello`)}>
          {resolved
            ? `${providers.find((p) => p.id === resolved.providerId)?.name ?? resolved.providerId} · ${resolved.model}`
            : <Text as="span" size="inherit" tone="muted" shrink={false}><Trans>da scegliere</Trans></Text>}
        </KvRow>
        <KvRow label={i18n.t(msg`Memoria`)}>
          <button className="transition hover:text-foreground" onClick={() => setMemoryOpen(true)}>
            <Trans>{memories === null ? '…' : `${memories} note`} ›</Trans>
          </button>
        </KvRow>
        {/* fase skill (S4): il pannello diventa un RIMANDO alla finestra
            «Skill» filtrata sul bot */}
        <KvRow label={i18n.t(msg`Skill`)}>
          <button
            className="transition hover:text-foreground"
            data-testid="rightpanel-skills"
            onClick={() => { setSkillsFilterAgent(activeId); openPlugin({ kind: 'segment', seg: 'skills', ...(activeId ? { agentId: activeId } : {}) }); setMemoryOpen(false) }}
          >
            <Trans>{skills === null ? '…' : `${skills}`} ›</Trans>
          </button>
        </KvRow>
        <KvRow label={i18n.t(msg`Ruolo`)}>
          {agent.id === effectiveMain
            ? <Trans>Principale</Trans>
            : coordinates.length > 0
              ? <Trans>Coordina «{coordinates[0]!.name}»</Trans>
              : <Text as="span" size="inherit" tone="muted" shrink={false}>—</Text>}
        </KvRow>
      </div>
      <div>
        <Button variant="secondary" onClick={onAvatar}>
          <Trans>Cambia aspetto</Trans>
        </Button>
      </div>
      <Section title={<Trans>Ultimi lavori</Trans>}>
        {recent.length === 0 ? (
          <Text size="small" tone="muted" shrink={false}><Trans>Nessun task.</Trans></Text>
        ) : (
          <FlatList className="-mx-row-inset">
            {recent.map((tk) => (
              <RowButton key={tk.id} onClick={() => openTask(tk.id)}>
                <FlatRow
                  title={tk.title}
                  trailing={<Text as="span" size="caption" tone="muted" shrink={false}>{i18n.t(TASK_LABEL[tk.status] ?? msg`${tk.status}`)}</Text>}
                />
              </RowButton>
            ))}
          </FlatList>
        )}
      </Section>
    </div>
  )
}

/** Routine del bot: nome, quando gira, prossima esecuzione, pausa/riprendi, +. */
function RoutinesTab() {
  const { i18n } = useLingui()
  const activeId = useStore((s) => s.activeId)
  const setSettingsOpen = useStore((s) => s.setSettingsOpen)
  const setSettingsTab = useStore((s) => s.setSettingsTab)
  const [routines, setRoutines] = useState<RoutineInfo[] | null>(null)
  const load = (): void => {
    if (activeId) api.listRoutines(activeId).then(setRoutines).catch(() => setRoutines([]))
  }
  useEffect(() => {
    setRoutines(null)
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId])
  if (routines === null) return <Text size="small" tone="muted" shrink={false}><Trans>caricamento…</Trans></Text>
  return (
    <div className="flex flex-col gap-4">
      <Button
        variant="ghost"
        className="w-full border border-dashed border-border"
        onClick={() => { setSettingsTab('routine'); setSettingsOpen(true) }}
      >
        <Plus className="size-4" /> <Trans>Nuova routine</Trans>
      </Button>
      {routines.length === 0 ? (
        <Text size="small" tone="muted" shrink={false}><Trans>Nessuna routine.</Trans></Text>
      ) : (
        <FlatList>
          {routines.map((r) => (
            <FlatRow
              key={r.id}
              title={r.title}
              subtitle={r.enabled
                ? (r.next_run
                    ? <Trans>prossima {formatDate(r.next_run, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</Trans>
                    : <Trans>attiva</Trans>)
                : <Trans>in pausa</Trans>}
              trailing={(
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => { void api.updateRoutine(r.id, { enabled: r.enabled ? 0 : 1 }).then(load).catch(() => undefined) }}
                >
                  {r.enabled ? <Trans>metti in pausa</Trans> : <Trans>riprendi</Trans>}
                </Button>
              )}
            />
          ))}
        </FlatList>
      )}
    </div>
  )
}

/**
 * RV4 (fase beta.2): il selettore del modello del bot — UN solo posto (il
 * ModelSelect di fase impostazioni I6, con la patch di providerId/model e
 * thinking): lo usa «Avanzate» del foglio «Impostazioni del bot» e il foglio
 * piccolo del pannello destro. Nessun secondo selettore, nessuna logica di
 * patch duplicata.
 */
function BotModelSelect({ agentId, defaultOpen }: { agentId: string; defaultOpen?: boolean }) {
  const { t } = useLingui()
  const agents = useStore((s) => s.agents)
  const agent = agents.find((a) => a.id === agentId)
  // fase 16c correzioni (R4): il modello risolto dal selettore UNICO;
  // followsMain vale anche per il provider proprio sparito (R3.6)
  const resolved = useResolvedModel(agentId)
  if (!agent) return null
  const followsMain = resolved?.followsMain === true
  const patch = (p: Partial<Agent>): void => {
    void api.updateAgent(agent.id, p).catch((e) => console.error('updateAgent:', e instanceof Error ? e.message : e))
  }
  return (
    <ModelSelect
      value={followsMain || !agent.providerId || !agent.model
        ? null
        : { providerId: agent.providerId, model: agent.model }}
      onChange={(r) => patch(r ? { providerId: r.providerId, model: r.model } : { providerId: null, model: null })}
      allowFollowMain
      thinking={agent.thinking ?? 'default'}
      onThinking={(level) => patch({ thinking: level })}
      // «Come gli altri»: i livelli del ragionamento vengono dal modello
      // principale risolto (il ⋯ resta offerto anche seguendo)
      followModel={followsMain && resolved ? { providerId: resolved.providerId, model: resolved.model } : null}
      aria-label={t`Modello del bot`}
      defaultOpen={defaultOpen}
    />
  )
}

/** CD1: nome corto del modello senza prefisso provider né suffissi :cloud/:latest. */
export function shortModelName(model: string): string {
  const withoutProvider = model.includes('/') ? model.slice(model.lastIndexOf('/') + 1) : model
  return withoutProvider.replace(/:(cloud|latest)$/i, '')
}

type BotModelListState = { state: 'loading' } | { state: 'ok'; models: ModelInfo[] } | { state: 'error' }

/**
 * CD1 / G4: la pillola compatta del modello sulla testata — apre un menu
 * `DropdownMenu` allineato a sinistra con la pillola (`align="start"`,
 * `sideOffset={4}`), voci alte 32, inset 8, titoli di gruppo `label`.
 */
function BotModelPill({ agentId }: { agentId: string }) {
  const { t, i18n } = useLingui()
  const agents = useStore((s) => s.agents)
  const providers = useStore((s) => s.providers)
  const mainModel = useStore((s) => s.mainModel)
  const botModelOpen = useStore((s) => s.botModelOpen)
  const openBotModel = useStore((s) => s.openBotModel)
  const closeBotModel = useStore((s) => s.closeBotModel)
  const [modelsBy, setModelsBy] = useState<Record<string, BotModelListState>>({})
  const agent = agents.find((a) => a.id === agentId)
  const resolved = useResolvedModel(agentId)

  const activeProviders = useMemo(() => providers.filter((p) => p.enabled), [providers])
  const activeKey = activeProviders.map((p) => p.id).join(',')

  useEffect(() => {
    let alive = true
    for (const p of activeProviders) {
      setModelsBy((prev) => (prev[p.id]?.state === 'ok' ? prev : { ...prev, [p.id]: { state: 'loading' } }))
      void api.listModels(p.id)
        .then((ms) => { if (alive) setModelsBy((prev) => ({ ...prev, [p.id]: { state: 'ok', models: ms } })) })
        .catch(() => { if (alive) setModelsBy((prev) => ({ ...prev, [p.id]: { state: 'error' } })) })
    }
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey, botModelOpen])

  if (!agent) return null
  const followsMain = resolved?.followsMain === true || !agent.providerId || !agent.model
  const providerName = resolved ? (providers.find((p) => p.id === resolved.providerId)?.name ?? resolved.providerId) : null
  const rawModel = resolved ? (resolved.followsMain ? (mainModel?.model ?? resolved.model) : resolved.model) : null
  const pillLabel = rawModel ? shortModelName(rawModel) : t`Nessun modello`
  const tooltip = resolved
    ? resolved.followsMain
      ? (mainModel?.model ? t`Come gli altri · ${mainModel.model}` : t`Come gli altri`)
      : `${providerName} · ${resolved.model}`
    : t`Nessun modello`
  const patch = (p: Partial<Agent>): void => {
    void api.updateAgent(agent.id, p).catch((e) => console.error('updateAgent:', e instanceof Error ? e.message : e))
  }
  const levelSource = resolved ? { providerId: resolved.providerId, model: resolved.model } : null
  const sourceModels = levelSource ? modelsBy[levelSource.providerId] : undefined
  const levels = sourceModels?.state === 'ok'
    ? (sourceModels.models.find((m) => m.id === levelSource?.model)?.thinkingLevels ?? [])
    : []
  const thinkingVal = levels.includes((agent.thinking ?? 'default') as ThinkingSetting) ? (agent.thinking ?? 'default') : 'default'

  return (
    <DropdownMenu open={botModelOpen} onOpenChange={(o) => (o ? openBotModel() : closeBotModel())}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="secondary"
          size="sm"
          shape="pill"
          className="no-drag shrink-0 gap-1"
          data-testid="bot-model-pill"
          title={tooltip}
        >
          {/* A3.1/G2: la pillola del modello è sempre INTERA — small/500 (13 px) */}
          <Text as="span" size="small" weight="medium" tone={resolved ? 'muted' : 'waiting'} shrink={false}>{pillLabel}</Text>
          <Text as="span" size="inherit" tone="muted" shrink={false} className="inline-flex">
            <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
          </Text>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={4} data-testid="bot-model-menu" aria-label={t`Modello del bot`} className="w-64 max-h-80">
        <DropdownMenuItem onSelect={() => patch({ providerId: null, model: null })}>
          <span className="min-w-0 flex-1 truncate">
            {mainModel?.model ? t`Come gli altri (${shortModelName(mainModel.model)})` : t`Come gli altri`}
          </span>
          {followsMain && <Check className="size-4 shrink-0" />}
        </DropdownMenuItem>
        {activeProviders.map((p) => {
          const st = modelsBy[p.id]
          const groupLabel = providerGroupLabel(p)
          if (st?.state === 'error') {
            return (
              <DropdownMenuGroup key={p.id}>
                <DropdownMenuLabel>{groupLabel}</DropdownMenuLabel>
                <DropdownMenuItem disabled>
                  <Text as="span" size="small" tone="destructive">{t`Non risponde`}</Text>
                </DropdownMenuItem>
              </DropdownMenuGroup>
            )
          }
          const models = st?.state === 'ok' ? st.models : []
          if (models.length === 0) {
            if (st?.state !== 'loading') return null
            return (
              <DropdownMenuGroup key={p.id}>
                <DropdownMenuLabel>{groupLabel}</DropdownMenuLabel>
                <DropdownMenuItem disabled>
                  <Text as="span" size="small" tone="muted">…</Text>
                </DropdownMenuItem>
              </DropdownMenuGroup>
            )
          }
          return (
            <DropdownMenuGroup key={p.id}>
              <DropdownMenuLabel>{groupLabel}</DropdownMenuLabel>
              {models.map((m) => {
                const selected = !followsMain && agent.providerId === p.id && agent.model === m.id
                return (
                  <DropdownMenuItem key={m.id} onSelect={() => patch({ providerId: p.id, model: m.id })}>
                    <span className="min-w-0 flex-1 truncate">{m.label ?? m.id}</span>
                    {selected && <Check className="size-4 shrink-0" />}
                  </DropdownMenuItem>
                )
              })}
            </DropdownMenuGroup>
          )
        })}
        {levels.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>{t`Ragionamento`}</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup value={thinkingVal} onValueChange={(v) => patch({ thinking: v as ThinkingSetting })}>
                  {(['default', ...levels] as ThinkingSetting[]).map((l) => (
                    <DropdownMenuRadioItem key={l} value={l}>
                      {l === 'default' ? i18n.t(msg`Predefinito`) : i18n.t(THINKING_LABELS[l] ?? msg`${l}`)}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Avanzate: ciò che oggi sta nelle Impostazioni › Bot, niente di inventato. */
function AdvancedTab() {
  const { t, i18n } = useLingui()
  const activeId = useStore((s) => s.activeId)
  const agents = useStore((s) => s.agents)
  const providers = useStore((s) => s.providers)
  const mainModel = useStore((s) => s.mainModel)
  const mainAgentId = useStore((s) => s.mainAgentId)
  const setMainAgent = useStore((s) => s.setMainAgent)
  const agent = agents.find((a) => a.id === activeId)
  const [notifOff, setNotifOff] = useState<boolean | null>(null)
  const [section, setSection] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  useEffect(() => {
    setConfirmDelete(false)
    setSection(agent?.section ?? '')
    setNotifOff(null)
    void api.settingsGet<string[]>('notifications.disabledAgents', []).then((v) => setNotifOff(v.includes(activeId ?? ''))).catch(() => setNotifOff(false))
  }, [activeId, agent?.section])
  // fase 16c correzioni (R4): il modello risolto passa dal selettore UNICO
  // (RV4: BotModelSelect, condiviso col foglio piccolo del pannello destro)
  if (!agent) return null
  const effectiveMain = mainAgentId ?? agents[0]?.id ?? null
  const patch = (p: Partial<Agent>): void => {
    void api.updateAgent(agent.id, p).catch((e) => console.error('updateAgent:', e instanceof Error ? e.message : e))
  }
  const toggleNotif = (off: boolean): void => {
    setNotifOff(off)
    void api.settingsGet<string[]>('notifications.disabledAgents', [])
      .then((all) => {
        const next = off ? [...new Set([...all, agent.id])] : all.filter((x) => x !== agent.id)
        return api.settingsSet('notifications.disabledAgents', next)
      })
      .catch(() => undefined)
  }
  return (
    <div className="flex flex-col gap-4">
      <Section title={<Trans>Notifiche</Trans>}>
        {/* la riga è quella a filo del sistema (clic, Invio e spazio: FlatRow);
            l'interruttore resta a mano finché ui/switch non passa ai token */}
        <FlatRow
          clickable
          onClick={() => toggleNotif(!notifOff)}
          title={<Trans>Quando finisce o mi aspetta</Trans>}
          trailing={(
            <span className={cn('relative h-6 w-10 rounded-full transition', notifOff ? 'bg-muted' : 'bg-primary')} aria-hidden="true">
              <span className={cn('absolute top-0.5 size-5 rounded-full bg-card transition-all', notifOff ? 'left-0.5' : 'right-0.5')} />
            </span>
          )}
        />
      </Section>

      <Section title={<Trans>Modello e ragionamento</Trans>}>
        {/* fase impostazioni (I6): UN solo ModelSelect al posto di select dei
            provider + ModelPicker; «Come gli altri · <modello principale>» è la
            prima voce (salva null/null, come sempre) e il ragionamento sta nel
            «⋯» della riga (I1.4). RV4: il selettore vive in BotModelSelect,
            condiviso col foglio piccolo del pannello destro */}
        <BotModelSelect agentId={agent.id} />
      </Section>

      <Section title={<Trans>Istruzioni</Trans>}>
        <textarea
          data-testid="bot-instructions"
          className={cn(FIELD, 'min-h-24')}
          placeholder={t`Descrizione / ruolo del bot (va nel system prompt)`}
          defaultValue={agent.description}
          onBlur={(e) => { if (e.target.value !== agent.description) patch({ description: e.target.value }) }}
        />
      </Section>

      <Section title={<Trans>Sezione</Trans>}>
        <input
          className={FIELD}
          placeholder={t`Progetto (titolo nella barra)`}
          value={section}
          onChange={(e) => setSection(e.target.value)}
          onBlur={() => { if (section !== (agent.section ?? '')) patch({ section }) }}
        />
      </Section>

      <div className="flex flex-col gap-2">
        {agent.id !== effectiveMain && (
          <Button variant="secondary" className="w-full" onClick={() => void setMainAgent(agent.id)}>
            <Trans>Rendi principale</Trans>
          </Button>
        )}
        {/* K2 (fase team-bot): il PRINCIPALE non si archivia né si elimina —
            qui come nel menu della barra, gli stessi percorsi */}
        {agent.id !== effectiveMain && (
          <Button
            variant="secondary"
            className="w-full"
            data-testid="bot-archive"
            onClick={() => void useStore.getState().archiveAgent(agent.id)}
          >
            <Trans>Archivia bot</Trans>
          </Button>
        )}
        {agent.id !== effectiveMain && (confirmDelete ? (
          <div className="flex flex-col gap-2">
            <Text size="small" tone="destructive" shrink={false}><Trans>Elimina {agent.name}? Si cancellano la sua chat, la memoria e le routine. I documenti nella Libreria restano.</Trans></Text>
            <div className="flex gap-2">
              <Button
                variant="destructive"
                className="flex-1"
                data-testid="bot-delete-confirm"
                onClick={() => void useStore.getState().deleteAgentWithUndo(agent.id)}
              >
                <Trans>Elimina bot</Trans>
              </Button>
              <Button variant="secondary" className="flex-1" onClick={() => setConfirmDelete(false)}>
                <Trans>Annulla</Trans>
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="ghost" className="w-full text-muted-foreground hover:text-destructive" onClick={() => setConfirmDelete(true)}>
            <Trans>Elimina bot</Trans>
          </Button>
        ))}
      </div>
    </div>
  )
}

// ---- fase pagine (G4): i suggerimenti ----

/** Il setting dove vivono i suggerimenti ignorati: { [agentId]: [id…] }. */
const DISMISS_SETTING = 'suggestions.dismissed'

const SUGGESTION_ICON: Record<BotSuggestion['icon'], typeof Link2> = {
  link: Link2,
  repeat: Repeat,
  edit: PencilLine
}

/**
 * I suggerimenti proattivi di Attività: le regole di botSuggestions sullo
 * stato già disponibile (mai il modello, mai testo di terzi). Ogni riga ha la
 * sua ✕: il suggerimento non torna per quel bot (setting suggestions.dismissed).
 */
function SuggestionsBlock({ agentId }: { agentId: string }) {
  const { i18n } = useLingui()
  const entries = useStore((s) => s.entries)
  const agents = useStore((s) => s.agents)
  const connectors = useStore((s) => s.connectors)
  const composio = useStore((s) => s.composio)
  const composioGateway = useStore((s) => s.composioGateway)
  // PL1 (fase plugin): il suggerimento «Collega <App>» apre la pagina
  // Plugin DIRETTAMENTE sul dettaglio di quell'app
  const openPlugin = useStore((s) => s.openPlugin)
  const setComposerPrefill = useStore((s) => s.setComposerPrefill)
  const openBotSheet = useStore((s) => s.openBotSheet)
  const setRightPanel = useStore((s) => s.setRightPanel)
  // P3 (fase pagine · ritocchi): la lingua dell'UTENTE per il testo
  // precompilato della routine (può differire da quella dell'interfaccia)
  const activeLanguage = useStore((s) => s.activeLanguage)
  const [userLang, setUserLang] = useState<'it' | 'en' | null>(null)
  const [dismissed, setDismissed] = useState<string[]>([])
  const [installed, setInstalled] = useState<Array<{ id: string; enabledFor?: string[] | null; needsAuth?: unknown; needsReauth?: boolean }> | null>(null)

  useEffect(() => {
    let alive = true
    setDismissed([])
    setInstalled(null)
    setUserLang(null)
    void api.settingsGet<Record<string, string[]>>(DISMISS_SETTING, {})
      .then((v) => { if (alive) setDismissed(v[agentId] ?? []) })
      .catch(() => undefined)
    // P3: l'ultima lingua rilevata da un messaggio umano (currentUserLanguage
    // del daemon); null → vale la lingua dell'interfaccia
    void api.settingsGet<string | null>('agent.userLanguage', null)
      .then((v) => { if (alive) setUserLang(v === 'it' || v === 'en' ? v : null) })
      .catch(() => undefined)
    void api.connectorsInstalled()
      .then((r) => { if (alive) setInstalled((r as { servers: Array<{ id: string; enabledFor?: string[] | null; needsAuth?: unknown; needsReauth?: boolean }> }).servers) })
      .catch(() => undefined)
    return () => { alive = false }
  }, [agentId])

  // le app del catalogo con il loro stato per QUESTO bot (la stessa regola
  // della finestra App: collegata diretta o dentro l'account Composio)
  const apps = useMemo(() => {
    const staticReady = new Set(connectors.filter((c) => c.clientRegistration === 'static' && c.hasStaticCredentials).map((c) => c.id))
    const catalog = loadAppCatalog({ staticClientsReady: staticReady })
    const directState = new Map(connectors.map((c) => [c.id, c.state.status]))
    const gateway = new Map((composioGateway?.connected ?? []).map((a) => [a.slug, a]))
    const key = new Map((composio?.connected ?? []).map((a) => [a.slug, a]))
    const serverById = new Map((installed ?? []).map((s) => [s.id, s]))
    return catalog.map((app) => {
      let connectedForBot = false
      const server = app.directId ? serverById.get(app.directId) : undefined
      if (server) {
        const enabled = server.enabledFor == null || server.enabledFor.includes('*') || server.enabledFor.includes(agentId)
        connectedForBot = enabled && !server.needsAuth && !server.needsReauth
      } else if (app.directId && directState.get(app.directId) === 'connected') {
        // collegata senza righe per-bot: vale per tutti i bot
        connectedForBot = true
      }
      const slug = app.composioSlug
      if (!connectedForBot && slug) {
        const g = gateway.get(slug)
        const k = key.get(slug)
        connectedForBot = g?.status === 'ACTIVE' || k?.status === 'ACTIVE'
      }
      return { id: app.id, name: app.name, connectedForBot }
    })
  }, [connectors, composio, composioGateway, installed, agentId])

  const suggestions = useMemo(() => botSuggestions({
    messages: entries
      .filter((e) => e.kind === 'message' && e.role === 'user')
      .map((e) => ({
        text: e.content,
        at: e.createdAt,
        initiator: e.meta?.initiator as string | undefined,
        fromAgentId: e.meta?.fromAgentId as string | undefined
      })),
    apps,
    agentDescription: agents.find((a) => a.id === agentId)?.description ?? '',
    turns: entries.filter((e) => e.kind === 'message' && e.role === 'user' && !e.meta?.initiator && !e.meta?.fromAgentId).length,
    dismissed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [entries, apps, agents, agentId, dismissed])

  const dismiss = (id: string): void => {
    setDismissed((d) => [...d, id])
    void api.settingsGet<Record<string, string[]>>(DISMISS_SETTING, {})
      .then((all) => api.settingsSet(DISMISS_SETTING, { ...all, [agentId]: [...new Set([...(all[agentId] ?? []), id])] }))
      .catch(() => undefined)
  }
  /**
   * P3: il testo precompilato della routine segue la lingua dell'UTENTE (o,
   * in mancanza, quella dell'interfaccia): «Fai di questo una routine: …» /
   * «Make this a routine: …». Quando la lingua coincide con quella attiva
   * basta il msg macro; quando DIFFERISCE si legge la frase dal catalogo di
   * quella lingua (i18n.t traduce sempre nella lingua attiva) — il msgid è
   * quello del macro, così i due testi non possono divergere.
   */
  const makeRoutinePrefill = async (request: string): Promise<void> => {
    const lang = userLang ?? activeLanguage
    const phrase = msg`Fai di questo una routine: ${request}`
    const text = lang === activeLanguage
      ? i18n.t(phrase)
      : await phraseIn(lang, phrase.id!, { request })
    setComposerPrefill(text)
    setRightPanel(false)
  }
  const run = (s: BotSuggestion): void => {
    if (s.action.kind === 'connect-app') openPlugin({ kind: 'app', appId: s.action.appId })
    else if (s.action.kind === 'create-routine') void makeRoutinePrefill(s.action.request)
    else openBotSheet('description')
  }
  if (suggestions.length === 0) return null
  /** P3: il testo della riga lo costruisce la UI da action.kind (+ il nome
   * dell'app del catalogo), nella lingua dell'interfaccia — il modello puro
   * non porta più etichette fisse. */
  const labelOf = (s: BotSuggestion): string => {
    if (s.action.kind === 'connect-app') {
      // il nome come ESPRESSIONE del template: il segnaposto resta {0} (il
      // msgid condiviso con la UI di oggi) invece di uno nominato che il
      // catalogo non ha
      const { appId } = s.action
      return i18n.t(msg`Collega ${apps.find((a) => a.id === appId)?.name ?? ''}`)
    }
    return s.action.kind === 'create-routine'
      ? i18n.t(msg`Crea una routine`)
      : i18n.t(msg`Descrivi cosa fa questo bot`)
  }
  return (
    <div data-testid="bot-suggestions" data-side-block="open" className="flex flex-col gap-1">
      {suggestions.map((s) => {
        const Icon = SUGGESTION_ICON[s.icon] ?? Link2
        return (
          <div key={s.id} className="-mx-row-inset flex items-center gap-1 rounded-control bg-muted/60 px-row-inset py-0" data-testid="bot-suggestion">
            <Text as="span" size="inherit" tone="muted" shrink={false} className="inline-flex">
              <Icon className="size-4 shrink-0" aria-hidden="true" />
            </Text>
            <Button variant="ghost" size="sm" className="min-w-0 flex-1 shrink justify-start" onClick={() => run(s)}>
              <Text as="span" size="small" truncate>{labelOf(s)}</Text>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              icon
              aria-label={i18n.t(msg`Ignora il suggerimento`)}
              title={i18n.t(msg`Ignora il suggerimento`)}
              data-testid="bot-suggestion-dismiss"
              onClick={() => dismiss(s.id)}
            >
              <X className="size-4" />
            </Button>
          </div>
        )
      })}
    </div>
  )
}

// ---- fase pagine (G3): la scheda Attività ----

/** Il giorno locale di un timestamp (per i gruppi della Libreria del bot). */
function dayKeyOf(at: number): number {
  const d = new Date(at)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** Formatta solo l'ora locale HH:MM. */
function formatTimeHHMM(at: number, locale: string): string {
  return new Date(at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
}

/**
 * A3.4 / G1: il riquadro di stato in cima al Riepilogo — SENZA bordo, sfondo
 * muted tenue che sporge di 8 px fuori da L e R (-mx-row-inset + px-row-inset)
 * così il testo sta su L = 20 px. Due righe: cosa succede e l'ora.
 */
const STATUS_BOX = '-mx-row-inset rounded-control bg-muted/50 px-row-inset py-3'

/** CD3.1: il riquadro di stato in cima al Riepilogo. */
function BotStatusBox({ agentId, lastActivityAt }: { agentId: string; lastActivityAt: number | null }) {
  const { i18n } = useLingui()
  const info = useBotInfo(agentId)
  const turnEnd = useStore((s) => s.turnEnds[agentId])
  const lastDeltaAt = useStore((s) => s.lastDeltaAt[agentId])
  const entries = useStore((s) => s.entries)
  if (!info) return null
  const waiting = info.agent.status === 'paused-for-approval' || info.state === 'waiting'
  const working = info.agent.status === 'thinking' || info.agent.status === 'running' || info.state === 'thinking' || info.state === 'speaking'
  const lastEntryAt = entries.length > 0 ? entries[entries.length - 1]!.createdAt : null
  const updatedAt = lastDeltaAt ?? turnEnd?.sendAt ?? lastActivityAt ?? lastEntryAt ?? Date.now()
  // riga 1 — COSA SUCCEDE: il testo di stato di oggi se lavora o aspetta; se
  // è fermo, una frase sola (mai «Online» o «Fermo» da soli)
  const line = waiting || working ? i18n.t(info.statusText) : i18n.t(msg`In pausa — nessun lavoro in corso`)
  // riga 2 — L'ORA: da quando aspetta, l'ultimo lavoro se è fermo e ha lavorato, altrimenti l'aggiornamento
  const time = waiting
    ? i18n.t(msg`da ${formatTimeHHMM(updatedAt, i18n.locale)}`)
    : !working && lastActivityAt !== null
      ? i18n.t(msg`ultimo lavoro alle ${formatTimeHHMM(lastActivityAt, i18n.locale)}`)
      : i18n.t(msg`aggiornato ${formatTimeHHMM(updatedAt, i18n.locale)}`)
  return (
    <div data-testid="bot-status-box" data-side-block="open" data-status-tone={waiting ? 'waiting' : working ? 'working' : 'idle'} className={STATUS_BOX}>
      <Text as="div" size="small" weight="medium" shrink={false} className="flex items-center gap-2" data-testid="bot-status-text">
        {/* il segnale dell'attesa è SOLO il punto primary di 6 px (lo stesso della casella di sinistra nella barra) */}
        {waiting && <span className="state-slot-dot state-slot-dot--waiting" aria-hidden="true" />}
        {line}
      </Text>
      <Text as="div" size="caption" tone="muted" shrink={false} data-testid="bot-status-time">{time}</Text>
    </div>
  )
}

/**
 * A3.5 / G1: la riga del titolo di sezione — `label`, alta 32 (--spacing-row-side),
 * col testo su L = 20 px e il riassunto/conteggio su R = −20 px. Con toggle il
 * contenitore sporge di 8 px (-mx-row-inset) così l'hover sporge fuori da L.
 */
const GROUP_HEAD = '-mx-row-inset flex h-row-side items-center pr-row-inset'
const GROUP_HEAD_PLAIN = 'flex h-row-side w-full items-center'
const GROUP_TOGGLE = 'h-row-side min-w-0 flex-1 justify-start gap-1 px-row-inset'

/**
 * CD3.3: gruppo richiudibile del Riepilogo (stato ricordato per gruppo nello store).
 * A3.5 (fase aspetto) — UNA anatomia: con `summary` la sezione è VUOTA (il
 * titolo e, sulla stessa riga a destra, il riassunto: niente freccetta, niente
 * riga sotto); senza, ha le righe: la freccetta DOPO il titolo, le righe sotto
 * e, da chiusa, il numero a destra come oggi. `data-side-block` dice alla
 * regola di styles.css quanto spazio lasciare al titolo che segue: 20 dopo
 * una sezione aperta con righe, 0 dopo una chiusa o vuota.
 */
function SummaryGroup({
  id,
  title,
  count,
  summary,
  defaultCollapsed = false,
  action,
  children
}: {
  id: SummaryGroupId
  title: React.ReactNode
  count?: number
  /** la sezione è vuota: il riassunto (caption, grigio) a destra sulla riga del titolo */
  summary?: React.ReactNode
  defaultCollapsed?: boolean
  action?: React.ReactNode
  children: React.ReactNode
}) {
  const saved = useStore((s) => s.summaryGroupsCollapsed[id])
  const setCollapsed = useStore((s) => s.setSummaryGroupCollapsed)
  const collapsed = saved ?? defaultCollapsed
  const vuota = summary !== undefined
  const aperta = !vuota && !collapsed
  return (
    <section data-testid="cd-group" data-group={id} data-side-block={aperta ? 'open' : 'closed'} className="flex flex-col">
      <div className={vuota ? GROUP_HEAD_PLAIN : GROUP_HEAD}>
        {vuota ? (
          <Text as="span" size="label" tone="muted" truncate data-testid={`cd-group-title-${id}`}>{title}</Text>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            className={GROUP_TOGGLE}
            data-testid={`cd-group-toggle-${id}`}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(id, !collapsed)}
          >
            <Text as="span" size="label" tone="muted" truncate data-testid="section-title-text">{title}</Text>
            {/* la freccetta (12 px: .side-chevron in styles.css) sta DOPO il nome e gira nella sua casella */}
            <span className={cn('side-chevron grid size-3 shrink-0 place-items-center transition-transform', !collapsed && 'rotate-90')} aria-hidden="true">
              <ChevronRight className="size-3" aria-hidden="true" />
            </span>
          </Button>
        )}
        {vuota ? (
          <Text as="span" size="caption" tone="muted" shrink={false} className="ml-auto" data-testid={`cd-group-empty-${id}`}>{summary}</Text>
        ) : (
          <>
            {collapsed && count !== undefined && (
              <Text as="span" size="caption" tone="muted" shrink={false} data-testid={`cd-group-count-${id}`}>{count}</Text>
            )}
            {!collapsed && action}
          </>
        )}
      </div>
      {aperta && children}
    </section>
  )
}

/**
 * A3.5 (fase aspetto) · il pannello della squadra: la sezione di Membri ha la
 * stessa anatomia delle sezioni del Riepilogo — titolo `label` alto 32 sul
 * bordo dei 20 px, il contenuto subito sotto (aperta: 20 px al titolo che
 * segue).
 */
function PanelSection({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  return (
    <section data-side-block="open" className="flex flex-col">
      <div className={GROUP_HEAD_PLAIN}>
        <Text as="h2" size="label" tone="muted" truncate>{title}</Text>
      </div>
      {children}
    </section>
  )
}

/** Stato icona di un aiutante (CD3). */
function subagentStatusOf(sub: SubagentInfo): { key: string; icon: React.ReactNode } {
  if (sub.agentStatus === 'paused-for-approval' || sub.pendingApprovals.length > 0) {
    return { key: 'waiting', icon: <Text as="span" size="inherit" tone="waiting" shrink={false} className="inline-flex"><AlertCircle className="size-4" aria-hidden="true" /></Text> }
  }
  if (sub.status === 'running' || sub.status === 'queued') {
    return { key: 'running', icon: <Text as="span" size="inherit" tone="muted" shrink={false} className="inline-flex"><Loader2 className="size-4 animate-spin" aria-hidden="true" /></Text> }
  }
  if (sub.status === 'done') {
    return { key: 'done', icon: <Text as="span" size="inherit" tone="ok" shrink={false} className="inline-flex"><Check className="size-4" aria-hidden="true" /></Text> }
  }
  return { key: sub.status, icon: <Text as="span" size="inherit" tone="destructive" shrink={false} className="inline-flex"><XCircle className="size-4" aria-hidden="true" /></Text> }
}

/** CD3: la riga singola del Computer nel Riepilogo (sostituisce la card grande con anteprima). */
function ComputerSummaryRow({ agentId }: { agentId: string }) {
  const { i18n } = useLingui()
  const openBotTab = useStore((s) => s.openBotTab)
  const screenStatus = useStore((s) => s.screenStatus[agentId])
  const boxRuntime = useStore((s) => s.boxRuntime)
  const activity = useStore((s) => s.activity[agentId] ?? null)
  const boxSetup = useStore((s) => s.boxSetup)
  const boxInUse = useStore((s) => s.boxInUse)
  const [browser, setBrowser] = useState<ScreenStatus['browser']>('stopped')
  useEffect(() => {
    let alive = true
    void api.screenStatus(agentId).then((s) => { if (alive) setBrowser(s.browser) }).catch(() => undefined)
    void useStore.getState().readBoxRuntime()
    void useStore.getState().readBoxInUse()
    void api.boxSetupState().then((s) => { if (alive && s) useStore.setState({ boxSetup: s }) }).catch(() => undefined)
    return () => { alive = false }
  }, [agentId])
  const view = computerCardState({
    boxRuntime,
    activity,
    browser: screenStatus?.browser ?? browser,
    boxSetupPhase: boxSetup?.phase ?? null,
    boxInUse
  })
  return (
    <div className="flex flex-col gap-1">
      {/* A3.6 / G1: UNA riga — icona su L · stato · «Apri ›» su R; hover sporge di 8 px (-mx-row-inset + inset) */}
      <div data-testid="bot-computer-card" className="-mx-row-inset" onClick={() => openBotTab('computer')}>
        <FlatRow
          size="compact"
          inset
          testId="cd-group-row"
          clickable
          leading={<Text as="span" size="inherit" tone="muted" shrink={false} className="inline-flex"><Monitor className="size-4" aria-hidden="true" /></Text>}
          title={<span className="truncate" data-testid="bot-computer-status">{i18n.t(view.label)}</span>}
          trailing={<Text as="span" size="caption" tone="muted" shrink={false}><Trans>Apri</Trans> ›</Text>}
        />
      </div>
      {/* A3.6: la riga della preparazione compare SOLO mentre il computer si prepara o se la preparazione è fallita (da pronta non c'è: è la riga sopra a dirlo) */}
      <ComputerPrepRow />
    </div>
  )
}

/** Riepilogo (CD3): riquadro di stato, Suggerimenti compatti, gruppi richiudibili compatti. */
function ActivityTab({ agentId }: { agentId: string }) {
  const { i18n } = useLingui()
  const agents = useStore((s) => s.agents)
  const mainAgentId = useStore((s) => s.mainAgentId)
  const subagents = useStore((s) => s.subagents)
  const openSubagent = useStore((s) => s.openSubagent)
  const tasks = useStore((s) => s.tasks)
  const openTask = useStore((s) => s.openTask)
  const openBotSheet = useStore((s) => s.openBotSheet)
  const openBotTab = useStore((s) => s.openBotTab)
  const setComputerPanel = useStore((s) => s.setComputerPanel)
  const [routines, setRoutines] = useState<RoutineInfo[] | null>(null)
  const [commands, setCommands] = useState<ActivityItem[]>([])
  const ownerRef = useRef<string | null>(null)

  useEffect(() => {
    let alive = true
    setRoutines(null)
    void api.listRoutines(agentId)
      .then((r) => { if (alive) setRoutines(r) })
      .catch(() => { if (alive) setRoutines([]) })
    return () => { alive = false }
  }, [agentId])

  useEffect(() => {
    let alive = true
    const loadCmds = () => {
      void api.activityList(agentId, 20)
        .then((r) => {
          if (!alive) return
          if (r.owner) ownerRef.current = r.owner
          setCommands(r.items.filter((x) => x.source === 'shell'))
        })
        .catch(() => { if (alive) setCommands([]) })
    }
    loadCmds()
    const off = api.onEvent((e) => {
      if (e.type === 'computer-activity' && ownerRef.current !== null && e.ownerId === ownerRef.current) loadCmds()
    })
    return () => { alive = false; off() }
  }, [agentId])

  const openCommands = () => {
    setComputerPanel(true, 'activity')
    openBotTab('computer')
  }

  const now = Date.now()
  const today = dayKeyOf(now)
  const todaySubagents = subagents.filter((x) => x.parentId === agentId && dayKeyOf(x.createdAt) === today)
  const recentCommands = commands.slice(0, 5)
  const next3 = (routines ?? [])
    .filter((r) => r.enabled && r.next_run)
    .sort((a, b) => (a.next_run ?? 0) - (b.next_run ?? 0))
    .slice(0, 3)
  const hasRoutineSoon = next3.some((r) => (r.next_run ?? Infinity) - now <= 24 * 60 * 60 * 1000)
  const todayTasks = tasks.filter((t) => t.agentId === agentId && dayKeyOf(t.createdAt) === today).slice(-5).reverse()
  // A3.5: una sezione è VUOTA quando non ha righe da mostrare — il riassunto sta sulla riga del titolo
  const noCommands = recentCommands.length === 0
  const noTasks = todayTasks.length === 0
  const lastActivityAt = todayTasks[0]?.updatedAt ?? commands[0]?.startedAt ?? null
  const effectiveMain = mainAgentId ?? agents[0]?.id ?? null

  // A3.5: le sezioni si seguono senza gap — lo spazio sopra un titolo lo decide la regola dei data-side-block (styles.css)
  return (
    <div className="flex flex-col" data-testid="riepilogo-root">
      <BotStatusBox agentId={agentId} lastActivityAt={lastActivityAt} />
      <SuggestionsBlock agentId={agentId} />

      {todaySubagents.length > 0 && (
        <SummaryGroup id="subagents" title={<Trans>Aiutanti</Trans>} count={todaySubagents.length}>
          <FlatList bleed>
            {todaySubagents.map((sub) => {
              const subAgent = agents.find((a) => a.id === sub.id)
              const color = subAgent ? avatarOf(subAgent, agents, effectiveMain).color : 'c1'
              const st = subagentStatusOf(sub)
              return (
                <FlatRow
                  key={sub.id}
                  size="compact"
                  inset
                  testId="cd-group-row"
                  clickable
                  onClick={() => openSubagent(sub.id)}
                  leading={<BotDot color={color} />}
                  title={sub.title}
                  trailing={<span data-subagent-status={st.key}>{st.icon}</span>}
                />
              )
            })}
          </FlatList>
        </SummaryGroup>
      )}

      <SummaryGroup id="commands" title={<Trans>Comandi</Trans>} count={commands.length} summary={noCommands ? <Trans>nessuno recente</Trans> : undefined}>
        {!noCommands && (
          <div className="flex flex-col">
            <FlatList bleed>
              {recentCommands.map((cmd) => (
                <FlatRow
                  key={cmd.id}
                  size="compact"
                  inset
                  testId="cd-group-row"
                  clickable
                  onClick={openCommands}
                  leading={<Text as="span" size="inherit" tone="muted" shrink={false} className="inline-flex"><TerminalIcon className="size-4" aria-hidden="true" /></Text>}
                  title={<span className="font-mono">{cmd.text || '(comando)'}</span>}
                  trailing={(
                    <>
                      {cmd.status === 'running' && <Text as="span" size="inherit" tone="muted" shrink={false} className="inline-flex"><Loader2 className="size-4 animate-spin" aria-hidden="true" /></Text>}
                      {cmd.status === 'done' && cmd.exitCode !== null && cmd.exitCode !== 0 && <Text as="span" size="inherit" tone="destructive" shrink={false} className="inline-flex"><XCircle className="size-4" aria-hidden="true" /></Text>}
                      <Text as="span" size="caption" tone="muted" shrink={false}>{formatTimeHHMM(cmd.startedAt, i18n.locale)}</Text>
                    </>
                  )}
                />
              ))}
            </FlatList>
            <Button
              variant="ghost"
              size="sm"
              className="-ml-3 self-start"
              data-testid="cd-commands-all"
              onClick={openCommands}
            >
              <Text as="span" size="caption" tone="muted"><Trans>Tutti</Trans> ›</Text>
            </Button>
          </div>
        )}
      </SummaryGroup>

      <SummaryGroup id="computer" title={<Trans>Computer</Trans>}>
        <ComputerSummaryRow agentId={agentId} />
      </SummaryGroup>

      <SummaryGroup
        id="routines"
        title={<Trans>Routine</Trans>}
        count={next3.length}
        defaultCollapsed={!hasRoutineSoon}
        summary={routines === null ? <Trans>caricamento…</Trans> : next3.length === 0 ? <Trans>nessuna in programma</Trans> : undefined}
        action={(
          <Button variant="ghost" size="sm" className="-mr-3" data-testid="cd-routines-all" onClick={() => openBotSheet('routines')}>
            <Text as="span" size="caption" tone="muted"><Trans>Tutte</Trans> ›</Text>
          </Button>
        )}
      >
        {routines !== null && next3.length > 0 && (
          <FlatList bleed>
            {next3.map((r) => (
              <FlatRow
                key={r.id}
                size="compact"
                inset
                testId="cd-group-row"
                clickable
                onClick={() => openBotSheet('routines')}
                leading={<Text as="span" size="inherit" tone="muted" shrink={false} className="inline-flex"><Repeat className="size-4" aria-hidden="true" /></Text>}
                title={r.title}
                trailing={<Text as="span" size="caption" tone="muted" shrink={false}>{formatDate(r.next_run!, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</Text>}
              />
            ))}
          </FlatList>
        )}
      </SummaryGroup>

      <SummaryGroup id="tasks" title={<Trans>Lavori di oggi</Trans>} count={todayTasks.length} summary={noTasks ? <Trans>ancora niente</Trans> : undefined}>
        {!noTasks && (
          <FlatList bleed>
            {todayTasks.map((tk) => (
              <FlatRow
                key={tk.id}
                size="compact"
                inset
                testId="cd-group-row"
                clickable
                onClick={() => openTask(tk.id)}
                title={tk.title}
                trailing={<Text as="span" size="caption" tone="muted" shrink={false}>{i18n.t(TASK_LABEL[tk.status] ?? msg`${tk.status}`)}</Text>}
              />
            ))}
          </FlatList>
        )}
      </SummaryGroup>
    </div>
  )
}

// ---- fase pagine (G3): la scheda Libreria del bot ----

/** Il filtro a pillola della Libreria del bot. */
type BotLibraryFilter = 'all' | 'pages' | 'media'

const FILTER_LABEL: Record<BotLibraryFilter, MessageDescriptor> = {
  all: msg`Tutti`,
  pages: msg`Pagine`,
  media: msg`Media`
}

/** Le due etichette fisse dei gruppi per giorno (poi la data formattata). */
const DAY_TODAY = msg`Oggi`
const DAY_YESTERDAY = msg`Ieri`

/** Le voci per giorno: «Oggi», «Ieri», poi la data. */
function dayGroups(items: LibraryItemInfo[]): Array<{ key: string; label: MessageDescriptor | string; items: LibraryItemInfo[] }> {
  const byDay = new Map<number, LibraryItemInfo[]>()
  for (const i of items) {
    const k = dayKeyOf(i.updatedAt)
    byDay.set(k, [...(byDay.get(k) ?? []), i])
  }
  const today = dayKeyOf(Date.now())
  const yesterday = dayKeyOf(Date.now() - 86_400_000)
  return [...byDay.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([k, its]) => ({
      key: String(k),
      label: k === today ? DAY_TODAY : k === yesterday ? DAY_YESTERDAY : formatDate(k),
      items: its.sort((a, b) => b.updatedAt - a.updatedAt)
    }))
}

/** La Libreria del bot: i suoi elementi (e dei suoi sottoagenti), per giorno. */
function BotLibraryTab({ agentId }: { agentId: string }) {
  const { i18n } = useLingui()
  const agents = useStore((s) => s.agents)
  const openPage = useStore((s) => s.openPage)
  const openLibrary = useStore((s) => s.openLibrary)
  const [items, setItems] = useState<LibraryItemInfo[] | null>(null)
  const [filter, setFilter] = useState<BotLibraryFilter>('all')
  const [more, setMore] = useState<Record<string, number>>({})
  useEffect(() => {
    let alive = true
    setItems(null)
    setMore({})
    void api.libraryList(undefined, undefined)
      .then((all) => { if (alive) setItems(all) })
      .catch(() => { if (alive) setItems([]) })
    return () => { alive = false }
  }, [agentId])
  // i sottoagenti di questo bot firmano con il loro id: le loro voci stanno qui
  const authors = useMemo(() => new Set([agentId, ...agents.filter((a) => a.parentId === agentId).map((a) => a.id)]), [agents, agentId])
  const shown = useMemo(() => {
    const mine = (items ?? []).filter((i) => authors.has(i.authorAgentId))
    // Grafici dentro Tutti; Pagine = documenti; Media = file (immagini comprese)
    if (filter === 'pages') return mine.filter((i) => i.kind === 'document')
    if (filter === 'media') return mine.filter((i) => i.kind === 'file')
    return mine
  }, [items, authors, filter])
  const groups = useMemo(() => dayGroups(shown), [shown])
  const kindOf = (i: LibraryItemInfo): string =>
    i.kind === 'document' ? i18n.t(msg`Pagina`) : i.kind === 'chart' ? i18n.t(msg`Grafico`) : i18n.t(msg`File`)
  return (
    <div data-testid="bot-library" className="flex flex-col gap-4">
      {/* L2 (fase allineamenti): la riga unica di pillole del pannello
          (FilterChipsRow + FilterChipsScelta variant="quiet"), condivisa con
          le sotto-schede del Computer. Le tre voci restano i figli diretti del
          contenitore: la sonda di fase pagine le prende in ordine (button:nth-child) */}
      <FilterChipsRow bleed testId="bot-library-filters">
        {(Object.keys(FILTER_LABEL) as BotLibraryFilter[]).map((f) => (
          <FilterChipsScelta
            key={f}
            variant="quiet"
            active={filter === f}
            onSelect={() => { setFilter(f); setMore({}) }}
          >
            {i18n.t(FILTER_LABEL[f])}
          </FilterChipsScelta>
        ))}
      </FilterChipsRow>
      {items === null ? (
        <Text size="small" tone="muted" shrink={false}><Trans>caricamento…</Trans></Text>
      ) : shown.length === 0 ? (
        <Text size="small" tone="muted" shrink={false}>
          <Trans>Le pagine, i grafici e i file di questo bot finiscono qui.</Trans>
        </Text>
      ) : (
        <div className="flex flex-col gap-3">
          {groups.map((g) => {
            const limit = 5 + (more[g.key] ?? 0)
            const rows = g.items.slice(0, limit)
            return (
              // il ritmo di Section (titolo grigio, 12 px, contenuto) scritto a
              // mano: il giorno resta un <p>, perché la sonda di fase pagine lo
              // cerca così («Oggi»), e il titolo di Section è un <h2>
              <div key={g.key} className="flex flex-col gap-section-head">
                <Text size="caption" tone="muted" weight="medium" shrink={false}>{typeof g.label === 'string' ? g.label : i18n.t(g.label)}</Text>
                <FlatList bleed>
                  {rows.map((i) => (
                    <RowButton key={i.id} onClick={() => (i.kind === 'document' ? openPage(i.id, 'chat') : openLibrary(i.id))}>
                      <FlatRow
                        size="compact"
                        title={i.kind === 'document' ? <>{i.title}<span className="ml-2 text-caption font-normal text-muted-foreground">v{i.currentVersion}</span></> : i.title}
                        trailing={<Text as="span" size="caption" tone="muted" shrink={false}>{kindOf(i)}</Text>}
                      />
                    </RowButton>
                  ))}
                  {g.items.length > limit && (
                    // flex w-fit: da solo in un contenitore a blocchi un
                    // inline-flex lascerebbe sotto di sé lo spazio della
                    // discesa del carattere; -ml-1 + px-3 (12 − 4 = 8) allinea
                    // la scritta alle righe sul bordo dei 20 px
                    <Button
                      variant="ghost"
                      size="sm"
                      className="mt-1 -ml-1 flex w-fit"
                      onClick={() => setMore((m) => ({ ...m, [g.key]: (m[g.key] ?? 0) + 5 }))}
                    >
                      <Trans>Mostra altro</Trans>
                    </Button>
                  )}
                </FlatList>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ---- fase pagine (G3): il foglio «Impostazioni del bot» ----

/**
 * Il foglio con le sezioni di oggi — Profilo, Routine (elenco completo) e
 * Avanzate — che si apre cliccando il nome o la mascotte. focus: 'routines'
 * scorre alla sezione, 'description' mette a fuoco le Istruzioni (G4).
 */
function BotSettingsSheet({ agentId, avatar, onClose }: { agentId: string; avatar: AgentAvatar; onClose(): void }) {
  const { i18n } = useLingui()
  const agents = useStore((s) => s.agents)
  const focus = useStore((s) => s.botSheetFocus)
  const [avatarOpen, setAvatarOpen] = useState(false)
  const contentRef = useRef<HTMLDivElement>(null)
  const name = agents.find((a) => a.id === agentId)?.name ?? ''
  useEffect(() => {
    if (!focus) return
    const t = setTimeout(() => {
      if (focus === 'routines') contentRef.current?.querySelector('[data-testid="bot-sheet-routines"]')?.scrollIntoView({ block: 'start' })
      else if (focus === 'folders') contentRef.current?.querySelector('[data-testid="bot-sheet-folders"]')?.scrollIntoView({ block: 'start' })
      else if (focus === 'description') {
        const el = contentRef.current?.querySelector<HTMLTextAreaElement>('[data-testid="bot-instructions"]')
        el?.focus()
        el?.scrollIntoView({ block: 'center' })
      }
    }, 150)
    return () => clearTimeout(t)
  }, [focus])
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="max-w-xl" data-testid="bot-sheet">
        <DialogTitle>{i18n.t(msg`Impostazioni del bot`)}</DialogTitle>
        <div ref={contentRef} className="max-h-[70vh] overflow-y-auto scroll-thin pr-1">
          {/* fase design (DS4): il nome è il titolo del foglio (text-title: i
              titoli dei pannelli e dei dialoghi; Bricolage resta solo al titolo
              di pagina) e le sezioni sono Section, a 16 px l'una dall'altra */}
          <div className="flex flex-col gap-side-section">
            <Text size="title" weight="semibold" shrink={false}>{name}</Text>
            <Section title={<Trans>Profilo</Trans>}>
              <ProfileTab onAvatar={() => setAvatarOpen(true)} />
            </Section>
            {/* fase cartelle-mac (CM1): le cartelle del Mac collegate al bot, col permesso */}
            <BotFolders />
            <Section title={<Trans>Routine</Trans>} testId="bot-sheet-routines" className="scroll-mt-4">
              <RoutinesTab />
            </Section>
            <Section title={<Trans>Avanzate</Trans>}>
              <AdvancedTab />
            </Section>
          </div>
        </div>
        {avatarOpen && <ChangeAvatarDialog agentId={agentId} current={avatar} onClose={() => setAvatarOpen(false)} />}
      </DialogContent>
    </Dialog>
  )
}

/** Il pannello del bot (CD1/CD2): testata di una riga, una sola fila di schede, contenuto. */
function BotPanel({ layout, onClose }: { layout: LayoutResult; onClose(): void }) {
  const { i18n } = useLingui()
  const activeId = useStore((s) => s.activeId)
  const info = useBotInfo(activeId)
  const computerPanel = useStore((s) => s.computerPanel)
  const setComputerPanel = useStore((s) => s.setComputerPanel)
  // fase 16b correzioni 2 (Q1): la scheda aperta vive nello store — è lei che
  // dice a layoutFor quanto dev'essere largo il pannello (Computer = wide)
  const setPanelTab = useStore((s) => s.setPanelTab)
  const [tab, setTab] = useState<PanelTab>(() => {
    const t = useStore.getState().panelTab
    return t === 'members' ? 'activity' : t
  })
  const tabRequest = useStore((s) => s.botPanelTabRequest)
  const clearTabRequest = useStore((s) => s.clearBotPanelTabRequest)
  const botSheetOpen = useStore((s) => s.botSheetOpen)
  const openBotSheet = useStore((s) => s.openBotSheet)
  const closeBotSheet = useStore((s) => s.closeBotSheet)
  const openBotModel = useStore((s) => s.openBotModel)
  // G4: «⋯ › Cambia modello» apre il menu del modello appena il menu ⋯ si chiude (ref: nessun re-render intermedio)
  const openModelNextRef = useRef(false)
  const [avatarOpen, setAvatarOpen] = useState(false)
  const asideRef = useRef<HTMLElement>(null)
  // G2 (fase 0.3.1001 grafica): aprendo, il focus va al primo controllo del pannello
  useEffect(() => {
    asideRef.current?.querySelector<HTMLElement>('button')?.focus()
  }, [])
  // «Guarda lo schermo» delle card e la TakeoverCard aprono il pannello sulla
  // scheda Computer (S4); le Impostazioni › Bot aprono il foglio (Routine)
  useEffect(() => {
    if (computerPanel.open) setTab('computer')
  }, [computerPanel.open])
  useEffect(() => {
    if (tabRequest) {
      setTab(tabRequest === 'computer' ? 'computer' : 'activity')
      clearTabRequest()
    }
  }, [tabRequest, clearTabRequest])
  useEffect(() => {
    setPanelTab(tab)
  }, [tab, setPanelTab])
  if (!info) return null
  const overlay = layout.panel === 'overlay'
  const changeTab = (next: PanelTab) => {
    setTab(next)
    if (next !== 'computer' && computerPanel.open) setComputerPanel(false)
  }
  return (
    <aside
      ref={asideRef}
      data-testid="bot-panel"
      // A3.1: il nome del bot non si vede più qui (è nel titolo della chat): resta come nome accessibile del pannello
      aria-label={info?.agent.name}
      // @container: la larghezza che legge quel che sta dentro (il pannello
      // del Computer e i suoi elenchi) è quella del PANNELLO, non della finestra
      className={cn(
        '@container flex flex-col',
        overlay
          ? // Q1: il pannello galleggia sopra la chat — ombra morbida, nessun bordo
            'absolute bottom-0 right-0 top-0 z-10 bg-card shadow-soft'
          : 'relative shrink-0 border-l border-border/50 bg-card transition-[width]'
      )}
      style={{ width: layout.panelWidth }}
    >
      <PanelTopBand onClose={onClose}>
        {/* A3.1: mascotte piccola e FERMA (16 px, mai in un riquadro: il bottone è trasparente e tondo come ⋯ e ✕) · pillola intera · spazio · ⋯ · ✕ */}
        <Button
          variant="ghost"
          size="md"
          icon
          className="no-drag -ml-row-inset shrink-0"
          data-testid="bot-settings-trigger"
          aria-label={i18n.t(msg`Impostazioni del bot`)}
          title={i18n.t(msg`Impostazioni del bot`)}
          onClick={() => openBotSheet()}
        >
          <MascotteFerma avatar={info.avatar} dimmed={info.dimmed} />
        </Button>
        <BotModelPill agentId={info.agent.id} />
        <span className="min-w-0 flex-1" aria-hidden="true" />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              icon
              className="no-drag shrink-0"
              data-testid="bot-panel-menu"
              aria-label={i18n.t(msg`Altre azioni`)}
              title={i18n.t(msg`Altre azioni`)}
            >
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            onCloseAutoFocus={(e) => {
              // G4: «Cambia modello» apre il menu del modello, non il fuoco torna sul ⋯
              if (!openModelNextRef.current) return
              e.preventDefault()
              openModelNextRef.current = false
              openBotModel()
            }}
          >
            <DropdownMenuItem onSelect={() => openBotSheet()}>
              <Trans>Impostazioni del bot</Trans>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setAvatarOpen(true)}>
              <Trans>Cambia aspetto</Trans>
            </DropdownMenuItem>
            <DropdownMenuItem data-testid="bot-panel-change-model" onSelect={() => { openModelNextRef.current = true }}>
              <Trans>Cambia modello</Trans>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </PanelTopBand>
      {/* CD2/G1–G3: una sola fila di schede da 36 px (body/500) a 0 dalla testata da 48 px, su L = 20 px */}
      <div className="shrink-0 panel-edge pt-12">
        <UnderlineTabs<PanelTab>
          variant="quiet"
          className={PANEL_TABS}
          tabs={TAB_ORDER.map((id) => ({ id, label: <span data-testid={`bot-tab-${id}`}>{i18n.t(TAB_LABEL[id])}</span> }))}
          value={tab}
          onChange={changeTab}
        />
      </div>
      {tab === 'computer' && activeId ? (
        // la scheda Computer non ha lo scorrimento di colonna: il suo pannello
        // è un figlio diretto della radice e riempie lo spazio che resta
        <ComputerPanel agentId={activeId} onClose={() => changeTab('activity')} embedded />
      ) : (
        <div className={PANEL_SCROLL} data-testid="bot-panel-scroll">
          <div className={tab === 'library' ? PANEL_BODY_LIBRARY : PANEL_BODY_SUMMARY}>
            {tab === 'activity' && activeId && <ActivityTab agentId={activeId} />}
            {tab === 'library' && activeId && <BotLibraryTab agentId={activeId} />}
          </div>
        </div>
      )}
      {botSheetOpen && activeId && <BotSettingsSheet agentId={activeId} avatar={info.avatar} onClose={closeBotSheet} />}
      {avatarOpen && activeId && <ChangeAvatarDialog agentId={activeId} current={info.avatar} onClose={() => setAvatarOpen(false)} />}
    </aside>
  )
}

/** Q5/CD4: la riga compatta di un membro nella vista del team (32 px, FlatRow compact). */
function TeamMemberRow({ m, activity }: {
  m: { agentId: string; name: string; state: 'lavora' | 'aspetta-te' | 'fermo' | 'finito' | 'coordina'; role: string; pagesRead: number; filesWritten: number; subagents: number }
  activity: MessageDescriptor | null
}) {
  const { i18n } = useLingui()
  const info = useBotInfo(m.agentId)
  const stateLabel =
    m.state === 'lavora' ? <Trans>lavora</Trans>
    : m.state === 'aspetta-te' ? <Trans>aspetta te</Trans>
    : m.state === 'finito' ? <Trans>finito</Trans>
    : m.state === 'coordina' ? <Trans>coordina</Trans>
    : <Trans>fermo</Trans>
  const counters = [
    `${m.pagesRead} ${i18n.t(msg`pagine lette`)}`,
    ...(m.filesWritten ? [`${m.filesWritten} ${i18n.t(msg`file`)}`] : []),
    ...(m.subagents ? [`${m.subagents} ${i18n.t(msg`sottoagenti`)}`] : [])
  ].join(' · ')
  const detail = [m.role, activity ? i18n.t(activity) : counters].filter(Boolean).join(' · ')
  return (
    <FlatRow
      size="compact"
      inset
      leading={<BotDot color={info?.avatar.color ?? 'c1'} />}
      title={<span title={detail}>{m.name}</span>}
      trailing={(
        <Text
          as="span"
          size="caption"
          tone={m.state === 'aspetta-te' ? 'waiting' : 'muted'}
          weight={m.state === 'aspetta-te' ? 'medium' : 'normal'}
          shrink={false}
        >
          {stateLabel}
        </Text>
      )}
    />
  )
}

/** Il pannello della SQUADRA: Membri (S4 / CD4). */
function MembersPanel({ layout, group, onClose }: { layout: LayoutResult; group: GroupInfo; onClose(): void }) {
  const { i18n } = useLingui()
  const agents = useStore((s) => s.agents)
  const groupUpdate = useStore((s) => s.groupUpdate)
  // K2 (fase team-bot): archivia/elimina dagli stessi percorsi del menu
  const groupArchive = useStore((s) => s.groupArchive)
  const groupDeleteWithUndo = useStore((s) => s.groupDeleteWithUndo)
  const [description, setDescription] = useState(group.description)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleteMembers, setDeleteMembers] = useState(false)
  const [busy, setBusy] = useState(false)
  // Q1 (fase squadra): la schermata 3 del disegno (autonomia della squadra)
  const [autonomyOpen, setAutonomyOpen] = useState(false)
  const asideRef = useRef<HTMLElement>(null)
  // Q5 (fase squadra): la vista del team e l'attività live dei membri
  const groupOverview = useStore((s) => s.groupOverview)
  const openPage = useStore((s) => s.openPage)
  const activityOf = (agentId: string): MessageDescriptor | null => {
    const a = useStore.getState().activity[agentId]
    return a ? activityPhrase(a, 'present', i18n.locale === 'en' ? 'en' : 'it') : null
  }
  // G2 (fase 0.3.1001 grafica): anche il pannello dei membri docked prende il
  // focus sul primo controllo all'apertura, come l'overlay
  useEffect(() => {
    asideRef.current?.querySelector<HTMLElement>('button')?.focus()
  }, [])
  useEffect(() => setDescription(group.description), [group.id, group.description])
  // K2 (fase team-bot): si aggiunge alla squadra solo un bot VIVO (gli
  // archiviati e gli eliminati non sono candidati)
  const notIn = agents.filter((a) => !a.parentId && !a.archivedAt && !a.deletedAt && !group.members.some((m) => m.agentId === a.id))
  const overlay = layout.panel === 'overlay'
  return (
    <aside
      ref={asideRef}
      data-testid="members-panel"
      // @container: come nel pannello del bot — il margine delle colonne
      // dipende dalla larghezza del pannello
      className={cn(
        '@container flex flex-col',
        overlay
          ? 'absolute bottom-0 right-0 top-0 z-10 bg-card shadow-soft'
          : 'relative shrink-0 border-l border-border/50 bg-card transition-[width]'
      )}
      style={{ width: layout.panelWidth }}
    >
      <PanelTopBand onClose={onClose}>
        <Text as="h2" weight="medium" truncate className="no-drag min-w-0 flex-1" data-testid="team-panel-name">
          {group.name}
        </Text>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              icon
              className="no-drag shrink-0"
              data-testid="team-panel-menu"
              aria-label={i18n.t(msg`Altre azioni`)}
              title={i18n.t(msg`Altre azioni`)}
            >
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setAutonomyOpen(true)}>
              <Trans>Autonomia del team</Trans>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void groupArchive(group.id)}>
              <Trans>Archivia il team</Trans>
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}>
              <Trans>Elimina il team</Trans>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </PanelTopBand>
      <div className={PANEL_SCROLL}>
        {/* A3.5 (fase aspetto): le stesse righe e gli stessi titoli del Riepilogo — sul bordo dei 20 px, senza gap: lo spazio sopra un titolo lo decide la regola dei data-side-block */}
        <div className={MEMBERS_BODY}>
          {/* Q5/CD4: la vista del team con righe compatte */}
          <PanelSection title={<Trans>Il team</Trans>}>
            <FlatList bleed testId="team-overview">
              {groupOverview.members.map((m) => (
                <TeamMemberRow key={m.agentId} m={m} activity={activityOf(m.agentId)} />
              ))}
            </FlatList>
          </PanelSection>
          {/* Q5: «Prodotto dalla squadra» — i documenti creati nei turni della squadra */}
          {groupOverview.produced.length > 0 && (
            <PanelSection title={<Trans>Prodotto dal team</Trans>}>
              <FlatList bleed testId="team-produced">
                {groupOverview.produced.map((it, i) => (
                  <RowButton key={i} onClick={() => it.kind === 'document' && it.id && openPage(it.id, 'library')}>
                    <FlatRow size="compact" title={it.title} trailing={<Text as="span" size="caption" tone="muted" shrink={false}>{it.authorName}</Text>} />
                  </RowButton>
                ))}
              </FlatList>
            </PanelSection>
          )}
          <PanelSection title={<Trans>Membri</Trans>}>
            <FlatList bleed>
              {group.members.map((m) => {
                const coord = m.agentId === group.coordinatorId
                return (
                  <FlatRow
                    key={m.agentId}
                    size="compact"
                    inset
                    title={<>{m.name}{coord && <Text as="span" size="caption" tone="muted" shrink={false}> · <Trans>coordinatore</Trans></Text>}</>}
                    trailing={group.members.length > 1 && !coord ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        onClick={() => { setBusy(true); void groupUpdate(group.id, { removeMemberIds: [m.agentId] }).finally(() => setBusy(false)) }}
                      >
                        <Trans>Togli</Trans>
                      </Button>
                    ) : undefined}
                  />
                )
              })}
            </FlatList>
          </PanelSection>
          <PanelSection title={<Trans>Chi risponde</Trans>}>
            <select
              className={FIELD}
              value={group.coordinatorId ?? ''}
              disabled={busy}
              aria-label={i18n.t(msg`Coordinatore`)}
              onChange={(e) => { setBusy(true); void groupUpdate(group.id, { coordinatorId: e.target.value }).finally(() => setBusy(false)) }}
            >
              {group.members.map((m) => (
                <option key={m.agentId} value={m.agentId}>{m.name}</option>
              ))}
            </select>
          </PanelSection>
          {notIn.length > 0 && group.members.length < 6 && (
            <div data-side-block="open">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" className="w-full border border-dashed border-border">
                    <Plus className="size-4" /> <Trans>Aggiungi un bot</Trans>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  {notIn.map((a) => (
                    <DropdownMenuItem key={a.id} onClick={() => { setBusy(true); void groupUpdate(group.id, { addMemberIds: [a.id] }).finally(() => setBusy(false)) }}>
                      {a.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}
          <PanelSection title={<Trans>Descrizione</Trans>}>
            <textarea
              className={cn(FIELD, 'min-h-20')}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              onBlur={() => { if (description !== group.description) void groupUpdate(group.id, { description }) }}
            />
          </PanelSection>
          {/* le azioni di sotto (autonomia, archivia, elimina): un blocco solo, 20 px sotto la sezione che lo precede */}
          <div data-side-block="open" className="flex flex-col gap-4">
            {/* Q1 (fase squadra): il riquadro Autonomia del disegno (tavola 1) —
                apre la schermata 3 */}
            <button
              className="block w-full rounded-surface bg-muted/60 px-4 py-3 text-left transition hover:bg-muted"
              data-testid="team-autonomy-open"
              onClick={() => setAutonomyOpen(true)}
            >
              <Text as="span" weight="medium" shrink={false} className="block"><Trans>Autonomia: {autonomyShortLabel(group.autonomy, i18n)}</Trans></Text>
              <Text as="span" size="small" tone="muted" shrink={false} className="block">{autonomyBlurb(group.autonomy, i18n)}</Text>
            </button>
            {autonomyOpen && <TeamAutonomySheet group={group} onClose={() => setAutonomyOpen(false)} />}
            {/* K2 (fase team-bot): Archivia ed Elimina passano dagli stessi
                percorsi del menu della barra (la casella per portare via anche
                i bot creati per il team, spenta di default) */}
            <Button variant="secondary" className="w-full" data-testid="team-archive" onClick={() => void groupArchive(group.id)}>
              <Trans>Archivia team</Trans>
            </Button>
            {confirmDelete ? (
              <div className="flex flex-col gap-2">
                <Text size="small" tone="destructive" shrink={false}><Trans>Eliminare il team «{group.name}»? Si cancellano la timeline del team e le sue impostazioni. I bot restano.</Trans></Text>
                <label className="flex cursor-pointer items-center gap-2 rounded-control bg-muted px-3 py-2 text-body">
                  <input type="checkbox" data-testid="team-delete-members" checked={deleteMembers} onChange={(e) => setDeleteMembers(e.target.checked)} />
                  <Trans>Elimina anche i bot creati per questo team</Trans>
                </label>
                <div className="flex gap-2">
                  <Button
                    variant="destructive"
                    className="flex-1"
                    data-testid="team-delete-confirm"
                    onClick={() => void groupDeleteWithUndo(group.id, deleteMembers)}
                  >
                    <Trans>Elimina team</Trans>
                  </Button>
                  <Button variant="secondary" className="flex-1" onClick={() => setConfirmDelete(false)}>
                    <Trans>Annulla</Trans>
                  </Button>
                </div>
              </div>
            ) : (
              <Button variant="ghost" className="w-full text-muted-foreground hover:text-destructive" onClick={() => setConfirmDelete(true)}>
                <Trans>Elimina team</Trans>
              </Button>
            )}
          </div>
        </div>
      </div>
    </aside>
  )
}

export function RightPanel({ layout }: { layout: LayoutResult }) {
  const rightPanel = useStore((s) => s.rightPanel)
  const setRightPanel = useStore((s) => s.setRightPanel)
  const setPanelTab = useStore((s) => s.setPanelTab)
  const closeBotSheet = useStore((s) => s.closeBotSheet)
  const openGroupId = useStore((s) => s.openGroupId)
  const groups = useStore((s) => s.groups)
  // fase 16b correzioni 2 (Q1): chiudere torna alla prima scheda, così
  // layoutFor non resta sul wide del Computer
  // G2 (fase 0.3.1001 grafica): il focus torna al bottone PanelRight della
  // fascia alta, che con la chiusura ricompare (✕, Esc e velo passano qui)
  const close = (): void => {
    setPanelTab('activity')
    closeBotSheet()
    setRightPanel(false)
    useStore.getState().requestPanelFocusRestore()
  }
  // il pannello in overlay si chiude anche con Esc (con la ✕ e col clic fuori
  // ci sono già); se un altro gestore ha già consumato l'Esc (menu,
  // autocompletamento @, pagina aperta) qui non si fa niente
  useEffect(() => {
    if (layout.panel !== 'overlay') return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !e.defaultPrevented) close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout.panel, setRightPanel, setPanelTab])
  if (!rightPanel) return null
  const group = groups.find((g) => g.id === openGroupId)
  const body = group ? (
    <MembersPanel layout={layout} group={group} onClose={close} />
  ) : (
    <BotPanel layout={layout} onClose={close} />
  )
  // M6 (fase 0.3.1001): l'overlay è un VERO foglio sovrapposto — velo visibile
  // sulla chat (niente testo leggibile coperto a metà), Esc e clic sul velo
  // chiudono, il focus resta dentro il pannello, aria-modal
  if (layout.panel === 'overlay') {
    return <OverlaySheet onClose={close}>{body}</OverlaySheet>
  }
  return body
}

/**
 * M6: il foglio sovrapposto del pannello. Velo che oscura la chat sottostante,
 * dialogo aria-modal, focus intrappolato dentro (Tab si ricicla) e primo
 * controllo messo a fuoco all'apertura.
 */
function OverlaySheet({ onClose, children }: { onClose(): void; children: React.ReactNode }) {
  const { i18n } = useLingui()
  const rootRef = useRef<HTMLDivElement>(null)
  // all'apertura il focus ENTRA nel foglio (il bottone ✕ del pannello)
  useEffect(() => {
    const first = rootRef.current?.querySelector<HTMLElement>('button')
    first?.focus()
  }, [])
  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key !== 'Tab' || !rootRef.current) return
    const focusables = Array.from(
      rootRef.current.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')
    ).filter((el) => !(el as HTMLButtonElement).disabled && el.offsetParent !== null)
    if (focusables.length === 0) return
    const first = focusables[0]!
    const last = focusables[focusables.length - 1]!
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }
  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={i18n.t(msg`Pannello del bot`)}
      className="absolute inset-0 z-40"
      onKeyDown={onKeyDown}
    >
      <div className="absolute inset-0 bg-foreground/25 backdrop-blur-[2px]" aria-hidden="true" onClick={onClose} />
      {children}
    </div>
  )
}
