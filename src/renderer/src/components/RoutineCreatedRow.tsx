import { useEffect, useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { Check } from 'lucide-react'
import { api, useStore } from '../store'
import { uiTextOf } from '../lib/ui-text'
import { describeTrigger } from '../../../shared/cron-human'
import type { RoutineInfo, TranscriptEntry } from '../../../shared/types'
import { Button } from './ui/button'
import { ChatCard } from './ui/chat-card'
import { RefreshCw } from './ui/glyphs'
import { Icon } from './ui/icon'
import { Notice } from './ui/notice'
import { Text } from './ui/text'
import { RoutineTzAsk } from './routine-tz-ask'

/**
 * Il piano del clic su «Attiva» (PURO): col fuso orario si attiva subito;
 * senza (o routine sparita) prima si chiede il fuso all'utente.
 */
export function activatePlanOf(routine: { timezone?: string } | null | undefined): 'activate' | 'ask-timezone' {
  return routine && routine.timezone ? 'activate' : 'ask-timezone'
}

// Several creation events can mount together. Share only the pending read.
const pending = new Map<string, Promise<RoutineInfo[]>>()
function routinesOf(agentId: string) {
  const request = pending.get(agentId) ?? api.listRoutines(agentId).finally(() => pending.delete(agentId))
  pending.set(agentId, request)
  return request
}

type Timing = Pick<RoutineInfo, 'schedule' | 'trigger' | 'enabled'>

export function RoutineCreatedRow({ entry, timing }: { entry: TranscriptEntry; timing?: Timing }) {
  const { t, i18n } = useLingui()
  const automation = entry.meta?.automation as { action?: unknown; id?: unknown; name?: unknown; active?: unknown } | undefined
  const routineId = Number(automation?.id)
  const valid = automation?.action === 'create' && Number.isInteger(routineId) && routineId > 0
  const [askTz, setAskTz] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<'activation' | 'check'>()
  const [routine, setRoutine] = useState<Timing | undefined>(timing)
  const settingsOpen = useStore(s => s.settingsOpen)
  const editRoutine = useStore(s => s.editRoutine)
  useEffect(() => {
    if (!valid || timing || settingsOpen || busy) return
    let current = true
    void routinesOf(entry.agentId).then(rows => {
      if (!current) return
      const row = rows.find(r => r.id === routineId)
      setRoutine(row)
      if (row?.enabled) setFailed(undefined)
    }).catch(() => undefined)
    return () => { current = false }
  }, [entry.agentId, routineId, valid, timing, settingsOpen, busy])

  if (!valid) return <Notice>{uiTextOf(entry)}</Notice>
  const name = typeof automation.name === 'string' && automation.name ? automation.name : uiTextOf(entry)
  const active = routine ? !!routine.enabled : automation.active === true
  const trigger = routine?.trigger
  const subtitle = () => {
    if (trigger?.type === 'schedule' && trigger.kind === 'every' && trigger.every === 'week' &&
        trigger.mode === 'at' && !trigger.secondCron && trigger.at?.endsWith(':00')) {
      // 7 January 2024 was a Sunday, the first day in the schedule format.
      const day = new Intl.DateTimeFormat(i18n.locale, { weekday: 'long', timeZone: 'UTC' })
        .format(Date.UTC(2024, 0, 7 + (trigger.weekday ?? 1)))
      const hour = Number.parseInt(trigger.at, 10)
      return t`Routine, ogni ${day} alle ${hour}`
    }
    if (routine && (trigger || routine.schedule)) {
      const when = describeTrigger(trigger, routine.schedule, i18n.locale === 'en' ? 'en' : 'it')
      return t`Routine, ${when}`
    }
    if (active) return t`Routine`
    return routine ? t`Routine in pausa` : t`Routine creata in pausa`
  }
  const activate = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setFailed(undefined)
    try {
      // The time zone may have changed since the card was shown.
      const routines = await api.listRoutines(entry.agentId).catch(() => [])
      const current = routines.find(r => r.id === routineId)
      if (current && activatePlanOf(current) === 'activate') {
        await api.updateRoutine(routineId, { enabled: 1 })
        setRoutine({ ...current, enabled: 1 })
      } else {
        setAskTz(true)
      }
    } catch {
      setFailed('activation')
    } finally {
      setBusy(false)
    }
  }
  // RoutineTzAsk calls onDone on both success and failure.
  const checkActivation = async () => {
    setAskTz(false)
    setBusy(true)
    try {
      const rows = await api.listRoutines(entry.agentId)
      const row = rows.find(r => r.id === routineId)
      setRoutine(row)
      if (!row?.enabled) setFailed('activation')
    } catch {
      setFailed('check')
    } finally {
      setBusy(false)
    }
  }
  return (
    <ChatCard
      inLinea
      icona={RefreshCw}
      titolo={name}
      sottotitolo={subtitle()}
      azioni={
        <>
          {active ? (
            <Text as="span" tone="ok" className="flex items-center gap-1">
              <Icon icon={Check} />
              <Trans>attivata</Trans>
            </Text>
          ) : askTz ? (
            <RoutineTzAsk routineId={routineId} onDone={checkActivation} />
          ) : (
            <Button data-testid="routine-activate" aria-busy={busy} disabled={busy} onClick={activate}>
              <Trans>Attiva</Trans>
            </Button>
          )}
          <Button variant="secondary" data-testid="routine-edit" onClick={() => editRoutine(routineId)}>
            <Trans>Modifica</Trans>
          </Button>
        </>
      }
    >
      {failed && (
        <Notice fill tone="destructive">
          {failed === 'check' ? <Trans>Non riesco a verificare se la routine è attiva.</Trans> : <Trans>Attivazione non riuscita.</Trans>}
        </Notice>
      )}
    </ChatCard>
  )
}
