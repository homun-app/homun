// Approvals (mockups approved on 27 December 2026): how much the bots do alone, as three cards, with
// the two sentences of «Approva per me» under them; the saved consents; the Mac commands that
// routines still use; the rules for each tool. «Accesso completo» is saved only after a
// confirmation. On screen goes only what was really written (lib/approvals-settings).
// `initial` is the starting data for the tests, which run no effect.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { checkGrants } from '../../lib/grant-check'
import { useLingui, Trans } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import { api, useStore } from '../../store'
import type { ApprovalsMode, AutoReviewSettings, PermissionMode, PermissionRule, PermissionsConfig } from '../../../../shared/types'
import { toolDisplayName } from '../../../../shared/tool-names'
// fase use-app (U3): i consensi di use-app si chiamano per APP o per HOST
import { grantDisplayName, groupGrantsByBot, type GrantLike } from '../../lib/approval-app'
import { readApprovals, changeApprovalsMode, changeApprovalsRules, type ApprovalsView } from '../../lib/approvals-settings'
import { ruleInForce, type PermissionsChange } from '../../../../shared/permissions-tools'
import { ALWAYS_ALLOWED, changeRules, loosens, mayStillAsk, ONLY_PROPOSES, type RulesOutcome } from '../../lib/permission-edit'
import { cn } from '../../lib/utils'
import { Button } from '../ui/button'
import { ChoiceCards } from '../ui/choice-cards'
import { Field } from '../ui/field'
import { Textarea } from '../ui/textarea'
import { Input } from '../ui/input'
import { Select } from '../ui/select'
import { SettingsPage } from './SettingsPage'
import { SettingsGroup } from './SettingsGroup'
import { SettingsNote, SettingsRow, FIELD_ROW_CLS } from './SettingsRow'
import { Switch } from '../ui/switch'
import { RoutineConsents } from './RoutineConsents'
import { Text } from '../ui/text'

const MODES: ReadonlyArray<{ id: ApprovalsMode; label: MessageDescriptor }> = [
  { id: 'ask', label: msg`Chiede prima` },
  { id: 'auto', label: msg`Approva per me` },
  { id: 'never', label: msg`Accesso completo` }
]

const MODE_SENTENCES: Record<ApprovalsMode, MessageDescriptor> = {
  ask: msg`Chiede prima delle azioni con effetti esterni, salvo i consensi già dati.`,
  // RW (fase revisore sulla richiesta): il giudice di Rakazo — passa ciò che
  // serve a ciò che hai chiesto, chiede ciò che va oltre e non si annulla
  auto: msg`Procede quando può verificare la richiesta. Se ha dubbi, chiede.`,
  never: msg`Agisce senza conferma, anche modificando dati. Restano i blocchi e le protezioni obbligatorie.`
}

/** Una concessione salvata, come arriva da grantsList. */
type GrantRow = { id: number; tool: string; target: string; createdAt: number; scope?: 'readOnly' | null; expiresAt?: number | null; routines?: 0 | 1 | null }

/** I dati di partenza (per i test senza effect; nel prodotto si caricano dall'api). */
export interface ApprovalsPageInitial {
  mode?: ApprovalsMode
  cfg?: AutoReviewSettings
  /** la lettura o l'ultimo salvataggio non riusciti */
  error?: ApprovalsView['error']
  /** un salvataggio in corso */
  saving?: boolean
  grants?: GrantRow[] | null
  /** all the rules in view from the start */
  allRules?: boolean
  /** the form of a new rule open from the start */
  addingRule?: boolean | PermissionRule
  /** the last change to a rule was not written, or nobody knows */
  ruleError?: RulesOutcome['error']
}

const SETTINGS = { get: (k: string, d: unknown) => api.settingsGet(k, d), set: (k: string, v: unknown) => api.settingsSet(k, v) }

