import { useLingui } from '@lingui/react/macro'
import { SquareTerminal, CircleAlert } from 'lucide-react'
import type { TranscriptEntry } from '../../../shared/types'
import { erroreMotoreBoxDi } from '../lib/ui-text'
import { SystemRow, SystemText } from './DecidedRow'
import { TechDetails } from './ui/tech-details'
import { Notice } from './ui/notice'

export function ToolResultRow({ entry }: { entry: TranscriptEntry }) {
  // K2: useLingui, così la frase del catalogo cambia lingua col resto
  const { t } = useLingui()
  const motore = erroreMotoreBoxDi(entry.meta)
  if (motore) {
    return (
      <div data-testid="tool-result-engine-error">
        <Notice fill tone="destructive">{motore.frase}</Notice>
        {motore.tecnico !== null && <TechDetails testo={motore.tecnico} testId="tool-result-engine-details" />}
      </div>
    )
  }
  return (
    <details>
      <SystemRow icon={entry.meta?.error ? CircleAlert : SquareTerminal}>
        {entry.meta?.error ? t`risultato: errore` : t`risultato`}
      </SystemRow>
      <SystemText text={entry.content} className="max-h-64" />
    </details>
  )
}
