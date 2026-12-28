import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { usePageOpen } from './lib/page-open'
import { useStore } from './store'
import { Sidebar, SidebarToggleButton, SidebarAttentionGroup, openSidebarFor } from './components/Sidebar'
import { Chat } from './components/Chat'
// fase 16b (S5): la squadra è una vista di prima classe, al posto della chat
import { TeamDrafts, draftKey } from './lib/team-drafts'
import { TeamChat } from './components/TeamChat'
// Q2 (fase squadra): la coda «Da approvare» della squadra (tavola 2)
import { ApprovalsQueue } from './components/ApprovalsQueue'
// A2 (fase centro-autorizzazioni): il centro «Da approvare» (tavola 4)
import { ApprovalsCenter } from './components/ApprovalsCenter'
import { cn } from './lib/utils'
import { RightPanel } from './components/RightPanel'
import { Settings } from './components/Settings'
// OA2 (fase onboarding-a): la guida a passi del primo avvio, a tutta finestra
import { GuideView } from './components/GuideView'
import { LibraryPanel } from './components/LibraryPanel'
// fase 16c (C5/C4): la vista Attività
import { ActivityPanel } from './components/ActivityPanel'
// PL1 (fase plugin): la pagina «Plugin» — la casa unica di connettori,
// server MCP e skill (tavola 8); copre l'area centrale come Libreria e
// Attività, con lo stesso comportamento di apertura e chiusura (B1)
import { PluginPanel } from './components/PluginPanel'
import { api } from './store'
// fase 16b correzioni 2 (Q1): il layout a tre colonne è UNA funzione pura
import { layoutFor } from './layout'
// fase design (DS3): la cornice della finestra — dove stanno i semafori (SIDEBAR_HEAD_PAD) e quanto è alta la riga in cima alle colonne
import { SIDEBAR_HEAD_PAD } from '../../shared/window-frame'
import { Plus, Search, X } from 'lucide-react'
import { Button } from './components/ui/button'
// OAC1 (fase guida): la finestra mostra la guida quando è APERTA (guideOpen),
// non quando «serve» — e col needed senza stato resta in caricamento
import { guideWindowState } from './lib/guide-window'
// G6 (fase guida): all'arrivo in chat la mascotte VOLA dalla scena al
// pannello del bot (FLIP via Web Animations); se non si può, semplice dissolvenza
import { flyStashedMascotTo } from './lib/guide-arrival'
// W2 (fase avvio-finestra): il modello puro del caricamento (riga + «Riprova» a 20 s)
import { bootSplashView, type BootStatusInfo } from './lib/boot-splash-model'
import { Text } from './components/ui/text'
import { WorkingDots } from './components/ui/side-panel'

/** Minimo intervallo tra due segnali 'active' (il daemon ne scarta uno ogni 30 s). */
const ACTIVE_EVERY_MS = 30_000
/** Minimo intervallo tra due segnali 'typing' (evita una RPC per tasto). */
const TYPING_EVERY_MS = 5_000
/** Debounce del listener resize (Q1): il layout si ricalcola una volta sola. */
const RESIZE_DEBOUNCE_MS = 100

// fase rilascio (A8): la riga UNA VOLTA del passaggio da Homun 2 — le
// conversazioni e i bot di Homun 2 NON vengono importati; la cartella si può
// aprire nel Finder. Niente si legge e niente si tocca là dentro.
// FASE RILASCIO — CORREZIONI (K4): il percorso completo diventa «nella
// cartella di Homun 2» (il percorso lo apre già «Mostra nel Finder») e a
// finestra stretta sta su UNA riga, troncata, col testo intero nel title.
// Fase design (DS3): la riga NON sta più sopra le colonne — le spostava
// tutte in giù di un'altezza sua, e i semafori (che restano dove li mette
// macOS) finivano fuori dalla riga delle icone. Ora è una scheda sospesa in
// alto a destra dell'area principale, sotto la testata: la cornice non si
// muove. I bottoni portano no-drag e il testo text-small.
function LegacyHomun2Notice() {
  const { t } = useLingui()
  const [dir, setDir] = useState<string | null>(null)
  useEffect(() => {
    void api.legacyHomun2().then((r) => setDir(r ? r.dir : null)).catch(() => setDir(null))
  }, [])
  if (!dir) return null
  const text = t`Homun è stato rinnovato. Le conversazioni e i bot di Homun 2 non sono stati importati: restano sul tuo Mac nella cartella di Homun 2.`
  return (
    <div
      className="absolute right-4 top-16 z-30 flex max-w-wide items-center gap-3 rounded-surface border bg-card p-3 pr-2 text-small text-muted-foreground shadow-soft"
      data-testid="legacy-homun2-notice"
    >
      <p className="min-w-0 flex-1" title={text}>
        {text}
      </p>
      <span className="flex shrink-0 items-center gap-1">
        <button
          className="no-drag h-control-sm shrink-0 rounded-full bg-foreground px-3 font-medium text-background transition hover:opacity-90"
          title={dir}
          onClick={() => void api.revealInFinder(dir)}
        >
          <Trans>Mostra nel Finder</Trans>
        </button>
        <button
          className="no-drag grid size-control-sm shrink-0 place-items-center rounded-full transition hover:bg-muted hover:text-foreground"
          title={t`Non mostrare più`}
          aria-label={t`Non mostrare più`}
          onClick={() => {
            setDir(null)
            void api.legacyHomun2Dismiss()
          }}
        >
          <X className="size-4" />
        </button>
      </span>
    </div>
  )
}

