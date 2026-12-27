// Sidebar — la barra laterale, com'è nei mockup approvati il 27 dicembre 2026.
// In alto le voci fisse (Nuovo, Cerca, Da approvare, Libreria, Plugin, Attività), ferme; sotto
// scorrono le chat: i fissati, poi le sezioni (Team, Bot, quelle con un nome) nell'ordine scelto,
// poi «Archiviati». In fondo il tuo nome e le Impostazioni.
//
// Una riga è [icona 18] [nome] [segno]. La barra resta quieta anche con molti progetti:
//   - un punto verde solo per chi aspetta te;
//   - un cerchietto grigio fermo per chi lavora: niente gira;
//   - il nome in evidenza per chi ha finito e non hai ancora guardato;
//   - cinque righe per sezione, il resto dietro una sola voce, che dice quanti lì dentro ti aspettano.
// Il «⋯» compare al passaggio e da tastiera, al posto del segno. I membri di una squadra si aprono
// dalla freccia che al passaggio prende il posto dell'icona.
//
// Le misure sono i token di styles.css (h-row-side, px-nav-inset, size-icon…): qui non se ne scrivono.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLingui, Trans } from '@lingui/react/macro'
import { msg, plural } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import { LayoutGrid, Users, type LucideIcon } from 'lucide-react'
import { Settings, Plus, Search, Library as LibraryIcon, ChevronRight, Activity as ActivityIcon, PanelLeft, ShieldCheck, Ellipsis, Plug } from './ui/glyphs'
import { sources } from '../lib/message-search'
import { MessageSearch } from './MessageSearch'
import { useStore, api } from '../store'
import { Input } from './ui/input'
import {
  buildSidebarModel, matchingMembers, uniqueSidebarMatch, attentionSummary, orderRows, cutRows, memberCut,
  rowStateOf, SIDEBAR_ROW_LIMIT, TEAM_MEMBER_LIMIT,
  agentKey, groupKey, sectionOfKey, visibleSectionOrder, resolveSidebarDrop, dropTargetId, sidebarDropVisual,
  type RowState, type SidebarModel, type SidebarTeam, type SidebarBot, type AttentionState,
  type SidebarDropItem, type SidebarDropTarget, type SidebarDropEffect, type SidebarDropVisual
} from '../sidebar-utils'
// P6 (fase uso-permessi): il segno di stato condiviso con le card della chat
import { StateSign, rowStateName, rowStateTip } from './StateSign'
// fase 16b correzioni 2 (Q1) + fase barra-ordine (BC1): layout, limiti e cassetto
import { sidebarMaxFor, SIDEBAR_MIN, layoutFor, type LayoutResult } from '../layout'
// fase design (DS3): la cornice — lo spazio dei semafori (SIDEBAR_HEAD_PAD) e l'altezza della riga in cima alla colonna (h-col-head)
import { SIDEBAR_HEAD_PAD } from '../../../shared/window-frame'
import type { Agent } from '../../../shared/types'
import { Bot } from '../bot/Bot'
import { Portrait } from './BotControls'
import { useBotInfo } from '../bot/use-bot'
import { botStateFor, isStreaming, type BotState } from '../bot/bot-state'
import { i18n } from '../lib/i18n'
// fase design (DS4): la fusione delle classi che conosce i token di DS1 (l'ultima vince)
import { cn } from '../lib/utils'
import { NewBotDialog } from './BotDialogs'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from './ui/dialog'
// fase design (DS4): il bottone UNICO dell'interfaccia (i comandi con un'etichetta: «Ripristina», quelli del dialogo)
import { Button } from './ui/button'
import { Icon } from './ui/icon'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
  DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger
} from './ui/dropdown-menu'
import { Text } from './ui/text'

/**
 * BC1/BC2/BC4 (fase barra-ordine): apre/chiude la barra (bottone e ⌘\).
 * - In 'drawer' apre/chiude il cassetto senza toccare sidebarCollapsed.
 * - In 'full' chiude la barra (sidebarCollapsed = true → 'hidden').
 * - In 'hidden' la riapre; se il pannello destro docked la tiene in 'hidden'
 *   temporaneo, apre/chiude il cassetto senza perdere il pannello.
 */
export function toggleSidebarFor(layout: LayoutResult): void {
  const s = useStore.getState()
  if (layout.sidebar === 'drawer') {
    const next = !s.sidebarDrawerOpen
    s.setSidebarDrawerOpen(next)
    if (!next) s.requestSidebarFocusRestore()
    return
  }
  if (layout.sidebar === 'full') {
    s.setSidebarDrawerOpen(false)
    s.setSidebarCollapsed(true)
    return
  }
  if (s.sidebarDrawerOpen) {
    s.setSidebarDrawerOpen(false)
    s.requestSidebarFocusRestore()
    return
  }
  if (s.sidebarCollapsed) {
    s.setSidebarCollapsed(false)
    const next = layoutFor({
      windowWidth: s.windowWidth,
      sidebarCollapsedByUser: false,
      sidebarWidthPref: s.sidebarWidth,
      panelOpen: s.rightPanel,
      panelTab: s.openGroupId !== null ? 'members' : s.panelTab
    })
    if (next.sidebar !== 'full') s.setSidebarDrawerOpen(true)
    return
  }
  s.setSidebarDrawerOpen(true)
}

/**
 * BC2/BC3 (fase barra-ordine): apre la barra (o il cassetto) da `top-search`
 * o da `attention-menu-open-sidebar`. Se `withSearch` è vero, attiva la ricerca.
 */
export function openSidebarFor(layout: LayoutResult, withSearch = false): void {
  const s = useStore.getState()
  if (withSearch) s.setSidebarSearchOpen(true)
  if (layout.sidebar === 'drawer') {
    s.setSidebarDrawerOpen(true)
    return
  }
  if (layout.sidebar === 'hidden') {
    if (s.sidebarCollapsed) {
      s.setSidebarCollapsed(false)
      const next = layoutFor({
        windowWidth: s.windowWidth,
        sidebarCollapsedByUser: false,
        sidebarWidthPref: s.sidebarWidth,
        panelOpen: s.rightPanel,
        panelTab: s.openGroupId !== null ? 'members' : s.panelTab
      })
      if (next.sidebar !== 'full') s.setSidebarDrawerOpen(true)
    } else {
      s.setSidebarDrawerOpen(true)
    }
  }
}

/**
 * U2 (fase prima-release) + BC2 (fase barra-ordine): il bottone della barra
 * laterale, SEMPRE nello stesso punto nella fascia dei semafori e SEMPRE
 * abilitato, con la stessa icona; ⌘\ fa lo stesso.
 */
let lastHandledFocusRestore = 0
export function SidebarToggleButton({ layout }: { layout: LayoutResult }) {
  const { t } = useLingui()
  const drawerOpen = useStore((s) => s.sidebarDrawerOpen)
  const focusRestore = useStore((s) => s.sidebarFocusRestore)
  const btnRef = useRef<HTMLButtonElement>(null)
  const open = layout.sidebar === 'full' || drawerOpen
  useEffect(() => {
    if (focusRestore > lastHandledFocusRestore) {
      lastHandledFocusRestore = focusRestore
      if (!open) btnRef.current?.focus()
    }
  }, [focusRestore, open])
  const label = open ? t`Chiudi la barra (⌘\\)` : t`Apri la barra (⌘\\)`
  return (
    <button
      ref={btnRef}
      data-testid="sidebar-toggle"
      className={cn('no-drag grid size-control-sm shrink-0 place-items-center rounded-control text-muted-foreground transition-colors', open ? 'hover:bg-sidebar-hover' : 'hover:bg-accent')}
      aria-label={label}
      aria-expanded={open}
      title={label}
      onClick={() => toggleSidebarFor(layout)}
    >
      <Icon icon={PanelLeft} />
    </button>
  )
}

/** La larghezza sotto cui la barra diventa STRETTA (S2). */
/**
 * BR3, PURA: un gruppo si mostra APERTO se c'è una ricerca in corso (un
 * risultato che non si vede non è un risultato), se l'utente l'ha appena
 * aperto (`toggled`), o se non l'ha mai chiuso — assente significa aperto.
 */
export function groupIsShown({ searching, toggled, saved }: { searching: boolean; toggled: boolean | undefined; saved: string | null }): boolean {
  if (searching) return true
  return toggled ?? saved !== '0'
}

export const SIDEBAR_COLLAPSE_BELOW = 200
/** I membri aperti sotto una squadra. Chiave nuova: la vecchia (teamOpen) si scriveva da sola a ogni clic sul nome, e non è una scelta. */
const MEMBERS_OPEN_PREFIX = 'sandbot:sidebar.membersOpen.'
const SECTION_OPEN_PREFIX = 'sandbot:sidebar.sectionOpen.'
/**
 * Fase barra-ritocchi (BR3): i GRUPPI della barra («Team», «Bot», le sezioni
 * dei bot) aperti o chiusi. Stessa famiglia delle sezioni espanse («Mostra
 * tutti», sectionOpen.<chiave> = '1'), ma quelle NASCONO chiuse e questi
 * nascono APERTI: la chiave porta `group.` davanti e assente significa
 * aperto ('1' aperto, '0' chiuso). Le due scelte non si confondono mai.
 */
const GROUP_OPEN_PREFIX = `${SECTION_OPEN_PREFIX}group.`

const readLS = (key: string): string | null => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
const writeLS = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value)
  } catch {
    // localStorage non disponibile: la scelta dura finché la finestra vive
  }
}

/** La riga: alta 34, rientro 10, icona 18, nome. Il fondo della riga attiva e quello del passaggio sono della barra. */
const ROW = 'flex h-row-side w-full shrink-0 items-center gap-nav-inset rounded-control px-nav-inset text-left text-body transition-colors'
const ROW_ON = 'bg-sidebar-accent'
const ROW_OFF = 'hover:bg-sidebar-hover'
/** Le righe col menu: l'involucro porta il fondo e il menu, il bottone del nome prende tutta la riga, il «⋯» gli sta sopra a destra. */
const ROW_SHELL = 'group relative flex h-row-side w-full shrink-0 items-center rounded-control transition-colors'
/** Al passaggio, da tastiera e a menu aperto il nome lascia il posto al «⋯». Col segno in riga non si sposta niente: il segno esce e il «⋯» occupa il suo posto. */
const ROW_BODY = 'flex h-full min-w-0 flex-1 items-center gap-nav-inset rounded-control px-nav-inset text-left text-body group-hover:pr-8 group-has-focus-visible:pr-8'
const ROW_BODY_OPEN = 'pr-8'
const ROW_SIGN = 'group-hover:hidden group-has-focus-visible:hidden'
/** Il «⋯» delle righe e delle sezioni: a riposo non si vede e non prende il clic. */
const ROW_MORE = 'absolute right-1 grid size-6 place-items-center rounded-control text-muted-foreground transition-colors hover:text-foreground pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100'
const ROW_MORE_OPEN = 'pointer-events-auto opacity-100'
/** Fase barra-ordine (BO3): la linea di inserimento (2 px, bg-primary) e lo sfondo attenuato sull'intestazione bersaglio. */
const DROP_LINE = 'pointer-events-none absolute inset-x-2 z-10 h-0.5 rounded-full bg-primary'
const DROP_HEAD = 'rounded-control bg-sidebar-hover'

/** Quanti ti aspettano: verde, come il punto. Senza nessuno non c'è. */
function Count({ n, label, testid, className }: { n: number; label?: string; testid?: string; className?: string }): React.ReactNode {
  if (n === 0) return null
  return <Text as="span" size="small" tone="primary" weight="medium" shrink={false} className={cn('min-w-3 text-center tabular-nums', className)} data-testid={testid} aria-label={label} title={label}>{n}</Text>
}

