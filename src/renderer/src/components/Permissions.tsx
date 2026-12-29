// «Permissions», the third tab of «To approve» (mockups approved on 29 December 2026): what the bots do without
// asking because you decided so. Taking one away makes them ask again. The rules themselves stay in the Settings.
import { useState, type ReactNode } from 'react'
import { plural } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import { markHiddenCharacters } from '../../../shared/hidden-characters'
import { connectorSentence } from '../../../shared/tool-names'
import { grantDisplayName, groupGrantsByBot, type GrantLike } from '../lib/approval-app'
import { capital } from '../lib/use-when'
import { useStore } from '../store'
import { useSince } from './Decisions'
import { Key, Settings, ShieldCheck } from './ui/glyphs'
import { PanelAlert, PanelButton } from './ui/side-panel'
import { Switch } from './ui/switch'
import { Text } from './ui/text'
import { PageEmpty, PageGroup, PageMark, PageRow } from './ui/wide-page'

export interface Permission extends GrantLike { routines?: 0 | 1 | null }

const NAMED_BY_TARGET = ['run-command', 'read-file', 'write-file', 'list-directory']

function usePermissionName(): (g: Permission) => string {
  const { i18n } = useLingui()
  return (g) => {
    const lang = i18n.locale === 'en' ? 'en' : 'it'
    const name = connectorSentence(g.tool, lang) ?? grantDisplayName(g, lang)
    return markHiddenCharacters(NAMED_BY_TARGET.includes(g.tool) ? `${name}: ${g.target}` : name)
  }
}

const openRules = (): void => {
  useStore.getState().setSettingsTab('approvazioni')
  useStore.getState().setSettingsOpen(true)
}

export function PermissionList({ grants, onRevoke, onRoutines }: {
  grants: Permission[]
  /** resolves to false when it is not sure that the permission is gone */
  onRevoke(id: number): Promise<boolean>
  onRoutines(id: number, on: boolean): Promise<boolean>
}): ReactNode {
  const { t } = useLingui()
  const agents = useStore((s) => s.agents)
  const name = usePermissionName()
  const since = useSince()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<{ id: number; what: 'revoke' | 'routines' } | null>(null)
  const change = async (id: number, what: 'revoke' | 'routines', work: () => Promise<boolean>): Promise<void> => {
    setBusy(true)
    setFailed(null)
    if (!await work()) setFailed({ id, what })
    setBusy(false)
  }
  if (!grants.length) return (
    <PageEmpty title={<Trans>Nessun permesso fisso</Trans>} end={<PanelButton data-testid="permissions-rules" onClick={openRules}><Trans>Apri Approvazioni nelle Impostazioni</Trans></PanelButton>}>
      <Trans>I bot ti chiedono ogni volta. Se scegli «Consenti sempre», lo trovi qui.</Trans>
    </PageEmpty>
  )
  const lasting = (until: number): string => {
    const minutes = Math.max(1, Math.ceil((until - Date.now()) / 60_000))
    const hours = Math.round(minutes / 60)
    return minutes < 60 ? t`Ancora per ${plural(minutes, { one: '# minuto', other: '# minuti' })}` : t`Ancora per ${plural(hours, { one: '# ora', other: '# ore' })}`
  }
  return (
    <>
      <Text tone="muted" shrink={false}><Trans>Quello che i bot fanno senza chiederti, perché l’hai deciso tu. Se togli un permesso, la volta dopo tornano a chiedere.</Trans></Text>
      {groupGrantsByBot(grants).map((group) => (
        <PageGroup key={group.agentId ?? ''} testId="permissions-group" title={group.agentId === null ? t`Tutti i bot` : agents.find((a) => a.id === group.agentId)?.name ?? t`Bot eliminato`}>
          {(group.grants as Permission[]).map((g) => (
            <PageRow key={g.id} testId="permissions-row" mark={<PageMark icon={g.tool === 'fill_credential' ? Key : ShieldCheck} />} name={name(g)} hint={name(g)} detail={g.expiresAt == null ? capital(since(g.createdAt)) : lasting(g.expiresAt)}
              note={failed?.id === g.id && <Text as="span" size="small" tone="destructive" role="alert" shrink={false} className="block">{failed.what === 'revoke' ? <Trans>Il permesso potrebbe essere ancora attivo. Riprova.</Trans> : <Trans>La scelta non è stata salvata. Riprova.</Trans>}</Text>}
              end={<>
                {g.tool === 'comando_mac' && g.routines != null && <>
                  <Text as="span" size="small" tone="muted" shrink={false}><Trans>Anche nelle routine</Trans></Text>
                  <Switch label={t`Anche nelle routine`} testId="permissions-routines" disabled={busy} checked={g.routines === 1} onChange={(on) => { void change(g.id, 'routines', () => onRoutines(g.id, on)) }} />
                </>}
                <PanelButton data-testid="grant-revoke" aria-label={t`Togli il permesso: ${name(g)}`} disabled={busy} onClick={() => { void change(g.id, 'revoke', () => onRevoke(g.id)) }}><Trans>Togli</Trans></PanelButton>
              </>} />
          ))}
        </PageGroup>
      ))}
      <PanelAlert icon={Settings} end={<PanelButton data-testid="permissions-rules" onClick={openRules}><Trans>Apri Approvazioni</Trans></PanelButton>}><Trans>Quanto fanno da soli i bot, e le regole, stanno nelle Impostazioni.</Trans></PanelAlert>
    </>
  )
}
