// One list, one answer: the chat consents for Mac commands that routines still
// use. Until the person answers nothing changes. Nothing at all once settled.
import { useEffect, useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import type { RoutineConsent } from '../../../../shared/types'
import { api, useStore } from '../../store'
import { Button } from '../ui/button'
import { Switch } from '../ui/switch'
import { SettingsGroup } from './SettingsGroup'
import { SettingsNote, SettingsRow } from './SettingsRow'

export function RoutineConsents({ initial, onAnswered }: { initial?: RoutineConsent[]; onAnswered?: () => void }) {
  const { t } = useLingui()
  const agents = useStore((s) => s.agents)
  const [list, setList] = useState<RoutineConsent[]>(initial ?? [])
  const [keep, setKeep] = useState<number[]>([])
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let gone = false
    void api.routineConsents().then(rows => { if (!gone) setList(rows) }).catch(() => undefined)
    return () => { gone = true }
  }, [])
  if (!list.length) return null

  const nameOf = (id: string): string => agents.find(a => a.id === id)?.name ?? id
  const confirm = async (): Promise<void> => {
    setBusy(true)
    setFailed(false)
    try {
      if (!(await api.answerRoutineConsents(list.map(c => c.id), keep)).ok) throw new Error('refused')
      setList(await api.routineConsents())
      setKeep([])
      onAnswered?.()
    } catch { setFailed(true) } finally { setBusy(false) }
  }
  return (
    <div data-testid="routine-consents">
      <SettingsGroup
        label={<Trans>Comandi sul Mac nelle routine</Trans>}
        footer={<Trans>I comandi accesi continuano da soli nelle routine. Per gli altri la routine ti chiede ogni volta. Finché non confermi non cambia niente.</Trans>}
        action={<Button variant="secondary" disabled={busy} data-testid="routine-consents-confirm" onClick={() => void confirm()}><Trans>Conferma</Trans></Button>}
      >
        {list.map(c => {
          const who = c.agentId === null ? t`Tutti i bot` : nameOf(c.agentId)
          const used = c.routines.map(r => `${r.title} (${nameOf(r.agentId)})`).join(', ')
          return (
            <SettingsRow
              key={c.id}
              title={c.target}
              description={used ? <Trans>{who}. Usato da: {used}</Trans> : <Trans>{who}. Nessuna routine l’ha usato finora.</Trans>}
              control={<Switch label={c.target} disabled={busy} checked={keep.includes(c.id)}
                onChange={(on) => setKeep(k => on ? [...k, c.id] : k.filter(id => id !== c.id))} />}
            />
          )
        })}
        {failed && <SettingsNote tone="destructive"><span role="alert"><Trans>Scelta non salvata. Riprova.</Trans></span></SettingsNote>}
      </SettingsGroup>
    </div>
  )
}