/** Il nome in una riga: in evidenza se c'è qualcosa di finito che non hai ancora guardato. */
function RowName({ name, fresh = false, onRename }: { name: string; fresh?: boolean; onRename?(): void }): React.ReactNode {
  return <Text as="span" size="inherit" weight={fresh ? 'semibold' : 'normal'} truncate className="flex-1" data-testid="row-name" onDoubleClick={onRename}>{name}</Text>
}

/** Una sezione: 18 px sopra il titolo, 4 fra le righe. */
const PINS = 'flex shrink-0 flex-col gap-1'
const SECTION = 'flex shrink-0 flex-col gap-1 pt-side-group'

/** Attributi e handler HTML5 di una riga o di un'intestazione trascinabile (BO3). */
interface SidebarDragItem {
  draggable: boolean
  dragging: boolean
  visual: SidebarDropVisual
  onDragStart(e: React.DragEvent): void
  onDragOver(e: React.DragEvent): void
  onDrop(e: React.DragEvent): void
  onDragEnd(): void
}

/** Stato condiviso del trascinamento nella barra (BO3). */
interface SidebarDrag {
  item(item: SidebarDropItem, editing?: boolean): SidebarDragItem
  target(target: SidebarDropTarget): {
    visual: SidebarDropVisual
    onDragOver(e: React.DragEvent): void
    onDrop(e: React.DragEvent): void
  }
}

/** Linea di inserimento (2 px, bg-primary) prima o dopo la riga/intestazione bersaglio (BO3). */
function DropLine({ side }: { side: 'before' | 'after' }): React.ReactNode {
  return (
    <span
      data-testid="sidebar-drop-line"
      data-drop-side={side}
      aria-hidden="true"
      className={cn(DROP_LINE, side === 'before' ? 'top-0' : 'bottom-0')}
    />
  )
}

/**
 * Il TITOLO di una sezione: una riga grigia che la chiude e la riapre. Chiusa, dice quanti lì dentro
 * ti aspettano. Il nome accessibile è «Sezione Bot»: così non è omonimo della riga del bot principale.
 */
function Title(props: {
  children: React.ReactNode
  /** il NOME della sezione, già tradotto: dà il nome accessibile «Sezione …». Senza, il nome è il contenuto. */
  label?: string
  open: boolean
  onToggle(): void
  /** chi aspetta te DENTRO la sezione: si dice quando la sezione è chiusa. */
  waiting?: number
  /** il «⋯» della sezione */
  action?: React.ReactNode
  testid?: string
  /** fase barra-ordine (BO2): il tasto destro sull'intestazione apre il suo menu, come sulle righe */
  onContextMenu?(e: React.MouseEvent): void
  /** fase barra-ordine (BO3): chiave della sezione e handler del trascinamento HTML5 */
  section?: string
  drag?: SidebarDragItem
}): React.ReactNode {
  const { children, open, onToggle, action, testid, drag: d } = props
  const { i18n } = useLingui()
  const gruppo = { waiting: open ? 0 : props.waiting ?? 0 }
  const sezione = props.label ? i18n.t(msg`Sezione ${props.label}`) : undefined
  const attesa = gruppo.waiting > 0 ? i18n.t(msg`${gruppo.waiting} ti aspettano`) : undefined
  return (
    <div
      data-section-head={props.section}
      draggable={d ? d.draggable : undefined}
      onDragStart={d?.onDragStart}
      onDragOver={d?.onDragOver}
      onDrop={d?.onDrop}
      onDragEnd={d?.onDragEnd}
      data-drop-head={d?.visual.head || undefined}
      data-drop-denied={d?.visual.denied || undefined}
      className={cn(ROW_SHELL, ROW_OFF, d?.dragging && 'opacity-50', d?.visual.head && DROP_HEAD, d?.visual.denied && 'cursor-not-allowed')}
      onContextMenu={props.onContextMenu}
    >
      {d?.visual.line && <DropLine side={d.visual.line} />}
      <button
        aria-expanded={open}
        aria-label={sezione && attesa ? `${sezione}, ${attesa}` : sezione}
        data-testid={testid}
        onClick={onToggle}
        className={ROW_BODY}
      >
        <Text as="span" size="small" tone="muted" truncate className="flex-1" data-testid="section-title-text">{children}</Text>
        <Count n={gruppo.waiting} label={attesa} testid="section-waiting-count" className={ROW_SIGN} />
      </button>
      {action}
    </div>
  )
}

/** Una voce fissa in alto: icona, nome e, se serve, quanti ti aspettano. */
function NavRow({ icon, children, on = false, end, ...rest }: { icon: LucideIcon; on?: boolean; end?: React.ReactNode } & React.ComponentProps<'button'>): React.ReactNode {
  return (
    <button className={cn(ROW, on ? ROW_ON : ROW_OFF)} {...rest}>
      <Icon icon={icon} className="shrink-0" />
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {end}
    </button>
  )
}

/**
 * «Da approvare» conta TUTTE le richieste pendenti (anche i «Rimanda», che restano in attesa nel bot).
 */
function ApprovalsRow() {
  const { i18n } = useLingui()
  const count = useStore((s) => s.approvalsAll.length)
  const approvalsOpen = useStore((s) => s.approvalsOpen)
  const setApprovalsOpen = useStore((s) => s.setApprovalsOpen)
  return (
    <NavRow icon={ShieldCheck} on={approvalsOpen} end={<Count n={count} />}
      data-testid="sidebar-approvals"
      aria-label={count > 0 ? i18n.t(msg`Da approvare, ${count} richieste`) : i18n.t(msg`Da approvare`)}
      onClick={() => setApprovalsOpen(!approvalsOpen)}
    ><Trans>Da approvare</Trans></NavRow>
  )
}

/**
 * Il robottino piccolo della squadra nel MENU del gruppo di attenzione
 * (SidebarAttentionGroup: quello non cambia, fase aspetto): famiglia e colore
 * del coordinatore — e lo stato AGGREGATO della squadra (R2): respira ~2 s e
 * ha i tre puntini blu se lavora; occhi più grandi e pallino arancio con
 * l'onda se aspetta te (lo stato waiting del Bot); un saltello solo se
 * finito; respiro lento se fermo. Tutto con i keyframes che la mascotte usa
 * già. Dalla fase aspetto (A2.2) le RIGHE della barra non lo usano più: sono
 * solo testo, con lo stato nella casella di sinistra.
 */
function TeamRobot({ team, size = 16 }: { team: SidebarTeam; size?: number }) {
  const { i18n } = useLingui()
  const coordInfo = useBotInfo(team.coordinator?.id ?? null)
  if (!coordInfo) {
    // senza il coordinatore non c'è mascotte: al suo posto un cerchio neutro
    // con l'iniziale, largo quanto lo slot (20): la lettera è text-caption
    // (12 px), la misura più piccola che l'interfaccia concede, e in meno
    // non ci starebbe
    return <span className="grid size-5 shrink-0 place-items-center rounded-full bg-muted text-caption font-medium text-muted-foreground">{team.group.name.slice(0, 1)}</span>
  }
  const botState: BotState =
    team.state === 'aspetta-te' ? 'waiting' : team.state === 'finito' ? 'happy' : 'idle'
  return (
    <span className={`side-robot side-robot--${team.state}`} role="img" aria-label={i18n.t(rowStateName(team.state))}>
      <Bot {...coordInfo.avatar} state={botState} size={size} track={false} dimmed={coordInfo.dimmed} />
      {team.state === 'lavora' && (
        <span className="side-robot-dots" aria-hidden="true">
          <span className="side-robot-dot" style={{ animationDelay: '0s' }} />
          <span className="side-robot-dot" style={{ animationDelay: '.15s' }} />
          <span className="side-robot-dot" style={{ animationDelay: '.3s' }} />
        </span>
      )}
    </span>
  )
}

/**
 * Il posto di una riga fra i FISSATI (fase barra-ordine, BO1): se può salire
 * o scendere, e quanti sono. Le azioni dello store partono dall'ordine
 * risolto, così una riga che nel frattempo è cambiata non sposta niente.
 */
type Pin = { pinned: true; canUp: boolean; canDown: boolean; total: number }

/** Una riga che si PUÒ fissare e non lo è: non ha un posto fra i Fissati (assente, invece, il menu non la fissa: i membri di una squadra). */
const NON_FISSATO: { pinned: false; canUp: boolean; canDown: boolean } = { pinned: false, canUp: false, canDown: false }

/** «Sposta su» / «Sposta giù» fra i Fissati: solo se sono più d'uno. */
const pinMover =
  (key: string, total: number): ((side: 'up' | 'down') => void) | undefined =>
  (total > 1 ? (side) => { void useStore.getState().moveSidebarPin(key, side) } : undefined)

/** Fase barra-ordine (BO2): le voci di «Sposta in ›» di un bot — le sezioni in ordine, poi «Bot (senza sezione)». */
function rowMoveTo(agent: Agent, sections: string[], onNewSection: () => void): NonNullable<RowMenuProps['moveTo']> {
  return {
    sections,
    current: agent.section ?? '',
    onMove: (section) => { void useStore.getState().moveAgentToSection(agent.id, section) },
    onNewSection
  }
}

/**
 * La riga del bot PRINCIPALE: accanto al nome dice «la tua chat». È un fissato come gli altri
 * (fase barra-ordine, BO1): dal suo menu si toglie dai Fissati e si riporta. Rinomina, Archivia ed
 * Elimina non le ha mai avute da qui.
 */
