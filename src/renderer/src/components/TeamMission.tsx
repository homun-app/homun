import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import type { MissionCommand, MissionInfo } from '../../../shared/types/groups'
import { api } from '../store'
import { Button } from './ui/button'
import { Card } from './ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog'
import { Tag } from './ui/tag'
import { Text } from './ui/text'
import { Textarea } from './ui/textarea'
import { Input } from './ui/input'
import { MissionDocumentField, useDocumentCheck } from './MissionDocumentField'
import { Switch } from './ui/switch'

function useCommand(group: number) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  async function submit(command: MissionCommand, done?: () => void) {
    if (busy) return
    setBusy(true)
    setFailed(false)
    try {
      await api.groupMission(group, command)
      done?.()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  const error = failed && <Text tone="destructive" size="small" role="alert">
    <Trans>Operazione non riuscita. Controlla lo stato del team e riprova.</Trans>
  </Text>
  return { busy, submit, error }
}

function PlanField({ value, change, required }: { value: string; change(value: string): void; required?: boolean }) {
  const { t } = useLingui()
  return (
    <label className="flex flex-col gap-2">
      <Text weight="medium">{required ? <Trans>Piano di lavoro</Trans> : <Trans>Piano di lavoro (facoltativo)</Trans>}</Text>
      <Textarea value={value} maxLength={1500} data-testid="mission-plan"
        placeholder={required ? undefined : t`Lascia che il coordinatore scelga i passaggi o scrivili qui`}
        onChange={event => change(event.target.value)} />
    </label>
  )
}

export function StartMission({ group, objective, done, hasSpecialists }: { group: number; hasSpecialists: boolean; objective: string; done(): void }) {
  const { t } = useLingui()
  const [open, setOpen] = useState(false)
  const [plan, setPlan] = useState('')
  const [delegate, setDelegate] = useState(true)
  const allowSpecialists = hasSpecialists && delegate
  const [source, setSource] = useState('')
  const [quote, setQuote] = useState('')
  const excerpt = quote.trim() || undefined
  const citation = source.trim() || undefined
  const invalidSource = /[\[\]\p{Cc}]/u.test(source)
  const [criteria, setCriteria] = useState('')
  const verification = useDocumentCheck()
  const { busy, error, submit } = useCommand(group)
  const lines = criteria.split('\n').map(line => line.trim()).filter(Boolean)
  const invalidExcerpt = !!excerpt && (!citation || /[\p{Cc}]/u.test(quote))
  const invalid = (!!verification.check && !verification.token) || invalidExcerpt || lines.length > 8 || lines.some(line => line.length > 300) || objective.length > 4000
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(true)} data-testid="mission-start">
        <Trans>Missione</Trans>
      </Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle><Trans>Affida una missione al team</Trans></DialogTitle>
          <DialogDescription><Trans>Il coordinatore organizza il lavoro. Tu verifichi la consegna. Restano valide le autorizzazioni del team.</Trans></DialogDescription>
        </DialogHeader>
        <Text weight="medium" className="max-h-32 overflow-auto whitespace-pre-wrap wrap-anywhere">{objective}</Text>
        <label className="flex flex-col gap-2">
          <Text weight="medium"><Trans>Cosa deve essere verificato?</Trans></Text>
          <Textarea autoFocus value={criteria} onChange={e => setCriteria(e.target.value)}
            placeholder={t`Un criterio per riga, ad esempio “Indica le fonti per ogni prezzo”`} data-testid="mission-criteria" />
        </label>
        <label className="flex flex-col gap-1">
          <Text weight="medium"><Trans>Fonte da citare (facoltativa)</Trans></Text>
          <Input readOnly={!!verification.token} value={source} maxLength={120} data-testid="mission-source" aria-invalid={invalidSource}
            placeholder={t`Ad esempio, Brief A, pagina 2`} onChange={e => { verification.reset(); setSource(e.target.value) }} />
          {invalidSource && <Text tone="destructive" size="small"><Trans>Usa un nome senza parentesi quadre o caratteri di controllo.</Trans></Text>}
        </label>
        {(citation || excerpt) && (
          <label className="flex flex-col gap-1">
            <Text weight="medium"><Trans>Estratto da riportare alla lettera (facoltativo)</Trans></Text>
            <Input readOnly={!!verification.token} value={quote} maxLength={300} data-testid="mission-excerpt" aria-invalid={invalidExcerpt}
              placeholder={t`Incolla una frase della fonte`} onChange={e => { verification.reset(); setQuote(e.target.value) }} />
            {invalidExcerpt && <Text tone="destructive" size="small"><Trans>Indica la fonte e usa un estratto su una sola riga.</Trans></Text>}
          </label>
        )}
        {citation && excerpt && !invalidSource && !invalidExcerpt && <MissionDocumentField verification={verification}
          select={file => void verification.inspect(file, group, citation, excerpt)} />}
        {hasSpecialists && (
          <div className="flex items-center justify-between gap-2">
            <Text size="small"><Trans>Consenti turni agli altri membri attuali del team</Trans></Text>
            <Switch label={t`Consenti turni agli altri membri attuali del team`} checked={delegate} onChange={setDelegate} disabled={busy} />
          </div>
        )}
        <PlanField value={plan} change={setPlan} />
        {!plan.trim() && <Text tone="muted" size="small"><Trans>Chiedere un piano usa il modello del coordinatore e può avere un costo. Il team aspetterà la tua conferma.</Trans></Text>}
        {invalid && <Text tone="destructive" size="small"><Trans>Massimo 4.000 caratteri per l’obiettivo e 8 criteri da 300 caratteri.</Trans></Text>}
        {error}
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)}><Trans>Indietro</Trans></Button>
          {!plan.trim() && <Button variant="secondary" disabled={busy || invalidSource || invalid || !lines.length}
            onClick={() => void submit({ action: 'propose', allowSpecialists, objective, citation, excerpt, documentToken: verification.token, criteria: lines }, done)}>
            <Trans>Chiedi un piano</Trans>
          </Button>}
          <Button disabled={busy || invalidSource || invalid || !lines.length} onClick={() => void submit({ action: 'start', allowSpecialists, objective, citation, excerpt, documentToken: verification.token, criteria: lines, plan: plan.trim() }, done)}>
            <Trans>Avvia missione</Trans>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function MissionCard({ group, objective, info, owner }: { group: number; objective: string; info: MissionInfo; owner?: string }) {
  const { t, i18n } = useLingui()
  const { state, root, version, result } = info
  const verification = useDocumentCheck()
  const { busy, error, submit } = useCommand(group)
  const [checked, setChecked] = useState(() => info.criteria.map(() => false))
  const [draft, setPlan] = useState<string | null>(null)
  const plan = draft ?? info.plan ?? ''
  const [editing, setEditing] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [confirm, setConfirm] = useState(false)
  const labels = {
    planning: t`Preparazione del piano`, 'plan-review': t`Piano da confermare`,
    working: t`In corso`, paused: t`In pausa dopo i turni attivi`, cancelled: t`Annullata`,
    incomplete: t`Manca la consegna`, review: t`Da verificare`, accepted: t`Consegna accettata`, revised: t`Correzione richiesta`
  }
  const cost = info.cost === null ? t`Costo non disponibile` :
    t`Costo registrato: ${new Intl.NumberFormat(i18n.locale, { style: 'currency', currency: 'USD', maximumFractionDigits: 5 }).format(info.cost)}`
  return (
    <Card className="flex flex-col gap-3 wrap-anywhere" testId="team-mission">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Text size="small" weight="medium"><Trans>Missione #{root}</Trans>{owner && ` · ${owner}`}</Text>
        <span role="status"><Tag tone={state === 'accepted' ? 'ok' : state === 'review' || state === 'incomplete' ? 'waiting' : 'muted'}>{state === 'incomplete' && info.citationMissing ? t`Manca la citazione` : state === 'incomplete' && info.excerptMissing ? t`Estratto da correggere` : labels[state]}</Tag></span>
      </div>
      <Text weight="medium" className="whitespace-pre-wrap">{objective}</Text>
      {info.specialistCount === 0 && <Text size="caption" tone="muted"><Trans>Turni di team riservati al coordinatore</Trans></Text>}
      {info.previous && <Text size="caption" tone="muted"><Trans>Revisione della missione #{info.previous}</Trans></Text>}
      {state === 'plan-review' && (
        <>
          <Text size="small">{info.plan
            ? <Trans>Puoi modificare la proposta del coordinatore prima di avviare il lavoro.</Trans>
            : <Trans>Il coordinatore non ha prodotto un piano. Scrivi i passaggi oppure annulla la missione.</Trans>}</Text>
          <PlanField value={plan} change={setPlan} required />
        </>
      )}
      {info.plan && state !== 'plan-review' && state !== 'planning' && !editing && state !== 'incomplete' && (
        <div className="flex flex-col gap-1">
          <Text size="caption" tone="muted"><Trans>Piano di lavoro</Trans></Text>
          <Text size="small" className="max-h-32 overflow-auto whitespace-pre-wrap" tabIndex={0}>{info.plan}</Text>
        </div>
      )}
      {info.feedback && <Text size="small">{info.feedback}</Text>}
      {result && (
        <div className="flex flex-col gap-1">
          <Text size="caption" tone="muted"><Trans>Consegna del coordinatore</Trans></Text>
          <Text className="max-h-48 overflow-auto whitespace-pre-wrap" tabIndex={0}>{result}</Text>
        </div>
      )}
      <Text size="caption" tone="muted">{state === 'review' ? <Trans>Conferma i criteri che hai verificato</Trans> : <Trans>Criteri di verifica</Trans>}</Text>
      {info.citation && !info.excerpt && (
        <Text size="small" tone={state === 'incomplete' && info.citationMissing ? 'destructive' : 'muted'}>
          <Trans>Riferimento richiesto</Trans> [{info.citation}]
          {state === 'review' && <Trans> · Citazione presente. Verifica che la fonte confermi il risultato.</Trans>}
        </Text>
      )}
      {info.excerpt && (
        <div className="flex flex-col gap-1 wrap-anywhere" data-testid="mission-evidence">
          <Text size="small" tone={state === 'incomplete' && info.excerptMissing ? 'destructive' : 'muted'}>
            {state === 'review' || state === 'accepted'
              ? <Trans>Estratto identico. Verifica che sostenga la conclusione.</Trans>
              : <Trans>Testo richiesto con il riferimento</Trans>}
          </Text>
          <Text size="small">«{info.excerpt}» [{info.citation}]</Text>
        </div>
      )}
      {info.document && <MissionDocumentField verification={verification} original={info.document}
        select={state === 'review' && !editing ? file => void verification.inspect(file, group, info.citation!, info.excerpt!, info) : undefined} />}
      {info.criteria.map((criterion, index) => (
        <div key={index} className="flex items-center justify-between gap-2">
          <Text size="small">{state === 'accepted' ? '✓ ' : ''}{criterion}</Text>
          {state === 'revised' && info.reviewedCriteria && (
            <Tag tone={info.reviewedCriteria[index] ? 'ok' : 'muted'}>
              {info.reviewedCriteria[index] ? t`Verificato` : t`Da verificare`}
            </Tag>
          )}
          {(state === 'review' || (state === 'incomplete' && !!result)) && <Switch label={criterion} checked={checked[index]!} disabled={busy}
            onChange={v => setChecked(old => old.map((b, i) => i === index ? v : b))} />}
        </div>
      ))}
      <Text size="caption" tone="muted">{cost}{info.unknown > 0 && info.cost !== null && <Trans> · parziale</Trans>}</Text>
      {((state === 'review' && editing) || state === 'incomplete') && (
        <>
          <PlanField value={plan} change={setPlan} />
          <Textarea autoFocus={editing} min="sm" maxLength={1000} aria-label={t`Correzione`} placeholder={t`Cosa deve correggere il team?`}
            value={feedback} onChange={e => setFeedback(e.target.value)} />
        </>
      )}
      {error}
      {state !== 'accepted' && state !== 'revised' && state !== 'cancelled' && (
        <div className="flex flex-wrap items-center gap-2">
          {state === 'plan-review' && <Button size="sm" disabled={busy || !plan.trim()}
            onClick={() => void submit({ action: 'confirm-plan', root, plan: plan.trim() })}>
            <Trans>Conferma e avvia</Trans>
          </Button>}
          {state === 'working' && <Button size="sm" variant="secondary" disabled={busy} onClick={() => void submit({ action: 'pause', root })}><Trans>Pausa dopo il turno</Trans></Button>}
          {state === 'paused' && <Button size="sm" disabled={busy} onClick={() => void submit({ action: 'resume', root })}><Trans>Riprendi</Trans></Button>}
          {state === 'review' && !editing && <Button size="sm" disabled={busy || (!!info.document && !verification.token) || !checked.every(Boolean)}
            onClick={() => void submit({ action: 'approve', root, version, checked, documentToken: verification.token })}><Trans>Accetta consegna</Trans></Button>}
          {state === 'review' && !editing && <Button size="sm" variant="secondary" onClick={() => { setConfirm(false); setEditing(true) }}><Trans>Chiedi correzione</Trans></Button>}
          {((state === 'review' && editing) || state === 'incomplete') &&
            <Button size="sm" variant="secondary" disabled={busy || !feedback.trim()} onClick={() => void submit({ action: 'revise', root, version, feedback, checked, plan: plan.trim() })}>
              <Trans>Invia correzione</Trans>
            </Button>}
          {editing && state === 'review' && <Button size="sm" variant="ghost" onClick={() => setEditing(false)}><Trans>Indietro</Trans></Button>}
          {state !== 'working' && state !== 'planning' && !editing && <Button size="sm" variant="ghost" disabled={busy} onClick={() => confirm ? void submit({ action: 'cancel', root }) : setConfirm(true)}>
            {confirm ? <Trans>Conferma annullamento</Trans> : <Trans>Annulla missione</Trans>}
          </Button>}
          {confirm && !editing && <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}><Trans>Indietro</Trans></Button>}
        </div>
      )}
    </Card>
  )
}
