import { Info } from 'lucide-react'
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import type { MissionCommand, MissionInfo, QualityCheck } from '../../../shared/types/groups'
import { api, useStore } from '../store'
import { shortModelName } from './RightPanel'
import { Button } from './ui/button'
import { ChatCard } from './ui/chat-card'
import { DisclosurePlain } from './ui/disclosure'
import { Field } from './ui/field'
import { Check } from './ui/glyphs'
import { Icon } from './ui/icon'
import { Input } from './ui/input'
import { Row } from './ui/row'
import { Select } from './ui/select'
import { Stack } from './ui/stack'
import { StepLine, StepLineMore } from './ui/step-line'
import { Switch } from './ui/switch'
import { Tag } from './ui/tag'
import { Text } from './ui/text'
import { Textarea } from './ui/textarea'
import { UserBubble } from './ui/user-bubble'
import { criterionLabels, MissionComparison } from './MissionComparison'
import { MissionDelivery } from './MissionDelivery'
import { readingDirection } from '../lib/reading-direction'
import { MissionDocumentField, useDocumentChecks } from './MissionDocumentField'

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

function PlanField({ value, change, required, id }: { value: string; change(value: string): void; required?: boolean; id: string }) {
  const { t } = useLingui()
  return (
    <Field htmlFor={id} label={required ? <Trans>Piano di lavoro</Trans> : <Trans>Piano di lavoro (facoltativo)</Trans>}>
      <Textarea id={id} value={value} maxLength={1500} data-testid="mission-plan"
        placeholder={required ? undefined : t`Lascia che il coordinatore scelga i passaggi o scrivili qui`}
        onChange={event => change(event.target.value)} />
    </Field>
  )
}

/**
 * The steps of a plan as the coordinator writes it («1. … 2. …», on one line or many). A text
 * that does not begin with 1 is one step: a number quoted inside a sentence never splits it.
 */
export function planSteps(plan: string): { number: boolean; text: string }[] {
  const text = plan.trim()
  const first = /^1[.)]\s*/.exec(text)
  if (!first) return [{ number: false, text }]
  const cuts: Array<[number, number]> = [[0, first[0].length]]
  for (const mark of text.matchAll(/\s(\d{1,2})[.)]\s*/g)) {
    if (Number(mark[1]) === cuts.length + 1 && mark.index! > cuts[cuts.length - 1]![1]) cuts.push([mark.index!, mark.index! + mark[0].length])
  }
  return cuts.map(([before, after], i) => ({ number: true, text: text.slice(after, cuts[i + 1]?.[0] ?? text.length).trim() }))
}

function PlanSteps({ plan }: { plan: string }) {
  return <Stack gap="none">{planSteps(plan).map((step, i) => <StepLine key={i} segno={step.number ? i + 1 : undefined}>{step.text}</StepLine>)}</Stack>
}

/** What the team checks at the end: one sentence, or the list when there is more than one thing. */
function FinalChecks({ criteria }: { criteria: string[] }) {
  const lines = criterionLabels(criteria)
  if (lines.length === 1) return <Text size="small" tone="muted" className="whitespace-pre-wrap"><Trans>Alla fine controllo: {lines[0]}</Trans></Text>
  return <Stack gap="none" testId="mission-checks">
    <Text size="small" tone="muted"><Trans>Alla fine controllo:</Trans></Text>
    {lines.map((line, i) => <Text key={i} size="small" tone="muted" className="whitespace-pre-wrap">{i + 1}. {line}</Text>)}
  </Stack>
}

function emptySource(id: number) {
  return { id, source: '', quote: '', target: null as { index: number; text: string } | null }
}