function MainRow({ bot, pin, sections, drag }: { bot: SidebarBot; pin: Pin | null; sections: string[]; drag?: SidebarDrag }) {
  const { t, i18n } = useLingui()
  const agent = bot.agent
  const info = useBotInfo(agent.id)
  const select = useStore((s) => s.select)
  const activeId = useStore((s) => s.activeId)
  const openGroupId = useStore((s) => s.openGroupId)
  const state = bot.state
  // fase barra-ordine (BO2): «Nuova sezione…» apre il campo al posto del nome
  const [menuOpen, setMenuOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const rowBtnRef = useRef<HTMLButtonElement>(null)
  const restoreRowFocus = (restore?: boolean): void => {
    if (restore) setTimeout(() => rowBtnRef.current?.focus(), 0)
  }
  if (!info) return null
  const childWaiting = bot.childWaiting
  const active = agent.id === activeId && openGroupId === null
  // A2.3: lo stato della riga (anche «finito» = una risposta da leggere quando non è aperta)
  const rs = rowStateOf(state, childWaiting, !active && agent.unread > 0)
  const d = drag?.item({ kind: 'agent', id: agent.id, pinned: pin !== null, section: agent.section ?? null }, creating)
  return (
    <div
      data-agent={agent.id}
      data-pinned={pin !== null}
      draggable={d?.draggable ?? false}
      onDragStart={d?.onDragStart}
      onDragOver={d?.onDragOver}
      onDrop={d?.onDrop}
      onDragEnd={d?.onDragEnd}
      data-drop-denied={d?.visual.denied || undefined}
      className={cn(ROW_SHELL, active ? ROW_ON : ROW_OFF, d?.dragging && 'opacity-50', d?.visual.denied && 'cursor-not-allowed')}
      onContextMenu={(e) => { e.preventDefault(); setMenuOpen(true) }}
    >
      {d?.visual.line && <DropLine side={d.visual.line} />}
      {creating
        ? <InlineName name="" testid="bot-new-section" placeholder={t`Nome della sezione`} ariaLabel={t`Nome della sezione`} onCommit={(v) => { setCreating(false); if (v) void useStore.getState().createSectionAndMove(agent.id, v); restoreRowFocus(true) }} onCancel={(restore) => { setCreating(false); restoreRowFocus(restore) }} />
        : (
          <button ref={rowBtnRef} onClick={() => void select(agent.id)} className={cn(ROW_BODY, menuOpen && ROW_BODY_OPEN)} title={i18n.t(rowStateTip(agent.name, rs))}>
            <Portrait agent={agent} size={18} />
            <RowName name={agent.name} fresh={rs === 'finito' && !active} />
            <Text as="span" size="small" tone="muted" shrink={false}><Trans>la tua chat</Trans></Text>
            <RowSign state={rs} hidden={menuOpen} />
          </button>
        )}
        <RowMenu
          main
          open={menuOpen}
          onOpenChange={setMenuOpen}
          agentId={agent.id}
          pin={pin ?? NON_FISSATO}
          onTogglePin={() => { void useStore.getState().toggleSidebarPin(agentKey(agent.id)) }}
          onMovePin={pin ? pinMover(agentKey(agent.id), pin.total) : undefined}
          {...(pin === null ? { moveTo: rowMoveTo(agent, sections, () => setCreating(true)) } : {})}
        />
    </div>
  )
}

/** Il segno di stato a destra del nome: al passaggio e a menu aperto cede il posto al «⋯». */
function RowSign({ state, hidden }: { state: RowState; hidden: boolean }): React.ReactNode {
  return <StateSign state={state} variant="slot" testid="row-state" className={cn(ROW_SIGN, hidden && 'hidden')} />
}

/**
 * K2 (fase team-bot): la rinomina IN LINEA — il nome della riga diventa un
 * campo; Invio salva, Esc (e la sfocatura) annullano. Ci arriva dal
 * «Rinomina» del menu della riga e dal doppio clic sul nome (K3).
 *
 * Fase barra-ordine (BO2): lo stesso campo, con `name` vuoto, è quello di
 * «Nuova sezione…» (Invio consegna il nome scritto, o vuoto se non c'è:
 * non si salva); con `hint` c'è una riga SOTTO il campo che cambia col
 * testo — l'avviso «si unirà alla sezione…» della rinomina di una sezione.
 */
function InlineName({ name, testid, onCommit, onCancel, placeholder, ariaLabel, hint }: {
  name: string
  testid: string
  onCommit(v: string): void
  onCancel(restoreFocus?: boolean): void
  placeholder?: string
  ariaLabel?: string
  /** una riga sotto il campo, che cambia col testo (null/false: niente) */
  hint?(value: string): React.ReactNode
}) {
  const [v, setV] = useState(name)
  const inputRef = useRef<HTMLInputElement>(null)
  // R4 (fase ritocchi-beta31): il campo nasce col fuoco esplicito (dopo la
  // chiusura del DropdownMenu, così FocusScope non glielo sottrae)
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.focus()
    if (name) el.select()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const campo = (
    <input
      ref={inputRef}
      data-testid={testid}
      autoFocus
      aria-label={ariaLabel}
      placeholder={placeholder}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') {
          e.preventDefault()
          const trimmed = v.trim()
          if (!trimmed) onCancel(true)
          else onCommit(trimmed)
        } else if (e.key === 'Escape') {
          e.preventDefault()
          onCancel(true)
        }
      }}
      onBlur={(e) => onCancel(e.relatedTarget === null)}
      // fase design (DS4): un campo da 32 (h-control-sm), come ogni controllo
      // piccolo. Fondo CARD col bordo, non fondo muted: la riga che si rinomina
      // è quasi sempre quella attiva, che ha già il fondo muted — il campo ci
      // spariva dentro e restava il solo cursore a dire che si stava scrivendo
      className="no-drag h-control-sm min-w-0 flex-1 rounded-control border border-input bg-card px-2 text-body outline-none"
    />
  )
  // col suggerimento sotto: campo e riga stanno in una colonna (il campo resta alto 32)
  if (!hint) return campo
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      {campo}
      {hint(v)}
    </span>
  )
}

/**
 * L'INTESTAZIONE di una sezione (fase barra-ordine, BO2): il titolo di oggi,
 * col suo menu — il «…» al passaggio del mouse e il tasto destro, come le
 * righe. «Sposta su» / «Sposta giù» sono l'alternativa al trascinamento,
 * da tastiera (ai bordi sono spente); le sezioni con nome si rinominano e
 * si eliminano, «Team» e «Bot» no. `order` è l'ordine risolto: dice se si
 * può salire o scendere.
 */
