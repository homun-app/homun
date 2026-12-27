import { useEffect, useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import type { Agent } from '../../../shared/types'
import { emptyTeamModels, MAX_TEAM_MODELS, sameRoute, staysLocal, teamModelsKey, validTeamModels, type TeamModels } from '../../../shared/team-models'
import { api, useStore } from '../store'
import { readCap } from '../lib/team-cap'
import { moveFallback, removeFallback } from '../lib/models-page'
import { shortModelName } from './RightPanel'
import { SettingsGroup } from './settings/SettingsGroup'
import { SettingsRow } from './settings/SettingsRow'
import { Button } from './ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './ui/dropdown-menu'
import { Ellipsis } from './ui/glyphs'
import { Icon } from './ui/icon'
import { Input } from './ui/input'
import { ModelSelect, providerGroupLabel } from './ui/ModelSelect'
import { Tag } from './ui/tag'
import { Text } from './ui/text'

/** The models this bot may use for team work, in order, and how much it may spend without asking. */
export function BotTeamModels({ agent, initial, draftCap }: { agent: Agent; initial?: TeamModels; draftCap?: string }) {
  const { t, i18n } = useLingui()
  const providers = useStore(s => s.providers)
  const [saved, setSaved] = useState<TeamModels | undefined>(initial)
  const [state, set] = useState<'ready' | 'unreadable' | 'saving' | 'failed' | 'duplicate'>('ready')
  const [attempt, retry] = useState(0)
  // the amount being written: null shows the saved one
  const [capText, setCapText] = useState<string | null>(draftCap ?? null)
  const [wrongCap, setWrongCap] = useState(false)
  /** the amount written is not the one in force: it stays said until it is written again */
  const [capFailed, setCapFailed] = useState(false)
  const [asked, setAsked] = useState<number | null>(null)
  // the list shows by itself when there is one
  const [opened, open] = useState<boolean>()
  useEffect(() => {
    let current = true
    setSaved(undefined)
    set('ready')
    setCapText(null); setAsked(null); setWrongCap(false); setCapFailed(false)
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
      if (next.cap !== cap) resetCap()
    } catch {
      if (next.cap === cap) return set('failed')
      set('ready')
      setAsked(null)
      setCapFailed(true)
    }
  }
  const money = new Intl.NumberFormat(i18n.locale, { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol' })
  const amount = new Intl.NumberFormat(i18n.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false })
  const resetCap = () => { setCapText(null); setAsked(null); setWrongCap(false); setCapFailed(false) }
  /** Enter or leaving the field: an empty one goes back to the saved amount, a large one asks first. */
  const writeCap = () => {
    if (capText === null || asked !== null) return
    const read = readCap(capText, cap)
    if (read.kind === 'back') return resetCap()
    if (read.kind === 'wrong') return setWrongCap(true)
    if (read.kind === 'confirm') return setAsked(read.cap)
    void save({ routes, cap: read.cap })
  }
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
        description={<Trans>Oltre questa cifra, o se il prezzo non è noto, il bot chiede prima. Con 0 chiede sempre.</Trans>}
        control={<>
          <Input id="team-cap" className="h-control w-20 text-right tabular-nums" inputMode="decimal" autoComplete="off" disabled={!saved}
            aria-invalid={wrongCap} aria-describedby={wrongCap ? 'team-cap-error' : undefined}
            value={capText ?? (saved ? amount.format(cap) : '')} onChange={e => { setCapText(e.target.value); setAsked(null); setWrongCap(false); setCapFailed(false) }}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); writeCap() } }} onBlur={writeCap} />
          <Text as="span" tone="muted">$</Text>
        </>} />
      {wrongCap && <Text id="team-cap-error" size="small" tone="destructive" role="alert"><Trans>Scrivi una cifra da 0 in su, con al massimo due decimali. Vale ancora {money.format(cap)}.</Trans></Text>}
      {capFailed && <Text size="small" tone="destructive" role="alert"><Trans>Cifra non salvata. Vale ancora {money.format(cap)}.</Trans></Text>}
      {asked !== null && <SettingsRow testId="team-cap-confirm" title={<Trans>Fino a {money.format(asked)} per ogni lavoro?</Trans>}
        description={<Trans>Fino a questa cifra il bot spende senza chiedere. Finché non confermi vale ancora {money.format(cap)}.</Trans>}
        control={<>
          <Button size="sm" variant="secondary" onClick={() => void save({ routes, cap: asked })}><Trans>Conferma</Trans></Button>
          <Button size="sm" variant="ghost" onClick={resetCap}><Trans>Annulla</Trans></Button>
        </>} />}
    </SettingsGroup>
  </fieldset>
}
