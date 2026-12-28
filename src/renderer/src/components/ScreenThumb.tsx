import { useEffect, useRef, useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { PictureInPicture2 } from 'lucide-react'
import { api, useStore } from '../store'
import { ScreenBar, ScreenFrame, ScreenPlace, ScreenStill } from './ui/screen'
import { DetachedScreen, ScreenViewBar, isAgentBusyForControl, startScreenControl } from './BotScreen'
import { Button } from './ui/button'
import { PanelScreen } from './ui/side-panel'
import { ScreenThumbController, type ThumbPhase, type ThumbRfb } from './screen-thumb'

export function ScreenThumb({
  agentId,
  browserRunning,
  onDetach,
  mini,
  onOpen
}: {
  agentId: string
  browserRunning: boolean
  /** only the live picture, small, in a row of the team: a click opens the bot */
  mini?: boolean
  onOpen?: () => void
  onDetach?: () => void
}) {
  const { t } = useLingui()
  const holder = useRef<HTMLDivElement | null>(null)
  const [phase, setPhase] = useState<ThumbPhase>('idle')
  const [lastImage, setLastImage] = useState<string | null>(null)
  const [windowVisible, setWindowVisible] = useState(true)
  const panelTab = useStore((s) => s.panelTab)
  const pipAgentId = useStore((s) => s.pipAgentId)
  const controller = useRef<ScreenThumbController | null>(null)

  useEffect(() => {
    const onVis = () => setWindowVisible(document.visibilityState === 'visible')
    setWindowVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  const lastCanvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const c = new ScreenThumbController({
      openScreen: () => api.screenOpen(agentId, 'view', { peek: true }),
      createRfb: async (el, url, wsProtocols) => {
        const { default: RFB } = await import('@novnc/novnc')
        return new RFB(el as HTMLElement, url, { wsProtocols }) as unknown as ThumbRfb
      },
      captureImage: (el) => {
        const canvas = (el as HTMLElement | null)?.querySelector('canvas') ?? lastCanvasRef.current
        try {
          return canvas ? canvas.toDataURL('image/png') : null
        } catch {
          return null
        }
      },
      element: () => holder.current,
      schedule: (fn, ms) => {
        const id = setTimeout(fn, ms)
        return () => clearTimeout(id)
      },
      onPhase: (p, img) => {
        setPhase(p)
        setLastImage(img)
        lastCanvasRef.current = p === 'connected' ? holder.current?.querySelector('canvas') ?? null : null
      }
    })
    controller.current = c
    return () => {
      controller.current = null
      c.destroy()
    }
  }, [agentId])

  useEffect(() => {
    controller.current?.onFacts({
      browserRunning,
      activityTabVisible: true,
      windowVisible,
      computerTabOpen: panelTab === 'computer',
      pipOpen: pipAgentId === agentId
    })
  }, [browserRunning, windowVisible, panelTab, pipAgentId, agentId])

  useEffect(() => {
    const off = api.onEvent((e) => {
      if (e.type === 'screen' && e.agentId === agentId) {
        controller.current?.browserStateChanged(e.status.browser === 'running')
      }
    })
    return off
  }, [agentId])

  const agent = useStore((s) => s.agents.find((a) => a.id === agentId))
  const request = useStore((s) => !!s.screenStatus[agentId]?.takeoverPending)
  const busy = isAgentBusyForControl(agent?.status)
  const openScreen = (mode: 'view' | 'control') => {
    const state = useStore.getState()
    if (state.activeId !== agentId || state.pipAgentId === agentId) return
    state.setComputerPanel(true, 'screen', mode)
    state.openBotTab('computer')
  }
  const live = phase === 'connected'
  if (mini) return (
    <PanelScreen live={live} label={t`Apri il lavoro di ${agent?.name ?? t`Bot`}`} onOpen={onOpen} detachLabel={t`Stacca in una finestra`} onDetach={onDetach}>
      <div ref={holder} aria-hidden="true" style={{ pointerEvents: 'none' }} className="absolute inset-0" />
    </PanelScreen>
  )
  const still = phase === 'last' && lastImage
  const detach = (
    <Button variant="ghost" size="sm" icon data-testid="bot-computer-thumb-detach"
      aria-label={t`Stacca in una finestra`} title={t`Stacca in una finestra`}
      onClick={(e) => {
        e.stopPropagation()
        if (onDetach) onDetach()
        else void api.pipOpen(agentId).catch(() => undefined)
      }}>
      <PictureInPicture2 className="size-4" aria-hidden="true" />
    </Button>
  )

  return (
    <ScreenFrame testId="bot-computer-thumb" className={live || still ? 'w-full' : 'w-full border-0'}
      onClick={(e) => { if ((e.target as Element).closest('button')) e.stopPropagation() }}>
      <div ref={holder} aria-hidden="true" style={{ pointerEvents: 'none' }}
        className={live ? 'aspect-48/29' : 'invisible absolute inset-0'} />
      {pipAgentId === agentId ? <DetachedScreen /> : live ? (
        <ScreenViewBar name={agent?.name ?? t`Bot`} request={request} busy={busy} detach={detach}
          onTake={() => void startScreenControl(agentId, busy, async () => openScreen('control'))} />
      ) : still ? (
        <>
          <ScreenStill src={still} />
          <ScreenBar state="last" label={<Trans>Non è più in diretta</Trans>}>
            {detach}
            <Button variant="secondary" className="px-nav-inset" onClick={() => openScreen('view')}><Trans>Apri</Trans></Button>
          </ScreenBar>
        </>
      ) : (
        <>
          <ScreenPlace loading={phase === 'connecting'}
            title={phase === 'connecting' ? t`Mi collego allo schermo` : t`Il bot non ha uno schermo aperto`}>
            {phase === 'idle' && (
              <Button variant="secondary" data-testid="bot-computer-thumb-open" onClick={() => openScreen('view')}>
                <Trans>Apri lo schermo</Trans>
              </Button>
            )}
          </ScreenPlace>
          <div className="absolute right-2 top-2">{detach}</div>
        </>
      )}
    </ScreenFrame>
  )
}
