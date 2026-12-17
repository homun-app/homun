import { useState } from 'react'
import { Trans } from '@lingui/react/macro'
import type { Agent } from '../../../shared/types'
import { Select } from './ui/select'
import { Text } from './ui/text'
import { api } from '../store'

type Mode = NonNullable<Agent['signupMode']>

export function SignupPermissions({ value = 'ask', onChange, disabled }: {
  value?: Mode
  onChange(mode: Mode): void
  disabled?: boolean
}) {
  return (
    <div className="space-y-1">
      <Text as="label" size="small" shrink={false} className="flex flex-wrap items-center justify-between gap-2">
        <Trans>Iscrizioni web</Trans>
        <Select data-testid="signup-mode" className="w-auto max-w-full"
          disabled={disabled} value={value} onChange={e => onChange(e.target.value as Mode)}>
          <option value="ask"><Trans>Chiedi prima</Trans></option>
          <option value="password"><Trans>Genera e salva la password</Trans></option>
          <option value="free"><Trans>Completa le iscrizioni gratuite</Trans></option>
        </Select>
      </Text>
      {value !== 'ask' && (
        <Text as="p" size="caption" tone="muted" shrink={false}>
          {value === 'free'
            ? <Trans>Indica il sito in chat, ad esempio “Registrami su esempio.it”. Il bot salva la password in Cassaforte e invia solo se verifica la gratuità. Nessun pagamento o consenso facoltativo.</Trans>
            : <Trans>Indica il sito in chat. Il bot salva la nuova password in Cassaforte e chiede prima di inviare.</Trans>}
        </Text>
      )}
    </div>
  )
}

export function SavedSignupPermissions({ agent }: { agent: Agent }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  return <>
    <SignupPermissions value={agent.signupMode} disabled={busy} onChange={async signupMode => {
      setBusy(true)
      setError(false)
      try { await api.updateAgent(agent.id, { signupMode }) }
      catch { setError(true) }
      finally { setBusy(false) }
    }} />
    {error && <Text role="alert" size="caption" tone="destructive" shrink={false}><Trans>Permesso non salvato. Riprova.</Trans></Text>}
  </>
}
