// La scelta di icona e colore collegata alla squadra: ogni clic si vede e si salva subito, e il segno
// cambia dappertutto quando il motore ha scritto. Se non riesce, il pannello lo dice e torna com'era.
import type { ReactElement, ReactNode } from 'react'
import { useLingui } from '@lingui/react/macro'
import type { GroupInfo } from '../../../shared/types'
import { useStore } from '../store'
import { saveLook, useLookSaving } from '../lib/team-look-saves'
import { TeamLookButton, TeamLookPicker, type TeamLook as Look } from './ui/team-look'

/** Senza `children` si apre dal segno della squadra. */
export function TeamLook({ group, align, children }: { group: GroupInfo; align?: 'start' | 'end'; children?: ReactElement }): ReactNode {
  const { t } = useLingui()
  // una squadra eliminata può lasciare il suo numero a una nuova
  const team = `${group.id}/${group.createdAt}`
  const { picked, failed } = useLookSaving(team)
  const look = { icon: group.icon, color: group.color, ...picked }
  const save = (next: Look): void => { void saveLook(team, next, (choice) => useStore.getState().groupUpdate(group.id, choice)) }
  return (
    <TeamLookPicker {...look} align={align} onChange={save} error={failed && t`Non riesco a salvare la scelta. Riprova.`}>
      {children ?? <TeamLookButton {...look} />}
    </TeamLookPicker>
  )
}
