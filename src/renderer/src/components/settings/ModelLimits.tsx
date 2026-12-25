import { useEffect, useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { limitsKey, validLimits, type ModelLimits } from '../../../../shared/model-limits'
import type { FallbackRoute } from '../../../../shared/types'
import { api } from '../../store'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { SettingsBlock } from '../ui/settings-block'
import { Text } from '../ui/text'
import { ModelSelect } from '../ui/ModelSelect'

export function ModelLimitsEditor({ initial }: { initial: FallbackRoute | null }) {
  const { t } = useLingui()
  const [route, select] = useState(initial)
  const [open, toggle] = useState(false)
  const key = route && limitsKey(route.providerId, route.model)
  return (
    <SettingsBlock testId="model-limits">
      <Button type="button" variant="link" className="self-start" data-testid="limits-open"
        aria-expanded={open} onClick={() => toggle(!open)}>
        <Text as="span" size="small" tone="primary"><Trans id="limits.title">Limiti per modello</Trans></Text>
      </Button>
      {open && <div className="flex flex-col gap-2">
        <Text size="small" tone="muted"><Trans id="limits.scope">Scegli il modello da configurare. La scelta principale resta invariata.</Trans></Text>
        <ModelSelect value={route} onChange={select} ariaLabel={t({ id: 'limits.model', message: 'Modello da configurare' })} />
        {key && <Fields key={key} setting={key} />}
      </div>}
    </SettingsBlock>
  )
}

function Fields({ setting }: { setting: string }) {
  const [context, setContext] = useState('')
  const [output, setOutput] = useState('')
  const [state, set] = useState<'loading' | 'error' | 'ready' | 'saving' | 'failed' | 'saved'>('loading')
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let current = true
    set('loading')
    void api.settingsGet<ModelLimits | null>(setting, null).then(value => {
      if (!current) return
      setContext(String(value?.contextWindow ?? ''))
      setOutput(String(value?.maxTokens ?? ''))
      set('ready')
    }).catch(() => { if (current) set('error') })
    return () => { current = false }
  }, [setting, attempt])
  if (state === 'loading') return <Text role="status">…</Text>
  if (state === 'error') return <Button variant="secondary" onClick={() => retry(attempt + 1)}>
    <Trans id="limits.retry">Lettura non riuscita. Riprova</Trans>
  </Button>
  const value = context || output ? {
    ...(context ? { contextWindow: Number(context) } : {}),
    ...(output ? { maxTokens: Number(output) } : {})
  } : null
  const invalid = !/^\d*$/.test(context + output) || (value !== null && !validLimits(value))
  const busy = state === 'saving'
  const save = async (limits: ModelLimits | null) => {
    set('saving')
    try {
      await api.settingsSet(setting, limits)
      if (!limits) { setContext(''); setOutput('') }
      set('saved')
    } catch { set('failed') }
  }
  return <>
    <Text as="div" size="small" className="grid grid-cols-2 gap-3">
      <label><Trans id="limits.context">Contesto totale in token</Trans>
        <Input data-testid="limits-context" inputMode="numeric" disabled={busy} value={context}
          onChange={e => { setContext(e.target.value.trim()); set('ready') }} />
      </label>
      <label><Trans id="limits.output">Risposta massima in token</Trans>
        <Input data-testid="limits-output" inputMode="numeric" disabled={busy} value={output}
          onChange={e => { setOutput(e.target.value.trim()); set('ready') }} />
      </label>
    </Text>
    <Text size="small" tone="muted"><Trans id="limits.help">Vale per tutti i bot che usano questo modello sul servizio scelto. Il contesto include richiesta e risposta. Se imposti solo il contesto, fino a un quarto è riservato alla risposta. Se la stima supera il limite, Homun ferma la richiesta. I limiti del modello restano validi.</Trans></Text>
    {invalid && <Text role="alert" tone="destructive"><Trans id="limits.invalid">Usa interi positivi. La risposta deve essere più piccola del contesto.</Trans></Text>}
    {state === 'failed' && <Text role="alert" tone="destructive"><Trans id="limits.failed">Salvataggio non riuscito. Riprova.</Trans></Text>}
    <div className="flex flex-wrap items-center gap-2">
      <Button data-testid="limits-save" disabled={busy || invalid} onClick={() => void save(value)}>
        <Trans id="limits.save">Salva limiti</Trans>
      </Button>
      <Button data-testid="limits-reset" variant="secondary" disabled={busy} onClick={() => void save(null)}>
        <Trans id="limits.reset">Ripristina predefiniti</Trans>
      </Button>
      {state === 'saved' && <Text role="status" size="small"><Trans id="limits.saved">Salvato</Trans></Text>}
    </div>
  </>
}
