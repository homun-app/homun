import { useCallback, useEffect, useRef, useState } from 'react'

import { useLingui, Trans } from '@lingui/react/macro'
import { CornerUpLeft, Maximize2, Minimize2, PictureInPicture2, X } from 'lucide-react'
import { api, useStore } from '../store'
import { useBotInfo } from '../bot/use-bot'
import { ipcErrorMessage } from '../lib/ipc-error'
import { Button } from './ui/button'
import { Bot } from '../bot/Bot'
import { Dialog, DialogContent, DialogTitle } from './ui/dialog'
import { Input } from './ui/input'
import { Row } from './ui/row'
import { Stack } from './ui/stack'
import { ScreenBar, ScreenFrame, ScreenPlace, ScreenStill } from './ui/screen'
import { THUMB_LAST_IMAGE_MS } from './screen-thumb'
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

export function DetachedScreen({ close }: { close?: React.ReactNode }) {
  const { t } = useLingui()
  return (
    <ScreenPlace title={t`Lo schermo è in una finestra a parte`} description={t`Resta sopra le altre app.`}>
      <Button variant="secondary" size="sm" data-testid="bot-screen-restore" onClick={() => void api.pipClose().catch(() => undefined)}>
        <CornerUpLeft className="size-4" aria-hidden="true" /><Trans>Riporta qui</Trans>
      </Button>
      {close}
    </ScreenPlace>
  )
}

export function ScreenViewBar({ name, request, busy, onTake, detach, close }: {
  name: string
  request: boolean
  busy: boolean
  onTake: () => void
  detach: React.ReactNode
  close?: React.ReactNode
}) {
  const { t } = useLingui()
  return (
    <ScreenBar state={request ? 'request' : 'live'}
      label={request ? t`${name} ti chiede di intervenire` : (
        <Text as="span" title={t`Sola lettura — il bot non vede il tuo cursore`}><Trans>In diretta</Trans></Text>
      )}>
      {detach}
      <Button size="sm" className="px-nav-inset" variant={request ? 'primary' : 'secondary'}
        title={busy ? t`Interrompe il lavoro del bot` : undefined} onClick={onTake}>
        {busy ? t`Ferma e prendi il controllo` : t`Prendi il controllo`}
      </Button>
      {close}
    </ScreenBar>
  )
}

export function BotScreen({ agentId, onClose, inPanel = false, active = true }: {
  agentId: string
  onClose?: () => void
  inPanel?: boolean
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

  useEffect(() => {
    if (!lastImage) return
    const id = setTimeout(() => setLastImage(null), THUMB_LAST_IMAGE_MS)
    return () => clearTimeout(id)
  }, [lastImage])

  const destroy = () => {
    generation.current++
    opening.current = false
    const client = rfb.current
    rfb.current = null
    client?.disconnect()
  }

  const open = async (wanted: 'view' | 'control') => {
    if (!target.current?.isConnected || opening.current || useStore.getState().pipAgentId === agentId) return
    destroy()
    const attempt = generation.current
    opening.current = true
    setLastImage(null)
    setError('')
    setRefused(false)
    setPhase('opening')
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const opened = await api.screenOpen(agentId, wanted)
      if (attempt !== generation.current) return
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
          setError(t`La connessione allo schermo si è chiusa.`)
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
      setError(ipcErrorMessage(e))
      setRefused(true)
    } finally {
      if (attempt === generation.current) opening.current = false
    }
  }

  useEffect(() => {
    let current = true
    void api.screenStatus(agentId).then((s) => { if (current) setStatus(s) }).catch(() => undefined)
    const off = api.onEvent((e) => {
      if (e.type === 'screen' && e.agentId === agentId) {
        current = false
        setStatus(e.status)
      }
    })
    clearControlRequest()
    void open(initialMode)
    return () => {
      current = false
      off()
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
  const still = stopped && !network && lastImage
  const detachLabel = mine ? t`Stacca in una finestra: il controllo torna al bot` : t`Stacca in una finestra`
  const detachIcon = (
    <Button variant="ghost" size="sm" icon aria-label={detachLabel} title={detachLabel}
      data-testid="bot-screen-detach" onClick={() => void detach()}>
      <PictureInPicture2 className="size-4" aria-hidden="true" />
    </Button>
  )
  const done = mine && (
    <Button ref={doneRef} size="sm" className={expanded ? 'no-drag' : 'px-nav-inset'}
      data-testid="bot-screen-done" title={t`Chiude il controllo e torna alla vista`} onClick={() => void release()}>
      <Trans>Ho finito</Trans>
    </Button>
  )
  const close = !inPanel && (
    <Button variant="ghost" size="sm" icon aria-label={t`Chiudi`} title={t`Chiudi`} onClick={() => { destroy(); onClose?.() }}>
      <X className="size-4" aria-hidden="true" />
    </Button>
  )
  const noteField = (
    <Input aria-label={t`Nota per il bot`} placeholder={t`Nota per il bot, facoltativa: che cosa hai fatto`}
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
            <ScreenFrame control className="aspect-48/29 max-h-full w-full max-w-275">{view}</ScreenFrame>
          </Stack>
          <footer className="shrink-0 border-t px-5 py-3">
            <div className="mx-auto max-w-275">{noteField}</div>
          </footer>
        </DialogContent>
      </Dialog>
    )
  }

  const reopen = <Button variant="secondary" className={still ? 'px-nav-inset' : undefined} onClick={() => void open('view')}><Trans>Apri</Trans></Button>
  const message = pipForMe ? <DetachedScreen close={close} /> : (
    <ScreenPlace title={loading ? t`Mi collego allo schermo` : stopped ? t`Il bot non ha uno schermo aperto` : error || t`Errore di connessione.`}
      description={phase === 'error' && !stopped && t`Il lavoro del bot può essere ancora in corso.`} loading={loading}>
      {stopped ? reopen : !loading && <Button variant="secondary" onClick={() => void open(mode)}><Trans>Riprova</Trans></Button>}
    </ScreenPlace>
  )
  return (
    <section aria-label={t`Schermo del bot`} className={inPanel ? 'panel-edge pb-5' : 'mx-5 mt-3'}>
      <div className="relative">
        {network && <BoxNetworkNotice />}
        {pipForMe ? message : (
          <>
            {!live && view}
            {(live || still) && <ScreenFrame control={live && mine}>
              {live && <div className="aspect-48/29">{view}</div>}
              {still && <ScreenStill src={still} />}
              {live && (mine ? (
                <ScreenBar state="control" label={t`Lo stai usando tu`}>
                  <Button variant="ghost" icon aria-label={t`Ingrandisci`} title={t`Ingrandisci`} onClick={() => setLarge(true)}>
                    <Maximize2 className="size-4" aria-hidden="true" />
                  </Button>
                  {detachIcon}{done}{close}
                </ScreenBar>
              ) : (
                <ScreenViewBar name={name} request={request} busy={controlOffer === 'stop-and-take'}
                  detach={detachIcon} close={close}
                  onTake={() => void startScreenControl(agentId, busy, () => open('control'))} />
              ))}
              {still && <ScreenBar state="last" label={t`Non è più in diretta`}>{detachIcon}{reopen}{close}</ScreenBar>}
              {live && mine && <footer className="px-2 pb-2">{noteField}</footer>}
            </ScreenFrame>}
            {!live && !still && (
              <>
                {!network && message}
                <Row gap="none" className={network ? 'justify-end' : 'absolute right-2 top-2'}>
                  {detachIcon}{done}{close}
                </Row>
              </>
            )}
          </>
        )}
      </div>
    </section>
  )
}
