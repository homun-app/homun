import { useCallback, useEffect, useRef, useState } from 'react'

import { useLingui, Trans } from '@lingui/react/macro'
import { api, useStore } from '../store'
import { useBotInfo } from '../bot/use-bot'
import { ipcErrorMessage } from '../lib/ipc-error'
import { Button } from './ui/button'
import { Bot } from '../bot/Bot'
import { Dialog, DialogContent, DialogTitle } from './ui/dialog'
import { Input } from './ui/input'
import { Row } from './ui/row'
import { Stack } from './ui/stack'
import { CornerUpLeft, Maximize2, Minimize2, PictureInPicture2 } from './ui/glyphs'
import { Icon } from './ui/icon'
import { ScreenBar, ScreenFrame, ScreenPlace, ScreenStill } from './ui/screen'
import { PanelButton, PanelIcon } from './ui/side-panel'
import type RFB from '@novnc/novnc'
import type { ScreenStatus } from '../../../shared/types'
import { Text } from './ui/text'
import { BoxNetworkNotice } from './BoxNetworkNotice'

const CONNECT_TIMEOUT_MS = 15_000

export type ScreenControlAction = 'none' | 'take' | 'stop-and-take' | 'done'
export type ScreenController = 'none' | 'panel' | 'pip'

export function isAgentBusyForControl(status: string | null | undefined): boolean {
  return status === 'thinking' || status === 'running' || status === 'paused-for-approval'
}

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

export function activeScreenController(params: {
  pipOpenForAgent: boolean
  panelMode: 'view' | 'control'
  pipMode: 'view' | 'control'
}): ScreenController {
  if (params.pipOpenForAgent) return params.pipMode === 'control' ? 'pip' : 'none'
  return params.panelMode === 'control' ? 'panel' : 'none'
}

export async function startScreenControl(
  agentId: string,
  busy: boolean,
  openControl: () => Promise<void>
): Promise<void> {
  if (busy) await api.interrupt(agentId).catch(() => undefined)
  await openControl()
}

export function DetachedScreen() {
  const { t } = useLingui()
  return (
    <ScreenPlace title={t`Lo schermo è in una finestra a parte`} description={t`Resta sopra le altre app.`}>
      <PanelButton data-testid="bot-screen-restore" onClick={() => void api.pipClose().catch(() => undefined)}>
        <Icon icon={CornerUpLeft} /><Trans>Riporta qui</Trans>
      </PanelButton>
    </ScreenPlace>
  )
}

export function ScreenViewBar({ name, request, busy, onTake, detach }: {
  name: string
  request: boolean
  busy: boolean
  onTake: () => void
  detach: React.ReactNode
}) {
  const { t } = useLingui()
  return (
    <ScreenBar state={request ? 'request' : 'live'}
      label={request ? t`${name} ha bisogno di te` : (
        <Text as="span" title={t`Sola lettura — il bot non vede il tuo cursore`}><Trans>In diretta</Trans></Text>
      )}>
      {detach}
      <PanelButton primary={request} title={busy ? t`Interrompe il lavoro del bot` : undefined} onClick={onTake}>
        {busy ? t`Ferma e prendi il controllo` : t`Prendi il controllo`}
      </PanelButton>
    </ScreenBar>
  )
}

