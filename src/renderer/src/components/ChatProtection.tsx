import { useEffect, useState } from 'react'
import { Trans } from '@lingui/react/macro'
import { api } from '../store'
import { Button } from './ui/button'
import { Text } from './ui/text'

type State = Awaited<ReturnType<typeof api.chatProtection>>

export function ChatProtection() {
  const [state, setState] = useState<State | null>(null)
  useEffect(() => {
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
  return (
    <section className="flex flex-col gap-2" data-testid="chat-protection" aria-live="polite">
      <Text as="h3" weight="medium"><Trans>Protezione delle chat</Trans></Text>
      {state === 'active' ? (
        <Text size="small" tone="ok"><Trans>Messaggi personali e delle squadre cifrati. Conserva la chiave di recupero separatamente.</Trans></Text>
      ) : (
        <Text size="small" tone="muted"><Trans>Cifra i messaggi personali e delle squadre, anche precedenti, su questo profilo. La ricerca rimane sul dispositivo.</Trans></Text>
      )}
      <Text size="small" tone="muted"><Trans>Allegati, metadati, attività, memoria, registri e copie precedenti possono contenere testo in chiaro.</Trans></Text>
      {state && state !== 'active' && state !== 'unavailable' && (
        <>
          <Text size="small"><Trans>Salva la chiave su un supporto separato e riaprila per verificarla. Se perdi sia la chiave sia l’accesso al dispositivo, perderai le chat.</Trans></Text>
          {state === 'cancelled' && <Text size="small" tone="muted"><Trans>Operazione annullata. Il file appena salvato non protegge nessuna chat. Al prossimo tentativo crea un nuovo file.</Trans></Text>}
          {state === 'location' && <Text size="small" tone="destructive"><Trans>Scegli una posizione esterna al profilo.</Trans></Text>}
          {state === 'failed' && <Text size="small" tone="destructive"><Trans>Protezione non attivata. Verifica il portachiavi e riprova con un nuovo file.</Trans></Text>}
          <Button className="self-start" variant="secondary" disabled={state === 'busy'} onClick={enable}>
            {state === 'busy' ? <Trans>Attendi la verifica…</Trans> : <Trans>Prepara la chiave</Trans>}
          </Button>
        </>
      )}
      {state === 'unavailable' && <Text size="small" tone="destructive"><Trans>Stato della protezione non disponibile.</Trans></Text>}
    </section>
  )
}