export function ApprovalsPage({ initial }: { initial?: ApprovalsPageInitial }) {
  const { t, i18n } = useLingui()
  const permissions = useStore((s) => s.permissions)
  const [rulesError, setRulesError] = useState<RulesOutcome['error']>(initial?.ruleError ?? null)
  const readRules = (): Promise<void> => useStore.getState().refreshPermissions().then(() => setRulesError(null), () => setRulesError('unknown'))
  const setSettingsTab = useStore((s) => s.setSettingsTab)
  const [view, setView] = useState<ApprovalsView>({ mode: initial?.mode ?? null, cfg: initial?.cfg ?? null, error: initial?.error ?? null })
  const { mode, cfg } = view
  const [saving, setSaving] = useState(initial?.saving ?? false)
  const busy = useRef(false)
  const [pendingNever, setPendingNever] = useState(false)
  const [allowDraft, setAllowDraft] = useState<string | null>(null)
  const [blockDraft, setBlockDraft] = useState<string | null>(null)
  const proposed = useStore((s) => s.autoreviewPrefill)
  const [grants, setGrants] = useState<GrantRow[] | null>(initial?.grants ?? null)

  const [grantError, setGrantError] = useState<'load' | 'revoke' | 'routines' | null>(null)
  const [checking, setChecking] = useState(false)
  const request = useRef(0)
  const loadGrants = async (id?: number) => {
    const current = ++request.current
    setChecking(true)
    const result = await checkGrants(api, id)
    if (request.current !== current) return
    setGrants(result.rows)
    setGrantError(result.error)
    setChecking(false)
  }
  const grantRoutines = async (id: number, on: boolean): Promise<void> => {
    const saved = await api.grantRoutines(id, on).then(() => true, () => false)
    await loadGrants()
    // what is shown is what is in force, and it says that the choice did not go through
    if (!saved) setGrantError((now) => now ?? 'routines')
  }
  useEffect(() => {
    void loadGrants()
    void readRules()
    return () => { request.current++ }
  }, [])
  useEffect(() => {
    void readApprovals(SETTINGS).then(setView)
  }, [])
  // the rule proposed in chat waits as a line to save, after the ones already there
  useEffect(() => {
    if (!proposed || !cfg) return
    setAllowDraft((d) => [...linesOf(d ?? textOf(cfg.allowRules)), oneLine(proposed)].join('\n'))
    useStore.setState({ autoreviewPrefill: null })
  }, [proposed, cfg])

  if (!permissions && rulesError === 'unknown') return <RulesUnread onRead={readRules}><Trans>Non riesco a leggere le regole in vigore.</Trans></RulesUnread>
  if ((mode === null && !view.error) || !permissions) return <Text size="small" tone="muted" shrink={false}><Trans>caricamento…</Trans></Text>

  /** Una modifica per volta, e sullo schermo va solo ciò che è scritto davvero (lib/approvals-settings). Torna vero se è salvata. */
  const apply = async (change: () => Promise<ApprovalsView>): Promise<boolean> => {
    if (busy.current) return false
    busy.current = true
    setSaving(true)
    const now = await change()
    setView(now)
    setSaving(false)
    busy.current = false
    return now.error === null
  }
  const saveMode = (m: ApprovalsMode): void => { void apply(() => changeApprovalsMode(m, SETTINGS)) }
  const saveCfg = (next: AutoReviewSettings): Promise<boolean> => apply(() => changeApprovalsRules(next, SETTINGS))

  return (
    <SettingsPage>
      <SettingsGroup label={<Trans>Quanto fanno da soli</Trans>}>
        {/* one block with its closing sentence, so that no hairline crosses it */}
        <div className="pt-label-gap">
          <ChoiceCards<ApprovalsMode>
            label={t`Quanto fanno da soli`}
            value={mode}
            disabled={saving}
            onChange={(m) => {
              if (m === 'never' && mode !== 'never') setPendingNever(true)
              else saveMode(m)
            }}
            options={MODES.map((m) => ({ value: m.id, label: i18n.t(m.label), description: i18n.t(MODE_SENTENCES[m.id]) }))}
          />
          {view.error === 'save' && <Text role="alert" size="small" tone="destructive" shrink={false} className="pt-2" testId="approvals-save-error"><Trans>Scelta non salvata. Riprova.</Trans></Text>}
          {view.error === 'load' && <Text role="alert" size="small" tone="destructive" shrink={false} className="pt-2" testId="approvals-load-error"><Trans>Non riesco a leggere la scelta attuale. Riapri le Impostazioni.</Trans></Text>}
          {mode === 'auto' && cfg && (
            <div className="flex flex-col gap-btn-inset pt-4">
              <RuleField
                label={<Trans>Continua da solo quando…</Trans>}
                placeholder={t`Es. legge pagine o prepara bozze`}
                help={<Trans>Serve ad allargare ciò che passa da solo. Non è obbligatorio. Una regola per riga.</Trans>}
                rules={cfg.allowRules}
                saving={saving}
                draft={allowDraft}
                setDraft={setAllowDraft}
                onSave={(allowRules) => saveCfg({ ...cfg, allowRules })}
              />
              <RuleField
                label={<Trans>Fermati e chiedimi sempre quando…</Trans>}
                placeholder={t`Es. scrive a un cliente`}
                help={<Trans>Queste regole vincono sempre sulle altre. Una regola per riga.</Trans>}
                rules={cfg.blockRules}
                saving={saving}
                draft={blockDraft}
                setDraft={setBlockDraft}
                onSave={(blockRules) => saveCfg({ ...cfg, blockRules })}
              />
              <SettingsRow
                title={<Trans>Modello delle approvazioni</Trans>}
                description={cfg.providerId && cfg.model ? cfg.model : t`Nessun revisore. Le azioni non verificabili richiedono conferma.`}
                control={<Button variant="secondary" size="sm" onClick={() => setSettingsTab('modelli')}><Trans>Cambia in Modelli</Trans></Button>}
              />
            </div>
          )}
          <SettingsNote foot><Trans>Vale per i bot senza una scelta loro. Nel computer dei bot i comandi girano senza chiedere, perché è isolato dal Mac.</Trans></SettingsNote>
        </div>
      </SettingsGroup>

      <div data-testid="grants-state" aria-busy={checking}><SettingsGroup
        label={<Trans>Consensi salvati</Trans>}
        footer={<>
          <Trans>Sono i «Consenti sempre» che hai dato nelle richieste.</Trans>
          {grants?.some((g) => g.scope === 'readOnly') && <> <Trans>Le letture di un server valgono solo per gli strumenti che restano dichiarati in sola lettura.</Trans></>}
        </>}
      >
        {grantError && <SettingsRow
          title={<Text as="span" tone="destructive" role="alert" size="small" shrink={false} testId={grantError === 'revoke' ? 'revoke-error' : 'grants-error'}>
            {grantError === 'routines' ? <Trans>Scelta non salvata. Riprova.</Trans> : grantError === 'load'
              ? <Trans id="grants.loadError">Impossibile verificare i consensi salvati.</Trans>
              : <Trans id="grants.revokeError">Revoca non confermata. Controlla i consensi ancora presenti.</Trans>}
          </Text>}
          control={<Button size="sm" variant="secondary" data-testid="grant-retry" disabled={checking} onClick={() => void loadGrants()}>
            <Trans id="grants.reload">Ricarica</Trans>
          </Button>}
        />}
        {grants === null && !grantError && <SettingsNote><Trans>caricamento…</Trans></SettingsNote>}
        {grants?.length === 0 && <SettingsNote><Trans>Nessun consenso salvato.</Trans></SettingsNote>}
        {grants !== null && groupGrantsByBot(grants as GrantLike[]).flatMap((group) => group.grants.map((g) => (
          <SettingsRow
            key={g.id}
            testId="grants-row"
            title={grantDisplayName(g, i18n.locale === 'en' ? 'en' : 'it')}
            description={<GrantSentence grant={g as GrantRow} agentId={group.agentId} />}
            control={<>
              {g.tool === 'comando_mac' && (g as GrantRow).routines != null && (
                <span className="flex items-center gap-2">
                  <Text as="span" size="small" tone="muted" shrink={false}><Trans>Vale anche nelle routine</Trans></Text>
                  <Switch label={t`Vale anche nelle routine`} testId="grant-routines" disabled={checking} checked={(g as GrantRow).routines === 1}
                    onChange={(on) => { void grantRoutines(g.id, on) }} />
                </span>
              )}
              <Button variant="secondary" size="sm" disabled={checking} data-testid="settings-revoke" onClick={() => void loadGrants(g.id)}>
                <Trans>Revoca</Trans>
              </Button>
            </>}
          />
        )))}
      </SettingsGroup></div>

      <RoutineConsents onAnswered={() => void loadGrants()} />

      <ToolRules
        permissions={permissions}
        initial={initial}
        error={rulesError}
        onRead={readRules}
        onChange={async (change) => {
          const { rules, error } = await changeRules(() => api.changePermissions(change), () => api.getPermissions())
          if (rules) useStore.setState({ permissions: rules })
          setRulesError(error)
          return error === null
        }}
      />

      {/* ---- I4.2 · la conferma di «Non chiedere» ---- */}
      {pendingNever && (
        <div className="no-drag fixed inset-0 z-50 grid place-items-center bg-foreground/20 p-4" onClick={() => setPendingNever(false)}>
          <div className="flex w-full max-w-md flex-col gap-block rounded-surface bg-card p-5 shadow-soft" onClick={(e) => e.stopPropagation()}>
            <Text as="strong" size="title" weight="semibold" shrink={false} className="block"><Trans>Non chiedere più?</Trans></Text>
            <Text tone="muted" shrink={false}>
              <Trans>
                Il bot agirà senza chiederti niente, anche per inviare o cancellare. Restano solo le protezioni fisse:
                le azioni bloccate restano bloccate e le bozze verso l’esterno restano da confermare.
              </Trans>
            </Text>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setPendingNever(false)}>
                <Trans>Annulla</Trans>
              </Button>
              <Button onClick={() => { setPendingNever(false); saveMode('never') }}>
                <Trans>Non chiedere più</Trans>
              </Button>
            </div>
          </div>
        </div>
      )}
    </SettingsPage>
  )
}

