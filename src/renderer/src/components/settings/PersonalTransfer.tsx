import { useRef, useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { measurePersonal, parsePersonal, roleRoutine, ROLE_BYTES, type PersonalBot } from '../../../../shared/portable-role'
import { describeCron } from '../../../../shared/cron-human'
import { api, useStore } from '../../store'
import { Button } from '../ui/button'
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import { ReviewDialogContent, ReviewHeading } from '../ui/review'
import { Select } from '../ui/select'
import { Text } from '../ui/text'
import { SettingsGroup } from './SettingsGroup'
import { Checkbox } from '../ui/checkbox'
import { Input } from '../ui/input'
import { FIELD_ROW_CLS, SettingsRow } from './SettingsRow'

type Draft = { value: PersonalBot; source?: string; file?: string; skipped?: boolean }

async function readBot(id: string): Promise<Draft> {
  const agent = (await api.listAgents()).find(a => a.id === id && !a.archivedAt && !a.deletedAt && !a.parentId)
  if (!agent) throw Error()
  const rows = await api.listRoutines(id)
  const routines = rows.filter(r => r.agent_id === id).map(roleRoutine).filter(r => r !== null)
  const page = await api.memoryList(id, { owner: 'bot', status: 'active', limit: 1000 })
  const notes = [...new Set(page.notes.filter(n => n.owner === 'bot' && n.status === 'active' &&
    !n.validTo && (!n.validFrom || Date.parse(n.validFrom) <= Date.now())).map(n => n.body.trim()))]
  return { source: id, skipped: page.more || notes.length !== page.notes.length || routines.length !== rows.length,
    value: { format: 'homun-personal', version: 1, name: agent.name, instructions: agent.description, routines, notes } }
}

export function PersonalTransfer() {
  const { i18n } = useLingui()
  const bots = useStore(s => s.agents).filter(a => !a.parentId && !a.deletedAt && !a.archivedAt)
  const [id, choose] = useState('')
  const [draft, setDraft] = useState<Draft>()
  const [busy, setBusy] = useState(false)
  const [status, report] = useState<'load' | 'invalid' | 'saved' | 'created' | 'existing' | 'removed' | 'failed' | 'changed'>()
  const [picked, setPicked] = useState<string[]>([])
  const [copyId, setCopyId] = useState<string>()
  const importButton = useRef<HTMLButtonElement>(null)
  const exportButton = useRef<HTMLButtonElement>(null)
  const value = draft?.value
  const notes = value?.notes.filter((_, i) => picked.includes('n'+i)) ?? []
  const routines = value?.routines.filter((_, i) => picked.includes('r'+i)) ?? []
  let bytes: number | undefined
  if (draft?.source && value && routines.length <= 20 && notes.length <= 50) {
    try { bytes = measurePersonal({ ...value, routines, notes }).bytes }
    catch { /* Invalid text is reported by the existing confirmation check. */ }
  }
  const tooLarge = bytes !== undefined && bytes > ROLE_BYTES
  const toggle = (key: string) => {
    report(undefined)
    setPicked(old => old.includes(key) ? old.filter(k => k !== key) : [...old, key])
  }

  async function review(file?: File) {
    setBusy(true)
    report(undefined)
    setPicked([])
    try {
      if (file) {
        if (file.size > ROLE_BYTES) throw Error()
        const raw = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
        setDraft({ file: file.name, value: parsePersonal(raw) })
      } else setDraft(await readBot(id))
    } catch { report(file ? 'invalid' : 'load') }
    finally { setBusy(false) }
  }

  async function confirm() {
    if (!value || !draft || busy) return
    setBusy(true)
    report(undefined)
    try {
      const raw = JSON.stringify({ ...value, routines, notes })
      try { parsePersonal(raw) } catch { report('invalid'); return }
      if (draft.source) {
        const fresh = await readBot(draft.source)
        if (JSON.stringify(fresh.value) !== JSON.stringify(value)) {
          setDraft(fresh)
          setPicked([])
          report('changed')
          return
        }
        if (!await api.savePersonal(raw)) return
        report('saved')
      } else {
        const result = await api.importPersonal(raw)
        setCopyId(result.id)
        report(result.status)
      }
      setDraft(undefined)
      setPicked([])
    } catch { report('failed') }
    finally { setBusy(false) }
  }

  const message = status && <Text role="status" size="small" tone={['saved','created','existing'].includes(status) ? 'ok' : 'destructive'}>
    {status === 'load' ? <Trans id="personal.load">Bot o memoria non disponibili. Riprova.</Trans> : status === 'invalid' ? <Trans id="personal.invalid">Controlla il formato personale Homun 1, i testi, eventuali segreti e la dimensione massima di 128 KiB.</Trans> : status === 'changed' ? <Trans id="personal.changed">Il bot è cambiato. Rivedi le selezioni.</Trans>
      : status === 'saved' ? <Trans id="personal.saved">Copia personale salvata in chiaro.</Trans> : status === 'created' ? <Trans id="personal.created">Bot creato. Trovi la copia nella barra laterale.</Trans> : status === 'existing' ? <Trans id="personal.existing">Copia già importata. Il bot è rimasto invariato.</Trans>
      : status === 'removed' ? <Trans id="personal.removed">Copia presente in Archiviati o Eliminati. Ripristinala da lì.</Trans> : <Trans id="personal.failed">Operazione non riuscita. Controlla la memoria e le routine. Per esportare scegli un file nuovo.</Trans>}
  </Text>
  return <SettingsGroup label={<Trans id="personal.label">Trasferisci un bot personale</Trans>}>
    <SettingsRow title={<Trans id="personal.out">Esporta in un file locale</Trans>} stacked control={<div className="flex flex-wrap items-center gap-2">
      <Select className={`${FIELD_ROW_CLS} w-auto max-w-full`} aria-label={i18n._('personal.bot')} data-testid="personal-bot"
        value={id} disabled={busy} onChange={e => { choose(e.target.value); report(undefined) }}>
        <option value=""><Trans id="personal.bot">Scegli un bot</Trans></option>
        {bots.map(b => {
          const peers = bots.filter(a => a.name === b.name)
          const suffix = peers.length > 1 ? ' (' + (peers.indexOf(b) + 1) + ')' : ''
          return <option key={b.id} value={b.id}>{b.name + suffix}</option>
        })}
      </Select>
      <Button variant="secondary" size="sm" disabled={busy || !bots.some(b => b.id === id)} ref={exportButton} data-testid="personal-out" onClick={() => review()}><Trans id="personal.review">Rivedi copia</Trans></Button>
    </div>} />
    <SettingsRow title={<Trans id="personal.in">Importa una copia personale</Trans>} control={<>
      <Input className={`${FIELD_ROW_CLS} hidden`} type="file" id="personal-file" hidden accept=".json" disabled={busy} onChange={e => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (file) void review(file)
      }} />
      <Button size="sm" variant="secondary" ref={importButton} data-testid="personal-pick" disabled={busy} onClick={() => document.getElementById('personal-file')?.click()}><Trans id="personal.pick">Scegli file</Trans></Button>
    </>} />
    {busy && !draft && <Text role="status"><Trans id="personal.wait">Operazione in corso…</Trans></Text>}
    {!draft && message}
    {!draft && (status === 'created' || status === 'existing') && copyId && bots.some(b => b.id === copyId) &&
      <Button size="sm" variant="secondary" data-testid="personal-open" onClick={() => {
        const store = useStore.getState()
        void store.select(copyId)
        store.setSettingsOpen(false)
      }}><Trans id="personal.open">Apri copia</Trans></Button>}
    {draft && value && <Dialog open onOpenChange={v => { if (!v && !busy) { setDraft(undefined); setPicked([]); report(undefined) } }}>
      <ReviewDialogContent data-testid="personal-review"
        onCloseAutoFocus={e => {
          const trigger = draft.source ? exportButton.current : importButton.current
          if (trigger) {
            e.preventDefault()
            trigger.focus()
          }
        }}
        onOpenAutoFocus={e => { e.preventDefault(); document.getElementById('personal-heading')?.focus() }}>
        <DialogHeader><DialogTitle><ReviewHeading id="personal-heading">
          {draft.source ? <Trans id="personal.export">Esporta bot</Trans> : <Trans id="personal.import">Crea una copia</Trans>} · <bdi>{value.name}</bdi>
        </ReviewHeading></DialogTitle></DialogHeader>
        {draft.file && <Text size="small" className="break-all"><bdi>{draft.file}</bdi> · <Trans id="personal.origin">Origine non verificata. Accetta solo testi che riconosci.</Trans></Text>}
        <Text size="small">{draft.source ? <Trans id="personal.plain">Chiunque abbia il file in chiaro può leggerlo. Conserva la copia in un luogo privato. Il bot originale resta invariato.</Trans> : <Trans id="personal.copy">Il file è in chiaro. La copia separata chiederà conferma per gli effetti esterni, salvo i consensi già dati.</Trans>} <Trans id="personal.cloud">Istruzioni e note potranno influire sulle risposte e arrivare al modello cloud durante futuri incarichi a pagamento.</Trans></Text>
        <Text weight="medium"><Trans id="personal.instructions">Istruzioni incluse</Trans></Text>
        <Text className="whitespace-pre-wrap break-words">{value.instructions || '—'}</Text>
        <fieldset disabled={busy} className="min-w-0 space-y-3">
          {!!value.routines.length && <Text weight="medium"><Trans id="personal.routines">Routine facoltative · In pausa nel fuso di destinazione</Trans></Text>}
          {value.routines.map((r, i) => <label key={i} className="flex items-start gap-2">
            <Checkbox className="mt-1" checked={picked.includes('r'+i)} onChange={() => toggle('r'+i)} />
            <span className="min-w-0 break-words"><bdi>{r.title}</bdi> · {describeCron(r.schedule, i18n.locale === 'it' ? 'it' : 'en')} · {r.schedule}
              <Text as="span" size="small" className="block whitespace-pre-wrap">{r.prompt}</Text></span>
          </label>)}
          {!!value.notes.length && <Text weight="medium"><Trans id="personal.notes">Note private facoltative · Salvate nel diario del nuovo bot</Trans></Text>}
          {value.notes.map((n, i) => <label key={i} className="flex items-start gap-2">
            <Checkbox className="mt-1" checked={picked.includes('n'+i)} onChange={() => toggle('n'+i)} />
            <span className="min-w-0 whitespace-pre-wrap break-words"><bdi>{n}</bdi></span>
          </label>)}
        </fieldset>
        {draft.skipped && <Text size="small"><Trans id="personal.skip">Sono escluse routine non compatibili o note duplicate, con limiti di validità o oltre le prime 1.000.</Trans></Text>}
        <Text size="small" tone="muted"><Trans id="personal.exclude">Esclusi chat, file, cartelle, memoria condivisa, chiavi, connessioni, modelli e permessi. Nessun incarico partirà ora.</Trans></Text>
        <Text size="small"><Trans id="personal.selected">Selezione</Trans> · <Trans id="personal.nr">Routine</Trans> {routines.length}/20 · <Trans id="personal.nn">Note</Trans> {notes.length}/50
          {bytes !== undefined && <span data-testid="personal-size" data-bytes={bytes}> · {Math.ceil(bytes / 1024)}/{ROLE_BYTES / 1024} <Trans>KiB</Trans></span>}
        </Text>
        {tooLarge && <Text role="alert" size="small" tone="destructive"><Trans id="personal.tooLarge">La copia supera 128 KiB. Deseleziona alcune note o routine.</Trans></Text>}
        {message}
        <DialogFooter>
          <Button variant="secondary" disabled={busy} onClick={() => {setDraft(undefined); setPicked([]); report(undefined)}}><Trans id="personal.cancel">Annulla</Trans></Button>
          <Button data-testid="personal-confirm" disabled={busy || tooLarge || routines.length > 20 || notes.length > 50} onClick={confirm}>
            {busy ? <Trans id="personal.wait">Operazione in corso…</Trans> : draft.source ? <Trans id="personal.save">Conferma ed esporta</Trans> : <Trans id="personal.create">Conferma e crea bot</Trans>}
          </Button>
        </DialogFooter>
      </ReviewDialogContent>
    </Dialog>}
  </SettingsGroup>
}