export function BotScreen({ agentId, active = true }: {
  agentId: string
  active?: boolean
}) {
  const { t } = useLingui()
  const agent = useStore((s) => s.agents.find((a) => a.id === agentId))
  const info = useBotInfo(agentId)
  const name = agent?.name ?? t`Bot`
  const busy = isAgentBusyForControl(agent?.status)
  // «control» asked for another bot opens this one to look at
  const [initialMode] = useState<'view' | 'control'>(() => {
    const { mode, controlFor } = useStore.getState().computerPanel
    return mode === 'control' && controlFor === agentId ? 'control' : 'view'
  })
  const pipForMe = useStore((s) => s.pipAgentId === agentId)
  const network = useStore((s) => s.boxRuntime?.network)
  const [mode, setMode] = useState<'view' | 'control'>(pipForMe ? 'view' : initialMode)
  const [phase, setPhase] = useState<'idle' | 'opening' | 'connecting' | 'connected' | 'error'>('idle')
  const [error, setError] = useState('')
  const [refused, setRefused] = useState(false)
  const [status, setStatus] = useState<ScreenStatus | null>(() => useStore.getState().screenStatus[agentId] ?? null)
  const [note, setNote] = useState('')
  const [large, setLarge] = useState(true)
  const [lastImage, setLastImage] = useState<string | null>(null)
  const doneRef = useRef<HTMLButtonElement>(null)
  const rfb = useRef<RFB | null>(null)
  const generation = useRef(0)
  const opening = useRef(false)
  // the browser is known to be off: when the bot turns it on, the screen comes by itself
  const off = useRef(false)
  // the window was hidden while the screen was only being looked at
  const paused = useRef(false)
  const asked = useRef<'view' | 'control'>('view')
  const modeRef = useRef(mode)
  modeRef.current = mode

  // Keep the same noVNC target when switching between the panel and the dialog.
  const target = useRef<HTMLDivElement | null>(null)
  const mount = useCallback((el: HTMLDivElement | null) => {
    if (!el) return
    const node = target.current ?? document.createElement('div')
    node.className = 'h-full'
    target.current = node
    el.appendChild(node)
  }, [])

  const destroy = () => {
    generation.current++
    opening.current = false
    const client = rfb.current
    rfb.current = null
    client?.disconnect()
  }

  // Looking at the page never turns the bot's browser on: only «Open», «Retry» and taking control do.
  const open = async (wanted: 'view' | 'control', launch = wanted === 'control') => {
    if (!target.current?.isConnected || opening.current || useStore.getState().pipAgentId === agentId) return
    destroy()
    const attempt = generation.current
    opening.current = true
    asked.current = wanted
    setLastImage(null)
    setError('')
    setRefused(false)
    setPhase('opening')
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const opened = await (launch ? api.screenOpen(agentId, wanted) : api.screenOpen(agentId, wanted, { noLaunch: true }))
      if (attempt !== generation.current) return
      off.current = !opened
      if (!opened) {
        setPhase('idle')
        return
      }
      setMode(wanted)
      setPhase('connecting')
      const { default: RFB } = await import('@novnc/novnc')
      const el = target.current
      if (!el || attempt !== generation.current) return
      const client = new RFB(el, opened.url, { wsProtocols: ['binary'] })
      rfb.current = client
      client.viewOnly = wanted === 'view'
      client.focusOnClick = wanted === 'control'
      client.scaleViewport = true
      let canvas: HTMLCanvasElement | null = null
      client.addEventListener('connect', () => {
        if (timer) clearTimeout(timer)
        if (rfb.current !== client) return
        canvas = el.querySelector('canvas')
        setLarge(true)
        setPhase('connected')
      })
      client.addEventListener('disconnect', (e) => {
        if (timer) clearTimeout(timer)
        if (rfb.current !== client) return
        rfb.current = null
        // noVNC removes its canvas before disconnect. Never retain user input.
        if (canvas && wanted === 'view') {
          try {
            setLastImage(canvas.toDataURL('image/png'))
          } catch {
            setLastImage(null)
          }
        }
        if ((e as CustomEvent<{ clean?: boolean }>).detail?.clean && canvas) {
          setPhase('idle')
        } else {
          setPhase('error')
          setError(t`La connessione allo schermo si è chiusa`)
        }
      })
      timer = setTimeout(() => {
        if (rfb.current !== client) return
        destroy()
        setRefused(true)
        setPhase('error')
        setError(t`Lo schermo non risponde`)
      }, CONNECT_TIMEOUT_MS)
    } catch (e) {
      if (attempt !== generation.current) return
      setPhase('error')
      // what went wrong is for the log: here, what you see and what you can do
      console.error('screen:', ipcErrorMessage(e))
      setError(t`Lo schermo non si è aperto`)
      setRefused(true)
    } finally {
      if (attempt === generation.current) opening.current = false
    }
  }

  useEffect(() => {
    let current = true
    void api.screenStatus(agentId).then((s) => { if (current) setStatus(s) }).catch(() => undefined)
    const unsubscribe = api.onEvent((e) => {
      if (e.type === 'screen' && e.agentId === agentId) {
        current = false
        setStatus(e.status)
        const started = off.current && e.status.browser === 'running'
        off.current = e.status.browser === 'stopped'
        if (started && !paused.current) void open('view')
      }
    })
    // A screen nobody can see must not keep the bot's browser on. Control stays: the person is in the middle of something.
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (paused.current || asked.current === 'control' || !(rfb.current || opening.current)) return
        paused.current = true
        destroy()
        setPhase('idle')
      } else if (paused.current) {
        paused.current = false
        void open('view')
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    clearControlRequest()
    void open(initialMode)
    return () => {
      current = false
      paused.current = false
      document.removeEventListener('visibilitychange', onVisibility)
      unsubscribe()
      destroy()
    }
  }, [agentId])

  const hadIssue = useRef(false)
  useEffect(() => {
    if (network) { hadIssue.current = true; return }
    if (!hadIssue.current) return
    hadIssue.current = false
    if (phase === 'idle' || phase === 'error') void open('view')
  }, [network])

  const pipRef = useRef(pipForMe)
  useEffect(() => {
    if (pipForMe === pipRef.current) return
    pipRef.current = pipForMe
    if (pipForMe) {
      destroy()
      setLastImage(null)
      setPhase('idle')
      setMode('view')
    } else if (modeRef.current === 'view') {
      void open('view')
    }
  }, [pipForMe])

  // A control request applies to one visit: coming back opens the screen to look at.
  const clearControlRequest = () => {
    const state = useStore.getState()
    if (state.computerPanel.controlFor === agentId) {
      state.setComputerPanel(state.computerPanel.open, state.computerPanel.tab, 'view')
    }
  }
  const release = async () => {
    const attempt = generation.current
    await api.screenRelease(agentId, note.trim() || undefined).catch(() => undefined)
    if (attempt !== generation.current) return
    if (opening.current) destroy()
    setNote('')
    clearControlRequest()
    setMode('view')
    await open('view')
  }
  const detach = async () => {
    if (mode === 'control') {
      await api.screenRelease(agentId).catch(() => undefined)
      clearControlRequest()
    }
    await api.pipOpen(agentId).catch(() => undefined)
  }

  const live = phase === 'connected'
  const controlOffer = screenControlOffer({
    surface: 'panel', pipOpenForAgent: pipForMe, browserConnected: live, mode, busy
  })
  const mine = controlOffer === 'done'
  const expanded = active && live && mine && large
  const request = !!status?.takeoverPending && !mine
  const stopped = phase === 'idle' || (phase === 'error' && status?.browser === 'stopped' && !refused)
  const loading = phase === 'opening' || phase === 'connecting'
  const still = (stopped || !!network) && lastImage
  const detachLabel = mine ? t`Stacca in una finestra: il controllo torna al bot` : t`Stacca in una finestra`
  const detachIcon = <PanelIcon icon={PictureInPicture2} label={detachLabel} testId="bot-screen-detach" onClick={() => void detach()} />
  const done = mine && (
    <Button ref={doneRef} size="sm" className={expanded ? 'no-drag' : 'h-chip rounded-control px-row-gap font-normal'}
      data-testid="bot-screen-done" title={t`Chiude il controllo e torna alla vista`} onClick={() => void release()}>
      <Trans>Ho finito</Trans>
    </Button>
  )
  const noteField = (
    <Input aria-label={t`Nota per ${name}`} placeholder={t`Nota per ${name}: che cosa hai fatto`}
      value={note} onChange={(e) => setNote(e.target.value)} />
  )
  const view = (
    <div ref={mount} data-testid="bot-screen-view" aria-hidden={!mine || !live}
      className={live ? 'h-full min-h-0' : 'invisible absolute inset-0'}
      style={{ pointerEvents: mine && live ? 'auto' : 'none' }}
      onKeyDownCapture={(e) => {
        if (mine && e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          doneRef.current?.focus()
        }
      }}
    />
  )

  if (expanded) {
    return (
      <Dialog open onOpenChange={(open) => { if (!open) setLarge(false) }}>
        <DialogContent full showCloseButton={false} aria-describedby={undefined} className="flex-col"
          onEscapeKeyDown={(e) => {
            if (target.current?.contains(e.target as Node)) {
              e.preventDefault()
              e.stopPropagation()
              doneRef.current?.focus()
            }
          }}>
          <header data-col-head="controllo" className="drag-region h-14 shrink-0 border-b pl-16 pr-4">
            <Row gap="tight" className="h-full pl-page-margin">
              {info && <Bot {...info.avatar} state={info.state} size={22} />}
              <div className="min-w-0 flex-1">
                <DialogTitle>
                  <Text as="span" size="chat" weight="medium" truncate className="block"><Trans>Stai usando tu il computer di {name}</Trans></Text>
                </DialogTitle>
                <Text size="small" tone="muted"><Trans>Il bot è fermo. Ciò che scrivi sullo schermo non passa da lui.</Trans></Text>
              </div>
              <Button variant="ghost" icon className="no-drag" aria-label={t`Riduci nel pannello`} title={t`Riduci nel pannello`} onClick={() => setLarge(false)}>
                <Minimize2 className="size-4" aria-hidden="true" />
              </Button>
              <Button variant="secondary" className="no-drag" title={detachLabel} data-testid="bot-screen-detach" onClick={() => void detach()}>
                <PictureInPicture2 className="size-4" aria-hidden="true" /><Trans>Stacca</Trans>
              </Button>
              {done}
            </Row>
          </header>
          <BoxNetworkNotice />
          <Stack gap="none" align="center" className="min-h-0 flex-1 justify-center overflow-hidden bg-muted p-5">
            <ScreenFrame control className="aspect-4/3 max-h-full max-w-275">{view}</ScreenFrame>
          </Stack>
          <footer className="shrink-0 border-t px-5 py-3">
            <div className="mx-auto max-w-275">{noteField}</div>
          </footer>
        </DialogContent>
      </Dialog>
    )
  }

  const reopen = (label: React.ReactNode): React.ReactNode => <PanelButton onClick={() => void open('view', true)}>{label}</PanelButton>
  return (
    <section aria-label={t`Schermo del bot`} className="relative flex flex-col gap-3">
      <BoxNetworkNotice />
      {pipForMe ? <DetachedScreen /> : <>
        {!live && view}
        {live ? (
          <div className="flex flex-col gap-2">
            <ScreenFrame control={mine}><div className="aspect-4/3">{view}</div></ScreenFrame>
            {mine ? (
              <ScreenBar state="control" label={t`Lo stai usando tu`}>
                <PanelIcon icon={Maximize2} label={t`Ingrandisci`} onClick={() => setLarge(true)} />
                {detachIcon}{done}
              </ScreenBar>
            ) : (
              <ScreenViewBar name={name} request={request} busy={controlOffer === 'stop-and-take'} detach={detachIcon}
                onTake={() => void startScreenControl(agentId, busy, () => open('control'))} />
            )}
          </div>
        ) : still ? (
          <div className="flex flex-col gap-2">
            <ScreenFrame><ScreenStill src={still} /></ScreenFrame>
            <ScreenBar state="last" label={t`Ultima immagine`}>{!network && <>{detachIcon}{reopen(<Trans>Riapri</Trans>)}</>}</ScreenBar>
          </div>
        ) : network && !loading ? null : (
          <ScreenPlace loading={loading}
            title={loading ? t`Mi collego allo schermo` : stopped ? t`${name} non ha niente aperto` : error || t`La connessione allo schermo si è chiusa`}
            description={loading ? undefined : stopped ? t`Lo apre da solo quando gli serve.` : t`${name} può essere ancora al lavoro.`}>
            {!loading && (stopped ? reopen(<Trans>Apri</Trans>) : <PanelButton onClick={() => void open(mode, true)}><Trans>Riprova</Trans></PanelButton>)}
          </ScreenPlace>
        )}
        {live && mine && noteField}
      </>}
    </section>
  )
}