/** The titles of these consents already say what they cover; the others need the exact target. */
const SAID_IN_TITLE = new Set(['use-app', 'comando_mac', 'browser-site'])

/** Who may use the consent, since when or until when, and on what. */
function GrantSentence({ grant, agentId }: { grant: GrantRow; agentId: string | null }) {
  const { t, i18n } = useLingui()
  const agents = useStore((s) => s.agents)
  const who = agentId === null ? t`Tutti i bot` : agents.find((a) => a.id === agentId)?.name ?? agentId
  const since = new Date(grant.createdAt)
  const day = since.toLocaleDateString(i18n.locale, { day: 'numeric', month: 'long', ...(since.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) })
  const until = grant.expiresAt == null ? null : new Date(grant.expiresAt).toLocaleTimeString(i18n.locale, { hour: '2-digit', minute: '2-digit' })
  return <>
    {until ? <Trans>{who}, scade alle {until}</Trans> : /^(8|11) /.test(day) ? <Trans>{who}, dall’{day}</Trans> : <Trans>{who}, dal {day}</Trans>}
    {!SAID_IN_TITLE.has(grant.tool) && grant.target !== '*' && <>. <code className="font-mono text-caption wrap-anywhere">{grant.target}</code></>}
  </>
}

/** What a rule of a tool does: allow, ask, block. */
function ModeSelect({ value, label, disabled, onChange }: { value: PermissionMode; label: string; disabled?: boolean; onChange(v: PermissionMode): void }) {
  const { t } = useLingui()
  return (
    <Select
      className={cn(FIELD_ROW_CLS, 'w-auto shrink-0')}
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as PermissionMode)}
    >
      <option value="always_allow">{t`Consenti sempre`}</option>
      <option value="needs_approval">{t`Chiedi approvazione`}</option>
      <option value="blocked">{t`Blocca`}</option>
    </Select>
  )
}

