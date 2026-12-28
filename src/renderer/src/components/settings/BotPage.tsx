// The page of one bot in Settings, on the mockups approved on 27 December 2026: who it is, how it
// works, what it knows, what it costs in a team, and the actions that change its place or remove it.
import { useCallback, useEffect, useState } from 'react'
import { Plural, Trans, useLingui } from '@lingui/react/macro'
import type { Agent } from '../../../../shared/types'
import { appearance } from '../../bot/use-bot'
import { MUTED, muteBot } from '../../lib/change-setting'
import { api, useStore } from '../../store'
import { AutonomyRow } from '../BotAutonomy'
import { Portrait, ReasoningControl } from '../BotControls'
import { ChangeAvatarDialog } from '../BotDialogs'
import { BotFolders } from '../BotFolders'
import { BotTeamModels } from '../BotTeamModels'
import { InstructionEditor } from '../InstructionEditor'
import { BotModelSelect } from '../RightPanel'
import { RoleTransfer } from '../RoleTransfer'
import { Button } from '../ui/button'
import { Identity } from '../ui/identity'
import { Input } from '../ui/input'
import { Switch } from '../ui/switch'
import { Text } from '../ui/text'
import { SettingsGroup } from './SettingsGroup'
import { SettingsPage } from './SettingsPage'
import { FIELD_ROW_CLS, SettingsNote, SettingsRow } from './SettingsRow'

/** What the page reads by itself: null while it is unknown, false when it cannot be read. */
export interface BotPageInitial {
  notes?: number | false | null
  skills?: number | false | null
  muted?: boolean | null
}

