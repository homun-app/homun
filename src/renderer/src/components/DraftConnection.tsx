import { Trans } from '@lingui/react/macro'
import { Button } from './ui/button'
import { Text } from './ui/text'

export function DraftConnection({ name, confirm, keep }: { name: string; confirm(): void; keep(): void }) {
  return (
    <div className="flex flex-col gap-2" data-testid="draft-connection">
      <Text role="alert">
        <Trans>Il collegamento originale è cambiato o non è verificabile. Controlla l’account prima di inviare tramite «{name}».</Trans>
      </Text>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={keep} data-testid="draft-keep"><Trans>Mantieni bozza</Trans></Button>
        <Button onClick={confirm} data-testid="draft-confirm"><Trans>Conferma e invia</Trans></Button>
      </div>
    </div>
  )
}
