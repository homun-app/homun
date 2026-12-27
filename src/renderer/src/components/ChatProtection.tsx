import { useEffect, useState } from 'react'
import { Trans } from '@lingui/react/macro'
import { api } from '../store'
import { Button } from './ui/button'
import { Text } from './ui/text'
import { SettingsGroup } from './settings/SettingsGroup'
import { SettingsNote, SettingsRow } from './settings/SettingsRow'

type State = Awaited<ReturnType<typeof api.chatProtection>>

export function ChatProtection({ initial }: { initial?: State }) {
  const [state, setState] = useState<State | null>(initial ?? null)
  useEffect(() => {
    if (initial) return
    let current = true
    const refresh = () => api.chatProtection('status').then(value => {
      if (current) setState(value)
    }).catch(() => { if (current) setState('unavailable') })
    if (state === null) void refresh()
    const timer = state === 'busy' ? setInterval(refresh, 2000) : undefined
    return () => { current = false; clearInterval(timer) }
  }, [state === 'busy'])
  const enable = async () => {
    setState('busy')
    try { setState(await api.chatProtection('enable')) }
    catch { setState('unavailable') }
  }
  const open = state !== null && state !== 'active' && state !== 'unavailable'
  return (
    <div data-testid="chat-protection" aria-live="polite">
      <SettingsGroup
        label={<Trans>Protezione delle chat</Trans>}
        footer={open ? <Trans>Salva la chiave su un supporto separato e riaprila per verificarla. <Text as="strong" size="small" weight="semibold" tone="foreground">Se perdi sia la chiave sia l’accesso al dispositivo, perdi le chat.</Text></Trans> : undefined}
      >
        <SettingsRow
          title={<Trans>Cifra i messaggi</Trans>}
          description={<Trans>Anche quelli già scritti, personali e delle squadre. Allegati, metadati, attività, memoria, registri e copie precedenti possono restare in chiaro.</Trans>}
          control={open ? (
            <Button variant="secondary" size="sm" disabled={state === 'busy'} onClick={enable}>
              {state === 'busy' ? <Trans>Attendi la verifica…</Trans> : <Trans>Prepara la chiave</Trans>}
            </Button>
          ) : state === 'active' ? <Text size="small" tone="ok"><Trans>Attiva</Trans></Text> : undefined}
        />
        {state === 'active' && <SettingsNote><Trans>Conserva la chiave di recupero in un posto separato.</Trans></SettingsNote>}
        {state === 'cancelled' && <SettingsNote><Trans>Operazione annullata. Il file appena salvato non protegge nessuna chat. Al prossimo tentativo crea un nuovo file.</Trans></SettingsNote>}
        {state === 'location' && <SettingsNote tone="destructive"><Trans>Scegli una posizione esterna al profilo.</Trans></SettingsNote>}
        {state === 'failed' && <SettingsNote tone="destructive"><Trans>Protezione non attivata. Verifica il portachiavi e riprova con un nuovo file.</Trans></SettingsNote>}
        {state === 'unavailable' && <SettingsNote tone="destructive"><Trans>Stato della protezione non disponibile.</Trans></SettingsNote>}
      </SettingsGroup>
    </div>
  )
}