/** The form of a mission, a card at the end of the chat: what the team must obtain and what is checked at the end. Everything else sits behind «Altre scelte». */
export function StartMission({ group, objective, done, hasSpecialists, open, setOpen }: {
  group: number; hasSpecialists: boolean; objective: string; done(): void; open: boolean; setOpen(open: boolean): void
}) {
  const { t } = useLingui()
  const [goal, setGoal] = useState(objective)
  // The words in the writing field fill «Cosa deve ottenere» each time the form opens on a new text.
  const [filled, setFilled] = useState(objective)
  if (open && filled !== objective) { setFilled(objective); setGoal(objective) }
  const [plan, setPlan] = useState('')
  const [delegate, setDelegate] = useState(true)
  const allowSpecialists = hasSpecialists && delegate
  const nextId = useRef(1)
  const [activeSource, setActiveSource] = useState<number | null>(0)
  const [drafts, setDrafts] = useState([emptySource(0)])
  const [criteria, setCriteria] = useState('')
  const verify = useDocumentChecks()
  const { busy, error, submit } = useCommand(group)
  const finished = () => { done(); setOpen(false) }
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
  const overLimits = lines.length > 8 || lines.some(line => line.length > 300) || goal.length > 4000
  const [more, setMore] = useState(false)
  const sourcesInvalid = fields.some(f => f.invalidSource || f.invalidExcerpt || f.stale ||
    (!f.citation && drafts.length > 1) || (!!f.verification.check && !f.verification.token))
  const invalid = overLimits || sourcesInvalid || !goal.trim()
  const sources = fields.filter(f => f.citation).map(f => ({
    citation: f.citation, excerpt: f.excerpt, documentToken: f.verification.token, criterion: f.draft.target?.index ?? null
  }))
  const start = () => void submit({ action: 'start', allowSpecialists, objective: goal.trim(), sources, criteria: lines, plan: plan.trim() }, finished)
  const first = useRef<HTMLTextAreaElement>(null)
  // The menu that opens the form gives the focus back to its button while it closes: the form takes it after.
  useEffect(() => {
    if (!open) return
    const timer = setTimeout(() => { first.current?.focus(); first.current?.scrollIntoView({ block: 'nearest' }) }, 200)
    return () => clearTimeout(timer)
  }, [open])
  if (!open) return null
  return (
    <div role="group" aria-label={t`Affida una missione alla squadra`}
      onKeyDown={event => { if (event.key === 'Escape' && !event.defaultPrevented) { event.stopPropagation(); setOpen(false) } }}>
      <ChatCard testId="mission-form" titolo={<Trans>Affida una missione alla squadra</Trans>}>
        <Stack gap="block">
          <Field label={<Trans>Cosa deve ottenere</Trans>} htmlFor="mission-objective">
            <Textarea ref={first} id="mission-objective" min="sm" value={goal} maxLength={4000} data-testid="mission-objective"
              placeholder={t`Es. Scegliere i fornitori di gennaio e preparare gli ordini.`} onChange={event => setGoal(event.target.value)} />
          </Field>
          <Field label={<Trans>Cosa va verificato alla fine</Trans>} htmlFor="mission-criteria">
            <Textarea id="mission-criteria" min="sm" value={criteria} onChange={e => setCriteria(e.target.value)}
              placeholder={t`Una cosa per riga. Es. Indica la fonte di ogni prezzo`} data-testid="mission-criteria" />
          </Field>
          {/* it opens by itself for a source to complete, and never closes while you write */}
          <details open={more || sourcesInvalid} onToggle={(e) => setMore(e.currentTarget.open)}>
            <DisclosurePlain testId="mission-more"><Trans>Altre scelte</Trans></DisclosurePlain>
            <Stack gap="block" className="mt-2">
              <Stack gap="tight">
                <PlanField id="mission-plan" value={plan} change={setPlan} />
                {!plan.trim() && <Row className="justify-end">
                  <Button variant="secondary" disabled={busy || invalid || !lines.length} onClick={start}><Trans>Avvia missione</Trans></Button>
                </Row>}
              </Stack>
              <Stack gap="tight">
                {fields.map(({ draft, verification, citation, excerpt, invalidSource, invalidExcerpt, stale, patch }, i) => {
                  const canFold = !!citation && !invalidSource && !invalidExcerpt && !stale && (!verification.check || !!verification.token)
                  if (activeSource !== draft.id && canFold) return (
                    <Row wrap key={draft.id} className="justify-between">
                      <Stack gap="tight">
                        <Text weight="medium">[{citation}]</Text>
                        <Text size="small" tone="muted">{draft.target ? `${draft.target.index + 1}. ${draft.target.text}` : t`Tutta la consegna`}</Text>
                        {verification.check?.status === 'ok' && <Text size="small">{verification.check.document.name}</Text>}
                      </Stack>
                      <Button variant="secondary" size="sm" onClick={() => setActiveSource(draft.id)}><Trans>Modifica</Trans></Button>
                    </Row>
                  )
                  return <Stack gap="tight" key={draft.id}>
                    <Field htmlFor={`mission-source-${draft.id}`} label={drafts.length === 1 ? t`Fonte da citare (facoltativa)` : t`Fonte ${i + 1}`}
                      errore={invalidSource ? <Trans>Usa un nome senza parentesi quadre o caratteri di controllo.</Trans> : undefined}>
                      <Input id={`mission-source-${draft.id}`} readOnly={!!verification.token} value={draft.source} maxLength={120}
                        data-testid={i ? `mission-source-${i}` : "mission-source"} aria-invalid={invalidSource}
                        placeholder={t`Ad esempio, Brief A, pagina 2`} onChange={e => { verification.reset(); patch({ source: e.target.value }) }} />
                    </Field>
                    {citation && lines.length > 0 && (
                      <Field label={<Trans>Questa fonte serve per</Trans>} htmlFor={`mission-target-${draft.id}`}>
                        <Select id={`mission-target-${draft.id}`} value={stale ? 'stale' : draft.target?.index ?? ''} data-testid={`mission-target-${i}`}
                          aria-invalid={stale} onChange={event => {
                            const index = Number(event.target.value)
                            patch({ target: event.target.value === '' ? null : { index, text: lines[index]! } })
                          }}>
                          {stale && <option value="stale" disabled>{t`Criterio modificato. Scegli di nuovo.`}</option>}
                          <option value="">{t`Tutta la consegna`}</option>
                          {lines.map((line, index) => <option key={index} value={index}>{index + 1}. {line}</option>)}
                        </Select>
                      </Field>
                    )}
                    {(citation || excerpt) && (
                      <Field htmlFor={`mission-excerpt-${draft.id}`} label={<Trans>Estratto da riportare alla lettera (facoltativo)</Trans>}
                        errore={invalidExcerpt ? <Trans>Indica la fonte e usa un estratto su una sola riga.</Trans> : undefined}>
                        <Input id={`mission-excerpt-${draft.id}`} readOnly={!!verification.token} value={draft.quote} maxLength={300}
                          data-testid={i ? `mission-excerpt-${i}` : "mission-excerpt"} aria-invalid={invalidExcerpt}
                          placeholder={t`Incolla una frase della fonte`} onChange={e => { verification.reset(); patch({ quote: e.target.value }) }} />
                      </Field>
                    )}
                    {citation && excerpt && !invalidSource && !invalidExcerpt && <MissionDocumentField verification={verification}
                      select={file => void verification.inspect(file, group, citation, excerpt)} />}
                    <Row wrap gap="tight">
                      {canFold && <Button variant="secondary" size="sm" type="button" onClick={() => setActiveSource(null)}><Trans>Fine</Trans></Button>}
                      {drafts.length > 1 && <Button type="button" size="sm" variant="ghost" onClick={() => {
                        verification.reset()
                        setDrafts(old => old.filter(d => d.id !== draft.id))
                      }}><Trans>Rimuovi fonte</Trans></Button>}
                    </Row>
                  </Stack>
                })}
                {sources.length === drafts.length && drafts.length < 16 &&
                  <Button type="button" size="sm" variant="secondary" onClick={() => {
                    const item = emptySource(nextId.current++)
                    setActiveSource(item.id)
                    setDrafts(old => [...old, item])
                  }}><Trans>Aggiungi fonte</Trans></Button>}
                <Text size="small" tone="muted"><Trans>Il coordinatore usa il proprio modello. Se è in cloud, obiettivo ed estratti possono essere inviati al provider e generare costi. Restano valide le autorizzazioni della squadra.</Trans></Text>
              </Stack>
              {hasSpecialists && <>
                <Row wrap className="justify-between">
                  <Text size="small"><Trans>Consenti turni agli altri membri attuali della squadra</Trans></Text>
                  <Switch label={t`Consenti turni agli altri membri attuali della squadra`} checked={delegate} onChange={setDelegate} disabled={busy} />
                </Row>
                {allowSpecialists && <Text size="small" tone="muted"><Trans>Ogni specialista può rispondere una volta per bozza entro 2 minuti. Riceve solo il messaggio del coordinatore, fino a 4.000 caratteri. Usa il modello integrato, senza strumenti o servizi esterni.</Trans></Text>}
              </>}
            </Stack>
          </details>
          {overLimits && <Text tone="destructive" size="small" role="alert"><Trans>Massimo 4.000 caratteri per l’obiettivo e 8 criteri da 300 caratteri.</Trans></Text>}
          {error}
          <Text size="small" tone="muted">
          {plan.trim()
            ? <Trans>La squadra parte subito con questo piano e può avere un costo.</Trans>
            : <Trans>Il piano lo scrive il coordinatore con il suo modello e può avere un costo. La squadra aspetta la tua conferma.</Trans>}
        </Text>
        <Row wrap gap="tight" className="justify-end">
          <Button variant="ghost" onClick={() => setOpen(false)}><Trans>Annulla</Trans></Button>
          {plan.trim()
            ? <Button disabled={busy || invalid || !lines.length} onClick={start}><Trans>Avvia missione</Trans></Button>
            : <Button disabled={busy || invalid || !lines.length} onClick={() => void submit({ action: 'propose', allowSpecialists, objective: goal.trim(), sources, criteria: lines }, finished)}>
              <Trans>Chiedi un piano</Trans>
            </Button>}
        </Row>
        </Stack>
      </ChatCard>
    </div>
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
      <Text size="small" tone="muted"><Trans>Passaggio della bozza</Trans></Text>
      <Textarea min="sm" maxLength={300} aria-label={t`Passaggio della bozza`} placeholder={t`Copia il passaggio esatto della bozza`}
        value={quote} onChange={e => setQuote(e.target.value)} />
      {mismatch && <Text role="alert" size="small" tone="destructive"><Trans>Passaggio assente in questa versione.</Trans></Text>}
      <Text size="small" tone="muted"><Trans>Motivo della decisione</Trans></Text>
      <Textarea min="sm" maxLength={400} aria-label={t`Motivo della decisione`} placeholder={t`Quale prova conferma questo passaggio?`}
        value={reason} onChange={e => setReason(e.target.value)} />
      <Text size="small" tone="muted"><Trans>La decisione resta su questa versione. Dovrai ancora confermare il criterio.</Trans></Text>
      <Button size="sm" disabled={busy || mismatch || !quote.trim() || !reason.trim()} onClick={() => save(quote.trim(), reason.trim())}>
        <Trans>Registra decisione</Trans>
      </Button>
    </>}
  </div>
}

