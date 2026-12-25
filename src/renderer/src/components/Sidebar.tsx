// Sidebar — la barra laterale (fase aspetto, A2): SPAZIO come divisore.
// In alto la navigazione FISSA (Nuovo, Da approvare, Plugin, Attività,
// Libreria, con le loro icone), poi 24 px, poi le CHAT — il principale e i
// fissati, poi le sezioni (Team, Bot, le sezioni con nome) nell'ordine scelto
// — e in fondo chi sei (AccountMenu). Le righe delle chat sono SOLO testo:
// niente pallini colorati né mascotte. Lo STATO sta nella casella di sinistra
// (16 px: cerchio che gira se lavora, punto primary se aspetta te, punto grigio
// se c'è una risposta da leggere, vuoto se fermo: StateSign variant="slot"), il
// TEMPO sta sempre a destra nello stesso punto e al passaggio cede il posto
// al «⋯». I titoli di sezione sono `label` (mono, maiuscolo) con la freccetta
// DOPO il nome; nessuna linea separa i blocchi: li separa lo spazio (regola
// data-side-block in styles.css). Ogni sezione mostra le prime 4, poi «Mostra
// tutti (N)»; dentro le squadre al massimo 2 membri più «Altri N». Il
// trascinamento, i menu, la rinomina in linea e le sezioni archiviate sono
// quelli di fase barra-ordine (BO1–BO3). Ridimensionare, rotaia e bottone
// accanto ai semafori restano quelli di oggi (layoutFor/⌘\).
//
// Fase design (DS4): la barra ai token di DS1. Le MISURE non sono scritte
// qui: sono i nomi dei token di styles.css (h-row-side, px-row-inset,
// px-side-pad…), e la guardia di DS6 non lascia riscriverle. Quel che STA QUI
// è l'ANATOMIA della riga (vedi ROW e SLOT, più sotto): la struttura è ciò che
// tiene la barra ordinata, i token ciò che la tengono uguale al resto
// dell'app. Quel che non cambia: la logica, gli handler, i testid, i testi, la
// testata di DS3 (la riga dei 52 con i semafori).
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLingui, Trans } from '@lingui/react/macro'
import { msg, plural } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import { Settings, Plus, Search, Library as LibraryIcon, LayoutGrid, ChevronRight, Activity as ActivityIcon, PanelLeftClose, PanelLeftOpen, ShieldCheck, MoreHorizontal, Puzzle } from 'lucide-react'
import { sources } from '../lib/message-search'
import { MessageSearch } from './MessageSearch'
import { useStore, api } from '../store'
import { Input } from './ui/input'
import {
  buildSidebarModel, matchingMembers, uniqueSidebarMatch, attentionSummary, teamOpenState, teamAutoOpens, orderRows, cutRows, memberCut,
  timeAgoShort, rowStateOf, SIDEBAR_ROW_LIMIT, TEAM_MEMBER_LIMIT,
  agentKey, groupKey, sectionOfKey, visibleSectionOrder, resolveSidebarDrop, dropTargetId, sidebarDropVisual,
  type SidebarModel, type SidebarTeam, type SidebarBot, type AttentionState,
  type SidebarDropItem, type SidebarDropTarget, type SidebarDropEffect, type SidebarDropVisual
} from '../sidebar-utils'
// P6 (fase uso-permessi): il segno di stato condiviso con le card della chat
import { StateSign, rowStateName } from './StateSign'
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
 * abilitato: PanelLeftClose da aperta/cassetto aperto, PanelLeftOpen da
 * chiusa/cassetto chiuso, ⌘\ fa lo stesso.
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
  const Icon = open ? PanelLeftClose : PanelLeftOpen
  const label = open ? t`Chiudi la barra (⌘\\)` : t`Apri la barra (⌘\\)`
  return (
    <button
      ref={btnRef}
      data-testid="sidebar-toggle"
      className="no-drag grid size-control-sm place-items-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
      aria-label={label}
      aria-expanded={open}
      title={label}
      onClick={() => toggleSidebarFor(layout)}
    >
      <Icon className="size-4" />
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
const TEAM_OPEN_PREFIX = 'sandbot:sidebar.teamOpen.'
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

/**
 * Fase design (DS4), R3 (b20-ritocchi) · A2.6 (fase aspetto): LE RIGHE della
 * barra. Le misure sono i token di DS1 (styles.css); qui si decide
 * l'ANATOMIA, che è sempre la stessa:
 *
 *   [rientro 8] [casella 16: lo STATO] [8] [nome …] [tempo | ⋯]
 *
 * LA CASELLA DI 16 è la regola che tiene i NOMI sulla stessa ascissa (A1: la
 * casella è 16, poi 8, poi il testo; i nomi cominciano a 44 dal bordo della
 * barra — 12 + 8 + 16 + 8). Davanti a un nome c'è il segno di stato (è un
 * segnale: c'è solo quando succede qualcosa), l'icona da 16 di una voce fissa
 * o la freccetta di una squadra; a riposo la casella resta vuota.
 *
 * L'ALTEZZA la decide la FAMIGLIA, non il contenuto: la riga laterale è
 * alta 32 (h-row-side), fissa, senza respiro verticale — il contenuto sta
 * centrato. È il ritmo di tutta la barra: voci fisse, chat, membri, «Mostra
 * tutti» e i titoli di sezione.
 *
 * Il NOME VINCE SUL TEMPO: il tempo non si tronca mai — o c'è intero o
 * sparisce — e il nome tronca solo quando resta solo (NameLine, più sotto).
 * Il testo delle righe è text-body; i metadati — il tempo, «la tua chat», i
 * conteggi — text-caption: si leggono come informazioni accanto al nome, non
 * come nomi.
 */
const ROW = 'flex h-row-side w-full items-center gap-2 rounded-control px-row-inset text-left text-body transition'
/** La riga di SOLO testo («Mostra tutti (N)», «Altri N»): 32 come le altre, grigia, e lo stesso andamento della riga con la casella. */
const ROW_TEXT = 'flex h-row-side w-full items-center gap-2 rounded-control px-row-inset text-left text-body text-muted-foreground transition hover:bg-muted/60'
/**
 * La CASELLA dello stato davanti al nome: 16 per 16, col segno centrato
 * dentro. Le icone sono UNA misura sola, 16 (size-4), per tutte le voci
 * della barra; lo stato è StateSign variant="slot" (A2.3). `place-content-center`
 * centra anche figli più grandi di 16 px (il bottone 24 px della freccia di
 * squadra e il cerchio 24 px dell'account) sullo stesso asse delle icone (L1/L4).
 */
const SLOT = 'grid size-4 shrink-0 place-content-center place-items-center'
/**
 * Le righe che hanno ANCHE bottoni a destra (i bot e i membri col «⋯») sono
 * in TRE parti:
 *  - l'involucro (ROW_SHELL): l'altezza, il fondo, il raggio, il menu col
 *    tasto destro;
 *  - il corpo (ROW_BODY), cioè il bottone del nome: alto quanto la riga —
 *    il clic prende tutta la riga, non solo la striscia del testo;
 *  - la coda (ROW_TAIL): il tempo e il «⋯», nello stesso posto (fase
 *    barra-ritocchi, BR6).
 * Corpo e coda sono le voci della RIGA CHE VA A CAPO (ROW_WRAP), più sotto:
 * l'involucro la contiene e basta. La squadra porta la freccetta dei membri
 * nella casella di sinistra, FRATTA dal corpo (un bottone non sta dentro un
 * bottone: A2.8).
 */
const ROW_SHELL = 'group relative flex h-row-side items-center rounded-control pl-row-inset pr-1 transition'
const ROW_BODY = 'pointer-events-auto flex h-row-side min-w-0 flex-auto items-center gap-2 text-left text-body group-hover:basis-0 group-focus-within:basis-0'
/** Fase barra-ordine (BO3): la linea di inserimento (2 px, bg-primary) e lo sfondo attenuato sull'intestazione bersaglio. */
const DROP_LINE = 'pointer-events-none absolute inset-x-2 z-10 h-0.5 rounded-full bg-primary'
const DROP_HEAD = 'rounded-control bg-muted/60'
/**
 * LA RIGA CHE VA A CAPO — fase design (DS4): nelle righe il NOME VINCE SUL
 * TEMPO. Visto dal vivo (barra da 264): «Weekend Torino» usciva «Weeken…»
 * col tempo intero accanto. È la gerarchia al contrario: il nome è la cosa
 * principale, il tempo è secondario. Il corpo (il bottone del nome) è
 * flex-auto, non flex-1: la sua BASE è la larghezza PIENA del nome (con
 * flex-1 la base sarebbe zero, la riga crederebbe di avere tutto lo spazio
 * e a cedere sarebbe sempre il nome). La coda non si restringe. Se i due
 * non ci stanno insieme, la coda passa alla riga sotto — e non si vede.
 * Così non esiste «ad…»: il tempo non si tronca mai, sparisce. Il nome
 * tronca, ma SOLO quando la coda se n'è già andata.
 *
 * Fase barra-ritocchi (BR6): la riga che va a capo è il contenitore delle
 * voci della riga — prima era la riga del nome, DENTRO il bottone, perché il
 * tempo vi stava dentro; oggi nella coda c'è anche il «⋯», un bottone, e un
 * bottone non sta dentro un bottone.
 *
 * LE MISURE (A2.6: la riga è 32). La casella è alta 40 (h-10) e sporge di 4
 * per lato dall'involucro: la riga da 32 più 4 sopra (pt-1) e 4 sotto. Due
 * ragioni, e tutte e due sono l'anello del fuoco (B5: quello NATIVO, che
 * Chromium disegna FUORI dall'elemento):
 *  - la casella TAGLIA (overflow-clip, non hidden: non è un contenitore che
 *    scorre — come la radice dell'app), e ciò che sporge non si vede: la
 *    prima riga sta da 4 a 36, la riga sotto comincia a 40 (36 + gap-y-1),
 *    già fuori — e in entrambi gli stati la riga del nome resta al suo
 *    posto (4 + 32): non si sposta quando la coda passa sotto. Le righe
 *    stanno DALL'INIZIO della casella (content-start): di serie una riga
 *    sola si STIRA sull'altezza interna (36) e il suo contenuto scendeva
 *    di 2 — misurato dal vivo: il nome saltava di 2 px tra riposo e coda
 *    sotto;
 *  - l'anello del corpo (32) sta in 40; quello del «⋯» (24) pure. A destra
 *    la casella ha 4 px di respiro in più (pr-1, tolti dall'involucro): il
 *    tempo e il «⋯» finiscono sempre a 8 dal bordo della riga, e l'anello
 *    del «⋯» — che compare anche dalla tastiera — non si taglia.
 * Chi passa sotto non si può nemmeno cliccare: fuori dal taglio non c'è
 * bersaglio. La casella non prende il clic (pointer-events-none): dove
 * sporge sull'altra riga il clic è di quell'altra; lo riprendono le voci.
 * Sotto il puntatore o col fuoco dentro la riga il corpo torna a base zero
 * (basis-0): la coda torna in riga e il nome tronca — il «⋯» dev'essere
 * raggiungibile su OGNI riga.
 */
const ROW_WRAP = 'pointer-events-none flex h-10 min-w-0 flex-1 flex-wrap content-start items-center gap-x-1 gap-y-1 overflow-clip pr-1 pt-1'
/**
 * LA CODA della riga — fase barra-ritocchi (BR6) · A2.4 (fase aspetto): il
 * tempo e il «⋯» nello STESSO POSTO. Oggi niente margini negativi: il tempo
 * e il bottone sono due figli della STESSA CELLA di una griglia, e la cella
 * è larga quanto il più largo dei due — il bottone (24) o il tempo intero
 * («adesso» è più largo di 24). Sono allineati al BORDO DESTRO della cella:
 * il tempo finisce sempre nello stesso punto, in ogni riga e in ogni stato
 * (A2.4), qualunque sia la sua larghezza. Al passaggio del mouse, col fuoco
 * sulla coda e a menu aperto il tempo si NASCONDE (invisible: la cella non
 * cambia, il nome non si sposta) e al suo posto compare il «⋯». Il nome non
 * tronca mai per colpa del passaggio del mouse.
 */
const ROW_TAIL = 'flex shrink-0 items-center gap-1'
/** La cella: una griglia i cui due figli (il «⋯» e il tempo) stanno nella stessa casella, sul bordo destro. */
const ROW_CELL = 'group/tail grid items-center justify-items-end'
/** La casella della cella: qui sopra stanno sia il «⋯» sia il tempo. */
const ROW_CELL_ITEM = 'col-start-1 row-start-1'
/** I metadati a destra del nome: il tempo nella coda delle righe col menu, «la tua chat» del principale. Non si restringono mai: o ci stanno o non ci sono. */
const META = 'shrink-0 text-caption text-muted-foreground'
/**
 * Un CONTEGGIO che avvisa («3 ti aspettano»): ambra come il pallino
 * dell'icona. È un segnale, non un metadato: grigio non direbbe più niente
 * (per le squadre è l'unico segno che qualcuno aspetta te).
 */
const COUNT = 'shrink-0 text-caption font-medium tabular-nums text-waiting'
/**
 * Un bottone di SOLO icona dentro le righe (il «⋯», la «›» dei membri di una
 * squadra): tondo, da 24 (A2.4: icona 16, area 24), colore secondario. Fase
 * barra-ritocchi (BR6): niente margini negativi. Nella coda copre la cella
 * del tempo.
 */
const ROW_BUTTON = 'pointer-events-auto grid size-6 shrink-0 place-items-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground'
/**
 * BC9/BC10 (tappa 6): lo scudo «Da approvare» nella fascia alta si è fuso
 * nella pillola unica di riepilogo (`SidebarAttentionGroup`), quindi qui
 * non serve più il badge circolare separato.
 */

/**
 * Fase design (DS4) · A2.5 (fase aspetto): IL TITOLO DI SEZIONE («Team»,
 * «Bot», le sezioni dei bot, «Archiviati») è un `label` (A1: 11 px, mono,
 * maiuscolo, grigio, peso 500): si legge come un'intestazione, non come un
 * titolo (i titoli sono più grandi e stanno altrove).
 *
 * Fase barra-ritocchi (BR3): il titolo è un BOTTONE che chiude e riapre la
 * sezione. La freccetta (12 px) sta DOPO il nome — «RICERCHE ⌄», «TEAM ›» —
 * e ruota di 90 quando è aperta. È il bottone del catalogo (ghost, sm):
 * l'anello del fuoco è il suo. Invio e Spazio li porta il bottone vero; lo
 * stato è aria-expanded. A destra può starci CHI ASPETTA TE dentro la
 * sezione (`waiting`), in primary: si mostra solo a sezione chiusa, quando
 * le righe che lo direbbero non si vedono — così una richiesta non si perde.
 *
 * Fase barra-ritocchi (BR2): il «+» accanto a «Team» non c'è più — si
 * leggeva come «nuovo team», e il team nasce in chat, da «Nuovo» in cima
 * (B2, fase beta.4). `action` resta: un titolo può ancora avere un'azione.
 *
 * La riga è alta 32 (h-row-side) FISSA, anche quando non ha l'azione: se
 * crescesse solo quando c'è lei, «Team» starebbe ad altre distanze dalle
 * righe rispetto a «Bot». Lo spazio SOPRA il titolo non sta qui: lo decide
 * una regola sola di styles.css (data-side-block), dal fratello precedente.
 *
 * In orizzontale il TESTO comincia sul bordo dei 20 (il rientro della riga:
 * 12 della barra + 8), lo stesso delle icone e dei segni di stato: è il filo
 * che si vede. Il maiuscoletto è il solo dell'interfaccia, ed è del livello
 * `label` (A1).
 *
 * Tappa 3 (R2 della fase linguaggio-ritocchi): con `label` il NOME ACCESSIBILE
 * del bottone è «Sezione Bot», non «Bot» — così per uno screen reader (e per
 * il controllo dei duplicati della galleria) il titolo non è omonimo della riga
 * del bot principale. Il testo visibile resta il nome, ed è contenuto nel nome
 * accessibile (WCAG 2.5.3). A sezione chiusa con chi aspetta te, il conteggio
 * resta nel nome accessibile: l'etichetta sostituisce il contenuto.
 */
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

function Title(props: {
  children: React.ReactNode
  /** il NOME della sezione, già tradotto: dà il nome accessibile «Sezione …». Senza, il nome è il contenuto. */
  label?: string
  /** la sezione è aperta? Lo dice aria-expanded, e la freccia sta ruotata. */
  open: boolean
  onToggle(): void
  /** chi aspetta te DENTRO la sezione: sul titolo quando la sezione è chiusa. */
  waiting?: number
  /** un'azione accanto al titolo. */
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
  const gruppo = { waiting: props.waiting ?? 0 }
  const sezione = props.label ? i18n.t(msg`Sezione ${props.label}`) : undefined
  const attesa = sezione && !open && gruppo.waiting > 0 ? i18n.t(msg`${gruppo.waiting} ti aspettano`) : ''
  return (
    // `group`: l'azione (il «…» del menu, fase barra-ordine) compare al passaggio del mouse sull'intestazione
    <div
      data-section-head={props.section}
      draggable={d ? d.draggable : undefined}
      onDragStart={d?.onDragStart}
      onDragOver={d?.onDragOver}
      onDrop={d?.onDrop}
      onDragEnd={d?.onDragEnd}
      data-drop-head={d?.visual.head || undefined}
      data-drop-denied={d?.visual.denied || undefined}
      className={cn('group relative flex h-row-side items-center', d?.dragging && 'opacity-50', d?.visual.head && DROP_HEAD, d?.visual.denied && 'cursor-not-allowed')}
      onContextMenu={props.onContextMenu}
    >
      {d?.visual.line && <DropLine side={d.visual.line} />}
      <Button
        variant="ghost"
        size="sm"
        aria-expanded={open}
        aria-label={sezione ? (attesa ? `${sezione}, ${attesa}` : sezione) : undefined}
        data-testid={testid}
        onClick={onToggle}
        className="h-row-side min-w-0 flex-1 justify-start gap-1 px-row-inset"
      >
        {/* A2.5: il nome è un `label` (mono, maiuscolo, grigio), sul bordo dei 20 */}
        <Text as="span" size="label" tone="muted" truncate data-testid="section-title-text">{children}</Text>
        {/* la freccetta (12 px: .side-chevron in styles.css) sta DOPO il nome e gira nella sua casella: l'icona porta la misura scritta in lettere */}
        <span className={cn('side-chevron grid size-3 shrink-0 place-items-center transition-transform', open && 'rotate-90')} aria-hidden="true">
          <ChevronRight className="size-3" aria-hidden="true" />
        </span>
        {/* lo stesso messaggio delle righe («{0} ti aspettano»): il segnaposto è
            un membro, non un nome — l'id del catalogo resta quello, non se ne
            fa uno nuovo. A2.5: in primary, a destra */}
        {!open && gruppo.waiting > 0 && (
          <Text as="span" size="caption" tone="primary" weight="medium" shrink={false} className="ml-auto tabular-nums group-hover:invisible" data-testid="section-waiting-count" aria-label={i18n.t(msg`${gruppo.waiting} ti aspettano`)}>{gruppo.waiting}</Text>
        )}
      </Button>
      {action}
    </div>
  )
}

/**
 * R1 (fase barra-sobria): «Nuovo», la prima voce fissa della tavola 6. Apre
 * SUBITO il dialogo (come il «+» della riga della ricerca, B2 fase beta.4).
 */
function NewRow({ onNewBot }: { onNewBot(): void }) {
  const { t } = useLingui()
  return (
    <button
      className={`${ROW} text-muted-foreground hover:bg-muted/60 hover:text-foreground`}
      aria-label={t`Nuovo`}
      title={t`Nuovo`}
      onClick={onNewBot}
    >
      <span className={SLOT}>
        <Plus className="size-4" />
      </span>
      <span className="min-w-0 flex-1 truncate"><Trans>Nuovo</Trans></span>
    </button>
  )
}

/**
 * A2 (fase centro-autorizzazioni): la voce fissa «Da approvare», in alto
 * sopra «Squadre» (tavola 4). Con 0 richieste la voce resta, senza pallino
 * e senza numero; il conteggio conta TUTTE le richieste pendenti (anche i
 * «Rimanda», che restano in attesa nel bot). R1: resta terza, dopo Bot.
 */
function ApprovalsRow() {
  const { i18n } = useLingui()
  const count = useStore((s) => s.approvalsAll.length)
  const approvalsOpen = useStore((s) => s.approvalsOpen)
  const setApprovalsOpen = useStore((s) => s.setApprovalsOpen)
  return (
    <button
      className={`${ROW} ${
        approvalsOpen ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted/60'
      }`}
      data-testid="sidebar-approvals"
      aria-label={count > 0 ? i18n.t(msg`Da approvare, ${count} richieste`) : i18n.t(msg`Da approvare`)}
      onClick={() => setApprovalsOpen(!approvalsOpen)}
    >
      <span className={SLOT}>
        {/* il pallino sta sull'angolo dell'ICONA, non dello slot (20): per
            questo l'icona ha la sua casella, della sua misura, relativa.
            Fase barra-ritocchi (BR1): l'icona è 16, come tutte quelle della barra */}
        <span className="relative grid size-4 place-items-center">
          <ShieldCheck className="size-4" />
          {count > 0 && <span className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-waiting" aria-hidden="true" />}
        </span>
      </span>
      <Text as="span" size="inherit" weight={approvalsOpen ? 'medium' : 'normal'} truncate className="flex-1"><Trans>Da approvare</Trans></Text>
      {/* il conteggio resta AMBRA: non è un metadato qualunque, è il segnale
          «c'è chi aspetta te» — lo stesso del pallino sull'icona. Perde il
          corpo grosso (600): a 12 px conta il colore, non il peso */}
      {count > 0 && <span className={COUNT}>{count}</span>}
    </button>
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
 * La riga del bot PRINCIPALE: l'unica con «la tua chat» a destra, al posto
 * del tempo (A2.4). L'anteprima e lo stato vivono nel suggerimento. Dalla
 * fase aspetto (A2.2) è SOLO testo: niente mascotte; lo stato, quando c'è,
 * sta nella casella di sinistra (StateSign variant="slot"). Il nome pesa 500
 * ed è primary solo quando la riga è ATTIVA (fondo bg-muted), come ogni riga
 * attiva della barra (A2.6): le righe non attive sono tutte regolari.
 *
 * Fase barra-ordine (BO1): il principale è un FISSATO come gli altri — di
 * default l'unico, e allora la barra è quella di sempre. Dal suo menu si
 * toglie dai Fissati: scende fra i bot (o nella sua sezione) e lì tiene
 * «la tua chat»; da lì si fissa di nuovo o si porta in una sezione.
 * Rinomina, Archivia ed Elimina non le ha mai avute dal menu.
 *
 * Il «⋯» c'è anche qui ma NON occupa posto: sta sulla coda della riga e al
 * passaggio prende il posto di «la tua chat» (che si nasconde — invisibile,
 * non rimossa, BR6).
 */
function MainRow({ bot, preview, pin, sections, drag }: { bot: SidebarBot; preview: string; pin: Pin | null; sections: string[]; drag?: SidebarDrag }) {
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
  const tip = [agent.name, preview || i18n.t(info.statusText), i18n.t(rowStateName(rs))].filter(Boolean).join(' · ')
  const d = drag?.item({ kind: 'agent', id: agent.id, pinned: pin !== null, section: agent.section ?? null }, creating)
  return (
    // l'involucro non è la riga: la riga è il bottone del nome, com'è sempre stata (lo sfondo attivo è suo, BR1); qui sopra ci sta il «⋯»
    <div
      data-agent={agent.id}
      data-pinned={pin !== null}
      draggable={d?.draggable ?? false}
      onDragStart={d?.onDragStart}
      onDragOver={d?.onDragOver}
      onDrop={d?.onDrop}
      onDragEnd={d?.onDragEnd}
      data-drop-denied={d?.visual.denied || undefined}
      className={cn('group relative', d?.dragging && 'opacity-50', d?.visual.denied && 'cursor-not-allowed')}
      onContextMenu={(e) => { e.preventDefault(); setMenuOpen(true) }}
    >
      {d?.visual.line && <DropLine side={d.visual.line} />}
      {creating
        ? <InlineName name="" testid="bot-new-section" placeholder={t`Nome della sezione`} ariaLabel={t`Nome della sezione`} onCommit={(v) => { setCreating(false); if (v) void useStore.getState().createSectionAndMove(agent.id, v); restoreRowFocus(true) }} onCancel={(restore) => { setCreating(false); restoreRowFocus(restore) }} />
        : (
          <button ref={rowBtnRef} onClick={() => void select(agent.id)} className={`${ROW} ${active ? 'bg-muted' : 'hover:bg-muted/60'}`} title={tip}>
            <span className={cn(SLOT, 'row-portrait')}>
              <Portrait agent={agent} size={16} /><StateSign state={rs} variant="slot" testid="row-state" className="side-badge" />
            </span>
            <NameLine time={<span className={cn(META, 'group-hover:invisible group-focus-within/tail:invisible', menuOpen && 'invisible')}><Trans>la tua chat</Trans></span>}>
              <Text as="span" size="inherit" weight={active ? 'medium' : 'normal'} tone={active ? 'primary' : 'normal'} truncate className="flex-1" data-testid="row-name">{agent.name}</Text>
            </NameLine>
          </button>
        )}
      {/* il «⋯» sulla coda: a riposo è invisibile e non prende il clic (la riga si apre come sempre); al passaggio e col fuoco compare e prende il suo posto */}
      <span className={cn(ROW_TAIL, 'group/tail pointer-events-none absolute inset-y-0 right-2 group-hover:pointer-events-auto group-focus-within/tail:pointer-events-auto')}>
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
      </span>
    </div>
  )
}


/**
 * Il tempo dell'ultima attività. Non si restringe e non si tronca: o c'è
 * intero o non c'è.
 *
 * Fase barra-ritocchi (BR6): sta nella CODA della riga, nella stessa cella
 * del «⋯» (ROW_TAIL). Al passaggio del mouse e col fuoco sulla coda sparisce
 * — invisibile, non rimosso: la cella non cambia e il nome non si sposta. A
 * menu aperto lo nasconde la coda. A2.4 (fase aspetto): c'è SEMPRE, in ogni
 * riga e in ogni stato — anche quando la riga lavora o aspetta te.
 */
function RowTime({ at, now }: { at: number | null; now: number }): React.ReactNode {
  return (
    <span
      data-testid="row-time"
      className={cn(META, 'tabular-nums', 'group-hover:invisible group-focus-within/tail:invisible')}
    >
      {i18n.t(timeAgoShort(at, now))}
    </span>
  )
}

/**
 * LA RIGA DEL NOME — fase design (DS4), dal vivo: in una barra da 264
 * «Weekend Torino» usciva «Weeken…» col tempo intero accanto. È la gerarchia
 * al contrario: il nome è la cosa principale, il tempo è secondario. Qui il
 * NOME VINCE SUL TEMPO. La riga ha due pezzi:
 *
 *   [ciò che deve restare: il nome, e ciò che gli sta attaccato] [il tempo]
 *
 * La riga VA A CAPO (flex-wrap) e ne mostra UNA SOLA (alta una riga di
 * text-body, con overflow-hidden). Andare a capo si decide sulle larghezze
 * PIENE dei pezzi: se il nome intero e il tempo non ci stanno insieme, il
 * tempo passa alla riga sotto — e non si vede. Così non esiste «ad…»: il
 * tempo non si tronca mai, sparisce. Il nome tronca, ma SOLO quando è lui
 * da solo a non starci — cioè quando il tempo se n'è già andato.
 *
 * PERCHÉ «ciò che deve restare» è flex-auto e non flex-1: la decisione di
 * andare a capo confronta la BASE di ogni pezzo. Con flex-1 la base è zero:
 * la riga crederebbe di avere tutto lo spazio, il tempo ci «starebbe»
 * sempre, e a cedere sarebbe il nome. Con flex-auto la base è la larghezza
 * vera del nome — che però può stringersi (min-w-0) quando resta solo.
 *
 * Fuori da questa riga restano due cose: il SEGNO di stato (è un segnale,
 * non un metadato: non sparisce mai — dalla fase aspetto, A2.3, sta nella
 * casella di sinistra) e il campo della rinomina (è alto 32: non sta in una
 * riga che taglia a 20).
 *
 * Fase barra-ritocchi (BR6): nelle righe col menu il tempo non sta più
 * qui — sta nella coda, nella cella del «⋯» — e la riga che va a capo è
 * diventata ROW_WRAP, il contenitore del bottone del nome e della coda (un
 * bottone non sta dentro un bottone). NameLine resta per ciò che deve
 * restare (il nome e il conteggio che gli sta attaccato) e per «la tua
 * chat» del principale, che non ha menu.
 */
const ROW_LINE = 'flex h-5 min-w-0 flex-1 flex-wrap items-center gap-2 overflow-hidden'
const ROW_HEAD = 'flex min-w-0 flex-auto items-center gap-2'

/** `children` è ciò che deve restare (il nome, e il conteggio che gli sta attaccato); `time` è ciò che sparisce per primo. */
function NameLine({ children, time }: { children: React.ReactNode; time?: React.ReactNode }): React.ReactNode {
  return (
    <span className={ROW_LINE}>
      <span className={ROW_HEAD}>{children}</span>
      {time}
    </span>
  )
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
            {/* il Bottone del catalogo (ghost, sm, sola icona: tondo): invisibile a riposo, compare al passaggio e da tastiera, come il «⋯» delle righe */}
            <Button
              variant="ghost"
              size="sm"
              icon
              data-testid="section-more"
              data-section={section}
              className={cn('absolute right-row-inset size-6 opacity-0 group-hover:opacity-100 focus-visible:opacity-100', menuOpen && 'opacity-100')}
              aria-label={t`Altre azioni`}
              title={t`Altre azioni`}
              onClick={(e) => e.stopPropagation()}
            >
              <MoreHorizontal className="size-4" aria-hidden="true" />
            </Button>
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
 * team anche «Apri impostazioni del team» (autonomia e membri). Il bot
 * PRINCIPALE non lo riceve mai.
 *
 * Fase barra-ritocchi (BR6): il bottone sta nella CODA, nella cella del
 * tempo (ROW_TAIL): occupa i suoi 32 per intero, senza sporgere. Compare al
 * passaggio del mouse, da tastiera (focus-visible) e RESTA quando il menu è
 * aperto — anche quello aperto col tasto destro.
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
          className={cn(ROW_CELL_ITEM, ROW_BUTTON, 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100', props.open && 'opacity-100')}
          aria-label={t`Altre azioni`}
          title={t`Altre azioni`}
          onClick={(e) => e.stopPropagation()}
        >
          <MoreHorizontal className="size-4" aria-hidden="true" />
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
            <DropdownMenuItem onClick={props.onSettings}><Trans>Apri impostazioni del team</Trans></DropdownMenuItem>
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
 * LA CODA di una riga col menu (fase barra-ritocchi, BR6): il «⋯» e il
 * tempo nella stessa cella. A menu APERTO (`open`, anche quello aperto col
 * tasto destro) il tempo si nasconde QUI, una volta sola: invisibile, non
 * rimosso — la cella non cambia e il nome non si sposta. Al passaggio del
 * mouse e col fuoco sulla coda ci pensano le classi del tempo. A2.4 (fase
 * aspetto): il tempo c'è sempre, in ogni stato della riga — lo stato sta
 * nella casella di sinistra e non gli fa più posto.
 */
function RowTail({ time, ...menu }: { time?: React.ReactNode } & RowMenuProps): React.ReactNode {
  return (
    <span className={ROW_TAIL}>
      <span className={ROW_CELL}>
        <RowMenu {...menu} />
        {time && <span className={cn(ROW_CELL_ITEM, menu.open && 'invisible')}>{time}</span>}
      </span>
    </span>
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
            {isTeam ? <Trans>Elimina il team {target.name}?</Trans> : <Trans>Elimina {target.name}?</Trans>}
          </DialogTitle>
          <DialogDescription className="text-left text-small">
            {isTeam
              ? <Trans>Si cancellano la timeline del team e le sue impostazioni. I bot restano.</Trans>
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
            <Trans>Elimina anche i bot creati per questo team</Trans>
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
function TeamRows({ team, states, lastSendAt, now, pin = null, drag, query }: { query: string; team: SidebarTeam; states: Record<string, BotState>; lastSendAt: Record<string, number>; now: number; pin?: Pin | null; drag?: SidebarDrag }) {
  const { i18n } = useLingui()
  const openGroupId = useStore((s) => s.openGroupId)
  const openGroup = useStore((s) => s.openGroup)
  // R1: le squadre sono CHIUSE di default — si aprono da sole solo l'attiva
  // o quella che aspetta te; l'utente comanda col suo stato salvato
  const [savedOpen, setOpen] = useState(() => teamOpenState(readLS(`${TEAM_OPEN_PREFIX}${team.group.id}`), teamAutoOpens(team, openGroupId)))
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
  const tip = team.group.description
    ? `${team.group.name} · ${team.group.description}`
    : team.group.name
  const d = drag?.item({ kind: 'group', id: team.group.id, pinned: pin !== null }, renaming)
  /** A2.8: la freccetta nella casella di sinistra apre e chiude i membri (lo stato si salva come oggi: sandbot:sidebar.teamOpen.<id>). */
  const toggleMembers = (): void => {
    if (searchingMembers) return collapse(open ? query : undefined)
    const next = !open
    setOpen(next)
    writeLS(`${TEAM_OPEN_PREFIX}${team.group.id}`, next ? '1' : '0')
  }
  return (
    <div>
      <div
        data-group={team.group.id}
        data-pinned={pin !== null}
        draggable={d?.draggable ?? false}
        onDragStart={d?.onDragStart}
        onDragOver={d?.onDragOver}
        onDrop={d?.onDrop}
        onDragEnd={d?.onDragEnd}
        data-drop-denied={d?.visual.denied || undefined}
        className={cn(ROW_SHELL, openGroupId === team.group.id ? 'bg-muted' : 'hover:bg-muted/60', d?.dragging && 'opacity-50', d?.visual.denied && 'cursor-not-allowed')}
        onContextMenu={(e) => { e.preventDefault(); setMenuOpen(true) }}
      >
        {d?.visual.line && <DropLine side={d.visual.line} />}
        {/* A2.8 + L1 (fase allineamenti): la freccetta dei membri sta nella
            CASELLA di sinistra, FRATTA dal bottone del nome (un bottone non sta
            dentro un bottone); il bottone resta fermo e ruota SOLO lo
            `span.side-chevron`, come nei titoli di sezione */}
        <span className={cn(SLOT, 'mr-2')}>
          {members.length > 0 && (
            <button
              className={ROW_BUTTON}
              aria-expanded={open}
              aria-label={open ? i18n.t(msg`Chiudi i membri di ${team.group.name}`) : i18n.t(msg`Apri i membri di ${team.group.name}`)}
              onClick={toggleMembers}
            >
              <span className={cn('side-chevron grid size-3 place-items-center transition-transform', open && 'rotate-90')} aria-hidden="true">
                <ChevronRight className="size-3" aria-hidden="true" />
              </span>
            </button>
          )}
        </span>
        <div className={ROW_WRAP}>
          {renaming ? (
            <span className={ROW_BODY}>
              <InlineName name={team.group.name} testid="team-rename" onCommit={commitRename} onCancel={(restore) => { setRenaming(false); restoreRowFocus(restore) }} />
            </span>
          ) : (
            <button
              ref={rowBtnRef}
              className={ROW_BODY}
              onClick={() => {
                // K3 (fase team-bot): il clic sul nome apre la chat E i membri di
                // un team non attivo; sul team GIÀ attivo apre/chiude i membri
                // (la freccia resta la scorciatoia di sempre, lo stato si salva
                // come oggi in sandbot:sidebar.teamOpen.<id>)
                if (openGroupId !== team.group.id) {
                  openGroup(team.group.id)
                  setOpen(true)
                  writeLS(`${TEAM_OPEN_PREFIX}${team.group.id}`, '1')
                } else {
                  toggleMembers()
                }
              }}
              title={tip}
            >
              <NameLine>
                {/* A2.6: il nome pesa 500 ed è primary solo quando la riga è ATTIVA
                    (il fondo bg-muted dell'involucro: la squadra aperta in chat) —
                    non perché i membri sono aperti */}
                <Text
                  as="span"
                  size="inherit"
                  weight={openGroupId === team.group.id ? 'medium' : 'normal'}
                  tone={openGroupId === team.group.id ? 'primary' : 'normal'}
                  truncate
                  className="flex-1"
                  data-testid="row-name"
                  onDoubleClick={() => setRenaming(true)}
                >{team.group.name}</Text>
                {/* il conteggio di chi aspetta sta col NOME, non col tempo:
                    sparisce il tempo, mai lui (a 8 px dal nome, come prima) */}
                {team.waitingCount > 0 && (
                  <span className={COUNT} aria-label={i18n.t(msg`${team.waitingCount} ti aspettano`)}>{team.waitingCount}</span>
                )}
              </NameLine>
            </button>
          )}
          {/* il tempo resta nella coda anche mentre si rinomina: non sta più nella riga del nome */}
          <RowTail
            time={<RowTime at={team.lastAt} now={now} />}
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
      </div>
      {deleting && <DeleteConfirmDialog target={{ kind: 'team', id: team.group.id, name: team.group.name }} onClose={() => setDeleting(false)} />}
      {open && (
        <div className="flex flex-col pl-5">
          {cut.visible.map(({ member }) => (
            <MemberRow key={member.id} member={member} state={states[member.id] ?? 'idle'} lastAt={lastSendAt[member.id] ?? member.createdAt} now={now} />
          ))}
          {!searchingMembers && members.length > TEAM_MEMBER_LIMIT && (
            <button
              className={ROW_TEXT}
              aria-expanded={allMembers}
              onClick={() => {
                const next = !allMembers
                setAllMembers(next)
                writeLS(`${SECTION_OPEN_PREFIX}members.${team.group.id}`, next ? '1' : '0')
              }}
            >
              <TextRowSlot />
              <span className="min-w-0 flex-1 truncate">{allMembers ? i18n.t(msg`Meno`) : i18n.t(msg`Altri ${cut.hidden}`)}</span>
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * Un membro della squadra, rientrato: SOLO testo — nome, stato nella casella
 * di sinistra e tempo a destra (A2.2: niente pallino).
 */
function MemberRow({ member, state, lastAt, now }: { member: Agent; state: BotState; lastAt: number; now: number }) {
  const openGroup = useStore((s) => s.openGroup)
  const select = useStore((s) => s.select)
  const previews = useStore((s) => s.previews)
  // K2 (fase team-bot): menu, rinomina in linea e conferma dell'eliminazione
  const [menuOpen, setMenuOpen] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const rowBtnRef = useRef<HTMLButtonElement>(null)
  const restoreRowFocus = (restore?: boolean): void => {
    if (restore) setTimeout(() => rowBtnRef.current?.focus(), 0)
  }
  const preview = previews[member.id]
  // A2.3: lo stato della riga (anche «finito» = una risposta da leggere)
  const rs = rowStateOf(state, false, member.unread > 0)
  const tip = [member.name, typeof preview === 'string' ? preview : preview ? i18n.t(preview) : '', i18n.t(rowStateName(rs))].filter(Boolean).join(' · ')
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
      className={cn(ROW_SHELL, 'hover:bg-muted/60')}
      onContextMenu={(e) => { e.preventDefault(); setMenuOpen(true) }}
    >
      <div className={ROW_WRAP}>
        {renaming ? (
          <span className={ROW_BODY}>
            <span className={cn(SLOT, 'row-portrait')}><Portrait agent={member} size={16} /><StateSign state={rs} variant="slot" testid="row-state" className="side-badge" /></span>
            <InlineName name={member.name} testid="member-rename" onCommit={commitRename} onCancel={(restore) => { setRenaming(false); restoreRowFocus(restore) }} />
          </span>
        ) : (
          <button
            ref={rowBtnRef}
            className={ROW_BODY}
            onClick={() => { openGroup(null); void select(member.id) }}
            title={tip || member.name}
          >
            {/* A2.2/A2.3: niente pallino; lo stato sta nella casella di sinistra, e c'è solo quando succede qualcosa */}
            <span className={cn(SLOT, 'row-portrait')}><Portrait agent={member} size={16} /><StateSign state={rs} variant="slot" testid="row-state" className="side-badge" /></span>
            <NameLine>
              <span className="min-w-0 flex-1 truncate" data-testid="row-name" onDoubleClick={() => setRenaming(true)}>{member.name}</span>
            </NameLine>
          </button>
        )}
        {/* A2.4: il tempo c'è sempre, in ogni stato; nella coda, col «⋯» */}
        <RowTail
          time={<RowTime at={lastAt} now={now} />}
          open={menuOpen}
          onOpenChange={setMenuOpen}
          agentId={member.id}
          onRename={() => setRenaming(true)}
          onArchive={() => void useStore.getState().archiveAgent(member.id)}
          onDelete={() => setDeleting(true)}
        />
      </div>
      {deleting && <DeleteConfirmDialog target={{ kind: 'bot', id: member.id, name: member.name }} onClose={() => setDeleting(false)} />}
    </div>
  )
}

/**
 * Un bot singolo: nome, stato nella casella di sinistra e tempo a destra
 * (tavola 6 · A2.2–A2.4, fase aspetto: SOLO testo, niente pallino del colore).
 * Fase barra-ordine: `pin` è il suo posto fra i Fissati (BO1); `sections`
 * le sezioni con nome, per «Sposta in ›» e «Nuova sezione…» (BO2).
 */
function BotRow({ bot, now, pin = null, sections = [], drag }: { bot: SidebarBot; now: number; pin?: Pin | null; sections?: string[]; drag?: SidebarDrag }) {
  const info = useBotInfo(bot.agent.id)
  const select = useStore((s) => s.select)
  const activeId = useStore((s) => s.activeId)
  const openGroupId = useStore((s) => s.openGroupId)
  const previews = useStore((s) => s.previews)
  // tappa 3 (BR1) · A2.6: la riga attiva si distingue per lo sfondo E per il nome medium in primary — anche per un bot che non è il principale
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
  const preview = previews[bot.agent.id]
  // A2.3: lo stato della riga (anche «finito» = una risposta da leggere quando non è aperta)
  const rs = rowStateOf(bot.state, bot.childWaiting, !active && bot.agent.unread > 0)
  const tip = [bot.agent.name,
    typeof preview === 'string' ? preview : preview ? i18n.t(preview) : i18n.t(info.statusText),
    i18n.t(rowStateName(rs))
  ].filter(Boolean).join(' · ')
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
      className={cn(ROW_SHELL, active ? 'bg-muted' : 'hover:bg-muted/60', d?.dragging && 'opacity-50', d?.visual.denied && 'cursor-not-allowed')}
      onContextMenu={(e) => { e.preventDefault(); setMenuOpen(true) }}
    >
      {d?.visual.line && <DropLine side={d.visual.line} />}
      <div className={ROW_WRAP}>
        {creating || renaming ? (
          <span className={ROW_BODY}>
            <span className={cn(SLOT, 'row-portrait')}><Portrait agent={bot.agent} size={16} /><StateSign state={rs} variant="slot" testid="row-state" className="side-badge" /></span>
            {creating
              ? <InlineName name="" testid="bot-new-section" placeholder={i18n.t(msg`Nome della sezione`)} ariaLabel={i18n.t(msg`Nome della sezione`)} onCommit={(v) => { setCreating(false); if (v) void useStore.getState().createSectionAndMove(bot.agent.id, v); restoreRowFocus(true) }} onCancel={(restore) => { setCreating(false); restoreRowFocus(restore) }} />
              : <InlineName name={bot.agent.name} testid="bot-rename" onCommit={commitRename} onCancel={(restore) => { setRenaming(false); restoreRowFocus(restore) }} />}
          </span>
        ) : (
          <button
            ref={rowBtnRef}
            onClick={() => void select(bot.agent.id)}
            className={ROW_BODY}
            title={tip}
          >
            {/* A2.2/A2.3: niente pallino; lo stato sta nella casella di sinistra, e c'è solo quando succede qualcosa */}
            <span className={cn(SLOT, 'row-portrait')}><Portrait agent={bot.agent} size={16} /><StateSign state={rs} variant="slot" testid="row-state" className="side-badge" /></span>
            <NameLine>
              <Text as="span" size="inherit" weight={active ? 'medium' : 'normal'} tone={active ? 'primary' : 'normal'} truncate className="flex-1" data-testid="row-name" onDoubleClick={() => setRenaming(true)}>{bot.agent.name}</Text>
            </NameLine>
          </button>
        )}
        {/* A2.4: il tempo c'è sempre, in ogni stato; nella coda, col «⋯» */}
        <RowTail
          time={<RowTime at={bot.lastAt} now={now} />}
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
      </div>
      {deleting && <DeleteConfirmDialog target={{ kind: 'bot', id: bot.agent.id, name: bot.agent.name }} onClose={() => setDeleting(false)} />}
    </div>
  )
}

/**
 * La CASELLA VUOTA delle righe di solo testo. Una riga come «Mostra tutti (N)»
 * non ha uno stato davanti, ma il suo testo deve cominciare dove cominciano i
 * NOMI delle righe sopra — è parte del loro elenco, non un'etichetta. Il
 * modo per averlo senza scrivere una misura a mano (44 px di padding non
 * sono nella scala) è la stessa casella delle altre righe, vuota (A2.6: 16).
 */
function TextRowSlot(): React.ReactNode {
  return <span className="grid size-4 shrink-0" aria-hidden="true" />
}

/** «Mostra tutti (N)» / «Mostra tutte (N)» — l'espansione della sezione
 *  (espansa, il bottone diventa «Meno» e la richiude). */
function ShowAllRow({ hidden, feminine, expanded, onToggle }: { hidden: number; feminine: boolean; expanded: boolean; onToggle(): void }) {
  const { t, i18n } = useLingui()
  const total = hidden + SIDEBAR_ROW_LIMIT
  return (
    <button
      className={ROW_TEXT}
      aria-expanded={expanded}
      onClick={onToggle}
    >
      <TextRowSlot />
      <span className="min-w-0 flex-1 truncate">
        {expanded
          ? i18n.t(msg`Meno`)
          : feminine
            ? i18n.t(msg`Mostra tutte (${total})`)
            : i18n.t(msg`Mostra tutti (${total})`)}
      </span>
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
  // fase design (DS4): le righe di «Archiviati» sono di solo testo (32), col
  // nome dove comincia il testo del titolo sotto cui stanno (rientro della
  // riga più l'indentazione dell'elenco)
  const restoreRow = (kind: 'agent' | 'group', id: string | number, name: string, deleted: boolean): React.ReactNode => (
    <div key={`${kind}-${id}`} className="flex h-row-side items-center gap-2 rounded-control px-row-inset text-left text-body text-muted-foreground">
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <Button variant="ghost" size="sm" data-testid={`archived-restore-${kind}-${id}`}
        disabled={busy || (problem?.id === id && problem.issue !== 'restore')}
        aria-label={t({ id: 'archive.restoreNamed', message: `Ripristina ${name}` })}
        onClick={() => void restore(kind, id, name, deleted)}
      >
        <Trans>Ripristina</Trans>
      </Button>
    </div>
  )
  return (
    // «Archiviati» è un TITOLO DI SEZIONE in fondo alla barra: è qui che dal
    // vivo è nata la forma con la freccia (si apre e si chiude come un
    // gruppo) — la stessa riga da 32, lo stesso testo, le stesse distanze di
    // «Team» e «Bot». Fase barra-ritocchi (BR3): è IL titolo di gruppo, lo
    // stesso pezzo di «Team», «Bot» e delle sezioni. A2.5: è un blocco
    // laterale come gli altri (data-side-block): lo spazio sopra lo decide
    // la regola di styles.css
    <div data-side-block={open ? 'open' : 'closed'} className="space-y-px">
      <Title open={open} onToggle={() => setOpen(!open)} testid="archived-section">
        <Trans>Archiviati</Trans> <span className="tabular-nums">{total}</span>
      </Title>
      {open && (
        <div className="flex flex-col pl-8">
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
          {r.archivedTeams.map((t) => restoreRow('group', t.id, t.name, false))}
          {r.archivedBots.map((a) => restoreRow('agent', a.id, a.name, false))}
          {(r.deletedTeams.length + r.deletedBots.length) > 0 && (
            <Text size="caption" weight="medium" tone="muted" className="flex h-control-sm items-center px-2"><Trans>Eliminati</Trans></Text>
          )}
          {r.deletedTeams.map((t) => restoreRow('group', t.id, t.name, true))}
          {r.deletedBots.map((a) => restoreRow('agent', a.id, a.name, true))}
        </div>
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

/** PL1 (fase plugin): la voce «Plugin» della barra — la casa unica di
 *  connettori, server MCP e skill (tavola 8). Sta tra «Da approvare» e
 *  «Attività», con l'icona lucide Puzzle; apre la pagina che copre l'area
 *  centrale (la apre openPlugin, che chiude le altre viste: regola B1). */
function PluginRow() {
  const pluginOpen = useStore((s) => s.pluginOpen)
  const openPlugin = useStore((s) => s.openPlugin)
  return (
    <button
      className={`${ROW} ${pluginOpen ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted/60'}`}
      data-testid="sidebar-plugin"
      onClick={() => openPlugin()}
    >
      <span className={SLOT}>
        <Puzzle className="size-4" />
      </span>
      <Text as="span" size="inherit" weight={pluginOpen ? 'medium' : 'normal'} truncate className="flex-1"><Trans>Plugin</Trans></Text>
    </button>
  )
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
/** L'INIZIALE del nome: la prima LETTERA (non il primo byte — un nome che comincia con una accentata o con un'altra scrittura resta intero), maiuscola; vuota senza nome. */
export function accountInitial(name: string): string {
  const first = Array.from(name.trim())[0]
  return first ? first.toUpperCase() : ''
}

function AccountMenu() {
  const { t } = useLingui()
  const setSettingsOpen = useStore((s) => s.setSettingsOpen)
  const name = useAccountName()
  const initial = accountInitial(name)
  const openedWindow = useRef(false)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        data-testid="account-menu-trigger"
        aria-label={name || t`Account`}
        className="flex min-w-0 flex-1 self-stretch items-center gap-2 rounded-control px-row-inset text-left transition hover:bg-muted/60"
      >
        <span className={SLOT}>
          <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-muted text-caption font-medium text-foreground">{initial || '·'}</span>
        </span>
        <Text as="span" size="inherit" weight="medium" truncate shrink={false} className="block">{name}</Text>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align="start"
        className="w-56"
        onCloseAutoFocus={(e) => { if (openedWindow.current) { openedWindow.current = false; e.preventDefault() } }}
      >
        <DropdownMenuItem onClick={() => { openedWindow.current = true; setSettingsOpen(true) }}><Trans>Impostazioni</Trans></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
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
  const previews = useStore((s) => s.previews)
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
  const noSection = cutRows(orderedBots.filter((b) => !b.section), searching || sectionOpen('bots'))
  // fase barra-ordine (BO2): le sezioni nell'ordine STABILE — mai più per attività o per arrivo
  const sectionsOrder = visibleSectionOrder(model, sidebarSectionOrder)
  const namedSections = sectionsOrder.map(sectionOfKey).filter((s): s is string => !!s)
  const teamsCut = cutRows(model.teams, searching || sectionOpen('teams'))
  // BR3: chi aspetta te DENTRO un gruppo — lo dice il titolo quando il gruppo è chiuso
  const teamsWaiting = model.teams.reduce((n, t) => n + t.waitingCount, 0)
  const botsWaiting = model.bots.filter((b) => !b.section && b.waiting).length
  const mainPreview = model.main ? previews[model.main.id] : undefined
  const mainPreviewText = typeof mainPreview === 'string' ? mainPreview : mainPreview ? i18n.t(mainPreview) : ''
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
      ? <MainRow key={b.agent.id} bot={b} preview={mainPreviewText} pin={pinOf(agentKey(b.agent.id))} sections={namedSections} drag={drag} />
      : <BotRow key={b.agent.id} bot={b} now={now} pin={pinOf(agentKey(b.agent.id))} sections={namedSections} drag={drag} />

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

      {/* fase 16b correzioni 2 (Q3): Cerca e Crea sulla riga in cima; fase
          design (DS3): la testata è la riga di 52 di OGNI colonna, la
          fascia di trascinamento, e sul suo centro stanno i semafori di
          macOS: il bottone della barra è la PRIMA icona, a 12 px dai
          semafori (SIDEBAR_HEAD_PAD: la stessa costante che legge il
          main); Cerca e Crea restano allineati a destra. Le icone stanno
          in bottoni da 32 (size-control-sm) */}
      <div data-col-head="barra" className="drag-region flex h-col-head shrink-0 items-center gap-2 px-3" style={{ paddingLeft: SIDEBAR_HEAD_PAD }}>
        <SidebarToggleButton layout={layout} />
        <span className="flex-1" aria-hidden="true" />
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            icon
            className={searchOpen ? 'no-drag bg-muted text-foreground' : 'no-drag'}
            aria-label={t`Cerca`}
            title={t`Cerca`}
            onClick={() => {
              const next = !searchOpen
              setSearchOpen(next)
              if (!next) setQuery('')
            }}
          >
            <Search className="size-4" />
          </Button>
          {/* B2 (fase beta.4): il «+» apre SUBITO il dialogo «Nuovo» (come
              la voce Nuovo della barra, che la tavola 6 mette in cima) */}
          <Button
            variant="ghost"
            size="sm"
            icon
            className="no-drag"
            aria-label={t`Crea`}
            title={t`Crea`}
            onClick={() => setNewBotOpen(true)}
          >
            <Plus className="size-4" />
          </Button>
        </div>
      </div>
      {searchOpen && (
        // fase design (DS4): il campo è un controllo — 36 di altezza, il
        // raggio dei controlli, text-body — e sta tra gli STESSI bordi del
        // fondo delle righe (8 px dai lembi della barra): campo e riga
        // attiva sono due superfici uguali, e si vede
        <div className="px-side-pad pb-2">
          <Input
            ref={searchInputRef}
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={searchKey}
            placeholder={t`Cerca bot e team`}
            aria-label={t`Cerca bot e team`}
            className="no-drag"
          />
          {visible && searching && <MessageSearch
            key={JSON.stringify([query, sources(agents, groups).map(s => s.id).sort()])}
            query={query.trim()} back={() => searchInputRef.current?.focus()}
            close={() => { setQuery(''); setSearchOpen(false) }} />}
        </div>
      )}

          {/* A2.1 (fase aspetto): in alto la NAVIGAZIONE FISSA — Nuovo, Da
              approvare, Plugin, Attività, Libreria, con le loro icone — poi
              24 px (--spacing-side-group), poi le CHAT: il principale e i
              fissati (fase barra-ordine, BO1), poi le sezioni nell'ordine
              scelto (BO2), poi «Archiviati». Il respiro laterale è
              px-side-pad qui (12) e il rientro delle righe (--spacing-row-
              inset, 8): il contenuto comincia a 20 dal bordo. pt-1: 4 px di
              respiro fra la testata e la prima riga. NESSUNA linea: i blocchi
              li separa lo spazio (data-side-block, regola in styles.css) */}
          <nav className="flex-1 overflow-y-auto scroll-thin px-side-pad pb-2 pt-1" onDragLeave={(e) => {
            if (overRef.current && !e.currentTarget.contains(e.relatedTarget as Node | null)) {
              overRef.current = null
              setOver(null)
            }
          }}>
            <div data-testid="sidebar-nav-fixed" className="space-y-px">
            <NewRow onNewBot={() => setNewBotOpen(true)} />
            <ApprovalsRow />
            {/* PL1 (fase plugin): la voce «Plugin» tra «Da approvare» e
                «Attività» (tavola 8) — la casa unica dei collegamenti */}
            <PluginRow />
            <button
              className={`${ROW} ${
                activityOpen ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted/60'
              }`}
              onClick={() => { setActivityOpen(!activityOpen); if (!activityOpen) openLibrary(null) }}
            >
              <span className={SLOT}>
                <ActivityIcon className="size-4" />
              </span>
              <Text as="span" size="inherit" weight={activityOpen ? 'medium' : 'normal'} truncate className="flex-1"><Trans>Attività</Trans></Text>
            </button>
            <button
              className={`${ROW} ${
                openLibraryId !== null ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted/60'
              }`}
              onClick={() => { openLibraryId === null ? openLibrary('') : openLibrary(null); if (openLibraryId === null) setActivityOpen(false) }}
            >
              <span className={SLOT}>
                <LibraryIcon className="size-4" />
              </span>
              <Text as="span" size="inherit" weight={openLibraryId !== null ? 'medium' : 'normal'} truncate className="flex-1"><Trans>Libreria</Trans></Text>
            </button>
            </div>
            {/* A2.1/A2.5: le chat — a 24 px dalla navigazione fissa. Ogni blocco
                (i fissati, una sezione, «Archiviati») porta data-side-block:
                la regola di styles.css mette 20 px sopra un titolo che segue le
                chat o una sezione APERTA con righe, 0 sopra uno che segue una
                sezione chiusa o vuota. A2.1: il gruppo «Fissati» resta
                (role="group", aria-label), SENZA la linea: lo separa lo spazio */}
            <div data-side-sections className="mt-side-group">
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
                  data-side-block="open"
                  data-drop-head={pinsDrop.visual.head || undefined}
                  data-drop-denied={pinsDrop.visual.denied || undefined}
                  onDragOver={pinsDrop.onDragOver}
                  onDrop={pinsDrop.onDrop}
                  className={cn('space-y-px', pinsDrop.visual.head && DROP_HEAD, pinsDrop.visual.denied && 'cursor-not-allowed')}
                >
                  {model.pins.map((pin) => {
                    const key = pin.key
                    if (pin.kind === 'group') return <TeamRows query={query} key={key} team={pin.team} states={states} lastSendAt={lastSendAtMap} now={now} pin={pinOf(key)} drag={drag} />
                    return pin.bot.agent.id === model.main?.id
                      ? <MainRow key={key} bot={pin.bot} preview={mainPreviewText} pin={pinOf(key)} sections={namedSections} drag={drag} />
                      : <BotRow key={key} bot={pin.bot} now={now} pin={pinOf(key)} sections={namedSections} drag={drag} />
                  })}
                </div>
              ) : (
                <div data-side-block="open" className="space-y-px">
                  {model.pins.map((pin) => {
                    const key = pin.key
                    if (pin.kind === 'group') return <TeamRows query={query} key={key} team={pin.team} states={states} lastSendAt={lastSendAtMap} now={now} pin={pinOf(key)} drag={drag} />
                    return pin.bot.agent.id === model.main?.id
                      ? <MainRow key={key} bot={pin.bot} preview={mainPreviewText} pin={pinOf(key)} sections={namedSections} drag={drag} />
                      : <BotRow key={key} bot={pin.bot} now={now} pin={pinOf(key)} sections={namedSections} drag={drag} />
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
                const openTeams = groupShown('teams') && teamsCut.visible.length > 0
                return (
                  <div key="teams" data-section="teams" data-side-block={openTeams ? 'open' : 'closed'} className="space-y-px">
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
                      label={t(msg`Team`)}
                      testid="sidebar-section-teams"
                      drag={drag}
                    ><Trans>Team</Trans></SectionHead>
                    {groupShown('teams') && (
                      <>
                        {teamsCut.visible.map((team) => (
                          <TeamRows query={query} key={team.group.id} team={team} states={states} lastSendAt={lastSendAtMap} now={now} pin={pinOf(groupKey(team.group.id))} drag={drag} />
                        ))}
                        {!searching && model.teams.length > SIDEBAR_ROW_LIMIT && (
                          <ShowAllRow hidden={teamsCut.hidden} feminine expanded={sectionOpen('teams')} onToggle={() => toggleSection('teams')} />
                        )}
                      </>
                    )}
                  </div>
                )
              }
              if (key === 'bots') {
                const openBots = groupShown('bots') && noSection.visible.length > 0
                return (
                  <div key="bots" data-section="bots" data-side-block={openBots ? 'open' : 'closed'} className="space-y-px">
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
                        {!searching && orderedBots.filter((b) => !b.section).length > SIDEBAR_ROW_LIMIT && (
                          <ShowAllRow hidden={noSection.hidden} feminine={false} expanded={sectionOpen('bots')} onToggle={() => toggleSection('bots')} />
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
              const openSec = groupShown(skey) && cut.visible.length > 0
              return (
                <div key={key} data-section={key} data-side-block={openSec ? 'open' : 'closed'} className="space-y-px">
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
                        <ShowAllRow hidden={cut.hidden} feminine={false} expanded={sectionOpen(skey)} onToggle={() => toggleSection(skey)} />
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

          {/* fase barra-sobria (R1): in fondo CHI SEI, il modello e
              l'ingranaggio — tutto nell'AccountMenu (tavola 6). Fase design
              (DS4): alta come la testata (h-col-head), l'ultima riga della
              griglia dei 52. A2.7 (fase aspetto): niente linea sopra, basta
              lo spazio */}
      <div className="desktop-account flex h-col-head shrink-0 items-center px-side-pad py-2">
        <AccountMenu />
        <Button icon size="sm" variant="ghost" aria-label={t`Impostazioni` + " · Homun"} title={t`Impostazioni`}
          onClick={() => useStore.getState().setSettingsOpen(true)}><Settings className="size-4" /></Button>
      </div>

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
