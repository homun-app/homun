import { useEffect, useRef, useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { X, CornerUpLeft, MousePointer2 } from 'lucide-react'
import type RFB from '@novnc/novnc'
import { followTheme, type UiTheme } from '../theme'
import { api, useStore } from '../store'
import { useBotInfo } from '../bot/use-bot'
import { Bot } from '../bot/Bot'
import { isAgentBusyForControl, screenControlOffer, startScreenControl } from './BotScreen'
import type { ScreenStatus } from '../../../shared/types'
import { Button } from './ui/button'
import { ScreenFrame, ScreenSpinner } from './ui/screen'
import { Stack } from './ui/stack'
import { Row } from './ui/row'
import { Text } from './ui/text'

export const PIP_QUALITY_LEVEL = 6

export const PIP_COMPRESSION_LEVEL = 2

export interface PipViewInitial {
  browserRunning?: boolean
  connected?: boolean
  mode?: 'view' | 'control'
}

export function PipView({ agentId, initial }: { agentId: string; initial?: PipViewInitial }) {
  const { t } = useLingui()
  const agent = useStore((s) => s.agents.find((a) => a.id === agentId))
  useEffect(() => followTheme(() => api.settingsGet<UiTheme>('ui.theme', 'system')), [])
  const info = useBotInfo(agentId)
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

  useEffect(() => {
    if (useStore.getState().agents.length === 0) {
      void Promise.all([
        api.listAgents(),
        api.settingsGet<string | null>('mainAgentId', null).catch(() => null)
      ]).then(([agents, mainAgentId]) => { useStore.setState({ agents, mainAgentId }) }).catch(() => undefined)
    }
    void api.screenStatus(agentId).then(setStatus).catch(() => undefined)
  }, [agentId])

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

  const browserRunning = status?.browser === 'running'
  const [timedOut, setTimedOut] = useState(false)
  const [reconnect, setReconnect] = useState(0)
  useEffect(() => {
    setTimedOut(false)
    if (!browserRunning) {
      setConnected(false)
      if (modeRef.current === 'control') setMode('view')
      return
    }
    let dead = false
    const timer = setTimeout(() => setTimedOut(true), 15_000)
    setConnected(false)
    ;(async () => {
      const opened = await api.screenOpen(agentId, mode, { noLaunch: true })
      if (dead || !opened) {
        if (!dead && mode === 'control') setMode('view')
        return
      }
      const { default: RFBCls } = await import('@novnc/novnc')
      const el = holder.current
      if (dead || !el) return
      const client = new RFBCls(el, opened.url, { wsProtocols: ['binary'] })
      client.viewOnly = mode === 'view'
      client.scaleViewport = true
      client.clipViewport = false
      client.focusOnClick = mode === 'control'
      client.qualityLevel = PIP_QUALITY_LEVEL
      client.compressionLevel = PIP_COMPRESSION_LEVEL
      client.addEventListener('connect', () => {
        if (dead) return
        clearTimeout(timer)
        setTimedOut(false)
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
        setTimeout(() => { if (!dead) setReconnect((n) => n + 1) }, 1_000)
      })
      rfb.current = client
    })().catch(() => {
      if (!dead && mode === 'control') setMode('view')
    })
    return () => {
      clearTimeout(timer)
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
  const takeLabel = controlOffer === 'stop-and-take' ? t`Ferma e prendi il controllo` : t`Prendi il controllo`
  const name = info?.agent.name ?? t`Bot`
  const noDrag = { WebkitAppRegion: 'no-drag' } as React.CSSProperties

  return (
    <ScreenFrame testId="pip-view" role="region" aria-label={t`Schermo di ${name}, finestra staccata`}
      data-view-only={!inControl} control={inControl}
      className="@container flex h-screen w-screen flex-col bg-popover ring-inset">
      <Row gap="none" testId="pip-bar" className="h-11 shrink-0 gap-1 border-b pl-3 pr-label-gap select-none"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}>
        {info && <Bot {...info.avatar} state={info.state} size={18} />}
        <Text as="span" weight="medium" truncate className="flex-1 pl-1">{name}</Text>
        {controlOffer === 'done' && (
          <Button size="sm" data-testid="pip-done" style={noDrag} title={t`Chiude il controllo e torna alla vista`}
            onClick={() => void releaseControl()}>
            <Trans>Ho finito</Trans>
          </Button>
        )}
        {(controlOffer === 'stop-and-take' || controlOffer === 'take') && (
          <Button variant="secondary" size="sm" data-testid="pip-take-control" style={noDrag}
            className="@max-[380px]:w-control @max-[380px]:px-0" title={takeLabel} aria-label={takeLabel} onClick={takeControl}>
            <span className="@max-[380px]:hidden">{takeLabel}</span>
            <span className="hidden @max-[380px]:block"><MousePointer2 className="size-4" aria-hidden="true" /></span>
          </Button>
        )}
        <Button variant="ghost" size="sm" icon data-testid="pip-bring-back" style={noDrag}
          title={t`Riporta in Homun`} aria-label={t`Riporta in Homun`} onClick={bringBack}>
          <CornerUpLeft className="size-4" aria-hidden="true" />
        </Button>
        <Button variant="ghost" size="sm" icon data-testid="pip-close" style={noDrag}
          aria-label={t`Chiudi la finestra`} title={t`Chiudi`} onClick={closePip}>
          <X className="size-4" aria-hidden="true" />
        </Button>
      </Row>
      <div className="relative min-h-0 flex-1" style={noDrag}>
        <div ref={holder} aria-hidden={!inControl} className={connected ? 'absolute inset-0' : 'invisible absolute inset-0'}
          style={{ pointerEvents: inControl ? 'auto' : 'none', cursor: inControl ? 'auto' : undefined }} />
        {(!browserRunning || !connected) && (
          <Stack gap="none" align="center" role="status" className="absolute inset-0 justify-center gap-nav-inset px-3 text-center">
            {!browserRunning ? (
              <>
                {info && <Bot {...info.avatar} state={info.state} size={48} />}
                <Text tone="muted"><Trans>Il bot non ha il browser aperto</Trans></Text>
              </>
            ) : timedOut ? (
              <>
                <Text weight="medium"><Trans>Lo schermo non risponde</Trans></Text>
                <Button variant="secondary" onClick={() => setReconnect((n) => n + 1)}><Trans>Riprova</Trans></Button>
              </>
            ) : (
              <>
                <Text weight="medium"><Trans>Mi collego allo schermo</Trans></Text>
                <ScreenSpinner />
              </>
            )}
          </Stack>
        )}
      </div>
    </ScreenFrame>
  )
}
