import { useState, useEffect, type ReactNode } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { screenKey, validScreenRoutes } from '../../../../shared/screen-model'
import type { FallbackRoute } from '../../../../shared/types'
import { api } from '../../store'
import { ModelSelect } from '../ui/ModelSelect'
import { Button } from '../ui/button'
import { SettingsNote, SettingsRow } from './SettingsRow'
import { Text } from '../ui/text'

export function ScreenModels({ initial }: { initial?: FallbackRoute[] }) {
  const { t } = useLingui()
  const [routes, setRoutes] = useState(initial)
  const [state, set] = useState<'loading' | 'error' | 'saving' | 'failed' | 'duplicate' | 'ready'>(initial ? 'ready' : 'loading')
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
  const row = (control: ReactNode): ReactNode => <SettingsRow
    title={<Trans id="screen.primary">Per guardare lo schermo</Trans>}
    description={<Trans id="screen.help">Con un modello dedicato, Homun chiede conferma per ogni incarico. Il Mac personale e le routine non cambiano.</Trans>}
    control={control} />
  if (state === 'error') return row(<Button variant="secondary" onClick={() => retry(attempt + 1)}>
    <Trans id="screen.retry">Impossibile leggere la scelta. Riprova</Trans>
  </Button>)
  if (!routes) return row(<Text role="status">…</Text>)
  async function save(next: FallbackRoute[]) {
    if (!validScreenRoutes(next)) return set('duplicate')
    set('saving')
    try {
      await api.settingsSet(screenKey, next)
      setRoutes(next)
      set('ready')
    } catch { set('failed') }
  }
  return <fieldset disabled={state === 'saving'} data-testid="screen-models" className="min-w-0">
    {row(<ModelSelect visionOnly allowNone className="w-55" popoverClassName="left-auto right-0" value={routes[0] ?? null}
      noneLabel={t({ id: 'screen.none', message: 'Quello del bot' })}
      ariaLabel={t({ id: 'screen.primary', message: 'Per guardare lo schermo' })}
      onChange={r => void save(r ? [r, ...routes.slice(1)] : [])} />)}
    {routes[0] && <SettingsRow
      title={<Trans id="screen.backup">Riserva per lo schermo</Trans>}
      description={<Trans id="screen.backupHelp">Si sceglie prima della conferma.</Trans>}
      control={<ModelSelect visionOnly allowNone className="w-55" popoverClassName="left-auto right-0" value={routes[1] ?? null}
        ariaLabel={t({ id: 'screen.backup', message: 'Riserva per lo schermo' })}
        onChange={r => void save(r ? [routes[0]!, r] : [routes[0]!])} />} />}
    {state === 'duplicate' && <SettingsNote tone="destructive"><span role="alert"><Trans id="screen.screenInvalid">Scegli due modelli diversi.</Trans></span></SettingsNote>}
    {state === 'failed' && <SettingsNote tone="destructive"><span role="alert"><Trans id="screen.failed">Scelta non salvata. Riprova.</Trans></span></SettingsNote>}
  </fieldset>
}
