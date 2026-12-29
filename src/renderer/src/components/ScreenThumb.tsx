import { useEffect, useRef, useState } from 'react'
import { useLingui } from '@lingui/react/macro'
import { api, useStore } from '../store'
import { PanelScreen } from './ui/side-panel'
import { ScreenThumbController, type ThumbPhase, type ThumbRfb } from './screen-thumb'

/** The live picture, small, under the row of who is at work. */
export function ScreenThumb({
  agentId,
  browserRunning,
  onDetach,
  inset,
  onOpen
}: {
  agentId: string
  browserRunning: boolean
  /** it hangs from a portrait, in the row of a team */
  inset?: boolean
  /** a click enters the job */
  onOpen: () => void
  onDetach: () => void
}) {
  const { t } = useLingui()
  const holder = useRef<HTMLDivElement | null>(null)
  const [phase, setPhase] = useState<ThumbPhase>('idle')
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
      onPhase: (p) => {
        setPhase(p)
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

  const name = useStore((s) => s.agents.find((a) => a.id === agentId)?.name) ?? t`Bot`
  return (
    <PanelScreen live={phase === 'connected'} inset={inset} label={t`Apri il lavoro di ${name}`} onOpen={onOpen} detachLabel={t`Stacca in una finestra`} onDetach={onDetach}>
      <div ref={holder} aria-hidden="true" style={{ pointerEvents: 'none' }} className="absolute inset-0" />
    </PanelScreen>
  )
}