/** A rule on one command can only come from the person: it is always in view, and it can be taken away. */
const onOneCommand = (r: PermissionRule): boolean => r.tool === 'run-command' && r.pattern !== '*'

/** Nobody knows which rules are in force: it is said, with a way to read them again. */
function RulesUnread({ children, disabled, onRead }: { children: ReactNode; disabled?: boolean; onRead(): Promise<void> }) {
  return (
    <SettingsRow
      title={<Text as="span" size="small" tone="destructive" role="alert">{children}</Text>}
      control={<Button variant="secondary" size="sm" disabled={disabled} data-testid="rules-retry" onClick={() => void onRead()}><Trans>Riprova</Trans></Button>}
    />
  )
}

/** The rules of the tools. The ones Homun starts with stay behind a button: they are many and rarely change. */
function ToolRules({ permissions, initial, error, onRead, onChange }: {
  permissions: PermissionsConfig
  initial?: ApprovalsPageInitial
  error: RulesOutcome['error']
  /** reads the rules in force again */
  onRead(): Promise<void>
  /** true when it is written */
  onChange(change: PermissionsChange): Promise<boolean>
}) {
  const { t, i18n } = useLingui()
  const lang = i18n.locale === 'en' ? 'en' : 'it'
  const [all, setAll] = useState(initial?.allRules ?? false)
  const [adding, setAdding] = useState(!!initial?.addingRule)
  const [busy, setBusy] = useState(false)
  const during = async <T,>(work: Promise<T>): Promise<T> => {
    setBusy(true)
    try { return await work } finally { setBusy(false) }
  }
  /** Only this rule is sent, with what the person was looking at: if it changed meanwhile nothing is written. */
  const change = (rule: PermissionRule, seen: PermissionMode, mode: PermissionMode | null = rule.mode): Promise<boolean> =>
    during(onChange({ rules: [{ tool: rule.tool, pattern: rule.pattern, mode, seen }] }))
  const { rules } = permissions
  const shown = all ? rules : rules.filter(onOneCommand)
  const count = rules.length
  return (
    <SettingsGroup
      label={<Trans>Regole per strumento</Trans>}
      action={<>
        {!adding && <Button variant="secondary" onClick={() => setAdding(true)}><Trans>Aggiungi una regola</Trans></Button>}
        <Button variant="ghost" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? <Trans>Mostra meno</Trans> : <Trans>Mostra tutte le regole ({count})</Trans>}
        </Button>
      </>}
    >
      {shown.map((r) => {
        const name = r.tool === 'run-command' && r.pattern !== '*' ? t`Comando ${r.pattern}` : toolDisplayName(r.tool, lang)
        return (
          <SettingsRow
            key={`${r.tool}|${r.pattern}`}
            title={name}
            description={onOneCommand(r) ? undefined : <code className="font-mono text-caption">{r.tool}{r.pattern !== '*' ? ` · ${r.pattern}` : ''}</code>}
            control={ALWAYS_ALLOWED.has(r.tool) ? <Text as="span" size="small" tone="muted">{ONLY_PROPOSES.has(r.tool) ? <Trans>Può proporlo, decidi tu</Trans> : <Trans>Sempre consentito</Trans>}</Text> : <>
              <ModeSelect label={name} value={r.mode} disabled={busy}
                onChange={(mode) => void change(r, r.mode, mode)} />
              {onOneCommand(r) && <Button variant="destructive" size="sm" disabled={busy}
                onClick={() => void change(r, r.mode, null)}><Trans>Togli</Trans></Button>}
            </>}
          />
        )
      })}
      <SettingsRow
        title={<Trans>Tutti gli altri strumenti</Trans>}
        description={<Trans>Vale per chi non ha una regola sua.</Trans>}
        control={<ModeSelect label={t`Tutti gli altri strumenti`} value={permissions.default} disabled={busy} onChange={(mode) => void during(onChange({ default: mode }))} />}
      />
      {error === 'save' && <SettingsNote tone="destructive"><span role="alert"><Trans>Scelta non salvata. Riprova.</Trans></span></SettingsNote>}
      {error === 'unknown' && <RulesUnread disabled={busy} onRead={() => during(onRead())}><Trans>Non riesco a leggere le regole in vigore. Quelle qui sopra possono essere vecchie.</Trans></RulesUnread>}
      {adding && <AddRule permissions={permissions} initial={typeof initial?.addingRule === 'object' ? initial.addingRule : undefined}
        busy={busy} onClose={() => setAdding(false)}
        onAdd={async (rule) => {
          if (!await change(rule, ruleInForce(permissions, rule))) return
          setAdding(false)
          if (!onOneCommand(rule)) setAll(true)
        }} />}
    </SettingsGroup>
  )
}

