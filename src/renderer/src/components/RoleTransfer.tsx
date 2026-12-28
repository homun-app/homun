import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { describeCron } from '../../../shared/cron-human'
import { parseRole, roleRoutine, ROLE_BYTES, type PortableRole, type RoleRoutine } from '../../../shared/portable-role'
import type { Agent } from '../../../shared/types'
import { api, useStore } from '../store'
import { SettingsRow } from './settings/SettingsRow'
import { Button } from './ui/button'
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog'
import { Input } from './ui/input'
import { ReviewDialogContent, ReviewHeading } from './ui/review'
import { Select } from './ui/select'
import { Text } from './ui/text'
import { Textarea } from './ui/textarea'

type Draft = { role: PortableRole; options: RoleRoutine[]; file?: string; skipped?: boolean }

export function RoleTransfer({ agent, close, disabled }: { agent?: Agent; close?: () => void; disabled?: boolean }) {
  const { i18n } = useLingui()
  const select = useStore(s => s.select)
  const [draft, set] = useState<Draft>()
  const [busy, lock] = useState(false)
  const [error, fail] = useState<'invalid' | 'write' | 'removed' | 'load' | 'create'>()
  const [saved, done] = useState(false)
  const [existing, found] = useState<string>()
  const reset = () => { set(undefined); fail(undefined); found(undefined) }

  async function prepare(file?: File) {
    lock(true)
    reset()
    done(false)
    try {
      if (agent) {
        const rows = await api.listRoutines(agent.id)
        const options = rows.filter(r => r.agent_id === agent.id).map(roleRoutine).filter(r => r !== null)
        set({ role: { format: 'homun-role', version: 1, name: agent.name, instructions: agent.description },
          options, skipped: options.length !== rows.length })
      } else if (file) {
        if (file.size > ROLE_BYTES) throw Error()
        const role = parseRole(new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()))
        set({ role, options: role.routine ? [role.routine] : [], file: file.name })
      }
    } catch { fail(agent ? 'load' : 'invalid') }
    finally { lock(false) }
  }

  async function open(id: string) {
    await select(id)
    reset()
    close?.()
  }

  async function confirm() {
    if (!draft || busy) return
    lock(true)
    fail(undefined)
    try {
      const raw = JSON.stringify(draft.role)
      try { parseRole(raw) } catch { fail('invalid'); return }
      if (agent) {
        if (await api.saveRole(raw)) { reset(); done(true) }
      } else {
        const result = await api.importRole(raw)
        if (result.status === 'removed') fail('removed')
        else if (result.status === 'existing') found(result.id)
        else await open(result.id)
      }
    } catch { fail(agent ? 'write' : 'create') }
    finally { lock(false) }
  }

  const warning = error && <Text tone="destructive" role="alert" size="small">
    {error === 'removed' ? <Trans id="role.removed">Ruolo già importato. Recupera il bot da Archiviati o Eliminati.</Trans>
      : error === 'load' ? <Trans id="role.load">Routine non disponibili. Riprova.</Trans>
      : error === 'write' ? <Trans id="role.write">Salvataggio non riuscito. Scegli un nome di file nuovo e controlla la pianificazione.</Trans>
      : error === 'create' ? <Trans id="role.createError">Importazione non riuscita. Controlla la pianificazione e riprova.</Trans>
      : <Trans id="role.invalid">Controlla il formato Homun 1, i campi obbligatori, la lunghezza e gli eventuali segreti nei testi.</Trans>}
  </Text>
  const role = draft?.role
  const routine = role?.routine
  const update = (patch: Partial<PortableRole>) => {
    if (draft) set({ ...draft, role: { ...draft.role, ...patch } })
    fail(undefined)
  }
  return <div className={agent ? undefined : 'space-y-2'}>
    {agent ? <SettingsRow title={<Trans>Esporta il ruolo</Trans>}
      description={<><Trans>Istruzioni e compito, senza conversazioni.</Trans>{agent.importedRole && <> <Trans id="role.origin">Da file Homun 1 · Autore non verificato</Trans></>}</>}
      control={<Button variant="secondary" size="sm" data-testid="export-role" disabled={busy || disabled} onClick={() => prepare()}>
        <Trans>Esporta</Trans>
      </Button>} /> : <>
      <Input className="hidden" hidden type="file" id="role-file" accept=".json" disabled={busy || disabled}
        onChange={e => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void prepare(file)
        }} />
      <Button variant="secondary" size="sm" data-testid="import-role" disabled={busy || disabled}
        onClick={() => document.getElementById('role-file')?.click()}>
        <Trans id="role.import">Importa ruolo da file</Trans>
      </Button>
    </>}
    {saved && <Text role="status"><Trans id="role.saved">Ruolo salvato in locale.</Trans></Text>}
    {!draft && warning}
    {draft && role && <Dialog open onOpenChange={v => { if (!v && !busy) reset() }}>
      <ReviewDialogContent data-testid="role-review"
        onOpenAutoFocus={e => { e.preventDefault(); document.getElementById('role-heading')?.focus() }}>
        <DialogHeader><DialogTitle tabIndex={-1}><ReviewHeading id="role-heading">{agent ? <Trans id="role.export">Esporta ruolo</Trans> : <Trans id="role.title">Importa un ruolo</Trans>}</ReviewHeading></DialogTitle></DialogHeader>
        {existing ? <>
          <Text role="status"><Trans id="role.existing">Ruolo già importato. Il bot e le sue modifiche sono rimasti invariati.</Trans></Text>
          <Button data-testid="open-role" onClick={() => void open(existing).catch(() => fail('create'))}><Trans id="role.open">Apri bot</Trans></Button>
        </> : <>
          {agent ? <Text size="small"><Trans id="role.review">Modifica questa copia prima di salvarla in chiaro. Rimuovi dati privati e segreti. Restano esclusi chat, memoria, cronologia, file, connessioni, modelli e permessi.</Trans></Text>
            : <Text size="small" tone="muted" className="break-all"><bdi>{draft.file}</bdi> · <Trans id="role.origin">Da file Homun 1 · Autore non verificato</Trans></Text>}
          <fieldset disabled={busy} className="min-w-0 space-y-3">
            <label className="block"><Trans>Nome</Trans>
              <Input value={role.name} maxLength={80} onChange={e => update({ name: e.target.value })} />
            </label>
            <label className="block"><Trans>Istruzioni permanenti</Trans>
              <Textarea rows={4} data-testid="role-instructions" value={role.instructions} maxLength={16000}
                onChange={e => update({ instructions: e.target.value })} />
            </label>
            {!agent && <Text size="small"><Trans id="role.cloud">Controlla queste istruzioni. Guideranno tutte le conversazioni e dal primo incarico potranno arrivare al modello scelto, anche cloud, con i relativi costi.</Trans></Text>}
            {!!draft.options.length && <label className="block">
              <Trans id="role.routine">Routine facoltativa · In pausa</Trans>
              <Select data-testid="role-routine"
                defaultValue={routine ? 0 : -1} onChange={e => update({ routine: draft.options[Number(e.target.value)] })}>
                <option value={-1}><Trans id="role.none">Senza routine</Trans></option>
                {draft.options.map((r, i) => <option key={i} value={i}>{r.title}</option>)}
              </Select>
            </label>}
            {draft.skipped && <Text size="small" tone="muted"><Trans id="role.skip">Le routine con eventi, intervalli approssimativi, recuperi o più orari non sono trasferibili in questo formato.</Trans></Text>}
            {routine && <>
              <label className="block"><Trans id="role.name">Titolo della routine</Trans>
                <Input value={routine.title} maxLength={80} onChange={e => update({ routine: { ...routine, title: e.target.value } })} />
              </label>
              <Text size="small">{describeCron(routine.schedule, i18n.locale === 'it' ? 'it' : 'en')} · {routine.schedule} · {agent
                ? <Trans id="role.zone">Fuso del destinatario</Trans> : Intl.DateTimeFormat().resolvedOptions().timeZone}</Text>
              <label className="block"><Trans id="role.task">Incarico della routine</Trans>
                <Textarea rows={3} value={routine.prompt} maxLength={4000} onChange={e => update({ routine: { ...routine, prompt: e.target.value } })} />
              </label>
            </>}
          </fieldset>
          {!agent && <Text size="small"><Trans id="role.local">Creazione locale gratuita, senza avvio automatico. Il bot chiederà conferma per gli effetti esterni, salvo i consensi già dati.</Trans></Text>}
        </>}
        {warning}
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={reset}><Trans>Annulla</Trans></Button>
          {!existing && <Button data-testid="confirm-role" disabled={busy} onClick={confirm}>
            {agent ? <Trans id="role.save">Salva file in chiaro</Trans> : <Trans id="role.create">Crea bot in locale</Trans>}
          </Button>}
        </DialogFooter>
      </ReviewDialogContent>
    </Dialog>}
  </div>
}
