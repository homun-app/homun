import { ChoiceRow } from './ui/flat-list'
import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import type { Agent, ApprovalsMode } from '../../../shared/types'
import { Select } from './ui/select'
import { Text } from './ui/text'
import { Button } from './ui/button'
import { api } from '../store'
import { cn } from '../lib/utils'
import { SettingsRow, FIELD_ROW_CLS } from './settings/SettingsRow'

export function BotAutonomy({ value, onChange, disabled, onPending }: {
  value: ApprovalsMode
  onChange(mode: ApprovalsMode): void
  disabled?: boolean
  onPending?(pending: boolean): void
}) {
  const [confirm, setPending] = useState(false)
  const setConfirm = (pending: boolean) => { setPending(pending); onPending?.(pending) }
  return (
    <div className="space-y-1">
      <Text as="label" size="small" shrink={false} className="flex flex-wrap items-center justify-between gap-2">
        <Trans>Autonomia</Trans>
        <Select data-testid="bot-autonomy" className="w-auto max-w-full" value={confirm ? 'never' : value}
          disabled={disabled} onChange={e => {
            const next = e.target.value as ApprovalsMode
            setConfirm(next === 'never' && value !== 'never')
            if (next !== 'never') onChange(next)
          }}>
          <option value="ask"><Trans>Chiede prima</Trans></option>
          <option value="auto"><Trans>Approva per me</Trans></option>
          <option value="never"><Trans>Accesso completo</Trans></option>
        </Select>
      </Text>
      <Text size="caption" tone="muted" shrink={false}>
        {confirm || value === 'never'
          ? <Trans>Il bot può agire senza conferma, anche modificando dati. Restano i blocchi e le protezioni obbligatorie.</Trans>
          : value === 'auto'
            ? <Trans>Procede quando può verificare la richiesta. Se ha dubbi, chiede.</Trans>
            : <Trans>Chiede prima delle azioni con effetti esterni, salvo i consensi già dati.</Trans>}
      </Text>
      {confirm && <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={() => setConfirm(false)}><Trans>Annulla</Trans></Button>
        <Button type="button" size="sm" onClick={() => { setConfirm(false); onChange('never') }}><Trans>Conferma accesso completo</Trans></Button>
      </div>}
    </div>
  )
}

export function SavedBotAutonomy({ agent, onSaved }: { agent: Agent; onSaved?: () => void }) {
  const [busy, setBusy] = useState(false)
  const [reset, setReset] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState(false)
  const fallback = agent.defaultApprovalMode ?? 'ask'
  const save = async (approvalMode: ApprovalsMode | null) => {
    setReset(false)
    setBusy(true)
    setError(false)
    try { await api.updateAgent(agent.id, { approvalMode }); onSaved?.() }
    catch { setError(true) }
    finally { setBusy(false) }
  }
  return <div>
    {onSaved ? confirming ? <div role="alert" className="flex flex-col gap-2">
      <Text size="small"><Trans>Il bot può agire senza conferma, anche modificando dati. Restano i blocchi e le protezioni obbligatorie.</Trans></Text>
      <div className="flex flex-wrap justify-end gap-1">
        <Button type="button" size="sm" variant="ghost" autoFocus onClick={() => setConfirming(false)}><Trans>Annulla</Trans></Button>
        <Button type="button" size="sm" disabled={busy} onClick={() => void save('never')}><Trans>Conferma accesso completo</Trans></Button>
      </div>
    </div> : <div className="flex flex-col gap-1">
      {(['ask', 'auto', 'never'] as const).map(mode => {
        const current = (agent.approvalMode ?? fallback) === mode
        return <ChoiceRow key={mode} selected={current} testId={'prompt-mode-' + mode}
          disabled={busy || reset}
          onClick={() => current ? onSaved() : mode === 'never' ? setConfirming(true) : void save(mode)}
          label={mode === 'ask' ? <Trans>Chiede prima</Trans> : mode === 'auto' ? <Trans>Approva per me</Trans> : <Trans>Accesso completo</Trans>}
          description={mode === 'ask' ? <Trans>Chiede prima delle azioni con effetti esterni, salvo i consensi già dati.</Trans>
                : mode === 'auto' ? <Trans>Procede quando può verificare la richiesta. Se ha dubbi, chiede.</Trans>
                : <Trans>Il bot può agire senza conferma, anche modificando dati. Restano i blocchi e le protezioni obbligatorie.</Trans>}
        />
      })}
    </div> : <BotAutonomy value={agent.approvalMode ?? fallback} disabled={busy || (reset && fallback === 'never')} onChange={save} onPending={setConfirming} />}
    {confirming ? null : reset && fallback === 'never' ? <div role="alert">
      <Text size="caption"><Trans>Il bot può agire senza conferma, anche modificando dati. Restano i blocchi e le protezioni obbligatorie.</Trans></Text>
      <Button type="button" size="sm" variant="ghost" onClick={() => setReset(false)}><Trans>Annulla</Trans></Button>
      <Button type="button" size="sm" onClick={() => void save(null)}><Trans>Conferma accesso completo</Trans></Button>
    </div> : agent.approvalMode
      ? <Button type="button" variant="link" size="sm" className={onSaved ? "ms-3" : undefined} disabled={busy} onClick={() => fallback === 'never' ? setReset(true) : void save(null)}>
          {fallback === 'never' ? <Trans>Ripristina accesso completo generale</Trans> : <Trans>Usa impostazione generale</Trans>}
        </Button>
      : onSaved ? null : <Text size="caption" tone="muted"><Trans>Segue le impostazioni generali.</Trans></Text>}
    {error && <Text role="alert" size="caption" tone="destructive" shrink={false}><Trans>Permesso non salvato. Riprova.</Trans></Text>}
  </div>
}

