import { useEffect, useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { Ellipsis, Plus } from 'lucide-react'
import type { Agent } from '../../../shared/types'
import { emptyTeamModels, MAX_TEAM_MODELS, sameRoute, staysLocal, TEAM_CAPS, teamModelsKey, validTeamModels, type TeamModels } from '../../../shared/team-models'
import { api, useStore } from '../store'
import { moveFallback, removeFallback } from '../lib/models-page'
import { shortModelName } from './RightPanel'
import { Button } from './ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './ui/dropdown-menu'
import { ListRow } from './ui/list-row'
import { ModelSelect, providerGroupLabel } from './ui/ModelSelect'
import { Row } from './ui/row'
import { Select } from './ui/select'
import { Tag } from './ui/tag'
import { Text } from './ui/text'

/** The models this bot may use for team work, in order, and how much it may spend without asking. */
export function BotTeamModels({ agent }: { agent: Agent }) {
  const { t, i18n } = useLingui()
  const providers = useStore(s => s.providers)
  const [saved, setSaved] = useState<TeamModels>()
  const [state, set] = useState<'ready' | 'unreadable' | 'saving' | 'failed' | 'duplicate'>('ready')
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let current = true
    setSaved(undefined)
    set('ready')
    void api.settingsGet<unknown>(teamModelsKey(agent.id), null).then(value => {
      if (current) setSaved(validTeamModels(value) ? value : emptyTeamModels())
    }).catch(() => { if (current) set('unreadable') })
    return () => { current = false }
  }, [agent.id, attempt])
  if (state === 'unreadable') return <Button variant="secondary" onClick={() => retry(attempt + 1)}>
    <Trans>Impossibile leggere la scelta. Riprova</Trans>
  </Button>
  if (!saved) return <Text role="status">…</Text>
  const { routes, cap } = saved
  async function save(next: TeamModels) {
    if (!validTeamModels(next)) return set('duplicate')
    set('saving')
    try {
      await api.settingsSet(teamModelsKey(agent.id), next)
      setSaved(next)
      set('ready')
    } catch { set('failed') }
  }
  const money = new Intl.NumberFormat(i18n.locale, { style: 'currency', currency: 'USD' })
  const builtIn = providers.some(p => p.id === 'homun-local' && p.enabled)
  return <div className="flex flex-col gap-3" data-testid="bot-team-models">
    <Text size="small" tone="muted"><Trans>Il bot passa al modello successivo solo se la risposta manca, arriva tardi o contiene un calcolo sbagliato.</Trans></Text>
    <fieldset disabled={state === 'saving'} className="min-w-0">
      <ol>
        <li><ListRow segno="1." titolo={<Trans>Modello integrato</Trans>}
          sottotitolo={builtIn ? t`Resta sul Mac` : t`Non installato, viene saltato`} azione={<Tag tone="ok"><Trans>Gratis</Trans></Tag>} /></li>
        {routes.map((r, i) => {
          const provider = providers.find(p => p.id === r.providerId)
          const local = !!provider && staysLocal(provider, r.model)
          const model = shortModelName(r.model)
          return <li key={r.providerId + '|' + r.model}><ListRow testId="bot-team-model" segno={i + 2 + '.'}
            titolo={<>{model}{provider && ' · ' + providerGroupLabel(provider)}</>}
            sottotitolo={!provider?.enabled ? t`Provider non collegato, viene saltato`
              : local ? t`Resta sulla tua rete` : t`Il testo dell’incarico esce dal Mac`}
            azione={<>
              <Tag tone={local ? 'ok' : 'waiting'}>{local ? t`Gratis` : t`A pagamento`}</Tag>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" icon variant="ghost" aria-label={t`Altre azioni per ${model}`}><Ellipsis className="size-4" /></Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem disabled={i === 0} onClick={() => void save({ cap, routes: moveFallback(routes, i, -1) })}><Trans>Sposta su</Trans></DropdownMenuItem>
                  <DropdownMenuItem disabled={i === routes.length - 1} onClick={() => void save({ cap, routes: moveFallback(routes, i, 1) })}><Trans>Sposta giù</Trans></DropdownMenuItem>
                  <DropdownMenuItem variant="destructive" onClick={() => void save({ cap, routes: removeFallback(routes, i) })}><Trans>Rimuovi</Trans></DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>} /></li>
        })}
      </ol>
      {routes.length < MAX_TEAM_MODELS && <ModelSelect value={null} ariaLabel={t`Aggiungi un modello`}
        onChange={r => { if (r) void (routes.some(x => sameRoute(x, r)) ? set('duplicate') : save({ cap, routes: [...routes, { providerId: r.providerId, model: r.model }] })) }}
        popoverClassName="bottom-full top-auto mb-2 max-h-64 max-w-full"
        trigger={({ open: _, ...props }) => <Button size="sm" variant="secondary" data-testid="bot-team-add" {...props}>
          <Plus className="size-4" /> <Trans>Aggiungi un modello</Trans>
        </Button>} />}
      {!!routes.length && <Row className="mt-3 justify-between">
        <label htmlFor="team-cap" className="min-w-0">
          <Text><Trans>Spesa massima per lavoro</Trans></Text>
          <Text size="caption" tone="muted"><Trans>Oltre questa cifra, o se il prezzo non è noto, il bot chiede prima.</Trans></Text>
        </label>
        <Select id="team-cap" className="w-auto shrink-0" value={cap} onChange={e => void save({ routes, cap: Number(e.target.value) })}>
          {TEAM_CAPS.map(c => <option key={c} value={c}>{c ? money.format(c) : t`Chiedi sempre`}</option>)}
        </Select>
      </Row>}
    </fieldset>
    {state === 'duplicate' && <Text size="caption" tone="destructive" role="alert"><Trans>Questo modello è già nell’elenco.</Trans></Text>}
    {state === 'failed' && <Text size="caption" tone="destructive" role="alert"><Trans>Scelta non salvata. Riprova.</Trans></Text>}
  </div>
}
