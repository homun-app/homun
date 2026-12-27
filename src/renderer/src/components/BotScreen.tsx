// Fase 19a (V4): il pannello dello SCHERMO del bot — la vista dal vivo del
// desktop nel box (il display Xvfb col browser headful), in sola lettura di
// default, con la presa di controllo dell'utente. Il client è la classe RFB
// di noVNC (1.7.0, MPL-2.0) usata direttamente nel renderer, senza iframe:
// si collega al ponte WebSocket del daemon con una capability MONOUSO.
// Stati visibili: connessione, connesso, «Il bot non ha uno schermo aperto»
// (con Apri), errore (con Riprova); se entro 15 s non arriva `connect` si
// mostra l'errore, non un riquadro nero.
//
// Fase design (DS4, con la barra di sinistra): il pannello ai token di DS1 —
// cambia soltanto COME SI VEDE. Il titolo del blocco è text-body 500 e lo
// stato sotto un metadato (text-caption grigio); i comandi passano dal pezzo
// Button (da 32, text-body, col raggio dei controlli); «Chiudi» è un'icona
// lucide e non più il carattere «✕»; i campi sono alti 36. Resta scritto a
// mano UN solo bottone, «Ho finito»: ha il colore del bot, e Button non ha
// una variante per lui — prende però le classi del pezzo (buttonVariants).
import { useEffect, useRef, useState } from 'react'
// U8 correzione #2 (dalla sonda fase-prima-release): noVNC si importa
// DINAMICAMENTE, come già PipView e ScreenThumb — l'import STATICO nel
// bundle del renderer principale non si collegava MAI (la connessione si
// chiudeva subito), mentre le viste con l'import dinamico funzionavano

import { useLingui, Trans } from '@lingui/react/macro'
import { PictureInPicture2, X } from 'lucide-react'
import { api, useStore } from '../store'
import { useBotInfo } from '../bot/use-bot'
import { ipcErrorMessage } from '../lib/ipc-error'
import { Button, buttonVariants } from './ui/button'
import { cn } from '../lib/utils'
import type RFB from '@novnc/novnc'
import type { ScreenStatus } from '../../../shared/types'
import { Text } from './ui/text'
import { BoxNetworkNotice } from './BoxNetworkNotice'

/** I 15 s entro cui deve arrivare `connect`, o si mostra l'errore. */
const CONNECT_TIMEOUT_MS = 15_000

/**
 * R10 (fase ritocchi-beta31): logica di stato del controllo dello schermo,
 * PURA e condivisa tra scheda Computer (BotScreen) e finestra staccata (PipView).
 * Un solo controllore alla volta: finché la PiP del bot è aperta, il controllo
 * vive solo nella PiP e la scheda Computer non lo offre.
 */
export type ScreenControlAction = 'none' | 'take' | 'stop-and-take' | 'done'
export type ScreenController = 'none' | 'panel' | 'pip'

/** Il bot sta lavorando e va fermato prima di prendere il controllo? */
export function isAgentBusyForControl(status: string | null | undefined): boolean {
  return status === 'thinking' || status === 'running' || status === 'paused-for-approval'
}

/** Quale azione di controllo offre la vista data, garantendo un solo controllore. */
export function screenControlOffer(params: {
  surface: 'panel' | 'pip'
  pipOpenForAgent: boolean
  browserConnected: boolean
  mode: 'view' | 'control'
  busy: boolean
}): ScreenControlAction {
  const { surface, pipOpenForAgent, browserConnected, mode, busy } = params
  if (surface === 'panel' && pipOpenForAgent) return 'none'
  if (surface === 'pip' && !pipOpenForAgent) return 'none'
  if (mode === 'control') return 'done'
  if (browserConnected && mode === 'view') return busy ? 'stop-and-take' : 'take'
  return 'none'
}

/** Chi sta controllando lo schermo adesso (al più una vista). */
export function activeScreenController(params: {
  pipOpenForAgent: boolean
  panelMode: 'view' | 'control'
  pipMode: 'view' | 'control'
}): ScreenController {
  if (params.pipOpenForAgent) return params.pipMode === 'control' ? 'pip' : 'none'
  return params.panelMode === 'control' ? 'panel' : 'none'
}

/**
 * Avvia la presa di controllo condivisa tra scheda Computer e PiP: se il bot è
 * occupato lo interrompe prima, poi apre la connessione di controllo.
 */
export async function startScreenControl(
  agentId: string,
  busy: boolean,
  openControl: () => Promise<void>
): Promise<void> {
  if (busy) await api.interrupt(agentId).catch(() => undefined)
  await openControl()
}