/** What the code knows of a check: nobody looked at it, it asks for attention, or it is verified. */
type Known = 'unseen' | 'look' | 'verified'

// The card remounts when the local revision changes (its key in the chat): «Verifica tu» stays open for that mission.
const verifyingMissions = new Set<number>()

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
  const [verifyOpen, setVerifyOpen] = useState(() => verifyingMissions.has(root))
  const [planEdit, setPlanEdit] = useState(false)
  const [choices, setChoices] = useState<Record<number, boolean>>({})
  const rows = useRef<Array<HTMLDivElement | null>>([])
  const [feedback, setFeedback] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [ledger, setLedger] = useState(false)
  const blocked = info.blockedAssignment
  const labels = {
    planning: t`Preparazione del piano`, 'plan-review': t`Piano da confermare`,
    working: t`In corso`, paused: t`In pausa dopo i turni attivi`, cancelled: t`Annullata`,
    incomplete: blocked ? t`Delega bloccata` : info.candidate ? t`Risposta ricevuta` : t`Manca la consegna`, review: t`Da verificare`, accepted: t`Consegna accettata`, revised: t`Correzione richiesta`
  }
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
  const uncertain = (i: number) => !info.decisions.some(d => d.criterion === i) && quality?.checks.some(c => c.criterion === i && c.status === 'uncertain')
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
  // «Verifica tu» opens the switches; the proofs of every row stay reachable either way.
  const checking = showCoverage && reviewing && !editing
  const verifying = checking && verifyOpen
  const setVerifying = (open: boolean) => { open ? verifyingMissions.add(root) : verifyingMissions.delete(root); setVerifyOpen(open) }
  const confirmed = checked.filter(Boolean).length
  const total = info.criteria.length
  const evidence = (criterion: number | null) => {
    const linked = info.sources.map((source, i) => ({ source, i })).filter(x => x.source.criterion === criterion)
    if (!linked.length) return showCoverage && criterion !== null
      ? <Text size="small" tone="muted"><Trans>Verifica manuale · Nessuna fonte associata</Trans></Text> : null
    const present = linked.filter(({ source }) => !source.citationMissing && !source.excerptMissing).length
    const count = linked.length
    return <Stack gap="tight" testId={`mission-coverage-${criterion ?? 'general'}`}>
      {showCoverage && <Text size="small" tone={present < count ? 'destructive' : 'muted'}>
        <Trans>Riferimenti presenti {present}/{count}</Trans>
      </Text>}
      {linked.map(({ source, i }) => (
        <Stack gap="tight" key={i} testId={`mission-evidence-${i}`}>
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
        </Stack>
      ))}
    </Stack>
  }
  // A row says «Verificato» only when the code knows it: the person confirmed it, here or before a correction.
  const known = (index: number): Known => state === 'accepted' || checked[index] || info.reviewedCriteria?.[index] === true ||
    info.decisions.some(d => d.criterion === index && d.kind === 'manual')
    ? 'verified'
    : issue(index) || uncertain(index) || missing(index) || !!info.requiredDecisions[index] || !!info.comparison?.changedEvidence.includes(index) ? 'look' : 'unseen'
  const word: Record<Known, string> = { verified: t`Verificato`, look: t`Da guardare`, unseen: t`Da verificare` }
  // An empty house keeps the words of a row nobody looked at on the same line as the others.
  const sign: Record<Known, ReactNode> = {
    verified: <Text as="span" tone="primary" shrink={false}><Icon icon={Check} /></Text>,
    look: <Text as="span" tone="waiting" shrink={false}><Icon icon={Info} /></Text>,
    unseen: null
  }
  const hasSwitch = (index: number) => !editing && !info.requiredDecisions[index] && !issue(index) &&
    (state === 'review' || (state === 'incomplete' && !!result && !missing(index)))
  const planEditing = state === 'plan-review' && !info.unboundPlan && (planEdit || !info.plan)
  const criteriaList = criterionLabels(info.criteria)
  const finding = (check: QualityCheck, index: number) => <Stack gap="tight" testId={`mission-finding-${index}`}>
    <Text size="small" weight="medium" tone={check.status === 'issue' && issue(index) ? 'destructive' : 'muted'}>
      {check.status === 'issue' ? (issue(index) ? t`Conclusione da correggere` : t`Giudizio iniziale`) : check.status === 'supported' ? t`Riscontro trovato` : t`Riscontro incerto`}
    </Text>
    {check.evidence && <Text size="small" tone="muted">«{check.evidence}»</Text>}
    <Text size="small" className="whitespace-pre-wrap">{check.reason}</Text>
  </Stack>
  const actions = confirm ? <>
    <Button variant="ghost" onClick={() => setConfirm(false)}><Trans>Indietro</Trans></Button>
    <Button disabled={busy} onClick={() => void submit({ action: 'cancel', root })}><Trans>Conferma annullamento</Trans></Button>
  </> : <>
    {state === 'plan-review' && !info.unboundPlan && <Button disabled={busy || !plan.trim()} onClick={() => void submit({ action: 'confirm-plan', root, plan: plan.trim() })}>
      <Trans>Avvia</Trans>
    </Button>}
    {state === 'working' && <Button variant="secondary" disabled={busy} onClick={() => void submit({ action: 'pause', root })}><Trans>Pausa dopo il turno</Trans></Button>}
    {state === 'paused' && <Button disabled={busy} onClick={() => void submit({ action: 'resume', root })}><Trans>Riprendi</Trans></Button>}
    {verifying && state === 'review' && <Button disabled={busy || info.needsInspection || flagged || info.requiredDecisions.some(Boolean) || uncheckedFile || (!!info.comparison?.needsReview && !compared) || !checked.every(Boolean)}
      onClick={() => void submit({ action: 'approve', root, version, checked, documentTokens, comparedVersion })}><Trans>Accetta consegna</Trans></Button>}
    {checking && !verifyOpen && <Button variant="secondary" onClick={() => setVerifying(true)}><Trans>Verifica tu</Trans></Button>}
    {(state === 'review' || candidate || blocked) && correctionsLeft > 0 && !editing && <Button variant="secondary" onClick={() => { setConfirm(false); setChoices({}); setEditing(true)
      requestAnimationFrame(() => focusCriterion(next < 0 ? 0 : next)) }}>{state === 'review' ? <Trans>Contesta</Trans> : <Trans>Chiedi correzione</Trans>}</Button>}
    {state === 'plan-review' && !info.unboundPlan && !!info.plan && !planEditing && <Button variant="secondary" onClick={() => setPlanEdit(true)}><Trans>Modifica</Trans></Button>}
    {correcting &&
      <Button variant="secondary" disabled={busy || (!selected && !feedback.trim())} onClick={() => void submit({ action: 'revise', root, version, feedback: feedback.trim(), targets: selected ? targets : undefined, checked: checked.map((v, i) => v && !targets.includes(i)), plan: plan.trim() })}>
        <Trans>Invia correzione</Trans>
      </Button>}
    {editing && (state === 'review' || candidate) && <Button variant="ghost" onClick={() => setEditing(false)}><Trans>Indietro</Trans></Button>}
    {planEditing && !!info.plan && <Button variant="ghost" onClick={() => { setPlanEdit(false); setPlan(null) }}><Trans>Indietro</Trans></Button>}
    {verifying && <Button variant="ghost" onClick={() => setVerifying(false)}><Trans>Indietro</Trans></Button>}
    {state !== 'working' && state !== 'planning' && state !== 'review' && !editing && <Button variant="secondary" disabled={busy} onClick={() => setConfirm(true)}><Trans>Annulla</Trans></Button>}
  </>
  const planReview = state === 'plan-review' && !info.unboundPlan
  const stateWord = state === 'review' && flagged ? t`Da correggere` : state === 'incomplete' && info.citationMissing ? t`Manca la citazione` : state === 'incomplete' && info.excerptMissing ? t`Estratto da correggere` : labels[state]
  // The title and the commands already say what a plan or a delivery waits for: the word stays for who listens to the page.
  const plainState = planReview || (state === 'review' && !flagged)
  const running = state === 'planning' || state === 'working' || state === 'paused'
  // While you check, and when the review has news of its own, its words are in view. Otherwise they wait in «Dettagli».
  const qualityInView = verifying || quality?.mode === 'pending' || quality?.mode === 'failed'
  const qualityNote = quality && <Text role="status" size="small" tone="muted">
    {quality.mode === 'pending' ? t`Revisione locale in corso…` :
      quality.mode === 'model' ? t`Parere del modello locale. Verifica le conclusioni prima di decidere.` :
      quality.mode === 'failed' ? t`Revisione del modello non riuscita. Verifica ogni criterio manualmente.` :
      t`Modello integrato assente o disattivato. Controllo limitato alle moltiplicazioni esplicite con numeri interi ed estratto.`}
  </Text>
  const correctionsNote = <Text size="small" tone="muted">{correctionsLeft
    ? t`Correzioni ancora disponibili: ${correctionsLeft}`
    : t`Limite di correzioni raggiunto. Per altro lavoro avvia una nuova missione.`}</Text>
  const costNote = <Text size="small" tone="muted">{cost}</Text>
  return (
    <Stack gap="chat" testId="team-mission">
      <UserBubble dir={readingDirection(objective)}>{objective}</UserBubble>
      <MissionComparison info={info} confirmed={compared}
        confirm={verifying && state === 'review' ? v => setComparedVersion(v ? info.comparison?.version : undefined) : undefined} />
      <ChatCard
        titolo={planReview ? <Trans>Ecco il piano</Trans> : showCoverage ? <Trans>Cosa è stato verificato</Trans> : <Trans>Missione #{root}</Trans>}
        sottotitolo={planReview || showCoverage ? undefined : owner}
        nota={plainState ? <span role="status" className="sr-only">{stateWord}</span>
          : <span role="status"><Tag tone={state === 'accepted' ? 'ok' : state === 'review' || state === 'incomplete' ? 'waiting' : 'muted'}>{stateWord}</Tag></span>}
        azioni={state !== 'accepted' && state !== 'revised' && state !== 'cancelled' ? actions : undefined}>
      {state === 'plan-review' && (info.unboundPlan ? <>
        <Text size="small" role="alert"><Trans>Modello del piano non verificabile. Annulla la missione e chiedi un nuovo piano dopo aver scelto il modello del coordinatore.</Trans></Text>
        {info.plan && <Text size="small" className="whitespace-pre-wrap">{info.plan}</Text>}
      </> : <>
        {!info.plan && <Text size="small"><Trans>Il coordinatore non ha prodotto un piano. Scrivi i passaggi oppure annulla la missione.</Trans></Text>}
        {planEditing ? <PlanField value={plan} change={setPlan} required id="mission-plan" /> : info.plan ? <PlanSteps plan={plan} /> : null}
      </>)}
      {info.plan && running && <PlanSteps plan={info.plan} />}
      {info.feedback && <Text size="small" className="whitespace-pre-wrap">{info.feedback}</Text>}
      {candidate && <Stack gap="tight" align="start">
        <Text size="small" weight="medium"><Trans>Ultima risposta del coordinatore</Trans></Text>
        <MissionDelivery text={candidate.text} />
        {!editing && <>
          <Text size="small" tone="muted"><Trans>Se la risposta è completa, puoi verificarla senza generarla di nuovo. L’accettazione resta a te.</Trans></Text>
          <Button size="sm" disabled={busy} onClick={() => void submit({ action: 'recover', root, message: candidate.message })}>
            <Trans>Usa come bozza</Trans>
          </Button>
        </>}
      </Stack>}
      {showCoverage ? <>
        {verifying && <Stack gap="tight">
          <Row wrap className="justify-between">
            <Text size="small" weight="medium"><Trans>Criteri confermati {confirmed}/{total}</Trans></Text>
            {next >= 0 && <Button size="sm" variant="ghost" onClick={() => focusCriterion(next)}>
              <Trans>Vai al prossimo criterio</Trans>
            </Button>}
          </Row>
          <Text size="small" tone="muted"><Trans>Conferma i criteri che hai verificato</Trans></Text>
          {!!info.sources.length && <Text size="small" tone="muted"><Trans>Controlla che le fonti sostengano le conclusioni.</Trans></Text>}
        </Stack>}
        <Stack gap="none">{criteriaList.map((criterion, index) => {
          const k = known(index)
          const checks = quality?.checks.filter(c => c.criterion === index) ?? []
          // A wrong conclusion stays in view. What the local revision found or doubts, and the decisions, are proofs.
          const why = checks.filter(check => check.status === 'issue')
          const kept = checks.filter(check => check.status !== 'issue')
          const decisions = info.decisions.filter(d => d.criterion === index)
          const ev = verifying || info.sources.some(source => source.criterion === index) ? evidence(index) : null
          const decide = state === 'review' && !editing && info.requiredDecisions[index]
          const switchShown = verifying && hasSwitch(index)
          return <div key={index} ref={node => { rows.current[index] = node }}>
            <StepLine segno={sign[k]} nota={<Row gap="tight">
              {correcting && result && (missing(index)
                ? <Tag tone="waiting">{issue(index) ? t`Da correggere` : t`Prova da integrare`}</Tag>
                : <Button size="sm" variant={targets.includes(index) ? "primary" : "secondary"} aria-pressed={targets.includes(index)}
                  aria-label={t`Correggi il criterio ${criterion}`} disabled={busy}
                  onClick={() => {
                    setChoices(old => ({ ...old, [index]: !targets.includes(index) }))
                    if (!editing) setChecked(old => old.map((b, i) => i === index ? false : b))
                  }}>
                  {targets.includes(index) ? t`Da correggere` : t`Mantieni`}
                </Button>)}
              {switchShown && <Switch label={criterion} checked={checked[index]!} disabled={busy}
                onChange={v => {
                  setChecked(old => old.map((b, i) => i === index ? v : b))
                  setChoices(old => ({ ...old, [index]: !v }))
                }} />}
              {!switchShown && word[k]}
            </Row>}>
              {criterion}
              {info.revisionTargets?.includes(index) && <Text as="span" size="small" tone="muted" className="block"><Trans>Correzione richiesta</Trans></Text>}
            </StepLine>
            {(why.length > 0 || ev !== null || kept.length > 0 || decisions.length > 0 || decide) && <StepLineMore>
              {why.map(check => <Fragment key={check.status}>{finding(check, index)}</Fragment>)}
              {(ev !== null || kept.length > 0 || decisions.length > 0) && <details open={verifying || undefined}>
                <DisclosurePlain><Trans>Prove</Trans></DisclosurePlain>
                <Stack gap="tight" className="mt-2">
                  {ev}
                  {kept.map(check => <Fragment key={check.status}>{finding(check, index)}</Fragment>)}
                  {decisions.map(d => (
                    <Stack gap="tight" key={d.criterion} className="break-words">
                      <Text size="small" weight="medium">{d.kind === 'dispute' ? t`Giudizio contestato` : t`Verifica manuale registrata`}</Text>
                      <Text size="small" className="whitespace-pre-wrap">«{d.evidence}» · {d.reason}</Text>
                    </Stack>
                  ))}
                </Stack>
              </details>}
              {decide && <CheckDecision
                criterion={criterion} dispute={info.requiredDecisions[index] === 'dispute'} result={result!} busy={busy}
                save={(evidence, reason) => void submit({ action: 'resolve-check', root, version, criterion: index, evidence, reason })} />}
            </StepLineMore>}
          </div>
        })}</Stack>
        {info.sources.some(source => source.criterion === null) && <details open={verifying || undefined}>
          <DisclosurePlain><Trans>Fonti per l’intera consegna</Trans></DisclosurePlain>
          <Stack gap="tight" className="mt-2">{evidence(null)}</Stack>
        </details>}
      </> : <FinalChecks criteria={info.criteria} />}
      {qualityInView && qualityNote}
      {running && costNote}
      {info.escalations.map(e => {
        const name = memberName(e.member) ?? t`Specialista`
        // Who receives the text matters as much as the model.
        const model = [shortModelName(e.model), providers.find(p => p.id === e.providerId)?.name.trim()].filter(Boolean).join(' · ')
        const why = { unavailable: t`Il modello integrato non è disponibile.`, failed: t`Il modello precedente non ha risposto.`, expired: t`Il modello precedente non ha risposto in tempo.`,
          check: t`Il modello precedente ha sbagliato un calcolo.` }[e.reason]
        const answer = (allow: boolean) => void submit({ action: 'escalate', root, member: e.member, providerId: e.providerId, model: e.model, allow })
        const max = e.estimate === null ? null : money.format(Math.ceil(e.estimate * 100) / 100)
        return <Stack gap="tight" key={e.member + e.providerId + e.model} testId="mission-escalation">
          <Text size="small" weight="medium">{e.status === 'asked' ? t`${name} chiede di usare ${model}`
            : e.status === 'denied' ? t`${name} non ha usato ${model}, come hai scelto` : t`${name} è passato a ${model}`}</Text>
          <Text size="small" tone="muted">{why} {e.status === 'asked'
            ? <>{max === null ? t`Il prezzo non è noto.` : t`Costa al massimo ${max}.`} <Trans>Il testo dell’incarico uscirà dal Mac.</Trans></>
            : e.status === 'used' && (e.cost === null ? t`Costo non disponibile` : t`Costo ${money.format(e.cost)}`)}</Text>
          {e.status === 'asked' && (state === 'working' || state === 'paused') && <Row wrap gap="tight">
            <Button size="sm" disabled={busy} onClick={() => answer(true)}><Trans>Consenti una volta</Trans></Button>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => answer(false)}><Trans>Non usarlo</Trans></Button>
          </Row>}
        </Stack>
      })}
      {blocked && !editing && <Stack gap="tight" align="start">
        {blocked.replacements.length ? <>
          <Text size="small"><Trans>Il nuovo specialista riceverà solo il messaggio #{blocked.message}. Le fonti restano nella missione. La risposta riattiverà il coordinatore e può comportare costi.</Trans></Text>
          <Row wrap gap="tight">
            {blocked.replacements.map(member => {
              const name = memberName(member)
              return name && <Button key={member} size="sm" disabled={busy} data-testid="mission-reassign"
                onClick={() => void submit({ action: 'reassign', root, message: blocked.message, from: blocked.from, member })}>
                <Trans>Riassegna a {name}</Trans>
              </Button>
            })}
          </Row>
        </> : <Text size="small" tone="muted"><Trans>Nessun altro specialista autorizzato con un modello disponibile.</Trans></Text>}
      </Stack>}
      <details>
        <DisclosurePlain testId="mission-details"><Trans>Dettagli</Trans></DisclosurePlain>
        <Stack gap="tight" className="mt-2">
          {(planReview || showCoverage) && <Text size="small" tone="muted"><Trans>Missione #{root}</Trans>{owner && ` · ${owner}`}</Text>}
          {!running && costNote}
          {!qualityInView && qualityNote}
          {info.plan && !running && state !== 'plan-review' && <Stack gap="none">
            <Text size="small" weight="medium"><Trans>Piano di lavoro</Trans></Text>
            <PlanSteps plan={info.plan} />
          </Stack>}
          {info.previous && <Text size="small" tone="muted"><Trans>Revisione della missione #{info.previous}</Trans></Text>}
          {info.specialistCount === 0 && <Text size="small" tone="muted"><Trans>Turni di squadra riservati al coordinatore</Trans></Text>}
          {info.delegations.map(d => <Text key={d.member} size="small" tone={d.status === 'delivered' ? 'muted' : 'waiting'}>
            {memberName(d.member) ?? t`Specialista`} · <Trans>Delega sul messaggio #{d.message}</Trans> · {info.escalations.some(e => e.member === d.member && e.status === 'asked') ? t`Aspetta la tua risposta` : statuses[d.status] ?? d.status}
          </Text>)}
          {!!info.calls && <Stack gap="tight">
            <Button size="sm" variant="ghost" data-testid="mission-ledger" aria-expanded={ledger} onClick={() => setLedger(v => !v)}>
              {ledger ? t`Nascondi consuntivo` : t`Consuntivo`}
            </Button>
            {ledger && <Stack gap="tight" className="max-h-64 overflow-auto" tabIndex={0} testId="mission-costs">
              {info.unknown > 0 && <Text size="small" tone="waiting"><Trans>Chiamate senza prezzo: {info.unknown}. Il totale include solo gli importi noti.</Trans></Text>}
              {info.charges.map((c, i) => <Stack gap="tight" key={i} className="break-words">
                <Text size="small" weight="medium">
                  #{c.root} · {c.agent && memberName(c.agent) && memberName(c.agent) + ' · '}{sources[c.source] ?? c.source} · {c.cost === null ? t`Costo non disponibile` : money.format(c.cost)}
                  {c.unknown > 0 && c.cost !== null && <Trans> · parziale</Trans>}
                </Text>
                <Text size="small" tone="muted">
                  <span title={c.provider}>{providers.find(p => p.id === c.provider)?.name.trim() || c.provider}</span> · {c.model} · <Trans>Chiamate: {c.calls}</Trans>
                  {c.unknown > 0 && c.cost !== null && <Trans> · Senza prezzo: {c.unknown}</Trans>}
                </Text>
                <Text size="small" tone="muted">{c.input || c.output || c.cacheRead || c.cacheWrite ? <Trans>Token registrati in ingresso {c.input}, in uscita {c.output}. Cache letta {c.cacheRead}, scritta {c.cacheWrite}.</Trans> : t`Nessun token registrato`}</Text>
              </Stack>)}
            </Stack>}
          </Stack>}
          {reviewing && !editing && correctionsLeft > 0 && correctionsNote}
          {state === 'review' && !editing && !confirm && <Row><Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirm(true)}><Trans>Annulla missione</Trans></Button></Row>}
        </Stack>
      </details>
      {reviewing && (editing || !correctionsLeft) && correctionsNote}
      {state === 'review' && info.needsInspection && !verifying && <Text size="small" tone="waiting"><Trans>Verifica la nuova versione prima di accettarla.</Trans></Text>}
      {state === 'review' && !quality && verifying && <Stack gap="tight" align="start">
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => void submit({ action: 'inspect', root, version })}>
          <Trans>Verifica bozza in locale</Trans>
        </Button>
        {info.needsInspection && <Text size="small" tone="waiting"><Trans>Verifica la nuova versione prima di accettarla.</Trans></Text>}
        <Text size="small" tone="muted"><Trans>Usa il modello integrato se disponibile. Le conferme ripartono da zero.</Trans></Text>
      </Stack>}
      {correcting && <Stack gap="tight">
        <Text size="small" tone="muted"><Trans>Seleziona solo i criteri da correggere. Poi verifica di nuovo tutta la consegna.</Trans></Text>
        {result && <Text size="small" tone="muted"><span role="status">{selected
          ? t`Criteri da correggere ${selected}/${total}. Le prove mancanti sono sempre incluse.`
          : t`Per una correzione generale, scrivi cosa cambiare.`}</span></Text>}
        <PlanField value={plan} change={setPlan} id="mission-correction-plan" />
        <Textarea min="sm" maxLength={1000} aria-label={t`Correzione`} placeholder={selected ? t`Indicazioni aggiuntive (facoltative)` : t`Cosa deve correggere la squadra?`}
          value={feedback} onChange={e => setFeedback(e.target.value)} />
      </Stack>}
      {error}
      </ChatCard>
    </Stack>
  )
}
