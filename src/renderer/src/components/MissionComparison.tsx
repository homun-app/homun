import { MissionDelivery } from './MissionDelivery'
import { useMemo, useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { missionDiff } from '../../../shared/mission-diff'
import type { MissionInfo } from '../../../shared/types/groups'
import { Text } from './ui/text'
import { Button } from './ui/button'
import { Switch } from './ui/switch'

// Use the source selector's positions for the whole list on a collision.
// Numbering only duplicates could collide with a literal label like "1. Data".
export function criterionLabels(criteria: string[]) {
  const names = new Set(criteria.map(c => c.normalize('NFC').replace(/\s+/gu, ' ')))
  return names.size === criteria.length ? criteria : criteria.map((c, i) => (i + 1) + '. ' + c)
}

export function MissionComparison({ info, confirmed, confirm }: {
  info: MissionInfo; confirmed: boolean; confirm?: (checked: boolean) => void
}) {
  const { t } = useLingui()
  const { comparison, result, state } = info
  const reviewing = state === 'review' || state === 'incomplete'
  const [open, setOpen] = useState(!!comparison?.needsReview && reviewing)
  const parts = useMemo(() => open && comparison && result ? missionDiff(comparison.before, result) : [],
    [open, comparison?.before, result])
  const textClass = 'max-h-48 overflow-auto whitespace-pre-wrap wrap-anywhere'
  if (!result) return null
  const labels = comparison ? criterionLabels(info.criteria) : []
  return <div className="flex flex-col gap-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Text size="caption" tone="muted"><Trans>Consegna del coordinatore</Trans></Text>
      {comparison && !comparison.unchanged && <Button size="sm" variant="secondary" aria-expanded={open}
        onClick={() => setOpen(v => !v)}>
        {open ? t`Chiudi confronto` : t`Confronta versioni`}
      </Button>}
    </div>
    {comparison?.unchanged && <Text size="small" tone="muted"><Trans>Testo invariato rispetto alla bozza precedente.</Trans></Text>}
    {info.previous && !comparison && <Text size="small" tone="muted"><Trans>Bozza precedente non disponibile per il confronto.</Trans></Text>}
    {comparison?.needsReview && reviewing && <div role="status" className="flex flex-col gap-1">
      <Text size="small" weight="medium" tone="waiting"><Trans>Possibili modifiche oltre la correzione richiesta</Trans></Text>
      <Text size="small"><Trans>Da conservare</Trans> · {comparison.preserved.map(i => labels[i]).join(' · ')}</Text>
      {comparison.removedNumbers.length > 0 && <Text size="small" tone="destructive">
        <Trans>Valori rimossi o modificati</Trans> · {comparison.removedNumbers.join(' · ')}
      </Text>}
      {comparison.changedEvidence.map(i => <Text key={i} size="small" tone="destructive">
        <Trans>Riferimento perso</Trans> · {labels[i]}
      </Text>)}
    </div>}
    {open && comparison ? <div data-testid="mission-diff" className="grid gap-2">
      <Text size="caption" tone="muted"><Trans>Prima · rimozioni barrate</Trans></Text>
      <Text size="small" className={textClass} tabIndex={0}>{parts.map((p, i) => p.kind === 'removed'
        ? <del key={i}><Text as="span" size="inherit" tone="destructive">{p.text}</Text></del>
        : p.kind === 'same' ? p.text : null)}</Text>
      <Text size="caption" tone="muted"><Trans>Adesso · aggiunte sottolineate</Trans></Text>
      <Text size="small" className={textClass} tabIndex={0}>{parts.map((p, i) => p.kind === 'added'
        ? <ins key={i}><Text as="span" size="inherit" tone="ok">{p.text}</Text></ins>
        : p.kind === 'same' ? p.text : null)}</Text>
    </div> : <MissionDelivery text={result} />}
    {comparison?.needsReview && confirm && (open || confirmed) && <div className="flex items-center justify-between gap-2">
      <Text size="small"><Trans>Ho controllato le differenze</Trans></Text>
      <Switch label={t`Ho controllato le differenze`} checked={confirmed} onChange={confirm} />
    </div>}
    {comparison?.needsReview && confirm && !open && !confirmed &&
      <Text size="small" tone="waiting"><Trans>Apri il confronto e controlla le differenze prima di accettare.</Trans></Text>}
  </div>
}