/** The engine reads a command by its name alone: a rule on «ls -la» would never apply, so it is refused here. */
const COMMAND_NAME = /^[\w.+-]+$/

function AddRule({ permissions, initial, busy, onAdd, onClose }: {
  permissions: PermissionsConfig
  initial?: PermissionRule
  busy: boolean
  onAdd(rule: PermissionRule): Promise<void>
  onClose(): void
}) {
  const { t, i18n } = useLingui()
  // only the tools that already answer to a rule: on the others it would do nothing
  const tools = permissions.rules.filter((r) => r.pattern === '*' && !r.tool.endsWith('*') && !ALWAYS_ALLOWED.has(r.tool)).map((r) => r.tool)
  const [tool, setTool] = useState(initial?.tool ?? (tools.includes('run-command') ? 'run-command' : tools[0] ?? ''))
  const [command, setCommand] = useState(initial && onOneCommand(initial) ? initial.pattern : '')
  const [chosen, setChosen] = useState<PermissionMode | null>(initial?.mode ?? null)
  const pattern = tool === 'run-command' && command.trim() ? command.trim() : '*'
  const wrong = pattern !== '*' && !COMMAND_NAME.test(pattern)
  // it starts from what happens today, never from something looser
  const now = ruleInForce(permissions, { tool, pattern })
  const mode = chosen ?? now
  return (
    <div className="flex flex-col gap-3 py-row-pad" data-testid="add-rule">
      <Field label={<Trans>Strumento</Trans>} htmlFor="rule-tool">
        <Select id="rule-tool" autoFocus value={tool} onChange={(e) => { setTool(e.target.value); setChosen(null) }}>
          {tools.map((x) => <option key={x} value={x}>{toolDisplayName(x, i18n.locale === 'en' ? 'en' : 'it')}</option>)}
        </Select>
      </Field>
      {tool === 'run-command' && (
        <Field label={<Trans>Quale comando</Trans>} htmlFor="rule-command"
          aiuto={<Trans>Lascia vuoto per tutti i comandi.</Trans>}
          errore={wrong ? <Trans>Scrivi solo il nome del comando, senza altro.</Trans> : undefined}>
          <Input id="rule-command" placeholder={t`Es. curl`} value={command} aria-invalid={wrong} onChange={(e) => setCommand(e.target.value)} />
        </Field>
      )}
      {!wrong && loosens(permissions, { tool, pattern, mode }) && (
        <Text size="small" tone="waiting" role="status">
          {now === 'blocked' ? <Trans>Oggi è bloccato. Con questa regola non lo sarà più.</Trans>
            : <Trans>Oggi chiede prima. Con questa regola può non chiedere più.</Trans>}
          {mayStillAsk({ tool, pattern, mode }) && <> <Trans>Avvia altri programmi, quindi Homun può chiedere comunque.</Trans></>}
        </Text>
      )}
      {!wrong && mode === 'blocked' && tool === 'run-command' && pattern !== '*' && (
        <Text size="small" tone="muted" shrink={false} testId="block-limit"><Trans>Il blocco vale anche con il percorso davanti, ma non ferma una copia con un altro nome, uno script salvato o codice in un altro linguaggio.</Trans></Text>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <ModeSelect label={t`Cosa succede`} value={mode} disabled={busy} onChange={setChosen} />
        <Button variant="secondary" disabled={busy || wrong || !tool} onClick={() => void onAdd({ tool, pattern, mode })}><Trans>Salva</Trans></Button>
        <Button variant="ghost" disabled={busy} onClick={onClose}><Trans>Annulla</Trans></Button>
      </div>
    </div>
  )
}

const linesOf = (text: string): string[] => text.split('\n').map((x) => x.trim()).filter(Boolean)
const oneLine = (rule: string): string => rule.replace(/\s*\n\s*/g, ' ')
const textOf = (rules: string[]): string => rules.map(oneLine).join('\n')

/** The rules in words of «Approva per me», one for each line. «Salva» appears when they change. */
export function RuleField({ label, placeholder, help, rules, saving, draft, setDraft, onSave }: {
  label: ReactNode
  placeholder: string
  help: ReactNode
  rules: string[]
  /** while something is being saved nothing else can be */
  saving: boolean
  /** the text as it is being written; null when it is the saved one */
  draft: string | null
  setDraft(text: string | null): void
  /** true when it is written: only then the text stops being a draft */
  onSave(rules: string[]): Promise<boolean>
}) {
  const id = useId()
  const saved = textOf(rules)
  const save = async (): Promise<void> => {
    if (saving || draft === null) return
    if (await onSave(linesOf(draft))) setDraft(null)
  }
  return (
    <Field label={label} htmlFor={id} aiuto={help}>
      <Textarea id={id} rows={2} placeholder={placeholder} value={draft ?? saved} readOnly={saving} onChange={(e) => setDraft(e.target.value)} />
      {draft !== null && draft !== saved && (
        <span className="flex gap-2">
          <Button variant="secondary" size="sm" disabled={saving} onClick={() => { void save() }}><Trans>Salva</Trans></Button>
          <Button variant="ghost" size="sm" disabled={saving} onClick={() => setDraft(null)}><Trans>Annulla</Trans></Button>
        </span>
      )}
    </Field>
  )
}
