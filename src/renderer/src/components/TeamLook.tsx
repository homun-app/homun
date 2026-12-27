// La scelta di icona e colore collegata alla squadra: ogni clic si salva subito, e il segno cambia
// dappertutto quando il motore ha scritto. Se non riesce, il pannello lo dice e resta com'era.
import { useState, type ReactElement, type ReactNode } from 'react'
import { useLingui } from '@lingui/react/macro'
import type { GroupInfo } from '../../../shared/types'
import { useStore } from '../store'
import { TeamLookButton, TeamLookPicker, type TeamLook as Look } from './ui/team-look'

/** Senza `children` si apre dal segno della squadra. */
export function TeamLook({ group, align, children }: { group: GroupInfo; align?: 'start' | 'end'; children?: ReactElement }): ReactNode {
  const { t } = useLingui()
  const update = useStore((s) => s.groupUpdate)
  const [failed, setFailed] = useState(false)
  const save = (look: Look): void => {
    setFailed(false)
    update(group.id, look).catch(() => setFailed(true))
  }
  return (
    <TeamLookPicker icon={group.icon} color={group.color} align={align} onChange={save} error={failed && t`Non riesco a salvare la scelta. Riprova.`}>
      {children ?? <TeamLookButton icon={group.icon} color={group.color} />}
    </TeamLookPicker>
  )
}
