import { MissionDelivery } from './MissionDelivery'
import { criterionLabels, MissionComparison } from './MissionComparison'
import { useRef, useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import type { MissionCommand, MissionInfo } from '../../../shared/types/groups'
import { api, useStore } from '../store'
import { shortModelName } from './RightPanel'
import { Button } from './ui/button'
import { Card } from './ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog'
import { Tag } from './ui/tag'
import { Text } from './ui/text'
import { Textarea } from './ui/textarea'
import { Select } from './ui/select'
import { Input } from './ui/input'
import { MissionDocumentField, useDocumentChecks } from './MissionDocumentField'
import { Switch } from './ui/switch'

function useCommand(group: number) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<'route' | 'other' | null>(null)
  async function submit(command: MissionCommand, done?: () => void) {
    if (busy) return
    setBusy(true)
    setFailed(null)
    try {
      await api.groupMission(group, command)
      done?.()
    } catch (reason) {
      setFailed(String(reason).includes('Mission model changed') ? 'route' : 'other')
    } finally {
      setBusy(false)
    }
  }
  const error = failed && <Text tone="destructive" size="small" role="alert">
    {failed === 'route'
      ? <Trans>La configurazione del piano è cambiata o non è verificabile. Ripristina il modello originale e l’indirizzo del servizio oppure annulla e chiedi un nuovo piano.</Trans>
      : <Trans>Operazione non riuscita. Controlla lo stato della squadra e riprova.</Trans>}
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

function emptySource(id: number) {
  return { id, source: '', quote: '', target: null as { index: number; text: string } | null }
}

export function StartMission({ group, objective, done, hasSpecialists }: { group: number; hasSpecialists: boolean; objective: string; done(): void }) {
  const { t } = useLingui()
  const [open, setOpen] = useState(false)
  const [plan, setPlan] = useState('')
  const [delegate, setDelegate] = useState(true)
  const allowSpecialists = hasSpecialists && delegate
  const nextId = useRef(1)
  const [activeSource, setActiveSource] = useState<number | null>(0)
  const [drafts, setDrafts] = useState([emptySource(0)])
  const [criteria, setCriteria] = useState('')
  const verify = useDocumentChecks()
  const { busy, error, submit } = useCommand(group)
  const lines = criteria.split('\n').map(line => line.trim()).filter(Boolean)
  const fields = drafts.map(draft => {
    const { id, target } = draft
    const verification = verify(id)
    const citation = draft.source.trim()
    const excerpt = draft.quote.trim() || undefined
    const invalidSource = /[\[\]\p{Cc}]/u.test(draft.source)
    const invalidExcerpt = !!excerpt && (!citation || /\p{Cc}/u.test(draft.quote))
    const stale = !!target && lines[target.index] !== target.text
    const patch = (change: Partial<typeof draft>) =>
      setDrafts(old => old.map(item => item.id === id ? { ...item, ...change } : item))
    return { draft, verification, citation, excerpt, invalidSource, invalidExcerpt, stale, patch }
  })
  const invalid = fields.some(f => f.invalidSource || f.invalidExcerpt || f.stale ||
    (!f.citation && drafts.length > 1) || (!!f.verification.check && !f.verification.token)) ||
    lines.length > 8 || lines.some(line => line.length > 300) || objective.length > 4000
  const sources = fields.filter(f => f.citation).map(f => ({
    citation: f.citation, excerpt: f.excerpt, documentToken: f.verification.token, criterion: f.draft.target?.index ?? null
  }))
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(true)} data-testid="mission-start">
        <Trans>Missione</Trans>
      </Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle><Trans>Affida una missione alla squadra</Trans></DialogTitle>
          <DialogDescription><Trans>Il coordinatore usa il proprio modello. Se è in cloud, obiettivo ed estratti possono essere inviati al provider e generare costi. Restano valide le autorizzazioni della squadra.</Trans></DialogDescription>
        </DialogHeader>
        <Text weight="medium" className="max-h-32 overflow-auto whitespace-pre-wrap wrap-anywhere">{objective}</Text>
        <label className="flex flex-col gap-2">
          <Text weight="medium"><Trans>Cosa deve essere verificato?</Trans></Text>
          <Textarea autoFocus value={criteria} onChange={e => setCriteria(e.target.value)}
            placeholder={t`Un criterio per riga, ad esempio “Indica le fonti per ogni prezzo”`} data-testid="mission-criteria" />
        </label>
        {fields.map(({draft, verification, citation, excerpt, invalidSource, invalidExcerpt, stale, patch}, i) => {
          const canFold = !!citation && !invalidSource && !invalidExcerpt && !stale && (!verification.check || !!verification.token)
          if (activeSource !== draft.id && canFold) return (
            <div className="flex items-center justify-between gap-2" key={draft.id}>
              <div className="flex min-w-0 flex-col gap-1 wrap-anywhere">
                <Text weight="medium">[{citation}]</Text>
                <Text size="small" tone="muted">{draft.target ? `${draft.target.index + 1}. ${draft.target.text}` : t`Tutta la consegna`}</Text>
                {verification.check?.status === 'ok' && <Text size="caption">{verification.check.document.name}</Text>}
              </div>
              <Button variant="secondary" type="button" size="sm" onClick={() => setActiveSource(draft.id)}><Trans>Modifica</Trans></Button>
            </div>
          )
          return <div className="flex flex-col gap-2" key={draft.id}>
            <label className="flex flex-col gap-1">
              <Text weight="medium">{drafts.length === 1 ? t`Fonte da citare (facoltativa)` : t`Fonte ${i + 1}`}</Text>
              <Input readOnly={!!verification.token} value={draft.source} maxLength={120} data-testid={i ? `mission-source-${i}` : "mission-source"} aria-invalid={invalidSource}
                placeholder={t`Ad esempio, Brief A, pagina 2`} onChange={e => { verification.reset(); patch({source:e.target.value}) }} />
              {invalidSource && <Text tone="destructive" size="small"><Trans>Usa un nome senza parentesi quadre o caratteri di controllo.</Trans></Text>}
            </label>
            {citation && lines.length > 0 && (
              <label className="flex flex-col gap-1">
                <Text size="small"><Trans>Questa fonte serve per</Trans></Text>
                <Select value={stale ? 'stale' : draft.target?.index ?? ''} data-testid={`mission-target-${i}`} aria-invalid={stale}
                  onChange={event => {
                    const index = Number(event.target.value)
                    patch({target: event.target.value === '' ? null : {index, text: lines[index]!}})
                  }}>
                  {stale && <option value="stale" disabled>{t`Criterio modificato. Scegli di nuovo.`}</option>}
                  <option value="">{t`Tutta la consegna`}</option>
                  {lines.map((line, index) => <option key={index} value={index}>{index + 1}. {line}</option>)}
                </Select>
              </label>
            )}
            {(citation || excerpt) && (
              <label className="flex flex-col gap-1">
                <Text weight="medium"><Trans>Estratto da riportare alla lettera (facoltativo)</Trans></Text>
                <Input readOnly={!!verification.token} value={draft.quote} maxLength={300} data-testid={i ? `mission-excerpt-${i}` : "mission-excerpt"} aria-invalid={invalidExcerpt}
                  placeholder={t`Incolla una frase della fonte`} onChange={e => { verification.reset(); patch({quote:e.target.value}) }} />
                {invalidExcerpt && <Text tone="destructive" size="small"><Trans>Indica la fonte e usa un estratto su una sola riga.</Trans></Text>}
              </label>
            )}
            {citation && excerpt && !invalidSource && !invalidExcerpt && <MissionDocumentField verification={verification}
              select={file => void verification.inspect(file, group, citation, excerpt)} />}
            <div className="flex flex-wrap gap-2">
            {canFold && <Button variant="secondary" size="sm" type="button" onClick={() => setActiveSource(null)}><Trans>Fine</Trans></Button>}
            {drafts.length > 1 && <Button type="button" size="sm" variant="ghost" onClick={() => {
              verification.reset()
              setDrafts(old => old.filter(d => d.id !== draft.id))
            }}><Trans>Rimuovi fonte</Trans></Button>}
            </div>
          </div>
        })}
        {sources.length === drafts.length && drafts.length < 16 &&
          <Button type="button" size="sm" variant="secondary" onClick={() => {
            const item = emptySource(nextId.current++)
            setActiveSource(item.id)
            setDrafts(old => [...old, item])
          }}><Trans>Aggiungi fonte</Trans></Button>}
        {hasSpecialists && (
          <div className="flex items-center justify-between gap-2">
            <Text size="small"><Trans>Consenti turni agli altri membri attuali della squadra</Trans></Text>
            <Switch label={t`Consenti turni agli altri membri attuali della squadra`} checked={delegate} onChange={setDelegate} disabled={busy} />
          </div>
        )}
        {allowSpecialists && <Text size="caption" tone="muted"><Trans>Ogni specialista può rispondere una volta per bozza entro 2 minuti. Riceve solo il messaggio del coordinatore, fino a 4.000 caratteri. Usa il modello integrato, senza strumenti o servizi esterni.</Trans></Text>}
        <PlanField value={plan} change={setPlan} />
        {!plan.trim() && <Text tone="muted" size="small"><Trans>Chiedere un piano usa il modello del coordinatore e può avere un costo. La squadra aspetterà la tua conferma.</Trans></Text>}
        {invalid && <Text tone="destructive" size="small"><Trans>Massimo 4.000 caratteri per l’obiettivo e 8 criteri da 300 caratteri.</Trans></Text>}
        {error}
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)}><Trans>Indietro</Trans></Button>
          {!plan.trim() && <Button variant="secondary" disabled={busy || invalid || !lines.length}
            onClick={() => void submit({ action: 'propose', allowSpecialists, objective, sources, criteria: lines }, done)}>
            <Trans>Chiedi un piano</Trans>
          </Button>}
          <Button disabled={busy || invalid || !lines.length} onClick={() => void submit({ action: 'start', allowSpecialists, objective, sources, criteria: lines, plan: plan.trim() }, done)}>
            <Trans>Avvia missione</Trans>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function CheckDecision({ criterion, dispute, result, busy, save }: {
  criterion: string; dispute: boolean; result: string; busy: boolean
  save: (evidence: string, reason: string) => void
}) {
  const { t } = useLingui()
  const [open, setOpen] = useState(false)
  const [quote, setQuote] = useState('')
  const [reason, setReason] = useState('')
  const mismatch = !!quote.trim() && !result.includes(quote.trim())
  return <div role="group" aria-label={criterion} className="flex flex-col items-start gap-2">
    <Button size="sm" variant="secondary" aria-expanded={open} disabled={busy} onClick={() => setOpen(!open)}>
      {dispute ? t`Contesta il giudizio` : t`Verifica manualmente`}
    </Button>
    {open && <>
      <Text size="caption" tone="muted"><Trans>Passaggio della bozza</Trans></Text>
      <Textarea min="sm" maxLength={300} aria-label={t`Passaggio della bozza`} placeholder={t`Copia il passaggio esatto della bozza`}
        value={quote} onChange={e => setQuote(e.target.value)} />
      {mismatch && <Text role="alert" size="small" tone="destructive"><Trans>Passaggio assente in questa versione.</Trans></Text>}
      <Text size="caption" tone="muted"><Trans>Motivo della decisione</Trans></Text>
      <Textarea min="sm" maxLength={400} aria-label={t`Motivo della decisione`} placeholder={t`Quale prova conferma questo passaggio?`}
        value={reason} onChange={e => setReason(e.target.value)} />
      <Text size="caption" tone="muted"><Trans>La decisione resta su questa versione. Dovrai ancora confermare il criterio.</Trans></Text>
      <Button size="sm" disabled={busy || mismatch || !quote.trim() || !reason.trim()} onClick={() => save(quote.trim(), reason.trim())}>
        <Trans>Registra decisione</Trans>
      </Button>
    </>}
  </div>
}

