// SV4 (fase schermo-vivo) — LA FINESTRA PiP: la vista dal vivo dello schermo
// del bot in una finestra del Mac che resta sopra le altre app. È un gesto
// ESPLICITO dell'utente: la sua connessione è una vista NORMALE che tiene
// vivo il browser come la scheda Computer (stesso tetto di 30 minuti), MAI
// un'avvio: con il browser spento mostra «Il bot non ha il browser aperto» e
// si collega da sola quando si accende (evento `screen`), aprendo la vista
// con { noLaunch: true }.
//
// U3 (fase prima-release) + R10 (fase ritocchi-beta31): la barra in alto è
// SEMPRE visibile (stile mini-player) con mascotte+nome a sinistra e il
// controllo («Prendi il controllo» / «Ferma e prendi il controllo» / «Ho
// finito» col colore del bot — stessa logica di BotScreen), «Riporta in Homun»
// e «Chiudi» a destra. Solo la barra trascina la finestra; i bottoni e lo
// schermo sotto sono no-drag (ordine di documento FC1). In sola lettura lo
// schermo è viewOnly e senza input; in controllo viewOnly = false, riceve
// mouse e tastiera col fuoco sullo schermo e il cursore normale. Chiudere o
// riportare in Homun durante il controllo rilascia prima il controllo.
import { useEffect, useRef, useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { X, CornerUpLeft } from 'lucide-react'
import type RFB from '@novnc/novnc'
import { followTheme, type UiTheme } from '../theme'
import { api, useStore } from '../store'
import { useBotInfo } from '../bot/use-bot'
import { Bot } from '../bot/Bot'
import { isAgentBusyForControl, screenControlOffer, startScreenControl } from './BotScreen'
import type { ScreenStatus } from '../../../shared/types'
import { Button } from './ui/button'
import { Text } from './ui/text'

/** La qualità della vista PiP: bilanciata (la finestra arriva a 960 px). */
export const PIP_QUALITY_LEVEL = 6

/** La compressione della vista PiP: bilanciata (default noVNC). */
export const PIP_COMPRESSION_LEVEL = 2

/** Stato iniziale per i test di render statico (il prodotto non lo passa mai). */
export interface PipViewInitial {
  browserRunning?: boolean
  connected?: boolean
  mode?: 'view' | 'control'
}

/**
 * La vista della finestra PiP (rotta #/pip/<agentId>, si rende SOLO lei).
 * La finestra si trascina dalla BARRA in alto (unica area drag); «Riporta in
 * Homun» è un gesto solo: se in controllo lo rilascia, poi chiude la PiP,
 * porta la finestra principale in primo piano e apre la scheda Computer del bot.
 */
export function PipView({ agentId, initial }: { agentId: string; initial?: PipViewInitial }) {
  const { t } = useLingui()
  const agent = useStore((s) => s.agents.find((a) => a.id === agentId))
  useEffect(() => followTheme(() => api.settingsGet<UiTheme>('ui.theme', 'system')), [])
  const info = useBotInfo(agentId)
  const color = info ? `var(--bot-${info.avatar.color})` : 'var(--foreground)'
  const busy = isAgentBusyForControl(agent?.status)
  const [status, setStatus] = useState<ScreenStatus | null>(
    initial?.browserRunning ? { browser: 'running', control: initial.mode === 'control', takeoverPending: null } : null
  )
  const [mode, setMode] = useState<'view' | 'control'>(initial?.mode ?? 'view')
  const [connected, setConnected] = useState(initial?.connected ?? false)
  const modeRef = useRef<'view' | 'control'>(mode)
  modeRef.current = mode
  const holder = useRef<HTMLDivElement | null>(null)
  const rfb = useRef<RFB | null>(null)

  // i bot dello store (la finestra PiP ha il suo: qui si caricano per nome,
  // stato occupato e mascotte)
  useEffect(() => {
    if (useStore.getState().agents.length === 0) {
      void Promise.all([
        api.listAgents(),
        api.settingsGet<string | null>('mainAgentId', null).catch(() => null)
      ]).then(([agents, mainAgentId]) => { useStore.setState({ agents, mainAgentId }) }).catch(() => undefined)
    }
    void api.screenStatus(agentId).then(setStatus).catch(() => undefined)
  }, [agentId])

  // lo stato del browser e del bot cambia (eventi `screen` e `status`):
  // la PiP si collega da sola quando il browser si accende e aggiorna `busy`
  useEffect(() => {
    const off = api.onEvent((e) => {
      if (e.type === 'screen' && e.agentId === agentId) setStatus(e.status)
      if (e.type === 'status' && e.agentId === agentId) {
        useStore.setState((s) => ({
          agents: s.agents.map((a) => (a.id === agentId ? { ...a, status: e.status } : a))
        }))
      }
    })
    return off
  }, [agentId])

  // R10: se la finestra staccata viene chiusa dall'esterno (Esc, chiusura OS,
  // «Riporta qui» dalla scheda Computer) mentre è in controllo, il controllo
  // si rilascia subito
  useEffect(() => {
    const onBeforeUnload = (): void => {
      if (modeRef.current === 'control') {
        rfb.current?.disconnect()
        rfb.current = null
        void api.screenRelease(agentId).catch(() => undefined)
      }
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [agentId])

  // la connessione: SOLO se il browser è GIÀ acceso (noLaunch — la PiP non lo
  // avvia mai). In vista è sola lettura (viewOnly = true); in controllo è
  // interattiva (viewOnly = false, fuoco sullo schermo, cursore normale)
  const browserRunning = status?.browser === 'running'
  // un contatore di ricollegamento: lo fa salire la caduta della connessione
  // con il browser ancora acceso (il caso raro: socket caduto, non spento)
  const [reconnect, setReconnect] = useState(0)
  useEffect(() => {
    if (!browserRunning) {
      setConnected(false)
      if (modeRef.current === 'control') setMode('view')
      return
    }
    let dead = false
    setConnected(false)
    ;(async () => {
      const opened = await api.screenOpen(agentId, mode, { noLaunch: true })
      if (dead || !opened) {
        if (!dead && mode === 'control') setMode('view')
        return // spento nel frattempo: aspetta l'evento
      }
      const { default: RFBCls } = await import('@novnc/novnc')
      const el = holder.current
      if (dead || !el) return
      const client = new RFBCls(el, opened.url, { wsProtocols: ['binary'] })
      client.viewOnly = mode === 'view'
      client.scaleViewport = true // tutta la finestra
      client.clipViewport = false
      client.focusOnClick = mode === 'control'
      client.qualityLevel = PIP_QUALITY_LEVEL
      client.compressionLevel = PIP_COMPRESSION_LEVEL
      client.addEventListener('connect', () => {
        if (dead) return
        setConnected(true)
        if (mode === 'control') client.focus()
      })
      client.addEventListener('disconnect', () => {
        if (rfb.current === client) rfb.current = null
        if (dead) return
        setConnected(false)
        if (modeRef.current === 'control') {
          setMode('view')
          return
        }
        // caduta in vista con il browser ancora acceso: UN ritento tra un secondo
        setTimeout(() => { if (!dead) setReconnect((n) => n + 1) }, 1_000)
      })
      rfb.current = client
    })().catch(() => {
      if (!dead && mode === 'control') setMode('view')
    })
    return () => {
      dead = true
      rfb.current?.disconnect()
      rfb.current = null
    }
  }, [agentId, browserRunning, mode, reconnect])

  const takeControl = (): void => {
    void startScreenControl(agentId, busy, async () => {
      setMode('control')
    })
  }

  const releaseControl = async (): Promise<void> => {
    rfb.current?.disconnect()
    rfb.current = null
    try {
      await api.screenRelease(agentId)
    } catch {
      // anche se la risposta non arriva, il daemon chiude il controllo
    }
    setMode('view')
  }

  const bringBack = (): void => {
    if (modeRef.current === 'control') {
      rfb.current?.disconnect()
      rfb.current = null
      setMode('view')
      void api.screenRelease(agentId).catch(() => undefined).finally(() => {
        void api.pipFocusMain(agentId).catch(() => undefined)
      })
      return
    }
    void api.pipFocusMain(agentId).catch(() => undefined)
  }

  const closePip = (): void => {
    if (modeRef.current === 'control') {
      rfb.current?.disconnect()
      rfb.current = null
      setMode('view')
      void api.screenRelease(agentId).catch(() => undefined).finally(() => {
        void api.pipClose().catch(() => undefined)
      })
      return
    }
    void api.pipClose().catch(() => undefined)
  }

  const controlOffer = screenControlOffer({
    surface: 'pip',
    pipOpenForAgent: true,
    browserConnected: browserRunning && connected,
    mode,
    busy
  })
  const inControl = mode === 'control'

  return (
    <div
      data-testid="pip-view"
      data-view-only={inControl ? 'false' : 'true'}
      className="flex h-screen w-screen flex-col overflow-hidden bg-black"
    >
      {/* la barra SEMPRE visibile (stile mini-player): l'UNICA area di
          trascinamento — i bottoni sono no-drag, lo schermo sotto è no-drag
          (ordine di documento FC1) */}
      <div
        data-testid="pip-bar"
        className="flex h-control shrink-0 select-none items-center justify-between gap-2 bg-black/60 px-2 text-white/90"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      >
        <div className="flex min-w-0 items-center gap-2">
          {info ? <Bot {...info.avatar} state={info.state} size={16} label={undefined} /> : null}
          <Text as="span" size="caption" weight="medium" truncate shrink={false}>{info?.agent.name ?? ''}</Text>
        </div>
        <div className="flex shrink-0 items-center gap-1" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
          {controlOffer === 'done' && (
            <Button
              variant="primary"
              size="sm"
              data-testid="pip-done"
              style={{ background: color, WebkitAppRegion: 'no-drag' } as React.CSSProperties}
              title={t`Chiude il controllo e torna alla vista`}
              onClick={() => { void releaseControl() }}
            >
              <Trans>Ho finito</Trans>
            </Button>
          )}
          {controlOffer === 'stop-and-take' && (
            <Button
              variant="secondary"
              size="sm"
              data-testid="pip-take-control"
              style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
              title={t`Interrompe il turno del bot e apre il controllo`}
              onClick={takeControl}
            >
              <Trans>Ferma e prendi il controllo</Trans>
            </Button>
          )}
          {controlOffer === 'take' && (
            <Button
              variant="secondary"
              size="sm"
              data-testid="pip-take-control"
              style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
              onClick={takeControl}
            >
              <Trans>Prendi il controllo</Trans>
            </Button>
          )}
          <button
            type="button"
            data-testid="pip-bring-back"
            className="flex items-center gap-1 rounded-control px-2 py-1 text-caption font-medium text-white/90 transition hover:bg-white/20"
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
            title={t`Riporta in Homun`}
            onClick={bringBack}
          >
            <CornerUpLeft className="size-4" aria-hidden="true" />
            <Trans>Riporta in Homun</Trans>
          </button>
          <button
            type="button"
            data-testid="pip-close"
            aria-label={t`Chiudi`}
            className="grid size-6 place-items-center rounded-control text-white/90 transition hover:bg-white/20"
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
            title={t`Chiudi`}
            onClick={closePip}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>
      {/* lo schermo: no-drag (viene dopo la barra nel documento); in sola
          lettura nessun input (pointer-events none, il bot non vede il cursore);
          in controllo mouse e tastiera attivi con cursore normale */}
      <div className="relative min-h-0 flex-1" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
        <div
          ref={holder}
          aria-hidden={inControl ? undefined : true}
          className="absolute inset-0"
          style={{ pointerEvents: inControl ? 'auto' : 'none', cursor: inControl ? 'auto' : undefined }}
        />
        {!browserRunning && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-background px-6 text-center">
            {info ? (
              <Bot {...info.avatar} state={info.state} size={64} label={info.agent.name} />
            ) : (
              <div className="h-16 w-16" aria-hidden="true" />
            )}
            <Text tone="muted" shrink={false}>
              <Trans>Il bot non ha il browser aperto</Trans>
            </Text>
          </div>
        )}
      </div>
    </div>
  )
}
