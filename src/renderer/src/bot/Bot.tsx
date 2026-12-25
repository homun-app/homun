import { useEffect, useRef, useState } from 'react'
import { useLingui } from '@lingui/react'
import type { BotColor, BotFamily } from '../../../shared/types'
import { gazeFrom, subscribePointer } from './pointer'
import { onBotsVisibility, useReducedMotion } from './motion'
import { botAriaLabel, type BotState } from './bot-state'

export type { BotFamily, BotColor } from '../../../shared/types'

export interface BotProps {
  family: BotFamily
  /** il colore come TOKEN ('c3' → var(--bot-soft-c3)): mai nomi CSS nel database */
  color: BotColor
  primary?: boolean
  state: BotState
  size?: number
  /** la mascotte segue il puntatore (false nella sidebar e nelle card) */
  still?: boolean
  track?: boolean
  /** bot offline: spento e stato forzato a idle */
  dimmed?: boolean
  /** nome per l'aria-label ("Nanna, sta pensando"); assente = decorativa */
  label?: string
}

// Keep the persisted family keys independent of the artwork.
const shapes: Record<BotFamily, string> = {
  'h-creature': 'M1 10Q1 1 10 1Q19 1 19 10V15Q19 18 16 18H4Q1 18 1 15Z',
  'h-robo': 'M1 8Q1 3 6 3H14Q19 3 19 8V12Q19 17 14 17H6Q1 17 1 12Z',
  'h-device': 'M1 15Q1 2 15 2Q19 2 19 6V14Q19 18 15 18H4Q1 18 1 15Z',
  'jelly': 'M1 10Q1 1 10 1Q19 1 19 10Q19 19 10 19Q1 19 1 10Z',
  'pixel': 'M6 2Q10-1 14 2L19 8Q20.5 10 19 12L14 18Q10 21 6 18L1 12Q-.5 10 1 8Z'
}

export function Bot({ family, color, primary = false, state: stateProp, size = 120, track = true, still = false, dimmed = false, label }: BotProps) {
  const ref = useRef<SVGSVGElement>(null)
  const reduced = useReducedMotion()
  const { i18n } = useLingui()
  const [look, setLook] = useState({ x: 0, y: 0 })
  // il movimento ridotto spegne anche lo sguardo, non solo le animazioni CSS
  const follow = !still && track && !reduced && !dimmed

  useEffect(() => {
    if (!follow) return
    // un solo listener condiviso (pointer.ts): qui si legge la posizione e si
    // calcola lo sguardo con la formula di Lovable
    return subscribePointer((p) => {
      const el = ref.current
      if (!el) return
      const r = el.getBoundingClientRect()
      setLook(gazeFrom(r.left + r.width / 2, r.top + r.height / 2, p.x, p.y))
    })
  }, [follow])

  useEffect(onBotsVisibility, [])

  const state: BotState = dimmed ? 'idle' : stateProp
  const brand = primary && color === 'c3'
  const wrap = `bot ${still ? 'bot-still ' : ''}bot--${family} bot--${state}${dimmed ? ' bot--dimmed' : ''}`

  return (
    <div
      className={wrap}
      style={{ width: size, height: size }}
      role={label ? 'img' : undefined}
      aria-label={label ? i18n.t(botAriaLabel(label, state)) : undefined}
      aria-hidden={label ? undefined : true}
    >
      {state === 'waiting' && <span className="bot-attn" />}
      <svg ref={ref} viewBox="0 0 20 20" width={size} height={size} className="bot-svg">
        <path d={shapes[family]} fill={brand ? 'var(--bot-main)' : `var(--bot-soft-${color})`} />
        <g transform={follow ? `translate(${look.x / 5} ${look.y / 5})` : undefined}>
          <g className="bot-eyes" fill={brand ? 'var(--bot-main-ink)' : 'var(--bot-ink)'}>
            <rect x="5.825" y="6.85" width="2.45" height="5.7" rx="1.225" />
            <rect x="11.725" y="6.85" width="2.45" height="5.7" rx="1.225" />
          </g>
        </g>
      </svg>
    </div>
  )
}
