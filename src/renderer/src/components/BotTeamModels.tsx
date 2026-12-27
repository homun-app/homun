import { useEffect, useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import type { Agent } from '../../../shared/types'
import { emptyTeamModels, MAX_TEAM_MODELS, sameRoute, staysLocal, TEAM_CAPS, teamModelsKey, validTeamModels, type TeamModels } from '../../../shared/team-models'
import { api, useStore } from '../store'
import { moveFallback, removeFallback } from '../lib/models-page'
import { shortModelName } from './RightPanel'
import { SettingsGroup } from './settings/SettingsGroup'
import { SettingsRow, FIELD_ROW_CLS } from './settings/SettingsRow'
import { Button } from './ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './ui/dropdown-menu'
import { Ellipsis } from './ui/glyphs'
import { Icon } from './ui/icon'
import { ModelSelect, providerGroupLabel } from './ui/ModelSelect'
import { Select } from './ui/select'
import { Tag } from './ui/tag'
import { Text } from './ui/text'

/** The models this bot may use for team work, in order, and how much it may spend without asking. */
export function BotTeamModels({ agent, initial }: { agent: Agent; initial?: TeamModels }) {
  const { t, i18n } = useLingui()
  const providers = useStore(s => s.providers)
  const [saved, setSaved] = useState<TeamModels | undefined>(initial)
  const [state, set] = useState<'ready' | 'unreadable' | 'saving' | 'failed' | 'duplicate'>('ready')
  const [attempt, retry] = useState(0)
  // the list shows by itself when there is one
  const [opened, open] = useState<boolean>()
  useEffect(() => {
    let current = true
    setSaved(undefined)
    set('ready')
    void api.settingsGet<unknown>(teamModelsKey(agent.id), null).then(value => {
      if (current) setSaved(validTeamModels(value) ? value : emptyTeamModels())
    }).catch(() => { if (current) set('unreadable') })
    return () => { current = false }
  }, [agent.id, attempt])
  const { routes, cap } = saved ?? emptyTeamModels()
  const shown = opened ?? !!routes.length
  async function save(next: TeamModels) {
    if (!validTeamModels(next)) return set('duplicate')
    set('saving')
    try {
      await api.settingsSet(teamModelsKey(agent.id), next)
      setSaved(next)
      set('ready')
    } catch { set('failed') }
  }
  const money = new Intl.NumberFormat(i18n.locale, { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol' })
  const builtIn = providers.some(p => p.id === 'homun-local' && p.enabled)
  return <fieldset disabled={state === 'saving'} className="min-w-0" data-testid="bot-team-models">
    <SettingsGroup label={<Trans>Nei lavori di squadra</Trans>}>
      <SettingsRow title={<Trans>Modelli da usare, in ordine</Trans>}
        description={state === 'unreadable' ? <Text as="span" size="small" tone="destructive" role="alert"><Trans>Impossibile leggere la scelta.</Trans></Text>
          : <Trans>Passa al successivo solo se la risposta manca, arriva tardi o contiene un calcolo sbagliato.</Trans>}
        control={state === 'unreadable' ? <Button size="sm" variant="secondary" onClick={() => retry(attempt + 1)}><Trans>Riprova</Trans></Button>
          : <Button size="sm" variant="secondary" disabled={!saved} aria-expanded={shown} data-testid="bot-team-choose" onClick={() => open(!shown)}>
            {shown ? <Trans>Chiudi</Trans> : <Trans>Scegli</Trans>}
          </Button>} />
      {saved && shown && <SettingsRow title={<>1. <Trans>Modello integrato</Trans></>}
        description={builtIn ? <Trans>Resta sul Mac</Trans> : <Trans>Non installato, viene saltato</Trans>} control={<Tag tone="ok"><Trans>Gratis</Trans></Tag>} />}
      {saved && shown && routes.map((r, i) => {
        const provider = providers.find(p => p.id === r.providerId)
        const local = !!provider && staysLocal(provider, r.model)
        const model = shortModelName(r.model)
        return <SettingsRow key={r.providerId + '|' + r.model} testId="bot-team-model"
          title={<>{i + 2}. {model}{provider && ', ' + providerGroupLabel(provider)}</>}
          description={!provider?.enabled ? t`Provider non collegato, viene saltato`
            : local ? t`Resta sulla tua rete` : t`Il testo dell’incarico esce dal Mac`}
          control={<>
            <Tag tone={local ? 'ok' : 'waiting'}>{local ? t`Gratis` : t`A pagamento`}</Tag>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" icon variant="ghost" aria-label={t`Altre azioni per ${model}`}><Icon icon={Ellipsis} /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem disabled={i === 0} onClick={() => void save({ cap, routes: moveFallback(routes, i, -1) })}><Trans>Sposta su</Trans></DropdownMenuItem>
                <DropdownMenuItem disabled={i === routes.length - 1} onClick={() => void save({ cap, routes: moveFallback(routes, i, 1) })}><Trans>Sposta giù</Trans></DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onClick={() => void save({ cap, routes: removeFallback(routes, i) })}><Trans>Rimuovi</Trans></DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>} />
      })}
      {saved && shown && routes.length < MAX_TEAM_MODELS && <div className="my-3">
        <ModelSelect value={null} ariaLabel={t`Aggiungi un modello`} popoverClassName="bottom-full top-auto mb-2 max-h-64 max-w-full"
          onChange={r => { if (r) void (routes.some(x => sameRoute(x, r)) ? set('duplicate') : save({ cap, routes: [...routes, { providerId: r.providerId, model: r.model }] })) }}
          trigger={({ open: _, ...props }) => <Button size="sm" variant="secondary" data-testid="bot-team-add" {...props}><Trans>Aggiungi un modello</Trans></Button>} />
      </div>}
      {state === 'duplicate' && <Text size="small" tone="destructive" role="alert"><Trans>Questo modello è già nell’elenco.</Trans></Text>}
      {state === 'failed' && <Text size="small" tone="destructive" role="alert"><Trans>Scelta non salvata. Riprova.</Trans></Text>}
      <SettingsRow title={<label htmlFor="team-cap"><Trans>Spesa massima per lavoro</Trans></label>}
        description={<Trans>Oltre questa cifra, o se il prezzo non è noto, il bot chiede prima.</Trans>}
        control={<Select id="team-cap" className={FIELD_ROW_CLS} disabled={!saved} value={cap} onChange={e => void save({ routes, cap: Number(e.target.value) })}>
          {TEAM_CAPS.map(c => <option key={c} value={c}>{c ? money.format(c) : t`Chiedi sempre`}</option>)}
        </Select>} />
    </SettingsGroup>
  </fieldset>
}
