// One list, one answer: the chat consents for Mac commands that routines still
// use. Until the person answers nothing changes. Nothing at all once settled.
import { useEffect, useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import type { RoutineConsent } from '../../../../shared/types'
import { api, useStore } from '../../store'
import { grantDisplayName } from '../../lib/approval-app'
import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'
import { Text } from '../ui/text'
import { SettingsGroup } from './SettingsGroup'
import { SettingsRow } from './SettingsRow'

export function RoutineConsents({ initial, onAnswered }: { initial?: RoutineConsent[]; onAnswered?: () => void }) {
  const { t, i18n } = useLingui()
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

  const [kept, total] = [keep.length, list.length]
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
        footer={<Trans>I comandi spuntati continueranno da soli nelle routine. Per gli altri la routine ti chiederà ogni volta. Finché non confermi non cambia niente.</Trans>}
      >
        {list.map(c => {
          const who = c.agentId === null ? t`Tutti i bot` : nameOf(c.agentId)
          const used = c.routines.map(r => `${r.title} (${nameOf(r.agentId)})`).join(', ')
          const title = grantDisplayName({ tool: 'comando_mac', target: c.target, scope: null }, i18n.locale === 'en' ? 'en' : 'it')
          return (
            <SettingsRow
              key={c.id}
              title={title}
              description={<>{who} · {used ? <Trans>Usato da: {used}</Trans> : <Trans>Nessuna routine l’ha usato finora</Trans>}</>}
              control={<Checkbox aria-label={title} disabled={busy} checked={keep.includes(c.id)}
                onChange={() => setKeep(k => k.includes(c.id) ? k.filter(id => id !== c.id) : [...k, c.id])} />}
            />
          )
        })}
        <SettingsRow
          title={<Trans>Continueranno nelle routine: {kept} su {total}</Trans>}
          description={failed ? <Text as="span" size="small" tone="destructive" role="alert"><Trans>Scelta non salvata. Riprova.</Trans></Text> : undefined}
          control={<Button size="sm" disabled={busy} data-testid="routine-consents-confirm" onClick={() => void confirm()}><Trans>Conferma</Trans></Button>}
        />
      </SettingsGroup>
    </div>
  )
}