function SectionHead(props: {
  /** la chiave della sezione: `teams`, `bots` o `s:<nome>` */
  section: string
  /** l'ordine risolto (visibleSectionOrder) */
  order: string[]
  /** le sezioni con nome, in ordine: per la rinomina che unisce */
  sections: string[]
  open: boolean
  onToggle(): void
  waiting?: number
  /** il NOME della sezione, già tradotto (come in Title) */
  label?: string
  testid?: string
  /** fase barra-ordine (BO3): trascinamento HTML5 nativo sull'intestazione */
  drag?: SidebarDrag
  children: React.ReactNode
}): React.ReactNode {
  const { t } = useLingui()
  const { section, order } = props
  // «Team» e «Bot» non hanno un nome che si cambia: non si rinominano e non si eliminano
  const nome = sectionOfKey(section) || null
  const [menuOpen, setMenuOpen] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const afterCloseRef = useRef<(() => void) | null>(null)
  const index = order.indexOf(section)
  const move = (side: 'up' | 'down'): void => { void useStore.getState().moveSidebarSection(section, side) }
  if (renaming && nome !== null) {
    // A2.5: nessun margine qui — lo spazio sopra il titolo lo decide la regola del blocco (data-side-block)
    return (
      <div>
        <InlineName
          name={nome}
          testid="section-rename"
          ariaLabel={t`Rinomina`}
          // nome vuoto (o di soli spazi): InlineName consegna il vecchio, e non si salva
          onCommit={(v) => { setRenaming(false); if (v && v !== nome) void useStore.getState().renameSection(nome, v) }}
          onCancel={() => setRenaming(false)}
          hint={(v) => {
            // il nome che si sta scrivendo è quello di un'altra sezione: le due si uniranno — lo si dice PRIMA di confermare
            const name = props.sections.find((x) => x === v.trim())
            return name !== undefined && (
              <Text as="span" size="caption" tone="muted" className="ml-2">{t`Si unirà alla sezione ${name}`}</Text>
            )
          }}
        />
      </div>
    )
  }
  return (
    <Title
      open={props.open}
      onToggle={props.onToggle}
      waiting={props.waiting}
      label={props.label}
      testid={props.testid}
      section={section}
      drag={props.drag?.item({ kind: 'section', key: section })}
      onContextMenu={(e) => { e.preventDefault(); setMenuOpen(true) }}
      action={(
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger asChild>
            <button
              data-testid="section-more"
              data-section={section}
              className={cn(ROW_MORE, menuOpen && ROW_MORE_OPEN)}
              aria-label={t`Altre azioni`}
              title={t`Altre azioni`}
              onClick={(e) => e.stopPropagation()}
            >
              <Icon icon={Ellipsis} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            onCloseAutoFocus={(e) => {
              e.preventDefault()
              const fn = afterCloseRef.current
              afterCloseRef.current = null
              if (fn) setTimeout(fn, 0)
            }}
          >
            <DropdownMenuItem disabled={index <= 0} onClick={() => move('up')}><Trans>Sposta su</Trans></DropdownMenuItem>
            <DropdownMenuItem disabled={index < 0 || index >= order.length - 1} onClick={() => move('down')}><Trans>Sposta giù</Trans></DropdownMenuItem>
            {nome !== null && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => { afterCloseRef.current = () => setRenaming(true) }}><Trans>Rinomina</Trans></DropdownMenuItem>
                {/* niente conferma: non si perde niente — lo dice la voce stessa */}
                <DropdownMenuItem onClick={() => void useStore.getState().dissolveSection(nome)}><Trans>Elimina sezione (i bot restano)</Trans></DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    >
      {props.children}
    </Title>
  )
}

/**
 * K2 (fase team-bot): il menu della riga per bot e team — si apre col
 * bottone «⋯» (visibile al passaggio del mouse, gruppo `group` sulla riga) e
 * con il TASTO DESTRO sulla riga stessa (onContextMenu del contenitore, che
 * comanda questo stato `open`). Voci: Rinomina · Archivia · Elimina; per i
 * team anche «Apri impostazioni della squadra» (autonomia e membri). Il bot
 * PRINCIPALE non lo riceve mai.
 * Il bottone compare al passaggio del mouse e da tastiera, e RESTA quando il
 * menu è aperto — anche quello aperto col tasto destro.
 */
type RowMenuProps = {
  open: boolean
  onOpenChange(v: boolean): void
  agentId?: string
  groupId?: number
  onRename?(): void
  onArchive?(): void
  onDelete?(): void
  /** solo per i team: autonomia e membri */
  onSettings?: () => void
  /**
   * fase barra-ordine (BO1): il PRINCIPALE — il menu serve a toglierlo dai
   * Fissati (o a fissarlo di nuovo); Rinomina, Archivia ed Elimina, che non
   * ha mai avuto dalla riga, restano fuori.
   */
  main?: boolean
  /**
   * fase barra-ordine (BO1): il posto della riga fra i Fissati. Assente, e
   * la riga non si fissa (i membri di una squadra non sono righe loro).
   */
  pin?: { pinned: boolean; canUp: boolean; canDown: boolean }
  onTogglePin?(): void
  /** fase barra-ordine (BO1): «Sposta su» / «Sposta giù» — solo se c'è dove andare */
  onMovePin?(side: 'up' | 'down'): void
  /** fase barra-ordine (BO2): «Sposta in ›» di un bot: le sezioni in ordine, quella di adesso, «Nuova sezione…» */
  moveTo?: { sections: string[]; current: string; onMove(section: string): void; onNewSection(): void }
}

function RowMenu(props: RowMenuProps) {
  const { t } = useLingui()
  // R4 (fase ritocchi-beta31): le azioni che montano un InlineName («Nuova
  // sezione…», «Rinomina») partono DOPO la chiusura del menu (in
  // onCloseAutoFocus), quando Radix ha già rilasciato il FocusScope e la
  // chiusura del sottomenu non ruba più il fuoco al campo appena nato.
  const afterCloseRef = useRef<(() => void) | null>(null)
  return (
    <DropdownMenu open={props.open} onOpenChange={props.onOpenChange}>
      <DropdownMenuTrigger asChild>
        <button
          data-testid="row-more"
          {...(props.agentId !== undefined ? { 'data-agent': props.agentId } : {})}
          {...(props.groupId !== undefined ? { 'data-group': String(props.groupId) } : {})}
          className={cn(ROW_MORE, props.open && ROW_MORE_OPEN)}
          aria-label={t`Altre azioni`}
          title={t`Altre azioni`}
          onClick={(e) => e.stopPropagation()}
        >
          <Icon icon={Ellipsis} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          const fn = afterCloseRef.current
          afterCloseRef.current = null
          if (fn) setTimeout(fn, 0)
        }}
      >
        {/* fase barra-ordine (BO1/BO2): i Fissati e «Sposta in ›» stanno in cima al menu */}
        {props.pin && (
          props.pin.pinned ? (
            <>
              {props.onMovePin && (
                <>
                  <DropdownMenuItem disabled={!props.pin.canUp} onClick={() => props.onMovePin?.('up')}><Trans>Sposta su</Trans></DropdownMenuItem>
                  <DropdownMenuItem disabled={!props.pin.canDown} onClick={() => props.onMovePin?.('down')}><Trans>Sposta giù</Trans></DropdownMenuItem>
                </>
              )}
              <DropdownMenuItem onClick={props.onTogglePin}><Trans>Togli dai fissati</Trans></DropdownMenuItem>
            </>
          ) : (
            <>
              <DropdownMenuItem onClick={props.onTogglePin}><Trans>Fissa in alto</Trans></DropdownMenuItem>
              {props.moveTo && (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger><Trans>Sposta in</Trans></DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    {props.moveTo.sections.map((section) => (
                      <DropdownMenuItem key={section} disabled={section === props.moveTo?.current} onClick={() => props.moveTo?.onMove(section)}>{section}</DropdownMenuItem>
                    ))}
                    <DropdownMenuItem disabled={props.moveTo.current === ''} onClick={() => props.moveTo?.onMove('')}><Trans>Bot (senza sezione)</Trans></DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => { afterCloseRef.current = () => props.moveTo?.onNewSection() }}><Trans>Nuova sezione…</Trans></DropdownMenuItem>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              )}
            </>
          )
        )}
        {props.pin && <DropdownMenuSeparator />}
        {props.onSettings && (
          <>
            <DropdownMenuItem onClick={props.onSettings}><Trans>Apri impostazioni della squadra</Trans></DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        {!props.main && props.onRename && props.onArchive && props.onDelete && (
          <>
            <DropdownMenuItem onClick={() => { afterCloseRef.current = () => props.onRename?.() }}><Trans>Rinomina</Trans></DropdownMenuItem>
            <DropdownMenuItem onClick={props.onArchive}><Trans>Archivia</Trans></DropdownMenuItem>
            {/* la variante del pezzo, non le classi a mano: il menu sa già come si
                vede una voce distruttiva (rossa, ed evidenziata in rosso quando la
                si scorre col puntatore o con la tastiera). Prima stavano qui
                `text-destructive` e la variante focus: della stessa cosa — e focus:
                in questa base non si scrive (B5: l'anello del fuoco solo da tastiera) */}
            <DropdownMenuItem variant="destructive" onClick={props.onDelete}><Trans>Elimina</Trans></DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * K2 (fase team-bot): la conferma chiara dell'eliminazione — cosa si
 * cancella e cosa RESTA, la casella (solo per i team, spenta di default) per
 * portare via anche i bot creati per quel team. Chi conferma passa dallo
 * stesso percorso del menu: l'avviso «Eliminato · Annulla» per 10 secondi e
 * il recupero di 30 giorni.
 */
function DeleteConfirmDialog({ target, onClose }: { target: { kind: 'bot'; id: string; name: string } | { kind: 'team'; id: number; name: string }; onClose(): void }) {
  const [alsoMembers, setAlsoMembers] = useState(false)
  const isTeam = target.kind === 'team'
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm" data-testid="delete-confirm">
        <DialogHeader>
          <DialogTitle>
            {isTeam ? <Trans>Elimina la squadra {target.name}?</Trans> : <Trans>Elimina {target.name}?</Trans>}
          </DialogTitle>
          <DialogDescription className="text-left text-small">
            {isTeam
              ? <Trans>Si cancellano la timeline della squadra e le sue impostazioni. I bot restano.</Trans>
              : <Trans>Si cancellano la sua chat, la memoria e le routine. I documenti nella Libreria restano.</Trans>}
          </DialogDescription>
        </DialogHeader>
        {isTeam && (
          // una riga-cella da 36, come un campo: il raggio dei controlli (le superfici da 14 sono delle schede)
          <label className="flex h-control cursor-pointer items-center gap-3 rounded-control bg-muted px-3 text-body">
            <input
              type="checkbox"
              checked={alsoMembers}
              data-testid="delete-confirm-members"
              onChange={(e) => setAlsoMembers(e.target.checked)}
            />
            <Trans>Elimina anche i bot creati per questa squadra</Trans>
          </label>
        )}
        <DialogFooter>
          {/* fase design (DS4): i bottoni del pezzo unico (Button), 36, text-body
              — prima erano due bottoni scritti a mano. «Elimina» è la variante
              distruttiva del sistema: piena, non un velo rosso su fondo chiaro */}
          <Button variant="secondary" data-testid="delete-confirm-cancel" onClick={onClose}>
            <Trans>Annulla</Trans>
          </Button>
          <Button
            variant="destructive"
            data-testid="delete-confirm-ok"
            onClick={() => {
              const s = useStore.getState()
              if (isTeam) void s.groupDeleteWithUndo((target as { id: number }).id, alsoMembers)
              else void s.deleteAgentWithUndo((target as { id: string }).id)
              onClose()
            }}
          >
            <Trans>Elimina</Trans>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * La riga UNA della squadra + i membri aperti, rientrati (tavola 6). `pin`
 * (fase barra-ordine, BO1): il suo posto fra i Fissati. A2.2/A2.8 (fase
 * aspetto): la riga è SOLO testo — niente robottino — e la freccetta dei
 * membri sta nella casella di sinistra; il tempo sta sempre nella coda.
 */
function TeamRows({ team, states, lastSendAt, pin = null, drag, query }: { query: string; team: SidebarTeam; states: Record<string, BotState>; lastSendAt: Record<string, number>; pin?: Pin | null; drag?: SidebarDrag }) {
  const { i18n } = useLingui()
  const openGroupId = useStore((s) => s.openGroupId)
  const openGroup = useStore((s) => s.openGroup)
  // i membri nascono chiusi, e li apre solo la freccia: chi aspetta te si vede già dal punto della squadra
  const [savedOpen, setOpen] = useState(() => readLS(`${MEMBERS_OPEN_PREFIX}${team.group.id}`) === '1')
  const [allMembers, setAllMembers] = useState(() => readLS(`${SECTION_OPEN_PREFIX}members.${team.group.id}`) === '1')
  const matches = matchingMembers(team, query)
  const [collapsedQuery, collapse] = useState<string>()
  useEffect(() => { collapse(undefined) }, [query])
  const searchingMembers = matches.length > 0
  const open = searchingMembers ? collapsedQuery !== query : savedOpen
  const members = orderRows(
    (searchingMembers ? matches : team.members).map((m) => ({
      // S3 (fase isolamento-suite): nome e id, per l'ordine fisso a parità
      id: m.id,
      name: m.name,
      member: m,
      waiting: states[m.id] === 'waiting',
      // M4 (fase beta12-correzioni): chi lavora adesso conta per l'ordine
      works: states[m.id] === 'thinking' || states[m.id] === 'speaking' || states[m.id] === 'listening',
      lastAt: lastSendAt[m.id] ?? m.createdAt
    }))
  )
  // K2 (fase team-bot): il menu della riga del team («⋯» e tasto destro),
  // la rinomina in linea e la conferma dell'eliminazione
  const [menuOpen, setMenuOpen] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const rowBtnRef = useRef<HTMLButtonElement>(null)
  const restoreRowFocus = (restore?: boolean): void => {
    if (restore) setTimeout(() => rowBtnRef.current?.focus(), 0)
  }
  const commitRename = (v: string): void => {
    setRenaming(false)
    if (v && v !== team.group.name) {
      void api.groupUpdate(team.group.id, { name: v }).catch(() => undefined)
      useStore.setState({ groups: useStore.getState().groups.map((g) => (g.id === team.group.id ? { ...g, name: v } : g)) })
    }
    restoreRowFocus(true)
  }
  const cut = memberCut(members, searchingMembers || allMembers)
  const active = openGroupId === team.group.id
  const d = drag?.item({ kind: 'group', id: team.group.id, pinned: pin !== null }, renaming)
  const toggleMembers = (): void => {
    if (searchingMembers) return collapse(open ? query : undefined)
    const next = !open
    setOpen(next)
    writeLS(`${MEMBERS_OPEN_PREFIX}${team.group.id}`, next ? '1' : '0')
  }
  return (
    <>
      <div
        data-group={team.group.id}
        data-pinned={pin !== null}
        draggable={d?.draggable ?? false}
        onDragStart={d?.onDragStart}
        onDragOver={d?.onDragOver}
        onDrop={d?.onDrop}
        onDragEnd={d?.onDragEnd}
        data-drop-denied={d?.visual.denied || undefined}
        className={cn(ROW_SHELL, active ? ROW_ON : ROW_OFF, d?.dragging && 'opacity-50', d?.visual.denied && 'cursor-not-allowed')}
        onContextMenu={(e) => { e.preventDefault(); setMenuOpen(true) }}
      >
        {d?.visual.line && <DropLine side={d.visual.line} />}
        {renaming ? (
          <span className={ROW_BODY}>
            <Icon icon={Users} strokeWidth={1.7} className="shrink-0" />
            <InlineName name={team.group.name} testid="team-rename" onCommit={commitRename} onCancel={(restore) => { setRenaming(false); restoreRowFocus(restore) }} />
          </span>
        ) : (
          <button
            ref={rowBtnRef}
            className={cn(ROW_BODY, menuOpen && ROW_BODY_OPEN)}
            onClick={() => openGroup(team.group.id)}
            title={i18n.t(rowStateTip(team.group.name, team.state))}
          >
            {/* la squadra è un gruppo: ha l'icona delle persone, non il volto del coordinatore */}
            <Icon icon={Users} strokeWidth={1.7} className={cn('shrink-0', members.length > 0 && 'group-hover:invisible group-has-focus-visible:invisible')} />
            <RowName name={team.group.name} onRename={() => setRenaming(true)} />
            <RowSign state={team.state} hidden={menuOpen} />
          </button>
        )}
        {!renaming && members.length > 0 && (
          // la freccia dei membri: al passaggio e da tastiera prende il posto dell'icona
          <button
            className="absolute inset-y-0 left-1 grid w-7.5 place-items-center rounded-control text-muted-foreground opacity-0 transition-colors hover:text-foreground group-hover:opacity-100 group-has-focus-visible:opacity-100"
            aria-expanded={open}
            aria-label={open ? i18n.t(msg`Chiudi i membri di ${team.group.name}`) : i18n.t(msg`Apri i membri di ${team.group.name}`)}
            onClick={toggleMembers}
          >
            <Icon icon={ChevronRight} className={cn('transition-transform', open && 'rotate-90')} />
          </button>
        )}
        <RowMenu
          open={menuOpen}
          onOpenChange={setMenuOpen}
          groupId={team.group.id}
          onRename={() => setRenaming(true)}
          onArchive={() => void useStore.getState().groupArchive(team.group.id)}
          onDelete={() => setDeleting(true)}
          onSettings={() => openGroup(team.group.id)}
          pin={pin ?? NON_FISSATO}
          onTogglePin={() => { void useStore.getState().toggleSidebarPin(groupKey(team.group.id)) }}
          onMovePin={pin ? pinMover(groupKey(team.group.id), pin.total) : undefined}
        />
      </div>
      {deleting && <DeleteConfirmDialog target={{ kind: 'team', id: team.group.id, name: team.group.name }} onClose={() => setDeleting(false)} />}
      {open && members.length > 0 && (
        <div className="flex shrink-0 flex-col gap-1 pl-6">
          {cut.visible.map(({ member }) => (
            <MemberRow key={member.id} member={member} state={states[member.id] ?? 'idle'} />
          ))}
          {!searchingMembers && members.length > TEAM_MEMBER_LIMIT && (
            <MoreRow hidden={cut.hidden} waiting={members.slice(TEAM_MEMBER_LIMIT).filter((m) => m.waiting).length} expanded={allMembers} onToggle={() => {
              const next = !allMembers
              setAllMembers(next)
              writeLS(`${SECTION_OPEN_PREFIX}members.${team.group.id}`, next ? '1' : '0')
            }} />
          )}
        </div>
      )}
    </>
  )
}

/** Un membro della squadra, rientrato sotto il suo nome. */
function MemberRow({ member, state }: { member: Agent; state: BotState }) {
  const { i18n } = useLingui()
  const openGroup = useStore((s) => s.openGroup)
  const select = useStore((s) => s.select)
  // K2 (fase team-bot): menu, rinomina in linea e conferma dell'eliminazione
  const [menuOpen, setMenuOpen] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const rowBtnRef = useRef<HTMLButtonElement>(null)
  const restoreRowFocus = (restore?: boolean): void => {
    if (restore) setTimeout(() => rowBtnRef.current?.focus(), 0)
  }
  // A2.3: lo stato della riga (anche «finito» = una risposta da leggere)
  const rs = rowStateOf(state, false, member.unread > 0)
  const commitRename = (v: string): void => {
    setRenaming(false)
    if (v && v !== member.name) {
      void api.updateAgent(member.id, { name: v }).catch(() => undefined)
      useStore.setState({ agents: useStore.getState().agents.map((a) => (a.id === member.id ? { ...a, name: v } : a)) })
    }
    restoreRowFocus(true)
  }
  return (
    <div
      className={cn(ROW_SHELL, ROW_OFF)}
      onContextMenu={(e) => { e.preventDefault(); setMenuOpen(true) }}
    >
      {renaming ? (
        <span className={ROW_BODY}>
          <Portrait agent={member} size={18} />
          <InlineName name={member.name} testid="member-rename" onCommit={commitRename} onCancel={(restore) => { setRenaming(false); restoreRowFocus(restore) }} />
        </span>
      ) : (
        <button
          ref={rowBtnRef}
          className={cn(ROW_BODY, menuOpen && ROW_BODY_OPEN)}
          onClick={() => { openGroup(null); void select(member.id) }}
          title={i18n.t(rowStateTip(member.name, rs))}
        >
          <Portrait agent={member} size={18} />
          <RowName name={member.name} fresh={rs === 'finito'} onRename={() => setRenaming(true)} />
          <RowSign state={rs} hidden={menuOpen} />
        </button>
      )}
      <RowMenu
        open={menuOpen}
        onOpenChange={setMenuOpen}
        agentId={member.id}
        onRename={() => setRenaming(true)}
        onArchive={() => void useStore.getState().archiveAgent(member.id)}
        onDelete={() => setDeleting(true)}
      />
      {deleting && <DeleteConfirmDialog target={{ kind: 'bot', id: member.id, name: member.name }} onClose={() => setDeleting(false)} />}
    </div>
  )
}

/**
 * Un bot singolo. `pin` è il suo posto fra i Fissati (BO1); `sections` le
 * sezioni con nome, per «Sposta in ›» e «Nuova sezione…» (BO2).
 */
function BotRow({ bot, pin = null, sections = [], drag }: { bot: SidebarBot; pin?: Pin | null; sections?: string[]; drag?: SidebarDrag }) {
  const info = useBotInfo(bot.agent.id)
  const select = useStore((s) => s.select)
  const activeId = useStore((s) => s.activeId)
  const openGroupId = useStore((s) => s.openGroupId)
  const active = bot.agent.id === activeId && openGroupId === null
  // K2 (fase team-bot): menu della riga, rinomina in linea, conferma
  const [menuOpen, setMenuOpen] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  // fase barra-ordine (BO2): «Nuova sezione…» apre il campo al posto del nome
  const [creating, setCreating] = useState(false)
  const rowBtnRef = useRef<HTMLButtonElement>(null)
  const restoreRowFocus = (restore?: boolean): void => {
    if (restore) setTimeout(() => rowBtnRef.current?.focus(), 0)
  }
  if (!info) return null
  // A2.3: lo stato della riga (anche «finito» = una risposta da leggere quando non è aperta)
  const rs = rowStateOf(bot.state, bot.childWaiting, !active && bot.agent.unread > 0)
  const commitRename = (v: string): void => {
    setRenaming(false)
    if (v && v !== bot.agent.name) {
      void api.updateAgent(bot.agent.id, { name: v }).catch(() => undefined)
      useStore.setState({ agents: useStore.getState().agents.map((a) => (a.id === bot.agent.id ? { ...a, name: v } : a)) })
    }
    restoreRowFocus(true)
  }
  const d = drag?.item({ kind: 'agent', id: bot.agent.id, pinned: pin !== null, section: bot.agent.section ?? null }, renaming || creating)
  return (
    <div
      data-agent={bot.agent.id}
      data-pinned={pin !== null}
      draggable={d?.draggable ?? false}
      onDragStart={d?.onDragStart}
      onDragOver={d?.onDragOver}
      onDrop={d?.onDrop}
      onDragEnd={d?.onDragEnd}
      data-drop-denied={d?.visual.denied || undefined}
      className={cn(ROW_SHELL, active ? ROW_ON : ROW_OFF, d?.dragging && 'opacity-50', d?.visual.denied && 'cursor-not-allowed')}
      onContextMenu={(e) => { e.preventDefault(); setMenuOpen(true) }}
    >
      {d?.visual.line && <DropLine side={d.visual.line} />}
        {creating || renaming ? (
          <span className={ROW_BODY}>
            <Portrait agent={bot.agent} size={18} />
            {creating
              ? <InlineName name="" testid="bot-new-section" placeholder={i18n.t(msg`Nome della sezione`)} ariaLabel={i18n.t(msg`Nome della sezione`)} onCommit={(v) => { setCreating(false); if (v) void useStore.getState().createSectionAndMove(bot.agent.id, v); restoreRowFocus(true) }} onCancel={(restore) => { setCreating(false); restoreRowFocus(restore) }} />
              : <InlineName name={bot.agent.name} testid="bot-rename" onCommit={commitRename} onCancel={(restore) => { setRenaming(false); restoreRowFocus(restore) }} />}
          </span>
        ) : (
          <button
            ref={rowBtnRef}
            onClick={() => void select(bot.agent.id)}
            className={cn(ROW_BODY, menuOpen && ROW_BODY_OPEN)}
            title={i18n.t(rowStateTip(bot.agent.name, rs))}
          >
            <Portrait agent={bot.agent} size={18} />
            <RowName name={bot.agent.name} fresh={rs === 'finito' && !active} onRename={() => setRenaming(true)} />
            <RowSign state={rs} hidden={menuOpen} />
          </button>
        )}
        <RowMenu
          open={menuOpen}
          onOpenChange={setMenuOpen}
          agentId={bot.agent.id}
          onRename={() => setRenaming(true)}
          onArchive={() => void useStore.getState().archiveAgent(bot.agent.id)}
          onDelete={() => setDeleting(true)}
          pin={pin ?? NON_FISSATO}
          onTogglePin={() => { void useStore.getState().toggleSidebarPin(agentKey(bot.agent.id)) }}
          onMovePin={pin ? pinMover(agentKey(bot.agent.id), pin.total) : undefined}
          {...(pin === null ? { moveTo: rowMoveTo(bot.agent, sections, () => setCreating(true)) } : {})}
        />
      {deleting && <DeleteConfirmDialog target={{ kind: 'bot', id: bot.agent.id, name: bot.agent.name }} onClose={() => setDeleting(false)} />}
    </div>
  )
}

/** Oltre la quinta riga il resto sta dietro una sola voce, che dice quanti lì dentro ti aspettano. */
function MoreRow({ hidden, waiting, expanded, onToggle }: { hidden: number; waiting: number; expanded: boolean; onToggle(): void }) {
  const { i18n } = useLingui()
  const resto = { waiting: expanded ? 0 : waiting }
  return (
    <button className={cn(ROW, ROW_OFF, 'text-muted-foreground')} data-testid="sidebar-more" aria-expanded={expanded} onClick={onToggle}>
      <span className="min-w-0 flex-1 truncate">{expanded ? i18n.t(msg`Mostra meno`) : i18n.t(msg`Altri ${hidden}`)}</span>
      <Count n={resto.waiting} label={i18n.t(msg`${resto.waiting} ti aspettano`)} />
    </button>
  )
}

/**
 * K2 (fase team-bot): la sezione «Archiviati» in fondo alla barra — chiusa
 * di default, col conteggio; dentro, i bot e i team archiviati (col loro
 * «Ripristina») e la sottosezione «Eliminati» (recuperabili per 30 giorni).
 */
function ArchivedSection({ model }: { model: SidebarModel }) {
  const open = useStore((s) => s.sidebarArchivedOpen)
  const setOpen = useStore((s) => s.setSidebarArchivedOpen)
  const { t } = useLingui()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<{
    issue: 'restore' | 'refresh' | 'unknown'
    kind: 'agent' | 'group'
    id: string | number
    name: string
    deleted: boolean
  } | null>(null)
  async function restore(kind: 'agent' | 'group', id: string | number, name: string, deleted: boolean, readOnly = false) {
    if (busy) return
    setBusy(true)
    const s = useStore.getState()
    const issue = kind === 'group'
      ? await (deleted ? s.groupRestore(Number(id), readOnly) : s.groupUnarchive(Number(id), readOnly))
      : await (deleted ? s.restoreAgent(String(id), readOnly) : s.unarchiveAgent(String(id), readOnly))
    setProblem(issue ? { kind, id, name, deleted, issue: readOnly && issue === 'refresh' ? problem?.issue ?? 'unknown' : issue } : null)
    setBusy(false)
  }
  const r = model.removed
  const total = r.archivedTeams.length + r.archivedBots.length + r.deletedTeams.length + r.deletedBots.length
  if (total === 0 && !problem) return null
  const restoreRow = (kind: 'agent' | 'group', id: string | number, name: string, deleted: boolean, face: React.ReactNode): React.ReactNode => (
    <div key={`${kind}-${id}`} className="flex h-row-side shrink-0 items-center gap-nav-inset pl-nav-inset text-body text-muted-foreground">
      {face}
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <Button variant="ghost" size="sm" className="px-nav-inset text-muted-foreground hover:bg-sidebar-hover" data-testid={`archived-restore-${kind}-${id}`}
        disabled={busy || (problem?.id === id && problem.issue !== 'restore')}
        aria-label={t({ id: 'archive.restoreNamed', message: `Ripristina ${name}` })}
        onClick={() => void restore(kind, id, name, deleted)}
      >
        <Trans>Ripristina</Trans>
      </Button>
    </div>
  )
  const team = <Icon icon={Users} strokeWidth={1.7} className="shrink-0" />
  return (
    <div className={SECTION}>
      <Title open={open} onToggle={() => setOpen(!open)} testid="archived-section">
        <Trans>Archiviati</Trans>
      </Title>
      {open && (
        <>
          {problem && <div role="alert" data-testid="archive-error" className="mx-row-inset my-2 space-y-1">
            <Text size="small" tone="destructive" className="break-words">
              <bdi>{problem.name}</bdi> · {problem.issue === 'restore'
                ? <Trans id="archive.failed">Ripristino non riuscito. Riprova.</Trans>
                : problem.issue === 'refresh'
                  ? <Trans id="archive.refresh">Ripristino eseguito. Aggiorna l’elenco.</Trans>
                  : <Trans id="archive.unknown">Ripristino da verificare. Aggiorna l’elenco.</Trans>}
            </Text>
            {problem.issue !== 'restore' && <Button size="sm" variant="ghost" disabled={busy}
              onClick={() => void restore(problem.kind, problem.id, problem.name, problem.deleted, true)}>
              <Trans id="archive.reload">Aggiorna elenco</Trans>
            </Button>}
          </div>}
          {r.archivedTeams.map((g) => restoreRow('group', g.id, g.name, false, team))}
          {r.archivedBots.map((a) => restoreRow('agent', a.id, a.name, false, <Portrait agent={a} size={18} />))}
          {(r.deletedTeams.length + r.deletedBots.length) > 0 && (
            <div className={SECTION}>
              <Text size="small" tone="muted" className="flex h-row-side shrink-0 items-center px-nav-inset"><Trans>Eliminati, ancora 30 giorni</Trans></Text>
              {r.deletedTeams.map((g) => restoreRow('group', g.id, g.name, true, team))}
              {r.deletedBots.map((a) => restoreRow('agent', a.id, a.name, true, <Portrait agent={a} size={18} />))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

/**
 * K2 (fase team-bot): l'avviso dell'eliminazione — «Eliminato · <nome>» col
 * bottone «Annulla», per 10 secondi (lo spegne il timer dello store). Sta
 * in fondo alla barra, larga o stretta che sia.
 *
 * Fase design (DS4): una riga da 36 (h-control) col bottone da 32, text-body.
 * Sta sopra il blocco dell'account e non lo copre, in larga e in rotaia: 64
 * px dal fondo (bottom-16: la riga di 52 dell'account più il suo margine di
 * 12, in larga) e 16 ancora (mb-4) — 80 in tutto; in rotaia il blocco è alto
 * 68, e l'avviso gli resta 12 px sopra. Il bottone è INVERTITO
 * (chiaro su scuro): Button non ha questa variante, e qui si scrive a mano
 * con le sue stesse misure (32, pillola, text-body 500).
 *
 * In ROTAIa non può stare nella barra: 76 px meno i margini fanno 60, e il
 * solo bottone «Annulla» a 14 px ne misura circa 70 (prima, a 12 px, circa
 * 58: usciva già di qualche pixel). Largo quanto la ricerca sospesa (240),
 * sopra l'area accanto: si legge per intero e sparisce dopo 10 secondi.
 */
function RemovedUndoPill() {
  const undo = useStore((s) => s.removedUndo)
  if (!undo) return null
  return (
    <div
      data-testid="removed-undo"
      className="absolute bottom-16 left-2 right-2 z-40 mb-4 flex h-control items-center gap-2 rounded-surface bg-foreground pl-3 pr-1 text-background shadow-soft"
    >
      <Text as="span" truncate className="flex-1"><Trans>Eliminato</Trans> · {undo.name}</Text>
      <button
        className="h-control-sm shrink-0 rounded-full bg-background/15 px-3 text-body font-medium transition hover:bg-background/25"
        onClick={() => void useStore.getState().undoRemoved()}
      >
        <Trans>Annulla</Trans>
      </button>
    </div>
  )
}

/** PL1 (fase plugin): la voce «Plugin», la casa unica di connettori, server MCP e skill (tavola 8). */
function PluginRow() {
  const pluginOpen = useStore((s) => s.pluginOpen)
  const openPlugin = useStore((s) => s.openPlugin)
  return <NavRow icon={Plug} on={pluginOpen} data-testid="sidebar-plugin" onClick={() => openPlugin()}><Trans>Plugin</Trans></NavRow>
}

/**
 * CHI SEI (fase barra-ritocchi, BR4): il nome completo dell'account del Mac.
 * Lo legge il MAIN, una volta all'avvio (`id -F`, senza shell, col ripiego
 * nello username di sistema), e lo offre sulla via di oggi per i dati del
 * main — api.accountName, una voce in più. Qui lo si chiede UNA volta per
 * finestra e si tiene in memoria: niente di nuovo su disco.
 *
 * `readAccountName` è sincrona: al primo render, prima che il nome arrivi,
 * è vuota (in pratica non si vede — la barra compare dopo l'avvio).
 * `loadAccountName` è la lettura: chi la chiama mentre è in corso, o dopo,
 * riceve lo stesso risultato.
 */
let accountNameValue: string | null = null
let accountNameRequest: Promise<string> | null = null
export function readAccountName(): string {
  return accountNameValue ?? ''
}
export function loadAccountName(): Promise<string> {
  if (!accountNameRequest) {
    accountNameRequest = api
      .accountName()
      .then((r) => { accountNameValue = typeof r?.name === 'string' ? r.name : '' })
      .catch(() => { accountNameValue = '' })
      .then(() => accountNameValue ?? '')
  }
  return accountNameRequest
}
function useAccountName(): string {
  const [name, setName] = useState(readAccountName)
  useEffect(() => { void loadAccountName().then(setName) }, [])
  return name
}
/** In fondo: il tuo nome e le Impostazioni. */
function AccountRow() {
  const { t } = useLingui()
  const name = useAccountName()
  return (
    <div className="flex shrink-0 items-center border-t border-sidebar-border px-2 py-btn-gap">
      <Text as="span" truncate className="flex-1 pl-nav-inset" data-testid="account-name">{name}</Text>
      <Button icon size="sm" variant="ghost" className="hover:bg-sidebar-hover" aria-label={t`Impostazioni` + ' · Homun'} title={t`Impostazioni`} data-testid="sidebar-settings"
        onClick={() => useStore.getState().setSettingsOpen(true)}><Icon icon={Settings} /></Button>
    </div>
  )
}

function AttentionBotCircle({ agent, status }: { agent: Agent; status: AttentionState }) {
  return (
    <span className="relative grid shrink-0 place-items-center">
      <Portrait agent={agent} size={22} />
      <StateSign state={status} testid="attention-sign" className="attention-sign absolute -bottom-1 -right-1 rounded-full bg-card ring-2 ring-card" />
    </span>
  )
}

/** Formatta il contatore nella pillola di riepilogo (BC9): oltre 99 diventa «99+». */
export function formatAttentionCount(n: number): string {
  return n > 99 ? '99+' : String(n)
}

/**
 * BC9/BC10 (fase barra-ordine, tappa 6): una sola pillola di riepilogo nella
 * fascia dei semafori quando la barra è chiusa ('hidden' o 'drawer' chiuso),
 * con due contatori (arancio: aspetta te / richieste; blu: lavora) e un
 * riquadro DropdownMenu al clic. Se `waiting + working === 0` non disegna nulla.
 */
export function SidebarAttentionGroup({ layout }: { layout: LayoutResult }) {
  const { i18n } = useLingui()
  const [menuOpen, setMenuOpen] = useState(false)
  const agents = useStore((s) => s.agents)
  const groups = useStore((s) => s.groups)
  const mainAgentId = useStore((s) => s.mainAgentId)
  const activeId = useStore((s) => s.activeId)
  const openGroupId = useStore((s) => s.openGroupId)
  const subagents = useStore((s) => s.subagents)
  const turnEnds = useStore((s) => s.turnEnds)
  const lastDeltaAt = useStore((s) => s.lastDeltaAt)
  const typingAgentId = useStore((s) => s.typingAgentId)
  const nowTick = useStore((s) => s.nowTick)
  const lastSendAt = useStore((s) => s.lastSendAt)
  const sidebarPins = useStore((s) => s.sidebarPins)
  const approvals = useStore((s) => s.approvalsAll.length)
  const approvalsOpen = useStore((s) => s.approvalsOpen)
  const setApprovalsOpen = useStore((s) => s.setApprovalsOpen)
  const pluginOpen = useStore((s) => s.pluginOpen)
  const activityOpen = useStore((s) => s.activityOpen)
  const openLibraryId = useStore((s) => s.openLibraryId)
  const select = useStore((s) => s.select)
  const openGroup = useStore((s) => s.openGroup)

  const waitingOnChildren = new Set<string>(
    activeId && subagents.some((s) => (s.pendingApprovals?.length ?? 0) > 0) ? [activeId] : []
  )
  const now = nowTick || Date.now()
  const states: Record<string, BotState> = {}
  for (const a of agents) {
    states[a.id] = botStateFor({
      status: a.status,
      streaming: isStreaming(lastDeltaAt[a.id], now),
      userTyping: typingAgentId === a.id,
      turnEnd: turnEnds[a.id] ?? null,
      now
    })
  }
  const model = buildSidebarModel(agents, groups, mainAgentId, '', waitingOnChildren, { states, lastSendAt, pins: sidebarPins })
  const pageOpen = approvalsOpen || pluginOpen || activityOpen || openLibraryId !== null
  const openId = pageOpen ? null : openGroupId !== null ? groupKey(openGroupId) : activeId !== null ? agentKey(activeId) : null
  const summary = attentionSummary(model, openId, approvals)
  const hasAttention = summary.waiting + summary.working > 0

  useEffect(() => {
    if (!hasAttention && menuOpen) setMenuOpen(false)
  }, [hasAttention, menuOpen])

  if (!hasAttention) return null

  const waiting = summary.waiting
  const working = summary.working
  const waitingLabel = waiting > 0
    ? i18n.t(msg`${plural(waiting, { one: '# ti aspetta', other: '# ti aspettano' })}`)
    : ''
  const workingLabel = working > 0
    ? i18n.t(msg`${plural(working, { one: '# lavora', other: '# lavorano' })}`)
    : ''
  const pillLabel = waitingLabel && workingLabel ? `${waitingLabel}, ${workingLabel}` : waitingLabel || workingLabel
  const approvalsCount = summary.approvals
  const approvalsLabel = approvalsCount > 0
    ? i18n.t(msg`Da approvare · ${plural(approvalsCount, { one: '# richiesta', other: '# richieste' })}`)
    : ''

  return (
    <div data-testid="attention-group" className="flex items-center">
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="secondary"
            size="sm"
            data-testid="attention-pill"
            className="no-drag gap-2"
            aria-label={pillLabel}
            title={pillLabel}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
          >
            {waiting > 0 && (
              <span data-testid="attention-pill-waiting" className="inline-flex items-center gap-1 tabular-nums">
                <StateSign state="aspetta-te" testid="attention-sign" />
                <Text as="span" size="caption" tone="waiting" weight="semibold" shrink={false}>
                  {formatAttentionCount(waiting)}
                </Text>
              </span>
            )}
            {working > 0 && (
              <span data-testid="attention-pill-working" className="inline-flex items-center gap-1 tabular-nums">
                <StateSign state="lavora" testid="attention-sign" />
                <Text as="span" size="caption" tone="working" weight="semibold" shrink={false}>
                  {formatAttentionCount(working)}
                </Text>
              </span>
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          data-testid="attention-menu"
          align="start"
          side="bottom"
          className="w-72 scroll-thin"
          style={{ maxHeight: 'min(420px, var(--radix-dropdown-menu-content-available-height, 420px))' }}
        >
          {approvalsCount > 0 && (
            <DropdownMenuItem
              data-testid="attention-menu-approvals"
              onSelect={() => setApprovalsOpen(true)}
            >
              <ShieldCheck className="size-4" />
              <Text as="span" size="body" truncate className="flex-1">{approvalsLabel}</Text>
            </DropdownMenuItem>
          )}
          {summary.voices.map((v) => (
            <DropdownMenuItem
              key={v.key}
              data-testid="attention-menu-item"
              data-voice={v.key}
              data-state={v.status}
              onSelect={() => {
                if (v.team) openGroup(v.team.group.id)
                else if (v.agent) { openGroup(null); void select(v.agent.id) }
              }}
            >
              {v.team ? (
                <span className="relative grid shrink-0 place-items-center">
                  <TeamRobot team={v.team} size={16} />
                  <StateSign state={v.status} testid="attention-sign" className="attention-sign absolute -bottom-1 -right-1 rounded-full bg-card ring-2 ring-card" />
                </span>
              ) : (
                <AttentionBotCircle agent={v.agent!} status={v.status} />
              )}
              <Text as="span" size="body" truncate className="flex-1">{v.name}</Text>
              <Text as="span" size="caption" tone="muted" shrink={false}>{i18n.t(rowStateName(v.status))}</Text>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            data-testid="attention-menu-open-sidebar"
            className="justify-between"
            onSelect={() => openSidebarFor(layout, false)}
          >
            <Trans>Apri la barra</Trans>
            <Text as="span" size="caption" tone="muted" shrink={false}>⌘\</Text>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/**
 * BC4 (fase barra-ordine): il cassetto sovrapposto della barra sotto
 * AUTO_HIDE_BELOW (o in 'hidden' temporaneo), con lo stesso schema di
 * OverlaySheet del pannello destro: velo sulla chat, dialogo aria-modal,
 * focus intrappolato (Tab/Shift+Tab), Esc e clic sul velo chiudono e
 * riportano il fuoco al bottone della barra.
 */
function SidebarDrawerSheet({
  onClose,
  autoFocusSearch,
  children
}: {
  onClose(): void
  autoFocusSearch: boolean
  children: React.ReactNode
}) {
  const { t } = useLingui()
  const rootRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (autoFocusSearch) {
      const input = rootRef.current?.querySelector<HTMLElement>('input')
      if (input) { input.focus(); return }
    }
    const first = rootRef.current?.querySelector<HTMLElement>('button')
    first?.focus()
  }, [autoFocusSearch])
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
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
  // FC1 (fase fascia-clic): portale in document.body così il cassetto viene
  // DOPO le fasce drag-region della colonna centrale in ordine di documento
  // (Electron/Chromium calcolano -webkit-app-region per ordine di documento,
  // non per z-index). In SSR/test senza DOM rende inline.
  const sheet = (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={t`Barra laterale`}
      data-testid="sidebar-drawer"
      className="no-drag fixed inset-0 z-40"
      onKeyDown={onKeyDown}
    >
      <div
        data-testid="sidebar-drawer-backdrop"
        className="absolute inset-0 bg-foreground/25"
        style={{ backdropFilter: 'blur(2px)' }}
        aria-hidden="true"
        onClick={onClose}
      />
      {children}
    </div>
  )
  return typeof document !== 'undefined' && document.body ? createPortal(sheet, document.body) : sheet
}

export function Sidebar({ layout }: { layout: LayoutResult }) {
  const { t, i18n } = useLingui()
  const agents = useStore((s) => s.agents)
  const groups = useStore((s) => s.groups)
  const mainAgentId = useStore((s) => s.mainAgentId)
  // AH2 (fase aiutanti): il bot con un FIGLIO fermo su una card è «in attesa
  // di te» — i subagents si conoscono per il bot APERTO (chi lo guarda)
  const activeId = useStore((s) => s.activeId)
  const subagents = useStore((s) => s.subagents)
  const openLibraryId = useStore((s) => s.openLibraryId)
  const openLibrary = useStore((s) => s.openLibrary)
  const activityOpen = useStore((s) => s.activityOpen)
  const setActivityOpen = useStore((s) => s.setActivityOpen)
  const turnEnds = useStore((s) => s.turnEnds)
  const lastDeltaAt = useStore((s) => s.lastDeltaAt)
  const typingAgentId = useStore((s) => s.typingAgentId)
  const nowTick = useStore((s) => s.nowTick)
  const lastSendAt = useStore((s) => s.lastSendAt)
  // fase barra-ordine (BO0): le due impostazioni della barra — i Fissati e l'ordine delle sezioni
  const sidebarPins = useStore((s) => s.sidebarPins)
  const sidebarSectionOrder = useStore((s) => s.sidebarSectionOrder)
  const setSidebarCollapsed = useStore((s) => s.setSidebarCollapsed)
  const setSidebarWidth = useStore((s) => s.setSidebarWidth)
  const sidebarWidthPref = useStore((s) => s.sidebarWidth)
  const windowWidth = useStore((s) => s.windowWidth)
  const drawerOpen = useStore((s) => s.sidebarDrawerOpen)
  const setDrawerOpen = useStore((s) => s.setSidebarDrawerOpen)
  const requestSidebarFocusRestore = useStore((s) => s.requestSidebarFocusRestore)
  const searchOpen = useStore((s) => s.sidebarSearchOpen)
  const setSearchOpen = useStore((s) => s.setSidebarSearchOpen)
  const newBotOpen = useStore((s) => s.newBotDialogOpen)
  const setNewBotOpen = useStore((s) => s.setNewBotDialogOpen)
  const [query, setQuery] = useState('')
  const searchInputRef = useRef<HTMLInputElement>(null)
  const layoutRef = useRef(layout)
  layoutRef.current = layout
  const dragging = useRef(false)
  const isDrawer = layout.sidebar !== 'full' && drawerOpen
  const visible = layout.sidebar === 'full' || isDrawer
  const closeDrawer = (): void => {
    setDrawerOpen(false)
    requestSidebarFocusRestore()
  }

  useEffect(() => {
    if (searchOpen && visible) searchInputRef.current?.focus()
  }, [searchOpen, visible])
  // R1: le sezioni espanse («Mostra tutti») si ricordano come teamOpen
  const [sectionsOpen, setSectionsOpen] = useState<Record<string, boolean>>({})
  const sectionOpen = (key: string): boolean => sectionsOpen[key] ?? readLS(`${SECTION_OPEN_PREFIX}${key}`) === '1'
  const toggleSection = (key: string): void => {
    const next = !sectionOpen(key)
    setSectionsOpen((s) => ({ ...s, [key]: next }))
    writeLS(`${SECTION_OPEN_PREFIX}${key}`, next ? '1' : '0')
  }
  // fase barra-ritocchi (BR3): i GRUPPI («Team», «Bot», le sezioni dei bot)
  // si chiudono e si riaprono dal titolo; lo stato si ricorda come le
  // sezioni (GROUP_OPEN_PREFIX), e sono APERTI di base. Con una ricerca in
  // corso un gruppo chiuso si MOSTRA aperto: un risultato che non si vede
  // non è un risultato. Lo stato salvato non si tocca.
  const [groupsOpen, setGroupsOpen] = useState<Record<string, boolean>>({})
  const groupOpen = (key: string): boolean => groupsOpen[key] ?? readLS(`${GROUP_OPEN_PREFIX}${key}`) !== '0'
  const toggleGroup = (key: string): void => {
    const next = !groupOpen(key)
    setGroupsOpen((s) => ({ ...s, [key]: next }))
    writeLS(`${GROUP_OPEN_PREFIX}${key}`, next ? '1' : '0')
  }
  const groupShown = (key: string): boolean =>
    groupIsShown({ searching: query.trim() !== '', toggled: groupsOpen[key], saved: readLS(`${GROUP_OPEN_PREFIX}${key}`) })

  // fase barra-ordine (BO3): trascinamento HTML5 nativo su righe e intestazioni —
  // `draggedRef` resta sincrono anche per eventi sintetici nello stesso tick;
  // Esc annulla, la ricerca lo spegne (`draggable=false`).
  const searching = query.trim() !== ''
  const [dragged, setDragged] = useState<SidebarDropItem | null>(null)
  const [over, setOver] = useState<{ target: SidebarDropTarget; side: 'before' | 'after'; effect: SidebarDropEffect | null } | null>(null)
  const draggedRef = useRef<SidebarDropItem | null>(null)
  const overRef = useRef<{ target: SidebarDropTarget; side: 'before' | 'after'; effect: SidebarDropEffect | null } | null>(null)
  const clearDrag = (): void => {
    draggedRef.current = null
    overRef.current = null
    setDragged(null)
    setOver(null)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && draggedRef.current) {
        e.preventDefault()
        clearDrag()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (searching && draggedRef.current) clearDrag()
  }, [searching])

  // ⌘\ apre/chiude la barra (o il cassetto sotto AUTO_HIDE_BELOW)
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.metaKey && (e.key === '\\' || e.code === 'Backslash')) {
        e.preventDefault()
        toggleSidebarFor(layoutRef.current)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // trascinamento del bordo destro: sotto i 200 px la barra si chiude ('hidden');
  // il massimo è sidebarMaxFor (Q1 regola 3) — barra + pannello docked +
  // CHAT_MIN non superano mai la finestra
  const startDrag = (e: React.MouseEvent): void => {
    e.preventDefault()
    dragging.current = true
    const startX = e.clientX
    const startWidth = useStore.getState().sidebarWidth
    const onMove = (ev: MouseEvent): void => {
      if (!dragging.current) return
      const next = startWidth + (ev.clientX - startX)
      if (next < SIDEBAR_COLLAPSE_BELOW) {
        setSidebarCollapsed(true)
      } else {
        setSidebarCollapsed(false)
        const s = useStore.getState()
        const max = sidebarMaxFor(s.windowWidth, s.rightPanel, s.openGroupId !== null ? 'members' : s.panelTab)
        setSidebarWidth(Math.min(max, Math.max(SIDEBAR_MIN, next)))
      }
    }
    const onUp = (): void => {
      dragging.current = false
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  // AH2: l'insieme dei bot con un figlio che aspetta l'utente (pendingApprovals)
  const waitingOnChildren = new Set<string>(
    activeId && subagents.some((s) => (s.pendingApprovals?.length ?? 0) > 0) ? [activeId] : []
  )
  // R1 (fase barra-sobria): gli stati della mascotte risolti UNA volta per
  // tutte (la stessa funzione pura di useBotInfo) — il modello ordina per
  // «prima chi aspetta te» e le righe disegnano il segno giusto
  const now = nowTick || Date.now()
  const states: Record<string, BotState> = {}
  for (const a of agents) {
    states[a.id] = botStateFor({
      status: a.status,
      streaming: isStreaming(lastDeltaAt[a.id], now),
      userTyping: typingAgentId === a.id,
      turnEnd: turnEnds[a.id] ?? null,
      now
    })
  }
  const lastSendAtMap: Record<string, number> = lastSendAt
  const model = buildSidebarModel(agents, groups, mainAgentId, query, waitingOnChildren, { states, lastSendAt: lastSendAtMap, pins: sidebarPins })
  const searchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter' && !e.repeat) {
      const match = uniqueSidebarMatch(model, query)
      if (!match) return
      e.preventDefault()
      e.stopPropagation()
      const store = useStore.getState()
      if ('team' in match) store.openGroup(match.team)
      else {
        store.openGroup(null)
        void store.select(match.agent)
      }
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      setQuery('')
      setSearchOpen(false)
    }
  }
  const orderedBots = orderRows(model.bots)
  const looseBots = orderedBots.filter((b) => !b.section)
  const noSection = cutRows(looseBots, searching || sectionOpen('bots'))
  // fase barra-ordine (BO2): le sezioni nell'ordine STABILE — mai più per attività o per arrivo
  const sectionsOrder = visibleSectionOrder(model, sidebarSectionOrder)
  const namedSections = sectionsOrder.map(sectionOfKey).filter((s): s is string => !!s)
  const teamsCut = cutRows(model.teams, searching || sectionOpen('teams'))
  // BR3: chi aspetta te DENTRO un gruppo — lo dice il titolo quando il gruppo è chiuso
  const teamsWaiting = model.teams.filter((team) => team.state === 'aspetta-te').length
  const botsWaiting = looseBots.filter((b) => b.waiting).length
  // fase barra-ordine (BO1): il posto di ogni fissato — l'ordine è quello di sidebar.pins
  const pinOf = (key: string): Pin | null => {
    const i = model.pins.findIndex((p) => p.key === key)
    return i < 0 ? null : { pinned: true, canUp: i > 0, canDown: i < model.pins.length - 1, total: model.pins.length }
  }
  // l'intestazione «Fissati» si vede solo se serve: c'è più d'uno, oppure l'unico non è il principale
  const firstPin = model.pins[0]
  const pinsHead = model.pins.length > 1 || (firstPin !== undefined && !(firstPin.kind === 'agent' && firstPin.bot.agent.id === model.main?.id))
  // fase barra-ordine (BO3): il controllore del trascinamento HTML5 — usa resolveSidebarDrop sullo stato risolto di adesso
  const currentPins = model.pins.map((p) => p.key)
  const dragEnabled = !searching
  const activeDrag = dragged && over ? { dragged, target: over.target, side: over.side, effect: over.effect } : null
  const sideOf = (e: React.DragEvent, target: SidebarDropTarget): 'before' | 'after' => {
    if (e.type === 'drop' && e.clientY === 0 && overRef.current && dropTargetId(overRef.current.target) === dropTargetId(target)) {
      return overRef.current.side
    }
    const rect = e.currentTarget.getBoundingClientRect()
    return e.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
  }
  const onTargetOver = (target: SidebarDropTarget) => (e: React.DragEvent): void => {
    const d = draggedRef.current
    if (!d) return
    e.stopPropagation()
    const side = sideOf(e, target)
    const effect = resolveSidebarDrop({ dragged: d, target, side }, { pins: currentPins, sectionOrder: sectionsOrder })
    if (effect !== null) {
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
    } else if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'none'
    }
    const prev = overRef.current
    const same = prev !== null
      && dropTargetId(prev.target) === dropTargetId(target)
      && prev.side === side
      && (prev.effect !== null) === (effect !== null)
    if (!same) {
      const next = { target, side, effect }
      overRef.current = next
      setOver(next)
    }
  }
  const onTargetDrop = (target: SidebarDropTarget) => (e: React.DragEvent): void => {
    const d = draggedRef.current
    if (!d) return
    e.stopPropagation()
    const side = sideOf(e, target)
    const effect = resolveSidebarDrop({ dragged: d, target, side }, { pins: currentPins, sectionOrder: sectionsOrder })
    clearDrag()
    if (effect === null) return
    e.preventDefault()
    void useStore.getState().applySidebarDrop(effect)
  }
  const drag: SidebarDrag = {
    item: (item, editing = false) => ({
      draggable: dragEnabled && !editing,
      dragging: dragged !== null && dropTargetId(dragged) === dropTargetId(item),
      visual: sidebarDropVisual(item, activeDrag),
      onDragStart: (e) => {
        if (!dragEnabled || editing) { e.preventDefault(); return }
        e.stopPropagation()
        draggedRef.current = item
        overRef.current = null
        setDragged(item)
        setOver(null)
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move'
          try {
            e.dataTransfer.setData('application/x-homun-sidebar', JSON.stringify(item))
            e.dataTransfer.setData('text/plain', dropTargetId(item))
          } catch { /* DataTransfer in ambienti di test */ }
        }
      },
      onDragOver: onTargetOver(item),
      onDrop: onTargetDrop(item),
      onDragEnd: clearDrag
    }),
    target: (target) => ({
      visual: sidebarDropVisual(target, activeDrag),
      onDragOver: onTargetOver(target),
      onDrop: onTargetDrop(target)
    })
  }
  const pinsDrop = drag.target({ kind: 'pins' })
  /** La riga di un bot: del principale (mascotte e «la tua chat») o di un bot. */
  const botRow = (b: SidebarBot): React.ReactNode =>
    b.agent.id === model.main?.id
      ? <MainRow key={b.agent.id} bot={b} pin={pinOf(agentKey(b.agent.id))} sections={namedSections} drag={drag} />
      : <BotRow key={b.agent.id} bot={b} pin={pinOf(agentKey(b.agent.id))} sections={namedSections} drag={drag} />

  const asideWidth = isDrawer ? Math.max(0, Math.min(sidebarWidthPref, windowWidth - 48)) : layout.sidebarWidth
  const aside = (
    <aside
      className={
        isDrawer
          ? 'absolute inset-y-0 left-0 z-10 flex select-none flex-col border-r border-sidebar-border bg-sidebar shadow-soft'
          : 'relative flex shrink-0 select-none flex-col border-r border-sidebar-border bg-sidebar'
      }
      style={{ width: asideWidth }}
    >
      {!isDrawer && <div className="absolute right-0 top-0 z-10 h-full w-1.5 cursor-col-resize" onMouseDown={startDrag} aria-hidden="true" />}

      {/* la testata: la fascia di trascinamento, coi semafori a sinistra e il bottone che chiude la barra a destra */}
      <div data-col-head="barra" className="drag-region flex h-col-head shrink-0 items-center justify-end pr-2" style={{ paddingLeft: SIDEBAR_HEAD_PAD }}>
        <SidebarToggleButton layout={layout} />
      </div>
      <nav className="flex min-h-0 flex-1 flex-col">
        {/* le voci fisse non scorrono con le chat */}
        <div data-testid="sidebar-nav-fixed" className="flex shrink-0 flex-col gap-1 px-2 pb-1">
          <NavRow icon={Plus} onClick={() => setNewBotOpen(true)}><Trans>Nuovo</Trans></NavRow>
          <NavRow icon={Search} on={searchOpen} aria-expanded={searchOpen} onClick={() => {
            const next = !searchOpen
            setSearchOpen(next)
            if (!next) setQuery('')
          }}><Trans>Cerca</Trans></NavRow>
          <ApprovalsRow />
          <NavRow icon={LibraryIcon} on={openLibraryId !== null} onClick={() => { openLibraryId === null ? openLibrary('') : openLibrary(null); if (openLibraryId === null) setActivityOpen(false) }}><Trans>Libreria</Trans></NavRow>
          <PluginRow />
          <NavRow icon={ActivityIcon} on={activityOpen} onClick={() => { setActivityOpen(!activityOpen); if (!activityOpen) openLibrary(null) }}><Trans>Attività</Trans></NavRow>
        </div>
      {searchOpen && (
        <div className="shrink-0 px-2 pt-2">
          <Input
            ref={searchInputRef}
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={searchKey}
            placeholder={t`Cerca bot e squadre`}
            aria-label={t`Cerca bot e squadre`}
            className="no-drag"
          />
          {visible && searching && <MessageSearch
            key={JSON.stringify([query, sources(agents, groups).map(s => s.id).sort()])}
            query={query.trim()} back={() => searchInputRef.current?.focus()}
            close={() => { setQuery(''); setSearchOpen(false) }} />}
        </div>
      )}

        <div data-side-sections className="side-scroll scroll-thin flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pb-3 pl-2 pt-4" onDragLeave={(e) => {
          if (overRef.current && !e.currentTarget.contains(e.relatedTarget as Node | null)) {
            overRef.current = null
            setOver(null)
          }
        }}>
            {/* fase barra-ordine (BO1): i FISSATI — il principale e gli altri,
                nell'ordine di sidebar.pins. Senza sidebar.pins c'è il solo
                principale e la barra è quella di sempre (né gruppo né etichetta
                visibile: il gruppo porta solo role="group" e aria-label) */}
            {model.pins.length > 0 && (
              pinsHead ? (
                <div
                  role="group"
                  aria-label={t`Fissati`}
                  data-testid="sidebar-section-pins"
                  data-drop-head={pinsDrop.visual.head || undefined}
                  data-drop-denied={pinsDrop.visual.denied || undefined}
                  onDragOver={pinsDrop.onDragOver}
                  onDrop={pinsDrop.onDrop}
                  className={cn(PINS, pinsDrop.visual.head && DROP_HEAD, pinsDrop.visual.denied && 'cursor-not-allowed')}
                >
                  {model.pins.map((pin) => {
                    const key = pin.key
                    if (pin.kind === 'group') return <TeamRows query={query} key={key} team={pin.team} states={states} lastSendAt={lastSendAtMap} pin={pinOf(key)} drag={drag} />
                    return pin.bot.agent.id === model.main?.id
                      ? <MainRow key={key} bot={pin.bot} pin={pinOf(key)} sections={namedSections} drag={drag} />
                      : <BotRow key={key} bot={pin.bot} pin={pinOf(key)} sections={namedSections} drag={drag} />
                  })}
                </div>
              ) : (
                <div className={PINS}>
                  {model.pins.map((pin) => {
                    const key = pin.key
                    if (pin.kind === 'group') return <TeamRows query={query} key={key} team={pin.team} states={states} lastSendAt={lastSendAtMap} pin={pinOf(key)} drag={drag} />
                    return pin.bot.agent.id === model.main?.id
                      ? <MainRow key={key} bot={pin.bot} pin={pinOf(key)} sections={namedSections} drag={drag} />
                      : <BotRow key={key} bot={pin.bot} pin={pinOf(key)} sections={namedSections} drag={drag} />
                  })}
                </div>
              )
            )}
            {sectionsOrder.map((key) => {
              // fase barra-ordine (BO2): le sezioni dove le ha messe
              // sidebar.sectionOrder — l'intestazione ha il suo menu
              // («Sposta su» / «Sposta giù», e per le sezioni con nome
              // «Rinomina» e «Elimina sezione»)
              if (key === 'teams') {
                return (
                  <div key="teams" data-section="teams" className={SECTION}>
                    {/* BR2 (fase barra-ritocchi): niente «+» accanto a «Team» — si
                        leggeva come «nuovo team», e ripeteva «Nuovo» in cima; la
                        squadra NASCE IN CHAT, da «Nuovo» (B2, fase beta.4) */}
                    <SectionHead
                      section="teams"
                      order={sectionsOrder}
                      sections={namedSections}
                      open={groupShown('teams')}
                      onToggle={() => toggleGroup('teams')}
                      waiting={teamsWaiting}
                      label={t(msg`Squadre`)}
                      testid="sidebar-section-teams"
                      drag={drag}
                    ><Trans>Squadre</Trans></SectionHead>
                    {groupShown('teams') && (
                      <>
                        {teamsCut.visible.map((team) => (
                          <TeamRows query={query} key={team.group.id} team={team} states={states} lastSendAt={lastSendAtMap} pin={pinOf(groupKey(team.group.id))} drag={drag} />
                        ))}
                        {!searching && model.teams.length > SIDEBAR_ROW_LIMIT && (
                          <MoreRow hidden={model.teams.length - SIDEBAR_ROW_LIMIT} waiting={model.teams.slice(SIDEBAR_ROW_LIMIT).filter((team) => team.state === 'aspetta-te').length} expanded={sectionOpen('teams')} onToggle={() => toggleSection('teams')} />
                        )}
                      </>
                    )}
                  </div>
                )
              }
              if (key === 'bots') {
                return (
                  <div key="bots" data-section="bots" className={SECTION}>
                    <SectionHead
                      section="bots"
                      order={sectionsOrder}
                      sections={namedSections}
                      open={groupShown('bots')}
                      onToggle={() => toggleGroup('bots')}
                      waiting={botsWaiting}
                      label={t(msg`Bot`)}
                      testid="sidebar-section-bots"
                      drag={drag}
                    ><Trans>Bot</Trans></SectionHead>
                    {groupShown('bots') && (
                      <>
                        {noSection.visible.map((b) => botRow(b))}
                        {!searching && looseBots.length > SIDEBAR_ROW_LIMIT && (
                          <MoreRow hidden={looseBots.length - SIDEBAR_ROW_LIMIT} waiting={looseBots.slice(SIDEBAR_ROW_LIMIT).filter((b) => b.waiting).length} expanded={sectionOpen('bots')} onToggle={() => toggleSection('bots')} />
                        )}
                      </>
                    )}
                  </div>
                )
              }
              const sec = sectionOfKey(key)
              if (sec === null) return null
              const skey = `section.${sec}`
              const rows = orderRows(model.bots.filter((b) => b.section === sec))
              const cut = cutRows(rows, searching || sectionOpen(skey))
              return (
                <div key={key} data-section={key} className={SECTION}>
                  <SectionHead
                    section={key}
                    order={sectionsOrder}
                    sections={namedSections}
                    open={groupShown(skey)}
                    onToggle={() => toggleGroup(skey)}
                    waiting={rows.filter((b) => b.waiting).length}
                    label={sec}
                    testid="sidebar-section"
                    drag={drag}
                  >{sec}</SectionHead>
                  {groupShown(skey) && (
                    <>
                      {cut.visible.map((b) => botRow(b))}
                      {!searching && rows.length > SIDEBAR_ROW_LIMIT && (
                        <MoreRow hidden={rows.length - SIDEBAR_ROW_LIMIT} waiting={rows.slice(SIDEBAR_ROW_LIMIT).filter((b) => b.waiting).length} expanded={sectionOpen(skey)} onToggle={() => toggleSection(skey)} />
                      )}
                    </>
                  )}
                </div>
              )
            })}

            {/* K2 (fase team-bot): «Archiviati» in fondo — chiusa di default */}
            <ArchivedSection model={model} />
        </div>
      </nav>
      <AccountRow />

      {/* K2 (fase team-bot): l'avviso «Eliminato · Annulla» (10 secondi) */}
      <RemovedUndoPill />
    </aside>
  )

  // The dialog keeps the same React position across sidebar breakpoints.
  return (
    <>
      {!visible ? null : isDrawer ? (
        <SidebarDrawerSheet onClose={closeDrawer} autoFocusSearch={searchOpen}>
          {aside}
        </SidebarDrawerSheet>
      ) : aside}
      {newBotOpen && <NewBotDialog onClose={() => setNewBotOpen(false)} />}
    </>
  )
}
