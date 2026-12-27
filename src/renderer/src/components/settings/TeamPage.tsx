// The page of one team in Settings, on the mockups approved on 27 December 2026: its sign, who is in
// it and who answers, what it is for, how much it does alone, and how it is put away or deleted.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Plural, Trans, useLingui } from '@lingui/react/macro'
import { MANUAL_TEAM_LIMIT } from '../../../../main/agent/group-turns'
import type { GroupAutonomy, GroupInfo } from '../../../../shared/types'
import { canCoordinate } from '../../lib/team-members'
import { useStore } from '../../store'
import { Portrait } from '../BotControls'
import { TeamLook } from '../TeamLook'
import { Button } from '../ui/button'
import { Card } from '../ui/card'
import { ChoiceCards } from '../ui/choice-cards'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu'
import { Identity } from '../ui/identity'
import { Select } from '../ui/select'
import { Switch } from '../ui/switch'
import { TeamMark } from '../ui/team-look'
import { Text } from '../ui/text'
import { Textarea } from '../ui/textarea'
import { SettingsGroup } from './SettingsGroup'
import { SettingsPage } from './SettingsPage'
import { FIELD_ROW_CLS, SettingsNote, SettingsRow } from './SettingsRow'

type Part = 'members' | 'description' | 'autonomy'

