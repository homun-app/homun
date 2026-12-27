// La scelta del modello dopo la prova della chiave: una tendina sola, col
// consigliato per primo. I servizi con centinaia di modelli restano corti:
// «Altri modelli…» apre la ricerca, «Scrivi il nome…» il campo a mano.
import { useId, useState } from 'react'
import { useLingui } from '@lingui/react/macro'
import { ModelPicker } from './ui/ModelPicker'
import { Input } from './ui/input'
import { Select } from './ui/select'
import { Text } from './ui/text'
import { guideModelPills } from '../lib/guide-model-pills'
import { recommendedModel } from '../lib/recommended-model'
import { suggestedOllamaModel } from '../lib/guide-provider-cards'
import type { ModelInfo } from '../../../shared/types'

const CERCA = '\u0000cerca'
const SCRIVI = '\u0000scrivi'

export function GuideModelSelect({ kind, models, selected, onSelect }: {
  kind: string
  models: readonly string[]
  selected: string | null
  onSelect(id: string | null): void
}) {
  const { t } = useLingui()
  const id = useId()
  const [mode, setMode] = useState<'elenco' | 'cerca' | 'scrivi'>('elenco')
  const vuoto = models.length === 0
  const scrivi = vuoto || mode === 'scrivi'
  const primi = guideModelPills(kind, models, scrivi ? null : selected)
  const consigliato = recommendedModel(kind, models)
  return (
    <div className="flex flex-col gap-2" data-testid="guide-model-select">
      <Text as="label" weight="medium" className="flex h-5.5 items-center" htmlFor={vuoto ? `${id}-nome` : id}>
        {vuoto ? t`Il servizio non elenca i modelli: scrivi il nome del modello` : t`Quale modello usa?`}
      </Text>
      {!vuoto && (
        <Select
          id={id}
          data-testid="guide-model-list"
          value={mode === 'scrivi' ? SCRIVI : mode === 'cerca' ? CERCA : (selected ?? '')}
          onChange={(e) => {
            const v = e.target.value
            if (v === CERCA) { setMode('cerca'); return }
            if (v === SCRIVI) { setMode('scrivi'); onSelect(null); return }
            setMode('elenco')
            onSelect(v)
          }}
        >
          {primi.map((m) => <option key={m} value={m}>{m === consigliato ? t`${m}, consigliato` : m}</option>)}
          {models.length > primi.length && <option value={CERCA}>{t`Altri modelli…`}</option>}
          <option value={SCRIVI}>{t`Scrivi il nome…`}</option>
        </Select>
      )}
      {mode === 'cerca' && !vuoto && (
        <>
          <ModelPicker
            size="md"
            className="w-full"
            placeholder={t`Cerca un modello`}
            models={models.map((m): ModelInfo => ({ id: m, source: 'live', vision: false, tools: true, thinkingLevels: [], cost: null, costSource: null, local: false }))}
            value={null}
            onChange={(m) => { if (m) { onSelect(m); setMode('elenco') } }}
          />
          {selected && <Text as="span" size="small" tone="muted" shrink={false}>{t`Per ora: ${selected}`}</Text>}
        </>
      )}
      {scrivi && (
        <Input
          id={`${id}-nome`}
          data-testid="guide-manual-model"
          aria-label={t`Il nome del modello`}
          placeholder={t`es. llama-3.2-3b-instruct`}
          value={selected ?? ''}
          onChange={(e) => onSelect(e.target.value.trim() || null)}
        />
      )}
    </div>
  )
}

/**
 * I modelli di Ollama. Quelli del suo cloud passano dallo stesso servizio locale ma girano fuori:
 * la riga dell'elenco promette solo per quelli sul Mac, quindi qui si dice quali non lo sono.
 */
export function GuideOllamaSelect({ models, selected, onSelect }: {
  models: readonly ModelInfo[]
  selected: string | null
  onSelect(id: string): void
}) {
  const { t } = useLingui()
  const consigliato = suggestedOllamaModel(models)
  const fuori = models.some((m) => m.id === selected && !m.local)
  return (
    <div className="flex flex-col gap-2">
      <Text as="label" weight="medium" className="flex h-5.5 items-center" htmlFor="guide-ollama">{t`Quale modello usa?`}</Text>
      <Select id="guide-ollama" data-testid="guide-ollama-list" value={selected ?? ''} onChange={(e) => onSelect(e.target.value)}>
        {!selected && <option value="" disabled>{models.some((m) => m.tools !== false) ? t`Scegli un modello` : t`Nessuno adatto ai lavori`}</option>}
        {models.map((m) => (
          <option key={m.id} value={m.id} disabled={m.tools === false}>
            {m.tools === false ? t`${m.id}, non adatto ai lavori`
              : !m.local ? t`${m.id}, gira nel cloud di Ollama`
                : m.tools === null ? m.id
                  : m.id === consigliato ? t`${m.id}, adatto ai lavori, consigliato` : t`${m.id}, adatto ai lavori`}
          </option>
        ))}
      </Select>
      {fuori && <Text as="p" size="small" tone="muted" shrink={false} className="m-0" role="status">{t`Questo modello gira nel cloud di Ollama: quello che scrivi esce dal Mac e può avere un costo.`}</Text>}
    </div>
  )
}