export function MissionCard({ group, objective, info, owner, memberName }: { group: number; objective: string; info: MissionInfo; owner?: string; memberName: (id: string) => string | undefined }) {
  const providers = useStore(s => s.providers)
  const { t, i18n } = useLingui()
  const { state, root, version, result } = info
  const verify = useDocumentChecks()
  const documentTokens = info.sources.map((_, i) => verify(i).token ?? null)
  const uncheckedFile = info.sources.some((source, i) => source.document && !documentTokens[i])
  const { busy, error, submit } = useCommand(group)
  const [comparedVersion, setComparedVersion] = useState<number>()
  const compared = comparedVersion !== undefined && comparedVersion === info.comparison?.version
  const [checked, setChecked] = useState(() => info.criteria.map(() => false))
  const [draft, setPlan] = useState<string | null>(null)
  const plan = draft ?? info.plan ?? ''
  const [editing, setEditing] = useState(false)
  const [choices, setChoices] = useState<Record<number, boolean>>({})
  const rows = useRef<Array<HTMLDivElement | null>>([])
  const [feedback, setFeedback] = useState('')
  const [confirm, setConfirm] = useState(false)
  const blocked = info.blockedAssignment
  const labels = {
    planning: t`Preparazione del piano`, 'plan-review': t`Piano da confermare`,
    working: t`In corso`, paused: t`In pausa dopo i turni attivi`, cancelled: t`Annullata`,
    incomplete: blocked ? t`Delega bloccata` : info.candidate ? t`Risposta ricevuta` : t`Manca la consegna`, review: t`Da verificare`, accepted: t`Consegna accettata`, revised: t`Correzione richiesta`
  }
  const [details, setDetails] = useState(false)
  const money = new Intl.NumberFormat(i18n.locale, { style: 'currency', currency: 'USD', maximumFractionDigits: 8 })
  const sources: Record<string, string> = {
    'mission-plan': t`Piano di lavoro`, 'mission-quality': t`Revisione locale`, 'mission-delegate': t`Specialista`,
    group: t`Squadra`, subagent: t`Aiutante`, compaction: t`Sintesi del contesto`, wake: t`Chiusura`, turn: t`Turno`
  }
  const statuses: Record<string, string> = {
    pending: t`In corso`, delivered: t`Risposta ricevuta`, denied: t`Delega non disponibile. Controlla i modelli del bot, i permessi e la lunghezza del messaggio.`,
    declined: t`Incarico rifiutato dallo specialista`,
    failed: t`Delega non riuscita`, expired: t`Tempo scaduto`, interrupted: t`Delega interrotta`
  }
  const tokens = info.charges.reduce((n, c) => n + c.input + c.output + c.cacheRead + c.cacheWrite, 0).toLocaleString(i18n.locale)
  const usd = info.cost === null ? t`${tokens} token` : money.format(info.cost); const cost = info.cost === null && tokens === '0' ? t`Costo non disponibile` : t`Costo registrato: ${info.unknown > 0 && info.cost !== null ? t`almeno ${usd}` : usd}`
  const reviewing = state === 'review' || state === 'incomplete'
  const { quality, correctionsLeft } = info
  const issue = (i: number) => !info.decisions.some(d => d.criterion === i) && quality?.checks.some(c => c.criterion === i && c.status === 'issue')
  const flagged = info.criteria.some((_, i) => issue(i))
  const candidate = info.candidate
  const correcting = correctionsLeft > 0 && reviewing && (editing || (state === 'incomplete' && !candidate && !blocked))
  const missing = (index: number) => issue(index) || info.sources.some(s => s.criterion === index && (s.citationMissing || s.excerptMissing))
  const targets = info.criteria.flatMap((_, i) =>
    correcting && result && (missing(i) || (choices[i] ?? !checked[i])) ? [i] : [])
  const selected = targets.length
  const next = checked.findIndex((value, i) => !value && (!missing(i) || !!info.requiredDecisions[i]))
  function focusCriterion(index: number) {
    const row = rows.current[index]
    row?.scrollIntoView({ block: 'center' })
    const control = row?.querySelector<HTMLButtonElement>('[role=switch]:not(:disabled)') ??
      row?.querySelector<HTMLButtonElement>('button:not(:disabled)')
    control?.focus()
  }
  const showCoverage = !!result && (reviewing || state === 'revised' || state === 'accepted')
  const confirmed = checked.filter(Boolean).length
  const total = info.criteria.length
  const evidence = (criterion: number | null) => {
    const linked = info.sources.map((source, i) => ({ source, i })).filter(x => x.source.criterion === criterion)
    if (!linked.length) return showCoverage && criterion !== null
      ? <Text size="caption" tone="muted"><Trans>Verifica manuale · Nessuna fonte associata</Trans></Text> : null
    const present = linked.filter(({ source }) => !source.citationMissing && !source.excerptMissing).length
    const count = linked.length
    return <div className="flex flex-col gap-1" data-testid={`mission-coverage-${criterion ?? 'general'}`}>
      {criterion === null && <Text size="caption" weight="medium"><Trans>Fonti per l’intera consegna</Trans></Text>}
      {showCoverage && <Text size="caption" tone={present < count ? 'destructive' : 'muted'}>
        <Trans>Riferimenti presenti {present}/{count}</Trans>
      </Text>}
      {linked.map(({ source, i }) => (
        <div key={i} className="flex flex-col gap-1" data-testid={`mission-evidence-${i}`}>
          {showCoverage && (source.citationMissing || source.excerptMissing) &&
            <Text size="small" tone="destructive">{source.citationMissing ? t`Manca la citazione` : t`Estratto da correggere`}</Text>}
          {!showCoverage && <Text size="small" tone="muted">
            {source.excerpt ? t`Testo richiesto con il riferimento` : t`Riferimento richiesto`}
          </Text>}
          <Text size="small" {...(source.excerpt ? { 'data-testid': 'mission-evidence' } : {})}>
            {source.excerpt && `«${source.excerpt}» `}[{source.citation}]
          </Text>
          {source.document && <MissionDocumentField verification={verify(i)} original={source.document}
            select={state === 'review' && !editing ? file => void verify(i).inspect(file, group, source.citation!, source.excerpt!, { root, version, document: source.document }) : undefined} />}
        </div>
      ))}
    </div>
  }
  return (
    <Card className="flex flex-col gap-3 wrap-anywhere" testId="team-mission">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Text size="small" weight="medium"><Trans>Missione #{root}</Trans>{owner && ` · ${owner}`}</Text>
        <span role="status"><Tag tone={state === 'accepted' ? 'ok' : state === 'review' || state === 'incomplete' ? 'waiting' : 'muted'}>{state === 'review' && flagged ? t`Da correggere` : state === 'incomplete' && info.citationMissing ? t`Manca la citazione` : state === 'incomplete' && info.excerptMissing ? t`Estratto da correggere` : labels[state]}</Tag></span>
      </div>
      <Text weight="medium" className="whitespace-pre-wrap">{objective}</Text>
      {info.specialistCount === 0 && <Text size="caption" tone="muted"><Trans>Turni di squadra riservati al coordinatore</Trans></Text>}
      {info.previous && <Text size="caption" tone="muted"><Trans>Revisione della missione #{info.previous}</Trans></Text>}
      {state === 'plan-review' && (
        <>
          {info.unboundPlan ? <>
            <Text size="small"><Trans>Modello del piano non verificabile. Annulla la missione e chiedi un nuovo piano dopo aver scelto il modello del coordinatore.</Trans></Text>
            {info.plan && <Text size="small" className="whitespace-pre-wrap">{info.plan}</Text>}
          </> : <>
            <Text size="small">{info.plan
              ? <Trans>Puoi modificare la proposta del coordinatore prima di avviare il lavoro.</Trans>
              : <Trans>Il coordinatore non ha prodotto un piano. Scrivi i passaggi oppure annulla la missione.</Trans>}</Text>
            <PlanField value={plan} change={setPlan} required />
          </>}
        </>
      )}
      {info.plan && state !== 'plan-review' && state !== 'planning' && !editing && state !== 'incomplete' && (
        <div className="flex flex-col gap-1">
          <Text size="caption" tone="muted"><Trans>Piano di lavoro</Trans></Text>
          <Text size="small" className="max-h-32 overflow-auto whitespace-pre-wrap" tabIndex={0}>{info.plan}</Text>
        </div>
      )}
      {info.feedback && <Text size="small">{info.feedback}</Text>}
      {candidate && <div className="flex flex-col items-start gap-2">
        <Text size="small" weight="medium"><Trans>Ultima risposta del coordinatore</Trans></Text>
        <MissionDelivery text={candidate.text} />
        {!editing && <>
          <Text size="small" tone="muted"><Trans>Se la risposta è completa, puoi verificarla senza generarla di nuovo. L’accettazione resta a te.</Trans></Text>
          <Button size="sm" disabled={busy} onClick={() => void submit({ action: 'recover', root, message: candidate.message })}>
            <Trans>Usa come bozza</Trans>
          </Button>
        </>}
      </div>}
      <MissionComparison info={info} confirmed={compared}
        confirm={state === 'review' && !editing ? v => setComparedVersion(v ? info.comparison?.version : undefined) : undefined} />
      <Text size="caption" tone="muted">{editing ? <Trans>Seleziona solo i criteri da correggere. Poi verifica di nuovo tutta la consegna.</Trans> : state === 'review' ? <Trans>Conferma i criteri che hai verificato</Trans> : <Trans>Criteri di verifica</Trans>}</Text>
      {reviewing && !editing && result && <div role="status" className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Text size="small" weight="medium"><Trans>Criteri confermati {confirmed}/{total}</Trans></Text>
          {next >= 0 && <Button size="sm" variant="ghost" onClick={() => focusCriterion(next)}>
            <Trans>Vai al prossimo criterio</Trans>
          </Button>}
        </div>
        {!!info.sources.length && <Text size="caption" tone="muted"><Trans>Controlla che le fonti sostengano le conclusioni.</Trans></Text>}
      </div>}
      {quality && <Text role="status" size="small" tone="muted">
        {quality.mode === 'pending' ? t`Revisione locale in corso…` :
          quality.mode === 'model' ? t`Parere del modello locale. Verifica le conclusioni prima di decidere.` :
          quality.mode === 'failed' ? t`Revisione del modello non riuscita. Verifica ogni criterio manualmente.` :
          t`Modello integrato assente o disattivato. Controllo limitato alle moltiplicazioni esplicite con numeri interi ed estratto.`}
      </Text>}
      {evidence(null)}
      {criterionLabels(info.criteria).map((criterion, index) => (
        <div key={index} ref={node => { rows.current[index] = node }} className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Text weight="medium" size="small">{state === 'accepted' ? '✓ ' : ''}{criterion}</Text>
          {state === 'revised' && info.reviewedCriteria && (
            <Tag tone={info.reviewedCriteria[index] ? 'ok' : 'muted'}>
              {info.reviewedCriteria[index] ? t`Verificato` : t`Da verificare`}
            </Tag>
          )}
          {info.revisionTargets?.includes(index) && <Tag tone="muted"><Trans>Correzione richiesta</Trans></Tag>}
          {correcting && result && (missing(index)
            ? <Tag tone="waiting">{issue(index) ? t`Da correggere` : t`Prova da integrare`}</Tag>
            : <Button size="sm" variant={targets.includes(index) ? "primary" : "secondary"} aria-pressed={targets.includes(index)}
                aria-label={t`Correggi il criterio ${criterion}`} disabled={busy}
                onClick={() => {
                  setChoices(old => ({ ...old, [index]: !targets.includes(index) }))
                  if (!editing && !targets.includes(index)) setChecked(old => old.map((b, i) => i === index ? false : b))
                }}>
                {targets.includes(index) ? t`Da correggere` : t`Mantieni`}
              </Button>)}
          {!editing && !info.requiredDecisions[index] && !issue(index) && (state === 'review' || (state === 'incomplete' && !!result && !missing(index))) && <Switch label={criterion} checked={checked[index]!} disabled={busy}
            onChange={v => {
              setChecked(old => old.map((b, i) => i === index ? v : b))
              setChoices(old => ({ ...old, [index]: !v }))
            }} />}
        </div>
        {evidence(index)}
        {quality?.checks.filter(c => c.criterion === index).map(check => (
          <div className="flex flex-col gap-1" key={index} data-testid={`mission-finding-${index}`}>
            <Text size="small" weight="medium" tone={issue(index) ? 'destructive' : 'muted'}>
              {check.status === 'issue' ? (issue(index) ? t`Conclusione da correggere` : t`Giudizio iniziale`) : check.status === 'supported' ? t`Riscontro trovato` : t`Riscontro incerto`}
            </Text>
            {check.evidence && <Text size="small" tone="muted">«{check.evidence}»</Text>}
            <Text size="small">{check.reason}</Text>
          </div>
        ))}
        {state === 'review' && !editing && info.requiredDecisions[index] && <CheckDecision
          criterion={criterion} dispute={info.requiredDecisions[index] === 'dispute'} result={result!} busy={busy}
          save={(evidence, reason) => void submit({ action: 'resolve-check', root, version, criterion: index, evidence, reason })} />}
        {info.decisions.filter(d => d.criterion === index).map(d => (
          <div className="flex flex-col gap-1 break-words" key={d.criterion}>
            <Text size="small" weight="medium">{d.kind === 'dispute' ? t`Giudizio contestato` : t`Verifica manuale registrata`}</Text>
            <Text size="small">«{d.evidence}» · {d.reason}</Text>
          </div>
        ))}
        </div>
      ))}
      <Text size="caption" tone="muted">{cost}</Text>
      {info.delegations.map(d => <Text key={d.member} size="small" tone={d.status === 'delivered' ? 'muted' : 'waiting'}>
        {memberName(d.member) ?? t`Specialista`} · <Trans>Delega sul messaggio #{d.message}</Trans> · {info.escalations.some(e => e.member === d.member && e.status === 'asked') ? t`Aspetta la tua risposta` : statuses[d.status] ?? d.status}
      </Text>)}
      {info.escalations.map(e => {
        const name = memberName(e.member) ?? t`Specialista`
        // Who receives the text matters as much as the model.
        const model = [shortModelName(e.model), providers.find(p => p.id === e.providerId)?.name.trim()].filter(Boolean).join(' · ')
        const why = { unavailable: t`Il modello integrato non è disponibile.`, failed: t`Il modello precedente non ha risposto.`, expired: t`Il modello precedente non ha risposto in tempo.`,
          check: t`Il modello precedente ha sbagliato un calcolo.` }[e.reason]
        const answer = (allow: boolean) => void submit({ action: 'escalate', root, member: e.member, providerId: e.providerId, model: e.model, allow })
        const max = e.estimate === null ? null : money.format(Math.ceil(e.estimate * 100) / 100)
        return <div key={e.member + e.providerId + e.model} className="flex flex-col items-start gap-1" data-testid="mission-escalation">
          <Text size="small" weight="medium">{e.status === 'asked' ? t`${name} chiede di usare ${model}`
            : e.status === 'denied' ? t`${name} non ha usato ${model}, come hai scelto` : t`${name} è passato a ${model}`}</Text>
          <Text size="small" tone="muted">{why} {e.status === 'asked'
            ? <>{max === null ? t`Il prezzo non è noto.` : t`Costa al massimo ${max}.`} <Trans>Il testo dell’incarico uscirà dal Mac.</Trans></>
            : e.status === 'used' && (e.cost === null ? t`Costo non disponibile` : t`Costo ${money.format(e.cost)}`)}</Text>
          {e.status === 'asked' && (state === 'working' || state === 'paused') && <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => answer(true)}><Trans>Consenti una volta</Trans></Button>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => answer(false)}><Trans>Non usarlo</Trans></Button>
          </div>}
        </div>
      })}
      {blocked && !editing && <div className="flex flex-col items-start gap-2">
        {blocked.replacements.length ? <>
          <Text size="small"><Trans>Il nuovo specialista riceverà solo il messaggio #{blocked.message}. Le fonti restano nella missione. La risposta riattiverà il coordinatore e può comportare costi.</Trans></Text>
          <div className="flex flex-wrap gap-2">
            {blocked.replacements.map(member => {
              const name = memberName(member)
              return name && <Button key={member} size="sm" disabled={busy} data-testid="mission-reassign"
                onClick={() => void submit({ action: 'reassign', root, message: blocked.message, from: blocked.from, member })}>
                <Trans>Riassegna a {name}</Trans>
              </Button>
            })}
          </div>
        </> : <Text size="small" tone="muted"><Trans>Nessun altro specialista autorizzato con un modello disponibile.</Trans></Text>}
      </div>}
      {!!info.calls && <div className="flex flex-col items-start gap-2">
        <Button size="sm" variant="ghost" data-testid="mission-ledger" aria-expanded={details} onClick={() => setDetails(v => !v)}>
          {details ? t`Nascondi consuntivo` : t`Consuntivo`}
        </Button>
        {details && <div className="flex max-h-64 w-full flex-col gap-2 overflow-auto" tabIndex={0} data-testid="mission-costs">
          {info.unknown > 0 && <Text size="small" tone="waiting"><Trans>Chiamate senza prezzo: {info.unknown}. Il totale include solo gli importi noti.</Trans></Text>}
          {info.charges.map((c, i) => <div key={i} data-attempt={c.root} className="flex flex-col gap-1 break-words">
            <Text size="small" weight="medium">
              #{c.root} · {c.agent && memberName(c.agent) && memberName(c.agent) + ' · '}{sources[c.source] ?? c.source} · {c.cost === null ? t`Costo non disponibile` : money.format(c.cost)}
              {c.unknown > 0 && c.cost !== null && <Trans> · parziale</Trans>}
            </Text>
            <Text size="caption" tone="muted">
              <span title={c.provider}>{providers.find(p => p.id === c.provider)?.name.trim() || c.provider}</span> · {c.model} · <Trans>Chiamate: {c.calls}</Trans>
              {c.unknown > 0 && c.cost !== null && <Trans> · Senza prezzo: {c.unknown}</Trans>}
            </Text>
            <Text size="caption" tone="muted">{c.input || c.output || c.cacheRead || c.cacheWrite ? <Trans>Token registrati in ingresso {c.input}, in uscita {c.output}. Cache letta {c.cacheRead}, scritta {c.cacheWrite}.</Trans> : t`Nessun token registrato`}</Text>
          </div>)}
        </div>}
      </div>}
      {reviewing && <Text size="caption" tone="muted">{correctionsLeft
        ? t`Correzioni ancora disponibili: ${correctionsLeft}`
        : t`Limite di correzioni raggiunto. Per altro lavoro avvia una nuova missione.`}</Text>}
      {state === 'review' && !quality && !editing && <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => void submit({ action: 'inspect', root, version })}>
          <Trans>Verifica bozza in locale</Trans>
        </Button>
        {info.needsInspection && <Text size="small" tone="waiting"><Trans>Verifica la nuova versione prima di accettarla.</Trans></Text>}
        <Text size="caption" tone="muted"><Trans>Usa il modello integrato se disponibile. Le conferme ripartono da zero.</Trans></Text>
      </div>}
      {correcting && (
        <>
          {result && <Text size="small" tone="muted"><span role="status">{selected
            ? t`Criteri da correggere ${selected}/${total}. Le prove mancanti sono sempre incluse.`
            : t`Per una correzione generale, scrivi cosa cambiare.`}</span></Text>}
          <PlanField value={plan} change={setPlan} />
          <Textarea min="sm" maxLength={1000} aria-label={t`Correzione`} placeholder={selected ? t`Indicazioni aggiuntive (facoltative)` : t`Cosa deve correggere la squadra?`}
            value={feedback} onChange={e => setFeedback(e.target.value)} />
        </>
      )}
      {error}
      {state !== 'accepted' && state !== 'revised' && state !== 'cancelled' && (
        <div className="flex flex-wrap items-center gap-2">
          {state === 'plan-review' && !info.unboundPlan && <Button size="sm" disabled={busy || !plan.trim()}
            onClick={() => void submit({ action: 'confirm-plan', root, plan: plan.trim() })}>
            <Trans>Conferma e avvia</Trans>
          </Button>}
          {state === 'working' && <Button size="sm" variant="secondary" disabled={busy} onClick={() => void submit({ action: 'pause', root })}><Trans>Pausa dopo il turno</Trans></Button>}
          {state === 'paused' && <Button size="sm" disabled={busy} onClick={() => void submit({ action: 'resume', root })}><Trans>Riprendi</Trans></Button>}
          {state === 'review' && !editing && <Button size="sm" disabled={busy || info.needsInspection || flagged || info.requiredDecisions.some(Boolean) || uncheckedFile || (!!info.comparison?.needsReview && !compared) || !checked.every(Boolean)}
            onClick={() => void submit({ action: 'approve', root, version, checked, documentTokens, comparedVersion })}><Trans>Accetta consegna</Trans></Button>}
          {(state === 'review' || candidate || blocked) && correctionsLeft > 0 && !editing && <Button size="sm" variant="secondary" onClick={() => { setConfirm(false); setChoices({}); setEditing(true)
            requestAnimationFrame(() => focusCriterion(next < 0 ? 0 : next)) }}><Trans>Chiedi correzione</Trans></Button>}
          {correcting &&
            <Button size="sm" variant="secondary" disabled={busy || (!selected && !feedback.trim())} onClick={() => void submit({ action: 'revise', root, version, feedback: feedback.trim(), targets: selected ? targets : undefined, checked: checked.map((v, i) => v && !targets.includes(i)), plan: plan.trim() })}>
              <Trans>Invia correzione</Trans>
            </Button>}
          {editing && (state === 'review' || candidate) && <Button size="sm" variant="ghost" onClick={() => setEditing(false)}><Trans>Indietro</Trans></Button>}
          {state !== 'working' && state !== 'planning' && !editing && <Button size="sm" variant="ghost" disabled={busy} onClick={() => confirm ? void submit({ action: 'cancel', root }) : setConfirm(true)}>
            {confirm ? <Trans>Conferma annullamento</Trans> : <Trans>Annulla missione</Trans>}
          </Button>}
          {confirm && !editing && <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}><Trans>Indietro</Trans></Button>}
        </div>
      )}
    </Card>
  )
}
