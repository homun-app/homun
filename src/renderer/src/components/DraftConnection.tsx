import { Trans } from '@lingui/react/macro'
import { Button } from './ui/button'
import { Notice } from './ui/notice'

export function DraftConnection({ name, confirm, keep }: { name: string; confirm(): void; keep(): void }) {
  return (
    <Notice
      fill
      tone="warning"
      testId="draft-connection"
      description={<Trans>Controlla l’account prima di inviare tramite «{name}».</Trans>}
      action={
        <>
          <Button variant="secondary" onClick={keep} data-testid="draft-keep"><Trans>Mantieni bozza</Trans></Button>
          <Button onClick={confirm} data-testid="draft-confirm"><Trans>Conferma e invia</Trans></Button>
        </>
      }
    >
      <Trans>Il collegamento originale è cambiato o non è verificabile.</Trans>
    </Notice>
  )
}