export function App() {
  const { t } = useLingui()
  const init = useStore((s) => s.init)
  const settingsOpen = useStore((s) => s.settingsOpen)
  // OA1 (fase onboarding-a): finché il daemon non dice lo stato del primo
  // avvio, la finestra CARICA — niente chat vuota, niente «Bot» da sola.
  // OAC1 (fase guida): la GUIDA si vede quando è APERTA (guideOpen: lo dice
  // lo stato, anche per chi ha già scritto e l'ha riaperta da Impostazioni);
  // col needed ma stato non ancora nato si resta sullo splash (niente lampo
  // della shell vuota)
  const onboardingStatus = useStore((s) => s.onboarding)
  const onboardingKnown = onboardingStatus !== null
  const guideView = guideWindowState(onboardingStatus)
  // G6: il passaggio guida → shell è l'ARRIVO: la mascotte parcheggiata dalla
  // guida vola al suo posto (due frame: il tempo della shell in campo)
  const prevGuideView = useRef(guideView)
  useEffect(() => {
    const was = prevGuideView.current
    prevGuideView.current = guideView
    if (was !== 'guide' || guideView !== 'shell') return
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => flyStashedMascotTo()))
    return () => cancelAnimationFrame(raf)
  }, [guideView])

  useEffect(() => {
    void init()
  }, [init])

  // F2 (fase fondamenta): la pagina dei COMPONENTI, SOLO con la galleria di
  // test. Il modulo NON entra nel bundle di produzione: il nome del file lo
  // scrive la galleria a runtime (Page.addScriptToEvaluateOnNewDocument) e
  // vite non segue l'import — out/ resta senza il marcatore della pagina.
  useEffect(() => {
    const tipo = window as unknown as { sandbotTest?: { galleria?: boolean }, __galleriaUrl?: string }
    if (!tipo.sandbotTest?.galleria || !tipo.__galleriaUrl) return
    import(/* @vite-ignore */ tipo.__galleriaUrl).catch(() => undefined)
  }, [])

  // fase 6 (§3ter T2): segnali di presenza al daemon — 'active' su focus e
  // input da tastiera/mouse (al massimo uno ogni 30 s), 'typing' quando si
  // scrive nel campo della chat. Il daemon calcola l'ultimo momento di
  // presenza e al rientro fa partire il look-around del bot principale.
  useEffect(() => {
    let lastActive = 0
    let lastTyping = 0
    const sendActive = (): void => {
      const now = Date.now()
      if (now - lastActive < ACTIVE_EVERY_MS) return
      lastActive = now
      void api.presenceSignal('active').catch(() => undefined)
    }
    const sendTyping = (): void => {
      const now = Date.now()
      if (now - lastTyping < TYPING_EVERY_MS) return
      lastTyping = now
      void api.presenceSignal('typing').catch(() => undefined)
    }
    const onKey = (e: KeyboardEvent): void => {
      sendActive()
      if (e.key.length === 1 || e.key === 'Backspace') sendTyping()
    }
    window.addEventListener('focus', sendActive)
    window.addEventListener('mousemove', sendActive)
    window.addEventListener('keydown', onKey)
    sendActive()
    return () => {
      window.removeEventListener('focus', sendActive)
      window.removeEventListener('mousemove', sendActive)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  // A mark of something to read goes when its chat is really in front of the person
  useEffect(() => {
    const look = (): void => useStore.getState().markSeen()
    const stop = useStore.subscribe(look)
    window.addEventListener('focus', look)
    look()
    return () => { stop(); window.removeEventListener('focus', look) }
  }, [])

  // A4 (fase centro-autorizzazioni): il fuoco della finestra al daemon — le
  // notifiche delle richieste spariscono quando l'utente guarda l'app (ci
  // pensano il riquadro e la barra), tornano quando la copre
  useEffect(() => {
    const signal = (): void => { void api.presenceWindowFocus(document.hasFocus()).catch(() => undefined) }
    window.addEventListener('focus', signal)
    window.addEventListener('blur', signal)
    signal()
    return () => {
      window.removeEventListener('focus', signal)
      window.removeEventListener('blur', signal)
    }
  }, [])

  // fase 16b correzioni 2 (Q1): la larghezza della finestra nello store, con
  // un listener resize appena debounced — la chat non scende mai sotto
  // CHAT_MIN, prima cede il pannello poi la barra (vedi layout.ts)
  const setWindowWidth = useStore((s) => s.setWindowWidth)
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null
    const onResize = (): void => {
      if (t) clearTimeout(t)
      t = setTimeout(() => setWindowWidth(window.innerWidth), RESIZE_DEBOUNCE_MS)
    }
    setWindowWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => {
      if (t) clearTimeout(t)
      window.removeEventListener('resize', onResize)
    }
  }, [setWindowWidth])

  // fase 16c correzioni (R7.3): ⌘, apre le Impostazioni, lo standard di macOS
  // (l'app non ha un menu di Electron: la scorciatoia vive qui nel renderer;
  // Esc chiude come sempre, la gestisce il Dialog)
  const setSettingsOpen = useStore((s) => s.setSettingsOpen)
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.metaKey && e.key === ',') {
        e.preventDefault()
        setSettingsOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setSettingsOpen])

  // fase 16 (U4): la shell a 3 colonne; fase 16b (S5): al centro la chat del
  // bot OPPURE la squadra selezionata; la Libreria copre l'area centrale.
  // correzioni 2 (Q1): Sidebar e RightPanel ricevono lo STESSO layout — con
  // il pannello in overlay la radice resta relative e overflow-hidden: per
  // costruzione niente sporge
  const openGroupId = useStore((s) => s.openGroupId)
  const [images] = useState(() => new Map<string, import('./components/ui/draft-sheets').DirectDraft>())
  const activeBot = useStore(s => s.activeId)
  const agentsForDrafts = useStore(s => s.agents)
  useEffect(() => {
    for (const id of images.keys()) {
      if (!agentsForDrafts.some(a => a.id === id && !a.deletedAt && !a.archivedAt)) images.delete(id)
    }
  }, [agentsForDrafts, images])
  const [drafts] = useState(() => new TeamDrafts())
  const teams = useStore(s => s.groups)
  const currentTeam = teams.find(team => team.id === openGroupId)
  const composerKey = currentTeam && !currentTeam.deletedAt && !currentTeam.archivedAt ? draftKey(currentTeam) : null
  useLayoutEffect(() => drafts.prune(teams), [drafts, teams])
  const windowWidth = useStore((s) => s.windowWidth)
  const sidebarCollapsed = useStore((s) => s.sidebarCollapsed)
  const sidebarDrawerOpen = useStore((s) => s.sidebarDrawerOpen)
  const setNewBotDialogOpen = useStore((s) => s.setNewBotDialogOpen)
  const sidebarWidth = useStore((s) => s.sidebarWidth)
  const [previewGroup, setPreviewGroup] = useState<number | null>(null)
  const showPreview = openGroupId !== null && openGroupId === previewGroup
  const activityOpen = useStore(s => s.activityOpen)
  const rightPanel = useStore((s) => s.rightPanel) && !showPreview
  const panelWide = useStore((s) => s.panelWide)
  // Q2 (fase squadra): la coda «Da approvare» copre l'area centrale Solo quando è APERTA
  const approvalsQueueOpen = useStore((s) => s.approvalsQueueOpen)
  // A2 (fase centro-autorizzazioni): il centro «Da approvare» copre l'area centrale quando è aperto
  const approvalsOpen = useStore((s) => s.approvalsOpen)
  // PL1 (fase plugin): la pagina Plugin copre l'area centrale quando è aperta
  const pluginOpen = useStore((s) => s.pluginOpen)
  const pageOpen = usePageOpen()
  const layout = layoutFor({ windowWidth, sidebarCollapsedByUser: sidebarCollapsed, sidebarWidthPref: sidebarWidth, panelOpen: rightPanel, panelWide })
  // R8 (fase ritocchi-beta31): quando la fila sospesa è visibile (barra chiusa
  // e cassetto chiuso), ne misuriamo la larghezza reale con ResizeObserver (la
  // pillola cambia larghezza) e la pubblichiamo sulla radice in --riserva-sinistra.
  // Con la barra aperta vale 0px e non cambia nulla.
  const floatingTopBarVisible = layout.sidebar !== 'full' && !sidebarDrawerOpen
  const floatingTopBarRef = useRef<HTMLDivElement>(null)
  const [leftReserve, setLeftReserve] = useState(0)
  useLayoutEffect(() => {
    if (!onboardingKnown || guideView !== 'shell' || !floatingTopBarVisible) {
      setLeftReserve(0)
      return
    }
    const el = floatingTopBarRef.current
    if (!el) return
    const measure = (): void => {
      const w = Math.ceil(el.getBoundingClientRect().width)
      setLeftReserve(w > 0 ? w + 8 : 0)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [onboardingKnown, guideView, floatingTopBarVisible])
  if (!onboardingKnown || guideView === 'loading') return <BootSplash />
  if (guideView === 'guide') return <GuideView />
  // overflow-clip, non hidden (fase design, DS3): la radice NON è un contenitore che scorre. Con «hidden» lo era comunque per focus() e scrollIntoView — e il suo scrollHeight è alto quanto il transcript (uno sr-only in fondo, assoluto, col containing block fuori dello scorrimento): un «portami al centro» faceva salire tutta l'app
  return (
    <div
      className="relative flex h-screen w-screen flex-col overflow-clip bg-background text-foreground"
      style={{ '--riserva-sinistra': `${leftReserve}px` } as React.CSSProperties}
    >
      <div className="relative flex min-h-0 flex-1">
      <Sidebar layout={layout} />
      {/* under a column that takes its place the chat stays mounted, with what you are writing */}
      <div className={cn('relative min-w-0 flex-1', panelWide && layout.panel === 'docked' ? 'hidden' : 'flex')}>
        {/* under a page that covers it the chat stays mounted, but nobody can reach it: not with the keyboard, not with a screen reader */}
        <div className="contents" data-testid="chat-area" inert={pageOpen || (openGroupId !== null && approvalsQueueOpen)}>
          {openGroupId === null ? <Chat key={activeBot} layout={layout} imageDrafts={images} /> : <TeamChat key={composerKey} composer={composerKey ? drafts.get(composerKey) : undefined} onPreview={setPreviewGroup} />}
        </div>
        {/* Q2 (fase squadra): la coda copre l'area centrale quando è aperta */}
        {openGroupId !== null && approvalsQueueOpen && <ApprovalsQueue />}
        {/* B1 (fase beta10-correzioni): il centro copre l'area centrale SOLO
            quando è aperto — reso senza condizione restava per sempre sopra la
            chat e la finestra non si usava più (select, squadra, Libreria e
            Attività chiudono approvalsOpen: qui è l'UNICO punto che decide) */}
        {approvalsOpen && <ApprovalsCenter />}
        {/* PL1 (fase plugin): UN punto solo che decide, come B1 — il render
            condizionale qui; openPlugin nello store chiude le altre viste */}
        {pluginOpen && <PluginPanel />}
        <LibraryPanel />
        <ActivityPanel />
        {/* la riga UNA VOLTA del passaggio da Homun 2: sospesa in alto a destra dell'area principale */}
        <LegacyHomun2Notice />
      </div>
      {/* Keep unsaved panel edits mounted while viewing the global activity feed. */}
      {!showPreview && <div className={activityOpen ? 'hidden' : 'contents'}><RightPanel layout={layout} /></div>}
      {settingsOpen && <Settings />}
      {/* U2/BC2/BC3/FC1: fascia sospesa in alto a sinistra quando la barra non
          occupa colonna — DEVE stare DOPO la colonna centrale nel documento
          (-webkit-app-region segue l'ordine di documento, non lo z-index) */}
      {floatingTopBarVisible && (
        <div ref={floatingTopBarRef} className="absolute left-0 top-0 z-30 flex h-col-head items-center gap-1" style={{ paddingLeft: SIDEBAR_HEAD_PAD }}>
          <SidebarToggleButton layout={layout} />
          <Button
            variant="ghost"
            size="sm"
            icon
            data-testid="top-new"
            className="no-drag"
            aria-label={t`Nuovo`}
            title={t`Nuovo`}
            onClick={() => setNewBotDialogOpen(true)}
          >
            <Plus className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            icon
            data-testid="top-search"
            className="no-drag"
            aria-label={t`Cerca bot e squadre`}
            title={t`Cerca bot e squadre`}
            onClick={() => openSidebarFor(layout, true)}
          >
            <Search className="size-4" />
          </Button>
          <SidebarAttentionGroup layout={layout} />
        </div>
      )}
      </div>
    </div>
  )
}

/**
 * OA1 (fase onboarding-a): il caricamento del primo avvio. Il daemon sta
 * decidendo se serve la guida (e, se è il caso, creando il bot principale):
 * la finestra non mostra né la chat vuota né un «Bot» prematuro. Stile della
 * finestra App di oggi: fondo tenue, niente bordi.
 * OBV6.2 (fase onboarding-b-dal-vivo): al mount lo splash mette un
 * MARCATORE che RESTA (documentElement.dataset.bootSplashSeen) — la sonda
 * G8-1a controlla il marcatore invece di inseguire lo splash, che dura
 * pochissimo: era una gara di tempi della sonda, non un difetto del prodotto.
 * W2 (fase avvio-finestra): il caricamento DICE cosa sta succedendo — la riga
 * «Homun si sta aprendo», «Aggiorno il motore alla versione
 * nuova…» quando il main sa del riavvio per aggiornamento (boot:status), e
 * dopo 20 s senza connessione «Ci sta mettendo più del solito» col bottone
 * «Riprova» (boot:retry) che rifà la connessione riavviando il daemon se non
 * c'è. MAI una finestra vuota senza testo. Il modello puro (che riga, quando
 * l'avviso) sta in lib/boot-splash-model.ts.
 */
function BootSplash() {
  useEffect(() => {
    document.documentElement.dataset.bootSplashSeen = '1'
  }, [])
  const startedAt = useRef(Date.now())
  // il conteggio dei 20 s riparte dall'ULTIMO «Riprova», non dal mount
  const lastRetryAt = useRef<number | null>(null)
  const [info, setInfo] = useState<BootStatusInfo>({ connected: false, restartingForUpdate: false })
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    let alive = true
    const poll = (): void => {
      void api.bootStatus()
        .then((s) => { if (alive) setInfo({ connected: s.connected, restartingForUpdate: s.restartingForUpdate }) })
        .catch(() => undefined)
    }
    poll()
    const t = setInterval(() => {
      poll()
      setNow(Date.now())
    }, 1_000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [])
  const view = bootSplashView(info, now - (lastRetryAt.current ?? startedAt.current))
  const onRetry = (): void => {
    lastRetryAt.current = Date.now()
    setNow(Date.now())
    void api.bootRetry().catch(() => undefined)
  }
  return (
    <div className="flex h-screen w-screen flex-col items-center justify-center gap-6 bg-background text-foreground" data-testid="boot-splash">
      {/* the face of the main bot, in Homun's green: it blinks slowly while the app opens */}
      <svg className="mb-1" width="120" height="120" viewBox="0 0 20 20" aria-hidden="true" data-testid="boot-splash-mark">
        <path d="M1 10Q1 1 10 1Q19 1 19 10V15Q19 18 16 18H4Q1 18 1 15Z" fill="#157A6E" />
        <g className="bot-blink" fill="#FFFDFC" style={{ transformOrigin: '10px 9.7px' }}>
          <rect x="5.825" y="6.85" width="2.45" height="5.7" rx="1.225" />
          <rect x="11.725" y="6.85" width="2.45" height="5.7" rx="1.225" />
        </g>
      </svg>
      <div className="flex flex-col items-center gap-3">
        <span className="flex items-center gap-3">
          <WorkingDots />
          <Text size="chat" tone="muted" shrink={false} data-testid="boot-splash-line">
            {view.line === 'updating'
              ? <Trans>Aggiorno il motore alla versione nuova…</Trans>
              : <Trans>Homun si sta aprendo</Trans>}
          </Text>
        </span>
        {view.slow && (
          <>
            <Text size="caption" tone="muted" shrink={false}><Trans>Ci sta mettendo più del solito</Trans></Text>
            <Button variant="secondary" size="sm" data-testid="boot-splash-retry" onClick={onRetry}><Trans>Riprova</Trans></Button>
          </>
        )}
      </div>
    </div>
  )
}
