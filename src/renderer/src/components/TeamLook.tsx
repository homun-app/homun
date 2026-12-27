// La scelta di icona e colore collegata alla squadra: ogni clic si vede e si salva subito, e il segno
// cambia dappertutto quando il motore ha scritto. Se non riesce, il pannello lo dice e torna com'era.
import { useState, type ReactElement, type ReactNode } from 'react'
import { useLingui } from '@lingui/react/macro'
import type { GroupInfo } from '../../../shared/types'
import { useStore } from '../store'
import { TeamLookButton, TeamLookPicker, type TeamLook as Look } from './ui/team-look'

/** Salva una scelta alla volta, nell'ordine dei clic: vince l'ultimo. Intanto mostra quello che è stato scelto. */
export function lookSaver(send: (look: Look) => Promise<void>, show: (picked: Look) => void, fail: (failed: boolean) => void): (look: Look) => Promise<void> {
  let queue = Promise.resolve()
  let picked: Look = {}
  let last: Look | undefined
  return (look) => {
    fail(false)
    show((picked = { ...picked, ...look }))
    last = look
    return (queue = queue.then(() => send(look)).catch(() => fail(true)).then(() => {
      if (last === look) show((picked = {}))
    }))
  }
}

/** Senza `children` si apre dal segno della squadra. Vale per una squadra sola: chi la cambia sotto mette la `key`. */
export function TeamLook({ group, align, children }: { group: GroupInfo; align?: 'start' | 'end'; children?: ReactElement }): ReactNode {
  const { t } = useLingui()
  const [picked, show] = useState<Look>({})
  const [failed, fail] = useState(false)
  const [save] = useState(() => lookSaver((look) => useStore.getState().groupUpdate(group.id, look), show, fail))
  const look = { icon: group.icon, color: group.color, ...picked }
  return (
    <TeamLookPicker {...look} align={align} onChange={(next) => void save(next)} error={failed && t`Non riesco a salvare la scelta. Riprova.`}>
      {children ?? <TeamLookButton {...look} />}
    </TeamLookPicker>
  )
}