export function TeamPage({ group, go, initial }: {
  group: GroupInfo
  /** closes Settings; false when something is still to save */
  go(): boolean
  /** where the page starts, for scenes and tests */
  initial?: { removing?: boolean }
}): ReactNode {
  const { t } = useLingui()
  const agents = useStore((s) => s.agents)
  const groupUpdate = useStore((s) => s.groupUpdate)
  const [saving, setSaving] = useState<Part | null>(null)
  const [failed, setFailed] = useState<Part | null>(null)
  const [removing, setRemoving] = useState(initial?.removing ?? false)
  const [withBots, setWithBots] = useState(false)
  const [description, setDescription] = useState(group.description)
  const { id, name, members, coordinatorId } = group

  const save = (part: Part, patch: Parameters<typeof groupUpdate>[1]): void => {
    setSaving(part)
    setFailed(null)
    void groupUpdate(id, patch).catch(() => setFailed(part)).finally(() => setSaving(null))
  }
  // what is written is saved on leaving the field, and also when Esc closes the page under it
  const written = useRef(group.description)
  const saved = useRef(group.description)
  const sending = useRef(0)
  // the answer to a save, or a change made elsewhere, never replaces what is being written
  useEffect(() => {
    if (sending.current > 0) return
    const untouched = written.current === saved.current
    saved.current = group.description
    if (untouched) { written.current = group.description; setDescription(group.description) }
  }, [group.description])
  const describe = (): void => {
    if (written.current === saved.current) return
    const before = saved.current
    saved.current = written.current
    setFailed(null)
    sending.current += 1
    void groupUpdate(id, { description: written.current }).catch(() => { saved.current = before; setFailed('description') }).finally(() => { sending.current -= 1 })
  }
  useEffect(() => describe, [])

  const leads = canCoordinate(group, agents)
  const answers = leads.some((m) => m.agentId === coordinatorId)
  const lead = members.find((m) => m.agentId === coordinatorId)
  const rows = [...members].sort((a, b) => Number(b.agentId === coordinatorId) - Number(a.agentId === coordinatorId))
  const outside = agents.filter((a) => !a.parentId && !a.archivedAt && !a.deletedAt && !members.some((m) => m.agentId === a.id))
  const unsaved = (part: Part): ReactNode => failed === part &&
    <SettingsNote tone="destructive"><span role="alert"><Trans>Salvataggio non riuscito. Riprova.</Trans></span></SettingsNote>
  const face = (agentId: string, label: string): ReactNode => {
    const agent = agents.find((a) => a.id === agentId)
    return <span className="inline-flex max-w-full items-center gap-2">{agent && <Portrait agent={agent} size={18} />}<span className="min-w-0 truncate">{label}</span></span>
  }
  const size = <Plural value={members.length} one="Un bot" _2="Due bot" _3="Tre bot" _4="Quattro bot" _5="Cinque bot" _6="Sei bot" _7="Sette bot" _8="Otto bot" _9="Nove bot" _10="Dieci bot" other="# bot" />

  return (
    <SettingsPage>
      <Identity compact mark={<TeamMark icon={group.icon} color={group.color} boxed large />} name={name}
        detail={lead ? <>{size}, <Trans>coordina {lead.name}</Trans></> : size}
        action={<TeamLook key={id} group={group} align="end"><Button variant="secondary" size="sm"><Trans>Cambia icona</Trans></Button></TeamLook>} />

      <SettingsGroup label={<Trans>Chi c'è</Trans>} footer={<Trans>Puoi coinvolgere fino a cinque altri bot per messaggio.</Trans>}
        action={outside.length > 0 && members.length < MANUAL_TEAM_LIMIT ? <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="secondary" size="sm" disabled={saving === 'members'} data-testid="team-add"><Trans>Aggiungi un bot</Trans></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {outside.map((a) => <DropdownMenuItem key={a.id} onClick={() => save('members', { addMemberIds: [a.id] })}>{a.name}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu> : undefined}>
        {rows.map((m) => m.agentId === coordinatorId
          ? <SettingsRow key={m.agentId} title={face(m.agentId, m.name)}
              description={answers ? <Trans>Coordina e risponde quando non nomini nessuno</Trans> : <Trans>Non può più rispondere. Scegli chi coordina.</Trans>}
              control={leads.length > (answers ? 1 : 0) && <Select className={FIELD_ROW_CLS} data-testid="team-coordinator" aria-label={t`Chi coordina`} value={m.agentId} disabled={saving === 'members'}
                onChange={(e) => save('members', { coordinatorId: e.target.value })}>
                <option value={m.agentId} disabled={!answers}>{answers ? t`Coordinatore` : t`Scegli un bot`}</option>
                <optgroup label={t`Passa il ruolo a`}>
                  {leads.filter((l) => l.agentId !== m.agentId).map((l) => <option key={l.agentId} value={l.agentId}>{l.name}</option>)}
                </optgroup>
              </Select>} />
          : <SettingsRow key={m.agentId} title={face(m.agentId, m.name)}
              control={<Button variant="destructive" size="sm" aria-label={t`Togli ${m.name} dalla squadra`} disabled={saving === 'members'}
                onClick={() => save('members', { removeMemberIds: [m.agentId] })}><Trans>Togli</Trans></Button>} />)}
        {unsaved('members')}
      </SettingsGroup>

      <SettingsGroup label={<Trans>Descrizione</Trans>}>
        <div className="mt-px">
          <Textarea className="min-h-0" aria-label={t`Descrizione`} rows={2} value={description} data-testid="team-description"
            onChange={(e) => { written.current = e.target.value; setDescription(e.target.value) }} onBlur={describe} />
          {unsaved('description')}
        </div>
      </SettingsGroup>

      <SettingsGroup label={<Trans>Quanto fa da sola</Trans>}>
        {/* one block, so that no hairline crosses it */}
        <div className="mt-label-gap">
          <ChoiceCards<GroupAutonomy> label={t`Quanto fa da sola`} value={group.autonomy} disabled={saving === 'autonomy'} onChange={(autonomy) => save('autonomy', { autonomy })} options={[
            { value: 'ask', label: <Trans>Chiede tutto</Trans>, description: <Trans>Ogni azione con effetti passa da te. Per provare una squadra nuova.</Trans> },
            { value: 'box', label: <Trans>Libera nel computer, consigliata</Trans>, description: <Trans>Fa da sola ciò che resta nel computer isolato. Fuori dal computer chiede.</Trans> },
            { value: 'box_review', label: <Trans>Libera, con un revisore</Trans>, description: <Trans>In più, un revisore controlla ogni clic sui siti rispetto alla tua richiesta. I dubbi arrivano a te.</Trans> }
          ]} />
          {unsaved('autonomy')}
          <Card soft className="mt-4 flex flex-wrap gap-8" testId="team-alone">
            <Column title={<Trans>Fa da sola</Trans>} items={group.autonomy === 'ask' ? [<Trans>Niente che abbia effetti</Trans>] : [
              <Trans>File e comandi nel computer, senza rete</Trans>,
              <Trans>Leggere e cercare pagine web</Trans>,
              group.autonomy === 'box_review' ? <Trans>Clic sui siti approvati dal revisore</Trans> : <Trans>Parlarsi tra bot</Trans>,
              <Trans>Scrivere documenti in Libreria</Trans>
            ]} />
            <Column title={<Trans>Chiede sempre a te</Trans>} items={[
              <Trans>Moduli con i tuoi dati, login, Cassaforte</Trans>,
              <Trans>Pagamenti e acquisti</Trans>,
              <Trans>E-mail, messaggi e post verso fuori</Trans>,
              <Trans>Azioni sul tuo Mac</Trans>,
              <Trans>Eliminare un bot</Trans>
            ]} />
          </Card>
          <SettingsNote foot><Trans>Vale per tutti i bot della squadra. Il coordinatore non approva al posto tuo.</Trans></SettingsNote>
        </div>
      </SettingsGroup>

      <SettingsGroup label={<Trans>Altro</Trans>}>
        <SettingsRow title={<Trans>Archivia la squadra</Trans>} description={<Trans>La ritrovi tra gli archiviati.</Trans>}
          control={<Button variant="secondary" size="sm" data-testid="team-page-archive" onClick={() => { if (go()) void useStore.getState().groupArchive(id) }}><Trans>Archivia</Trans></Button>} />
        <SettingsRow title={removing ? <Trans>Elimina {name}?</Trans> : <Trans>Elimina la squadra</Trans>}
          description={withBots ? <Trans>Si cancellano la chat, le impostazioni e i bot creati per questa squadra.</Trans> : <Trans>Si cancellano la chat e le impostazioni. I bot restano.</Trans>}
          control={<>
            {removing && <Button variant="ghost" size="sm" autoFocus onClick={() => { setRemoving(false); setWithBots(false) }}><Trans>Annulla</Trans></Button>}
            <Button variant="destructive" size="sm" data-testid={removing ? 'team-page-delete-confirm' : 'team-page-delete'}
              onClick={() => { if (!removing) setRemoving(true); else if (go()) void useStore.getState().groupDeleteWithUndo(id, withBots) }}><Trans>Elimina</Trans></Button>
          </>} />
        {removing && <SettingsRow title={<Trans>Elimina anche i bot creati per questa squadra</Trans>}
          control={<Switch label={t`Elimina anche i bot creati per questa squadra`} checked={withBots} onChange={setWithBots} testId="team-page-delete-bots" />} />}
      </SettingsGroup>
    </SettingsPage>
  )
}

function Column({ title, items }: { title: ReactNode; items: ReactNode[] }): ReactNode {
  return (
    <div className="min-w-60 flex-1">
      <Text weight="medium" shrink={false} className="mb-2">{title}</Text>
      <ul className="flex flex-col">
        {items.map((item, i) => <li key={i} className="my-1"><Text as="span" tone="muted" shrink={false}>{item}</Text></li>)}
      </ul>
    </div>
  )
}