/** The same permission as a row of Settings. Full access, also as the general one, asks before saving. */
export function AutonomyRow({ agent }: { agent: Agent }) {
  const { t } = useLingui()
  const [asking, ask] = useState<'never' | 'general' | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, fail] = useState(false)
  const fallback = agent.defaultApprovalMode ?? 'ask'
  const mode = asking ? 'never' : agent.approvalMode ?? fallback
  const save = async (approvalMode: ApprovalsMode | null) => {
    ask(null)
    setBusy(true)
    fail(false)
    try { await api.updateAgent(agent.id, { approvalMode }) }
    catch { fail(true) }
    finally { setBusy(false) }
  }
  return <SettingsRow title={<Trans>Autonomia</Trans>}
    description={<>
      {!agent.approvalMode && !asking ? <Trans>Segue le impostazioni generali.</Trans>
        : mode === 'never' ? <Trans>Il bot può agire senza conferma, anche modificando dati. Restano i blocchi e le protezioni obbligatorie.</Trans>
        : mode === 'auto' ? <Trans>Procede quando può verificare la richiesta. Se ha dubbi, chiede.</Trans>
        : <Trans>Chiede prima delle azioni con effetti esterni, salvo i consensi già dati.</Trans>}
      {failed && <Text role="alert" size="small" tone="destructive"><Trans>Permesso non salvato. Riprova.</Trans></Text>}
    </>}
    control={asking ? <>
      <Button size="sm" variant="ghost" autoFocus onClick={() => ask(null)}><Trans>Annulla</Trans></Button>
      <Button size="sm" onClick={() => void save(asking === 'never' ? 'never' : null)}><Trans>Conferma accesso completo</Trans></Button>
    </> : <>
      {agent.approvalMode && <Button size="sm" variant="ghost" disabled={busy} onClick={() => fallback === 'never' ? ask('general') : void save(null)}>
        <Trans>Usa impostazione generale</Trans>
      </Button>}
      <Select data-testid="bot-autonomy" aria-label={t`Autonomia`} className={cn(FIELD_ROW_CLS, 'w-auto')} value={mode} disabled={busy}
        onChange={e => { const next = e.target.value as ApprovalsMode; if (next === 'never') ask('never'); else void save(next) }}>
        <option value="ask">{t`Chiede prima`}</option>
        <option value="auto">{t`Approva per me`}</option>
        <option value="never">{t`Accesso completo`}</option>
      </Select>
    </>} />
}
