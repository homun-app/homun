import { useState, useEffect } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { screenKey, validScreenRoutes } from '../../../../shared/screen-model'
import type { FallbackRoute } from '../../../../shared/types'
import { api } from '../../store'
import { ModelSelect } from '../ui/ModelSelect'
import { Button } from '../ui/button'
import { SettingsBlock } from '../ui/settings-block'
import { Text } from '../ui/text'

export function ScreenModels() {
  const { t } = useLingui()
  const [routes, setRoutes] = useState<FallbackRoute[]>()
  const [state, set] = useState<'loading' | 'error' | 'saving' | 'failed' | 'duplicate' | 'ready'>('loading')
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let current = true
    set('loading')
    void api.settingsGet<FallbackRoute[]>(screenKey, []).then(value => {
      if (!current) return
      if (!validScreenRoutes(value)) return set('error')
      setRoutes(value)
      set('ready')
    }).catch(() => { if (current) set('error') })
    return () => { current = false }
  }, [attempt])
  if (state === 'error') return <Button variant="secondary" onClick={() => retry(attempt + 1)}>
    <Trans id="screen.retry">Impossibile leggere la scelta. Riprova</Trans>
  </Button>
  if (!routes) return <Text role="status">…</Text>
  async function save(next: FallbackRoute[]) {
    if (!validScreenRoutes(next)) return set('duplicate')
    set('saving')
    try {
      await api.settingsSet(screenKey, next)
      setRoutes(next)
      set('ready')
    } catch { set('failed') }
  }
  return <SettingsBlock testId="screen-models">
    <Text size="small" tone="muted"><Trans id="screen.help">Per le chat dirette di tutti i bot. Con un modello visivo dedicato, Homun chiede conferma per ogni incarico. La riserva si sceglie prima della conferma. Con Nessuno resta il modello del bot. Mac personale e routine restano invariati.</Trans></Text>
    <fieldset disabled={state === 'saving'} className="flex min-w-0 flex-col gap-2">
      <Text size="small"><Trans id="screen.primary">Modello visivo</Trans></Text>
      <ModelSelect visionOnly allowNone value={routes[0] ?? null}
        ariaLabel={t({ id: 'screen.primary', message: 'Modello visivo' })}
        onChange={r => void save(r ? [r, ...routes.slice(1)] : [])} />
      {routes[0] && <>
        <Text size="small"><Trans id="screen.backup">Riserva per lo schermo</Trans></Text>
        <ModelSelect visionOnly allowNone value={routes[1] ?? null}
          ariaLabel={t({ id: 'screen.backup', message: 'Riserva per lo schermo' })}
          onChange={r => void save(r ? [routes[0]!, r] : [routes[0]!])} />
      </>}
    </fieldset>
    {state === 'duplicate' && <Text tone="destructive" role="alert"><Trans id="screen.screenInvalid">Scegli due modelli diversi.</Trans></Text>}
    {state === 'failed' && <Text tone="destructive" role="alert"><Trans id="screen.failed">Scelta non salvata. Riprova.</Trans></Text>}
  </SettingsBlock>
}