export function BotScreen({ agentId, onClose, inPanel = false }: { agentId: string; onClose?: () => void; inPanel?: boolean }) {
  const { t } = useLingui()
  const agent = useStore((s) => s.agents.find((a) => a.id === agentId))
  const info = useBotInfo(agentId)
  // il colore del bot per il bordo di controllo (token, mai un colore CSS)
  const color = info ? `var(--bot-${info.avatar.color})` : 'var(--foreground)'
  const busy = isAgentBusyForControl(agent?.status)
  // fase 19b (T1): il modo iniziale lo decide il pannello (la card della
  // presa di controllo lo apre GIÀ in controllo)
  const initialMode = useStore((s) => s.computerPanel.mode)
  const [mode, setMode] = useState<'view' | 'control'>(initialMode)
  // SV5 (fase schermo-vivo): lo schermo di QUESTO bot è in una finestra PiP?
  const pipForMe = useStore((s) => s.pipAgentId === agentId)
  const [phase, setPhase] = useState<'idle' | 'opening' | 'connecting' | 'connected' | 'error'>('idle')
  const [error, setError] = useState('')
  // the screen could not even open: the reason must show, not «nessuno schermo»
  const [refused, setRefused] = useState(false)
  const network = useStore((s) => s.boxRuntime?.network)
  const [status, setStatus] = useState<ScreenStatus | null>(null)
  const [note, setNote] = useState('')
  const holder = useRef<HTMLDivElement | null>(null)
  const rfb = useRef<RFB | null>(null)
  const opening = useRef(false)
  // la fase vista dai listener di noVNC (evita le stale closure)
  const phaseRef = useRef(phase)
  useEffect(() => { phaseRef.current = phase }, [phase])
  // SV5: il modo VISTO dagli effetti (la riapertura dopo la PiP vale solo in vista)
  const modeRef = useRef<'view' | 'control'>(initialMode)
  useEffect(() => { modeRef.current = mode }, [mode])

  const destroy = () => {
    rfb.current?.disconnect()
    rfb.current = null
  }

  const open = async (wanted: 'view' | 'control') => {
    if (opening.current) return
    // SV5: lo schermo di questo bot è in una finestra a parte — la vista
    // grande resta giù finché la PiP non si chiude
    if (useStore.getState().pipAgentId === agentId) return
    opening.current = true
    destroy()
    setError('')
    setRefused(false)
    setPhase('opening')
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      // screen:open avvia il browser del bot (lazy) e torna l'URL con la
      // capability monouso; su bot occupato risponde rpcScreenBotBusy.
      // SV1: senza opts non torna MAI null (il browser lo avvia lui), il
      // controllo del tipo resta per i chiamanti con { peek } / { noLaunch }
      const opened = await api.screenOpen(agentId, wanted)
      if (!opened) {
        setPhase('error')
        setError(t`Il bot non ha uno schermo aperto.`)
        return
      }
      const { url } = opened
      setMode(wanted)
      setPhase('connecting')
      const el = holder.current
      if (!el) return
      const { default: RFB } = await import('@novnc/novnc')
      const client = new RFB(el, url, { wsProtocols: ['binary'] })
      rfb.current = client
      client.viewOnly = wanted === 'view'
      client.scaleViewport = true
      client.addEventListener('connect', () => {
        if (timer) clearTimeout(timer)
        setPhase('connected')
      })
      client.addEventListener('disconnect', (e) => {
        if (timer) clearTimeout(timer)
        rfb.current = null
        // chiusura VOLONTARIA (release o chiusura del pannello): niente errore
        const was = phaseRef.current
        if ((e as CustomEvent<{ clean?: boolean }>).detail?.clean && was === 'connected') {
          setPhase('idle')
        } else if (was === 'connected' || was === 'connecting') {
          setPhase('error')
          setError(t`La connessione allo schermo si è chiusa.`)
        }
      })
      // se entro 15 s non arriva connect: errore, mai un riquadro nero
      timer = setTimeout(() => {
        if (rfb.current) {
          destroy()
          setPhase('error')
          setError(t`Lo schermo non risponde.`)
        }
      }, CONNECT_TIMEOUT_MS)
    } catch (e) {
      setPhase('error')
      // fase 19b (T8.2): niente prefisso grezzo «Error invoking remote method…»
      setError(ipcErrorMessage(e))
      setRefused(true)
    } finally {
      opening.current = false
    }
  }

  // all'apertura del pannello: stato + connessione SUBITO (in vista, o in
  // controllo se l'ha chiesto la card della presa di controllo)
  useEffect(() => {
    void api.screenStatus(agentId).then(setStatus).catch(() => undefined)
    void open(initialMode)
    return () => {
      destroy()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId])

  // lo evento `screen` aggiorna lo stato mostrato (browser, controllo, attesa)
  useEffect(() => {
    const off = api.onEvent((e) => {
      if (e.type === 'screen' && e.agentId === agentId) setStatus(e.status)
    })
    return off
  }, [agentId])

  // the bots' network came back: the screen returns by itself
  const hadIssue = useRef(false)
  useEffect(() => {
    if (network) { hadIssue.current = true; return }
    if (!hadIssue.current) return
    hadIssue.current = false
    if (phaseRef.current === 'idle' || phaseRef.current === 'error') void open('view')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [network])

  // SV5: la PiP di questo bot si apre → la vista grande si SCOLLEGA (la
  // stessa cosa in grande basta una volta); si chiude → la vista torna. La
  // riapertura vale solo in VISTA: se nel frattempo l'utente ha preso il
  // CONTROLLO, il posto è suo
  const pipRef = useRef(pipForMe)
  useEffect(() => {
    if (pipForMe === pipRef.current) return
    pipRef.current = pipForMe
    if (pipForMe) {
      destroy()
      setPhase('idle')
      setMode('view')
    } else if (modeRef.current === 'view') {
      void open('view')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pipForMe])

  // «Ho finito»: chiude il controllo (con l'eventuale nota per il bot) e
  // torna in vista
  const release = async () => {
    try {
      await api.screenRelease(agentId, note.trim() || undefined)
    } catch {
      // anche se la risposta non arriva, il daemon chiude il controllo
    }
    setNote('')
    await open('view')
  }

  const controlOffer = screenControlOffer({
    surface: 'panel',
    pipOpenForAgent: pipForMe,
    browserConnected: phase === 'connected',
    mode,
    busy
  })
  const noScreen = phase === 'idle' || (phase === 'error' && status?.browser === 'stopped' && !refused)
  // G7.2: nel pannello del bot le linee L e R (panel-edge); fuori, il respiro suo di sempre
  const pad = inPanel ? 'panel-edge' : 'px-4'

  return (
    <section
      className={inPanel ? 'flex h-full flex-col overflow-y-auto scroll-thin' : 'mx-5 mt-3 flex flex-col overflow-hidden rounded-surface border bg-card shadow-soft'}
      style={inPanel ? { borderColor: mode === 'control' && phase === 'connected' ? color : undefined } : undefined}
    >
      {/* G7.2 (fase gerarchia pannello): dentro il pannello del bot valgono le sue linee L e R (panel-edge, 20 px):
          il titolo parte da L, l'ultimo bottone finisce su R con lo sfondo che sporge (-mr-3, il padding di Button sm) */}
      <header className={cn('flex items-center justify-between gap-3 border-b border-border py-2', pad)}>
        <div className="min-w-0">
          {/* fase design (DS4): «Schermo del bot» è il TITOLO del blocco, non
              un sopratitolo (prima: 10 px in maiuscoletto, e i maiuscoletti
              non esistono più). Lo stato sotto di lui è un metadato */}
          <Text weight="medium" truncate shrink={false}>
            <Trans>Schermo del bot</Trans>
          </Text>
          {mode === 'control' && phase === 'connected' ? (
            <Text size="caption" weight="medium" truncate shrink={false} style={{ color }}>
              <Trans>Stai controllando lo schermo di {agent?.name ?? ''}</Trans>
            </Text>
          ) : (
            <Text size="caption" tone="muted" truncate shrink={false}>
              {phase === 'connected' || phase === 'connecting'
                ? t`Sola lettura — il bot non vede il tuo cursore`
                : t`Vista dal vivo del computer del bot`}
            </Text>
          )}
        </div>
        <div className={cn('flex items-center gap-2', inPanel && '-mr-3')}>
          {/* SV5: «Stacca» sta SEMPRE accanto ai comandi (anche a browser
              spento: la PiP allora dice che non c'è il browser) — tranne quando
              lo schermo è già nella finestra a parte */}
          {!pipForMe && (
            <Button
              variant="secondary"
              size="sm"
              data-testid="bot-screen-detach"
              title={t`Stacca in una finestra`}
              onClick={() => {
                if (mode === 'control') {
                  void api.screenRelease(agentId).catch(() => undefined).finally(() => void api.pipOpen(agentId).catch(() => undefined))
                  return
                }
                void api.pipOpen(agentId).catch(() => undefined)
              }}
            >
              <PictureInPicture2 className="size-4" aria-hidden="true" />
              <Trans>Stacca</Trans>
            </Button>
          )}
          {/* U9 (fase prima-release) + R10 (fase ritocchi-beta31): in controllo
              «Ho finito» sta QUI, col colore del bot; un solo controllore alla
              volta (quando pipForMe è vero controlOffer è 'none'). */}
          {controlOffer === 'done' && (
            <button
              data-testid="bot-screen-done"
              className={buttonVariants({ size: 'sm' })}
              style={{ background: color }}
              title={t`Chiude il controllo e torna alla vista`}
              onClick={() => { void release() }}
            >
              <Trans>Ho finito</Trans>
            </button>
          )}
          {!pipForMe && phase === 'connected' && mode === 'view' && (
            controlOffer === 'stop-and-take' ? (
              <Button
                variant="secondary"
                size="sm"
                title={t`Interrompe il turno del bot e apre il controllo`}
                onClick={() => { void startScreenControl(agentId, true, () => open('control')) }}
              >
                <Trans>Ferma e prendi il controllo</Trans>
              </Button>
            ) : (
              <Button variant="secondary" size="sm" onClick={() => { void startScreenControl(agentId, false, () => open('control')) }}>
                <Trans>Prendi il controllo</Trans>
              </Button>
            )
          )}
          {!inPanel && (
            // fase design (DS4): un'icona lucide in un bottone tondo da 32 — il
            // ghost solo-icona di Button — al posto del carattere «✕»
            <Button variant="ghost" size="sm" icon aria-label={t`Chiudi`} title={t`Chiudi`} onClick={() => { destroy(); onClose?.() }}>
              <X className="size-4" />
            </Button>
          )}
        </div>
      </header>

      <BoxNetworkNotice />

      {/* il canvas di noVNC vive qui — SPARISCE mentre lo schermo è nella PiP */}
      {pipForMe ? (
        <div className="flex min-h-80 flex-1 flex-col items-center justify-center gap-3 bg-black/40 px-6 text-center">
          <Text tone="muted" shrink={false}>
            <Trans>Lo schermo è in una finestra a parte</Trans>
          </Text>
          <Button
            variant="secondary"
            size="sm"
            data-testid="bot-screen-restore"
            onClick={() => { void api.pipClose().catch(() => undefined) }}
          >
            <Trans>Riporta qui</Trans>
          </Button>
        </div>
      ) : inPanel ? (
        // G7.2: l'immagine è un CONTENUTO — il suo bordo sinistro su L e quello destro su R. Il
        // margine sta sul contenitore: il canvas di noVNC misura il suo bersaglio (holder) e non
        // deve trovarci un padding
        <div className="min-h-0 flex-1 panel-edge">
          <div ref={holder} data-testid="bot-screen-view" className="h-full bg-black/90" />
        </div>
      ) : (
        <div ref={holder} data-testid="bot-screen-view" className="min-h-0 flex-1 bg-black/90" />
      )}

      {mode === 'control' && phase === 'connected' && (
        <footer className={cn('space-y-2 border-t border-border py-3', pad)}>
          <input
            className="h-control w-full rounded-control bg-muted px-3 text-body outline-none placeholder:text-muted-foreground"
            placeholder={t`Nota per il bot (facoltativa): cosa hai fatto…`}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </footer>
      )}

      {!network && (phase === 'opening' || phase === 'connecting') && (
        <p className={cn('border-t border-border py-3 text-center text-caption text-muted-foreground', pad)}>
          <Trans>Connessione allo schermo…</Trans>
        </p>
      )}
      {!network && noScreen && (
        <div className={cn('border-t border-border py-6 text-center', pad)}>
          <Text tone="muted" shrink={false}><Trans>Il bot non ha uno schermo aperto.</Trans></Text>
          <Button variant="secondary" size="sm" className="mt-3" onClick={() => void open('view')}>
            <Trans>Apri</Trans>
          </Button>
        </div>
      )}
      {!network && phase === 'error' && !noScreen && (
        <div className={cn('border-t border-border py-6 text-center', pad)}>
          <p className="text-body text-destructive/90">{error || t`Errore di connessione.`}</p>
          <Button variant="secondary" size="sm" className="mt-3" onClick={() => void open(mode)}>
            <Trans>Riprova</Trans>
          </Button>
        </div>
      )}
      {phase === 'connected' && status?.takeoverPending && (
        <p className={cn('border-t border-border py-2 text-center text-caption text-muted-foreground', pad)}>
          <Trans>Il bot ti sta chiedendo di intervenire sul suo schermo.</Trans>
        </p>
      )}
    </section>
  )
}