export function BotPage({ agent, dirty, go, initial }: {
  agent: Agent
  dirty(pending: boolean): void
  /** opens another page, or closes Settings; false when the instructions are still to save */
  go(page?: string): boolean
  initial?: BotPageInitial
}) {
  const { t, i18n } = useLingui()
  const agents = useStore((s) => s.agents)
  const groups = useStore((s) => s.groups)
  const mainAgentId = useStore((s) => s.mainAgentId)
  const [notes, setNotes] = useState(initial?.notes ?? null)
  const [skills, setSkills] = useState(initial?.skills ?? null)
  const [muted, setMuted] = useState(initial?.muted ?? null)
  const [section, setSection] = useState(agent.section ?? '')
  const [look, setLook] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState<'muted' | 'section' | null>(null)
  const { id, name } = agent
  useEffect(() => {
    void api.memoryOverview(id).then((o) => setNotes(o.engine.available && o.counts.own + o.counts.shared)).catch(() => setNotes(false))
    void api.skillsLibrary().then((r) => setSkills(r.library.filter((k) => k.enabledFor.includes('*') || k.enabledFor.includes(id)).length)).catch(() => setSkills(false))
    void api.settingsGet<string[]>(MUTED, []).then((all) => setMuted(all.includes(id))).catch(() => setFailed('muted'))
  }, [id])
  // someone asked for one part of this page: the folders, or the instructions
  const focus = useStore((s) => s.botSettingsFocus)
  useEffect(() => {
    if (!focus) return
    const wait = setTimeout(() => {
      const el = document.querySelector<HTMLElement>(focus === 'folders' ? '[data-testid="bot-folder-add"], [data-testid="bot-folders-retry"]' : '#permanent-instructions')
      el?.focus()
      el?.scrollIntoView({ block: 'center' })
      useStore.setState({ botSettingsFocus: null })
    }, 150)
    return () => clearTimeout(wait)
  }, [focus])
  const draft = useCallback((waiting: boolean) => { setPending(waiting); dirty(waiting) }, [dirty])

  const mainId = mainAgentId ?? agents[0]?.id ?? null
  const main = id === mainId
  const teams = groups.filter((g) => !g.archivedAt && !g.deletedAt && g.members.some((m) => m.agentId === id))
  const names = (own: boolean) => new Intl.ListFormat(i18n.locale).format(teams.filter((g) => (g.coordinatorId === id) === own).map((g) => g.name))
  const leads = names(true)
  const helps = names(false)

  const mute = (off: boolean) => {
    setMuted(off)
    setFailed(null)
    void muteBot(id, off).catch(() => {
      setFailed('muted')
      // another change may have gone through meanwhile: it shows what is really saved
      void api.settingsGet<string[]>(MUTED, []).then((all) => setMuted(all.includes(id))).catch(() => setMuted(null))
    })
  }
  const move = () => {
    if (section === (agent.section ?? '')) return
    setFailed(null)
    void api.updateAgent(id, { section }).catch(() => setFailed('section'))
  }
  const unsaved = <Text as="span" size="small" tone="destructive" role="alert"><Trans>Salvataggio non riuscito. Riprova.</Trans></Text>

  return (
    <SettingsPage>
      <Identity mark={<Portrait agent={agent} size={64} />} name={name}
        detail={main ? <Trans>Il tuo contatto principale, coordina gli altri.</Trans>
          : leads ? <Trans>Coordina {leads}</Trans> : helps ? <Trans>Lavora in {helps}</Trans> : undefined}
        action={<Button variant="secondary" size="sm" onClick={() => setLook(true)}><Trans>Cambia aspetto</Trans></Button>} />
      {look && <ChangeAvatarDialog agentId={id} current={appearance(agent, agents, mainId)} onClose={() => setLook(false)} />}

      <SettingsGroup label={<Trans>Come lavora</Trans>}>
        <SettingsRow title={<Trans>Modello</Trans>} control={<span className="block w-72.5 max-w-full">
          <BotModelSelect agentId={id} separateThinking popoverClassName="left-auto right-0" />
        </span>} />
        <ReasoningControl agent={agent} />
        <AutonomyRow agent={agent} />
        <SettingsRow title={<Trans>Notifiche</Trans>} description={failed === 'muted' ? unsaved : <Trans>Quando finisce o ti aspetta</Trans>}
          control={<Switch label={t`Notifiche`} checked={muted === false} disabled={muted === null} onChange={(on) => mute(!on)} testId="bot-notifications" />} />
      </SettingsGroup>

      <SettingsGroup label={<Trans>Istruzioni permanenti</Trans>}>
        <div>
          <InstructionEditor agent={agent} dirty={draft} />
          <SettingsNote foot><Trans>Valgono per ogni conversazione. Le richieste di oggi scrivile nella chat.</Trans></SettingsNote>
        </div>
      </SettingsGroup>

      <BotFolders agentId={id} />

      <SettingsGroup label={<Trans>Cosa sa</Trans>}>
        <SettingsRow title={<Trans>Memoria</Trans>}
          description={notes === null ? '…' : notes === false ? <Trans>Non disponibile</Trans> : <Plural value={notes} one="# nota" other="# note" />}
          control={<Button variant="secondary" size="sm" aria-label={t`Apri la memoria di ${name}`} data-testid="bot-memory"
            onClick={() => go('memoria:' + id)}><Trans>Apri</Trans></Button>} />
        <SettingsRow title={<Trans>Skill</Trans>}
          description={skills === null ? '…' : skills === false ? <Trans>Non disponibili</Trans> : <Plural value={skills} one="# attiva" other="# attive" />}
          control={<Button variant="secondary" size="sm" aria-label={t`Apri le skill di ${name}`} data-testid="bot-skills" onClick={() => {
            if (!go()) return
            useStore.getState().setSkillsFilterAgent(id)
            useStore.getState().openPlugin({ kind: 'segment', seg: 'skills', agentId: id })
          }}><Trans>Apri</Trans></Button>} />
      </SettingsGroup>

      <BotTeamModels agent={agent} />

      <SettingsGroup label={<Trans>Altro</Trans>}>
        <SettingsRow title={<label htmlFor="bot-section"><Trans>Sezione</Trans></label>}
          description={failed === 'section' ? unsaved : <Trans>Il titolo sotto cui sta nella barra.</Trans>}
          control={<Input id="bot-section" className={FIELD_ROW_CLS} placeholder={t`Es. Progetto`} value={section} onChange={(e) => setSection(e.target.value)} onBlur={move} />} />
        <RoleTransfer agent={agent} disabled={pending} />
        {!main && <SettingsRow title={<Trans>Rendi principale</Trans>} description={<Trans>Diventa il tuo contatto principale, al posto di quello di oggi.</Trans>}
          control={<Button variant="secondary" size="sm" aria-label={t`Rendi principale ${name}`} onClick={() => void useStore.getState().setMainAgent(id)}><Trans>Rendi principale</Trans></Button>} />}
        {!main && <SettingsRow title={<Trans>Archivia il bot</Trans>} description={<Trans>Lo ritrovi tra gli archiviati.</Trans>}
          control={<Button variant="secondary" size="sm" data-testid="bot-archive" onClick={() => { if (go()) void useStore.getState().archiveAgent(id) }}><Trans>Archivia</Trans></Button>} />}
        {!main && <SettingsRow title={removing ? <Trans>Elimina {name}?</Trans> : <Trans>Elimina il bot</Trans>}
          description={<Trans>Si cancellano la chat, la memoria e le routine. I documenti nella Libreria restano.</Trans>}
          control={<>
            {removing && <Button variant="ghost" size="sm" autoFocus onClick={() => setRemoving(false)}><Trans>Annulla</Trans></Button>}
            <Button variant="destructive" size="sm" data-testid={removing ? 'bot-delete-confirm' : 'bot-delete'}
              onClick={() => { if (!removing) setRemoving(true); else if (go()) void useStore.getState().deleteAgentWithUndo(id) }}><Trans>Elimina</Trans></Button>
          </>} />}
      </SettingsGroup>
    </SettingsPage>
  )
}
