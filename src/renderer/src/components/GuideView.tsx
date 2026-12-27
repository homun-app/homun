// La guida è una SCENA, secondo i mockup approvati il 27 dicembre: a sinistra
// la mascotte VERA del bot principale (forma e colore veri, sguardo che segue
// il mouse) con la nuvoletta della frase; a destra l'avanzamento a puntini con
// la lingua, il contenuto del passo e la navigazione in basso.
// L'umore e la frase vengono dalle funzioni pure guideMood/guideBubble
// (lib/guide-scene): testi d'interfaccia Lingui, mai messaggi del bot.
// I passi: Tu (welcome), Modello, Permessi, Pronto (solo UI) — lo stato
// vive nel daemon come in onboarding-a; «Indietro» è una vista che torna al
// passo precedente senza toccare lo stato del daemon.
import { useEffect, useRef, useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { useStore, api } from '../store'
import type { AutoReviewSettings, MainModel } from '../../../shared/types'
import { DEFAULT_AUTO_REVIEW } from '../../../shared/types'
import { appearance } from '../bot/use-bot'
import { BOT_FAMILIES, BOT_COLORS } from '../../../shared/avatar'
import type { BotFamily, BotColor } from '../../../shared/types'
import { guideNameOf, GUIDE_NAME_MAX } from '../lib/guide-identity'
import type { UiLanguageSetting } from '../../../shared/ui-language'
import { SUPPORTED_UI_LANGUAGES } from '../../../shared/ui-language'
// fase design (DS3): lo spazio dei semafori di macOS, la stessa costante del main
import { SIDEBAR_HEAD_PAD } from '../../../shared/window-frame'
import { approvalsChoices } from '../lib/guide-steps'
import { guideMood, guideBubble, guideBubbleKey, EMPTY_GUIDE_FACTS, type GuideFacts, type GuideUiStep } from '../lib/guide-scene'
import { boxSetupActive } from '../lib/box-setup-rows'
import { Bot } from '../bot/Bot'
// G4: il passo Modello vive in un componente suo (griglia, prova, Ollama, Integrato)
import { GuideModelStep, type ModelStepFacts } from './GuideModelStep'
// OB2 (fase onboarding-b): il passo Computer — la preparazione del computer del bot
import { GuideComputerStep } from './GuideComputerStep'
// G6: l'arrivo in chat — la mascotte vola dalla scena al pannello del bot
import { stashMascotFlight } from '../lib/guide-arrival'
import { cn } from '../lib/utils'
import { GuideStep, StepRow, StepAlert } from './ui/step-row'
import { Button } from './ui/button'
import { Field } from './ui/field'
import { Input } from './ui/input'
import { Select } from './ui/select'

/**
 * L'ordine dei passi della guida nella UI («Pronto» è solo UI, G6). OB2: il
 * passo Computer sta fra Modello e Permessi quando la macchina lo regge (lo
 * dice la sequenza del daemon; i puntini lo mostrano solo se c'è).
 */
const UI_STEPS: readonly GuideUiStep[] = ['welcome', 'model', 'computer', 'approvals', 'ready']

/**
 * La scena a sinistra: nuvoletta, mascotte da 220, nome. Prende il 40% della
 * finestra sul fondo tenue; sotto i 1000 px lascia tutto lo spazio al passo.
 */
function SceneColumn({ phrase, bubbleKey, mood, avatar, displayName }: {
  phrase: string
  bubbleKey: string
  mood: ReturnType<typeof guideMood>
  avatar: { family: ReturnType<typeof appearance>['family']; color: ReturnType<typeof appearance>['color'] }
  displayName: string
}) {
  return (
    <aside className="relative flex w-2/5 shrink-0 flex-col items-center justify-center gap-page-margin bg-muted p-10 text-chat" data-testid="guide-scene">
      {/* spazio ai semafori di macOS: fascia di trascinamento */}
      <div data-col-head="guida" className="drag-region absolute inset-x-0 top-0 h-col-head" style={{ paddingLeft: SIDEBAR_HEAD_PAD }} aria-hidden />
      <div key={bubbleKey} className="guide-bubble guide-bubble-pop rounded-surface border border-input bg-popover px-card-inset py-3 text-bubble">{phrase}</div>
      {/* GC1: l'umore è leggibile anche da fuori (data-mood), per la sonda */}
      <div data-mood={mood} className="guide-mascot">
        <Bot primary family={avatar.family} color={avatar.color} state={mood} size={220} label={displayName} />
      </div>
      <span className="font-medium">{displayName}</span>
    </aside>
  )
}

/** Un puntino dell'avanzamento, col corrente allungato e i fatti pieni. */
function StepDots({ current, reachedEnd, withComputer }: { current: GuideUiStep; reachedEnd: boolean; withComputer: boolean }) {
  const { t } = useLingui()
  // OB2: il puntino del Computer c'è SOLO se il passo c'è (la sequenza del
  // daemon decide; su una macchina non supportata restano i tre di sempre)
  const visible: Array<'welcome' | 'model' | 'computer' | 'approvals'> = withComputer
    ? ['welcome', 'model', 'computer', 'approvals']
    : ['welcome', 'model', 'approvals']
  // le etichette della fila (Tu · Modello · Computer · Permessi), col macro t in scope
  const labels: Record<'welcome' | 'model' | 'computer' | 'approvals', string> = {
    welcome: t`Tu`,
    model: t`Modello`,
    computer: t`Computer`,
    approvals: t`Permessi`
  }
  const idx = visible.findIndex((step) => step === current)
  return (
    <div className="flex min-w-0 items-center gap-card-inset" data-testid="guide-rail" aria-label={t`Avanzamento`}>
      {visible.map((s, i) => {
        const cur = i === idx && !reachedEnd
        const done = i < idx || reachedEnd
        return (
          <span key={s} aria-current={cur ? 'step' : undefined} className={cn('flex items-center gap-btn-gap', !cur && 'text-muted-foreground')}>
            <span aria-hidden className={cn('guide-dot', cur && 'guide-dot-now', cur || done ? 'bg-primary' : 'bg-input')} />
            {labels[s]}
          </span>
        )
      })}
    </div>
  )
}

/**
 * G3: il passo «Tu» — il nome (max 40, vuoto = «Bot»), le 5 forme col Bot
 * piccolo nel colore scelto e i 7 colori. Ogni scelta è IMMEDIATA sulla
 * mascotte grande (la bozza vive in GuideView) e fa il lampo felice (~1 s).
 */
function WelcomeStep({ name, onName, family, color, onPickFamily, onPickColor, onConfirm }: {
  name: string
  onName(v: string): void
  family: BotFamily
  color: BotColor
  onPickFamily(f: BotFamily): void
  onPickColor(c: BotColor): void
  onConfirm(): void
}) {
  const { t } = useLingui()
  const familyLabels: Record<BotFamily, string> = {
    'h-creature': t`Arco`,
    'h-robo': t`Capsula`,
    'h-device': t`Onda`,
    jelly: t`Cerchio`,
    pixel: t`Gemma`
  }
  const colorLabels: Record<BotColor, string> = {
    c1: t`Pesca`, c2: t`Rosa`, c3: t`Verde`, c4: t`Azzurro`, c5: t`Miele`, c6: t`Turchese`, c7: t`Lavanda`
  }
  return (
    <GuideStep testId="guide-step-welcome" titolo={t`Diamo una faccia al tuo bot`}
      frase={t`Ti risponde, lavora per te e coordina gli altri bot. Puoi cambiarlo quando vuoi.`}>
      <Field label={t`Come si chiama?`} htmlFor="guide-name">
        <Input
          id="guide-name"
          data-testid="guide-name-input"
          placeholder={t`Bot`}
          maxLength={GUIDE_NAME_MAX}
          value={name}
          onChange={(e) => onName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); onConfirm() } }}
        />
      </Field>
      <div className="flex flex-col gap-nav-inset">
        <span className="flex h-5.5 items-center text-body font-medium">{t`Che aspetto ha?`}</span>
        <div className="flex flex-wrap gap-2">
          {BOT_FAMILIES.map((f) => (
            <button
              key={f}
              type="button"
              data-testid={`guide-family-${f}`}
              aria-pressed={family === f}
              aria-label={familyLabels[f]}
              className={cn('flex h-23 w-22 cursor-pointer flex-col items-center justify-center gap-2 rounded-menu border text-small transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring', family === f ? 'border-primary' : 'border-transparent')}
              onClick={() => onPickFamily(f)}
            >
              <Bot primary family={f} color={color} state="idle" size={36} track={false} />
              <span className="flex h-5.5 items-center">{familyLabels[f]}</span>
            </button>
          ))}
        </div>
        <div className="bot-primary-swatches flex flex-wrap gap-2">
          {BOT_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              data-testid={`guide-color-${c}`}
              aria-pressed={color === c}
              aria-label={colorLabels[c]}
              className={cn('size-8.5 shrink-0 cursor-pointer rounded-full border-2 p-seg-pad transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring', color === c ? 'border-foreground' : 'border-transparent hover:border-input')}
              onClick={() => onPickColor(c)}
            >
              <span className="block size-full rounded-full" style={{ background: `var(--bot-soft-${c})` }} />
            </button>
          ))}
        </div>
      </div>
    </GuideStep>
  )
}

/**
 * G5: il passo «Permessi» — le due schede grandi del mockup. La scrittura
 * dei setting resta quella di OA3 (approvalsChoices, approvals.mode,
 * approvals.modeSet, autoReview derivato): cambia solo come si presenta.
 * «Fai quello che ti chiedo» senza modello resta spenta, con la riga che
 * dice perché.
 */
function ApprovalsStep({ modelReady, chosen, failed, onChoose }: {
  modelReady: boolean
  chosen: 'ask' | 'auto' | null
  failed: boolean
  onChoose(mode: 'ask' | 'auto'): void
}) {
  const { t } = useLingui()
  const cards: Array<{
    id: 'ask' | 'auto'
    title: string
    desc: string
    alone: string
    ask: string
  }> = [
    {
      id: 'ask',
      title: t`Chiedimi prima`,
      desc: t`Leggo e cerco da solo. Prima di cambiare qualcosa, ti chiedo.`,
      alone: t`leggere la posta, cercare sul web, preparare bozze`,
      ask: t`inviare, scrivere, cancellare, pagare`
    },
    {
      id: 'auto',
      title: t`Fai quello che ti chiedo`,
      desc: t`Faccio da solo ciò che serve alla tua richiesta.`,
      alone: t`tutto quello che serve a ciò che mi hai chiesto`,
      ask: t`soldi, messaggi a persone nuove, cancellazioni, cose fuori richiesta`
    }
  ]
  const choices = approvalsChoices(modelReady)
  return (
    <GuideStep testId="guide-step-approvals" titolo={t`Quanto posso fare da solo?`} frase={t`Lo cambi quando vuoi da Impostazioni, Approvazioni.`}>
      <div className="flex flex-col gap-3">
        {cards.map((c) => {
          const enabled = c.id === 'ask' || modelReady
          return (
            <button
              key={c.id}
              type="button"
              data-testid={`guide-approvals-${c.id}`}
              aria-pressed={chosen === c.id}
              disabled={!enabled}
              className={cn('w-full rounded-choice border px-4 py-btn-inset text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                chosen === c.id ? 'border-primary inset-ring-1 inset-ring-primary' : 'border-input',
                enabled ? 'cursor-pointer hover:bg-accent' : 'cursor-not-allowed')}
              onClick={() => { if (enabled) onChoose(c.id) }}
            >
              <span className={cn('block', !enabled && 'opacity-45')}>
                <span className="flex h-6 items-start text-bubble font-medium">{c.title}</span>
                <span className="block pb-nav-inset text-muted-foreground">{c.desc}</span>
                <span className="guide-limits grid gap-x-2 gap-y-1 text-body">
                  <span className="text-muted-foreground">{t`Da solo`}</span><span>{c.alone}</span>
                  <span className="text-muted-foreground">{t`Ti chiedo`}</span><span>{c.ask}</span>
                </span>
              </span>
              {!enabled && <span className="block pt-2 text-body text-destructive">{t`Serve un modello: torna indietro e collegane uno`}</span>}
            </button>
          )
        })}
      </div>
      {failed && <StepAlert>{t`Non riesco a salvare la scelta. Riprova.`}</StepAlert>}
    </GuideStep>
  )
}

/**
 * G6: il passo «Pronto» (SOLO della UI: la sequenza del daemon non cambia) —
 * il riepilogo (il tuo bot, il modello, il computer, i permessi) e «Apri la
 * chat», che fa l'avanzare di approvals e porta in chat (la mascotte ci
 * vola, FLIP in lib/guide-arrival).
 */
function ReadyStep({ modelReady, chosen, computer, onChooseModel }: { modelReady: boolean; chosen: 'ask' | 'auto' | null; computer: 'off' | 'ready' | 'preparing' | 'todo'; onChooseModel(): void }) {
  const { t } = useLingui()
  const [summary, setSummary] = useState<{ model: string; approvals: 'ask' | 'auto' } | null>(null)
  const agents = useStore((st) => st.agents)
  const mainAgentId = useStore((st) => st.mainAgentId)
  const main = agents.find((a) => a.id === mainAgentId) ?? null
  const avatar = main ? appearance(main, agents, mainAgentId) : { family: 'h-creature' as const, color: 'c3' as const }
  useEffect(() => {
    let alive = true
    void (async () => {
      const mm = await api.settingsGet<MainModel | null>('models.main', null).catch(() => null)
      const mode = chosen ?? await api.settingsGet<'ask' | 'auto' | null>('approvals.mode', null).catch(() => null)
      if (!alive) return
      setSummary({ model: mm && modelReady ? mm.model : t`Da scegliere`, approvals: mode === 'auto' ? 'auto' : 'ask' })
    })()
    return () => { alive = false }
  }, [chosen, modelReady, t])
  const familyLabel = avatar.family === 'h-creature' ? t`Arco`
    : avatar.family === 'h-robo' ? t`Capsula`
      : avatar.family === 'h-device' ? t`Onda`
        : avatar.family === 'jelly' ? t`Cerchio` : t`Gemma`
  const colorLabel = avatar.color === 'c1' ? t`Pesca`
    : avatar.color === 'c2' ? t`Rosa`
      : avatar.color === 'c3' ? t`Verde`
        : avatar.color === 'c4' ? t`Azzurro`
          : avatar.color === 'c5' ? t`Miele`
            : avatar.color === 'c6' ? t`Turchese` : t`Lavanda`
  const name = main?.name ?? 'Bot'
  const rows: Array<{ test: string; k: string; v: string; ok: boolean }> = [
    { test: 'guide-summary-bot', k: t`Il tuo bot`, v: `${name}, ${familyLabel.toLowerCase()} ${colorLabel.toLowerCase()}`, ok: true },
    { test: 'guide-summary-model', k: t`Modello`, v: summary?.model ?? t`Da scegliere`, ok: modelReady },
    // OB2: la riga «Computer» c'è quando il passo c'è — pronto, in
    // preparazione (la preparazione prosegue in background) o da preparare
    ...(computer !== 'off' ? [{ test: 'guide-summary-computer', k: t`Computer`, v: computer === 'ready' ? t`Pronto` : computer === 'preparing' ? t`In preparazione` : t`Da preparare`, ok: computer === 'ready' }] : []),
    { test: 'guide-summary-permissions', k: t`Permessi`, v: (summary?.approvals ?? 'ask') === 'auto' ? t`Fai quello che ti chiedo` : t`Chiedimi prima`, ok: true }
  ]
  const allReady = computer === 'off' || computer === 'ready'
  return (
    <GuideStep
      testId="guide-step-ready"
      titolo={!modelReady ? t`Manca solo il modello` : allReady ? t`Tutto pronto` : t`Puoi già iniziare`}
      frase={!modelReady
        ? t`Senza un modello il bot non può risponderti. Puoi sceglierlo adesso, o più tardi dalla chat.`
        : allReady ? t`Puoi già iniziare.` : undefined}
    >
      {!modelReady && (
        <div><Button variant="secondary" data-testid="guide-ready-model" onClick={onChooseModel}>{t`Scegli il modello`}</Button></div>
      )}
      <div>
        {rows.map((r) => <StepRow key={r.test} testId={r.test} stato={r.ok ? 'done' : 'missing'} titolo={r.k}>{r.v}</StepRow>)}
      </div>
    </GuideStep>
  )
}

/**
 * La guida: sostituisce la finestra finché lo stato non arriva a «chat».
 */
export function GuideView() {
  const { t, i18n } = useLingui()
  const onboarding = useStore((s) => s.onboarding)
  const advance = useStore((s) => s.onboardingAdvance)
  const uiLanguage = useStore((s) => s.uiLanguage)
  const setUiLanguage = useStore((s) => s.setUiLanguage)
  const windowWidth = useStore((s) => s.windowWidth)
  const agents = useStore((s) => s.agents)
  const mainAgentId = useStore((s) => s.mainAgentId)
  const state = onboarding?.state ?? null
  const modelReady = onboarding?.modelReady ?? false
  const paths = onboarding?.providerPaths
  // OB2: la sequenza del daemon (dice se il passo Computer c'è) e lo stato
  // della preparazione (RPC + evento box-setup, senza ricaricare)
  const sequence = onboarding?.sequence ?? ['welcome', 'model', 'approvals', 'chat']
  const boxSetup = useStore((s) => s.boxSetup)

  // G2: «Indietro» è una VISTA sul passo precedente: lo stato del daemon non
  // torna mai indietro (si avanfa soltanto); Continua riporta al passo vero
  const [backTo, setBackTo] = useState<GuideUiStep | null>(null)
  const [chosenApprovals, setChosenApprovals] = useState<'ask' | 'auto' | null>(null)
  const [approvalsFailed, setApprovalsFailed] = useState(false)
  const approvalsBusy = useRef(false)
  // G6: il passo Pronto (solo UI) — raggiunto dopo la scelta dei permessi;
  // la chiave è startedAt, così un «Rifai da capo» lo azzera da solo
  const guideReadyAt = useStore((st) => st.guideReadyAt)
  const setGuideReadyAt = useStore((st) => st.setGuideReadyAt)

  // G3: la bozza del passo «Tu» — nome e aspetto si provano SUBITO sulla
  // mascotte grande; si salvano solo a «Continua» (agents:update). Il campo
  // nome parte dal nome attuale: col default «Bot» resta vuoto col segnaposto
  // (il saluto della nuvoletta chiede «come mi chiami?»)
  const agentForDraft = useStore((st) => st.agents.find((a) => a.id === st.mainAgentId) ?? null)
  const [draftName, setDraftName] = useState<string>(() => (agentForDraft && agentForDraft.name !== 'Bot' ? agentForDraft.name : ''))
  const [draftAvatar, setDraftAvatar] = useState<{ family: BotFamily; color: BotColor } | null>(null)
  // il lampo felice (~1 s) dopo la scelta di una faccia o un colore
  const [flashHappy, setFlashHappy] = useState(false)
  // G4: i fatti del passo Modello per la scena, la sua Continua e il pronto
  const [modelFacts, setModelFacts] = useState<ModelStepFacts>({ providerPath: null, probe: 'idle', ollamaChosen: false, ollamaCloud: false, download: 'idle' })
  const [modelLocalReady, setModelLocalReady] = useState(false)
  const modelContinueRef = useRef<(() => Promise<boolean>) | null>(null)
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const happyFlash = (): void => {
    setFlashHappy(true)
    if (flashTimer.current) clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(() => setFlashHappy(false), 1_100)
  }
  useEffect(() => () => { if (flashTimer.current) clearTimeout(flashTimer.current) }, [])

  // le strade del passo modello le porta la RPC (scoperta asincrona)
  useEffect(() => {
    if ((backTo ?? state?.step) === 'model' && !paths) {
      void api.onboardingState()
        .then(({ providerPaths }) => {
          // Discovery may finish after the person has moved to another step.
          const current = useStore.getState().onboarding
          if (current && providerPaths) useStore.setState({ onboarding: { ...current, providerPaths } })
        })
        .catch(() => undefined)
    }
  }, [state?.step, backTo, paths])

  const mainAgent = agents.find((a) => a.id === mainAgentId) ?? null
  const savedAvatar = mainAgent ? appearance(mainAgent, agents, mainAgentId) : { family: 'h-creature' as const, color: 'c3' as const }
  if (!state || state.step === 'chat') return null
  const daemonStep = state.step

  // G3: sul passo Tu la scena mostra la BOZZA (anteprima immediata del nome,
  // della faccia e del colore), altrove l'aspetto salvato del bot
  const onTuStep = daemonStep === 'welcome' || backTo === 'welcome'
  const avatar = onTuStep ? (draftAvatar ?? savedAvatar) : savedAvatar
  const typedName = (onTuStep ? draftName : (mainAgent?.name ?? '')).trim()
  const displayName = typedName || 'Bot'

  // il passo della UI: i passi computer/memory non ci sono in fase A; il
  // passo Pronto (solo UI, G6) sta fra i permessi scelti e la chat
  const reachedReady = daemonStep === 'approvals' && guideReadyAt === state.startedAt
  const uiStep: GuideUiStep = backTo ?? (daemonStep === 'approvals' && reachedReady ? 'ready' : daemonStep as GuideUiStep)
  const steps = UI_STEPS.filter((step) => step === 'ready' || sequence.includes(step) || step === daemonStep)
  const stepIdx = steps.indexOf(uiStep)

  // il nome per le frasi: sul passo Tu quello digitato finora (vuoto =
  // saluto iniziale), altrove il nome vero del bot
  const facts: GuideFacts = {
    ...EMPTY_GUIDE_FACTS,
    name: typedName,
    modelReady,
    flashHappy,
    // OB2: il passo Computer e la sua preparazione
    boxSetup: boxSetup ? { phase: boxSetup.phase, hasError: boxSetup.phase === 'error' } : null,
    // G4: lo stato del pannello del passo Modello (strada, prova, download)
    providerPath: modelFacts.providerPath,
    probe: modelFacts.probe,
    ollamaChosen: modelFacts.ollamaChosen,
    ollamaCloud: modelFacts.ollamaCloud,
    download: modelFacts.download
  }
  const mood = guideMood(uiStep, facts)
  const bubble = i18n.t(guideBubble(uiStep, facts))
  const bubbleKey = guideBubbleKey(uiStep, facts)

  // la mascotte lascia il posto al passo quando la finestra è stretta
  const withScene = windowWidth >= 1000

  // ---- la navigazione ----
  // G4: «Continua» del passo Modello è attivo solo col modello pronto (la
  // prova riuscita col modello scelto, Ollama scelto, o l'integrato pronto);
  // il modelReady del daemon copre il caso limite di un salvataggio esterno
  const modelReadyHere = modelLocalReady || modelReady
  // OBD1 (fase onboarding-b-dettagli): «Continua» del passo Computer è attivo
  // SOLO a ready (fase ready, o il computerReady del daemon). Durante
  // download, verifica, Installer, servizio, kernel e immagine è SPENTO: il
  // passo non è finito e un bottone attivo diceva il contrario. La sola via
  // per andare avanti prima della fine è «Salta per ora» — la preparazione
  // continua in background e il riepilogo di Pronto dirà «Computer: in
  // preparazione»
  const computerPhase = boxSetup?.phase ?? 'idle'
  const computerReady = computerPhase === 'ready' || onboarding?.computerReady === true
  const computerContinue = computerReady
  const computerDoneForSummary = computerReady ? 'ready' : boxSetupActive(computerPhase) ? 'preparing' : 'todo'
  // G5: anche il passo Permessi aspetta la scelta (mockup: Continua spento
  // finché non si sceglie una delle due schede)
  const nextDisabled = (uiStep === 'model' && !modelReadyHere) || (uiStep === 'approvals' && chosenApprovals === null) || (uiStep === 'computer' && !computerContinue)
  const nextLabel = uiStep === 'ready' ? t`Apri la chat` : t`Continua`
  const canBack = stepIdx > 0 && daemonStep !== 'welcome'
  // OB2: sul passo Computer «Salta per ora» c'è SEMPRE finché non è ready
  const canSkip = (uiStep === 'model' && !modelReadyHere) || (uiStep === 'computer' && !computerReady)
  // G3: «Continua» del passo Tu salva nome e aspetto del bot principale
  // (agents:update, con la validazione dell'avatar che il daemon già fa)
  const saveTuStep = async (): Promise<void> => {
    if (!mainAgentId) return
    try {
      await api.updateAgent(mainAgentId, { name: guideNameOf(draftName), avatar: { family: avatar.family, color: avatar.color } })
    } catch {
      // i valori sono quelli validi del selettore: la validazione del daemon
      // non può rifiutarli; se la RPC cade, la guida prosegue lo stesso
    }
  }
  const onContinue = (): void => {
    if (uiStep === 'welcome') {
      void saveTuStep().then(() => {
        if (backTo) setBackTo(null)
        else void advance('welcome', 'done')
      })
      return
    }
    if (uiStep === 'model') {
      const fn = modelContinueRef.current
      if (backTo) {
        // Save a new selection even when the persisted step is already ahead.
        if (fn && modelLocalReady) void fn().then((saved) => { if (saved) setBackTo(null) })
        else if (modelReady) setBackTo(null)
        return
      }
      if (fn) void fn().then((done) => { if (!done && modelReady) void advance('model', 'done') })
      else if (modelReady) void advance('model', 'done')
      return
    }
    if (uiStep === 'computer') {
      if (backTo) { setBackTo(null); return }
      // OBD1: a ready il passo si chiude FATTO; prima della fine l'unica via
      // è «Salta per ora» (che lascia la preparazione correre in background:
      // il riepilogo di Pronto dirà «Computer: in preparazione»)
      if (computerContinue) void advance('computer', 'done')
      return
    }
    if (uiStep === 'approvals') {
      if (backTo) { setBackTo(null); return }
      // la scelta ha GIÀ scritto i setting (OA3): Continua porta al passo
      // Pronto (solo UI), la sequenza del daemon non cambia
      if (chosenApprovals) setGuideReadyAt(state.startedAt)
      return
    }
    if (backTo) { setBackTo(null); return }
    if (uiStep === 'ready') {
      // G6: la mascotte si misura PRIMA che la guida chiuda, poi l'avanzare
      // dei permessi porta in chat (l'arrivo vola con un FLIP in App)
      stashMascotFlight()
      void advance('approvals', 'done')
    }
  }
  const onSkip = (): void => {
    if (backTo) { setBackTo(null); return }
    if (uiStep === 'model') void advance('model', 'skipped')
    if (uiStep === 'computer') void advance('computer', 'skipped')
  }
  const onBack = (): void => {
    const prev = steps[stepIdx - 1]
    if (prev) setBackTo(prev)
  }

  // G2 tastiera: Invio = Continua quando attivo (fuori dai campi), Esc = Indietro
  const continueRef = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      // a row or a field that already used the key keeps it
      if (e.defaultPrevented) return
      if (e.key === 'Escape' && canBack) { e.preventDefault(); onBack() }
      if (e.key === 'Enter') {
        // Enter on a control belongs to that control: a color, a link or Back must never move the guide forward.
        const el = e.target instanceof Element ? e.target : null
        const own = el?.closest('button, a[href], input, textarea, select, [role=button], [role=combobox]')
        if (!own && !e.repeat && !nextDisabled && continueRef.current) {
          e.preventDefault()
          continueRef.current.click()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // il focus va al primo controllo del passo
  const controlsRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const root = controlsRef.current
    if (!root) return
    const first = root.querySelector<HTMLElement>('input, select, button:not([disabled]), [role=button]')
    first?.focus()
  }, [uiStep, backTo])

  // OA3: la scelta del passo autorizzazioni scrive approvals.mode (e il
  // derivato enabled dell'auto-revisione, come la pagina Approvazioni)
  const chooseApprovals = async (mode: 'ask' | 'auto'): Promise<void> => {
    if (approvalsBusy.current) return
    approvalsBusy.current = true
    setApprovalsFailed(false)
    // finché non è tutto scritto non c'è una scelta: Continua resta spento
    setChosenApprovals(null)
    try {
      const cfg = await api.settingsGet<AutoReviewSettings>('autoReview', DEFAULT_AUTO_REVIEW)
      await api.settingsSet('approvals.mode', mode)
      await api.settingsSet('approvals.modeSet', true)
      await api.settingsSet('autoReview', { ...cfg, enabled: mode === 'auto' })
      setChosenApprovals(mode)
    } catch {
      setApprovalsFailed(true)
    } finally {
      approvalsBusy.current = false
    }
  }
  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background text-chat text-foreground" data-testid="guide-view">
      {withScene && <SceneColumn phrase={bubble} bubbleKey={bubbleKey} mood={mood} avatar={avatar} displayName={displayName} />}
      <main className="flex min-w-0 flex-1 flex-col">
        {/* in alto: l'avanzamento a puntini e la lingua */}
        <header className="relative flex h-15 shrink-0 items-center gap-card-inset px-8 text-small" style={withScene ? undefined : { paddingLeft: SIDEBAR_HEAD_PAD }}>
          <div data-col-head="guida" className="drag-region absolute inset-x-0 top-0 h-col-head" aria-hidden />
          <StepDots current={uiStep} reachedEnd={uiStep === 'ready'} withComputer={sequence.includes('computer')} />
          <span className="flex-1" />
          <Select
            className="no-drag w-auto"
            aria-label={t`Lingua`}
            data-testid="guide-language-select"
            value={uiLanguage}
            onChange={(e) => setUiLanguage(e.target.value as UiLanguageSetting)}
          >
            {SUPPORTED_UI_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>{l.endonym}</option>
            ))}
            <option value="system">{t`Lingua del Mac`}</option>
          </Select>
        </header>

        {/* al centro: il contenuto del passo */}
        <div className="scroll-thin flex min-h-0 flex-1 overflow-y-auto">
          <div ref={controlsRef} className="guide-column m-auto flex w-full flex-col px-8 py-6">
          {uiStep === 'welcome' && (
            <WelcomeStep
              name={draftName}
              onName={setDraftName}
              family={avatar.family}
              color={avatar.color}
              onPickFamily={(family) => { setDraftAvatar({ family, color: avatar.color }); happyFlash() }}
              onPickColor={(color) => { setDraftAvatar({ family: avatar.family, color }); happyFlash() }}
              onConfirm={onContinue}
            />
          )}
          {uiStep === 'model' && (
            <GuideModelStep
              paths={paths}
              onFactsChange={setModelFacts}
              onReadyChange={setModelLocalReady}
              registerContinue={(fn) => { modelContinueRef.current = fn }}
            />
          )}
          {uiStep === 'approvals' && (
            <ApprovalsStep modelReady={modelReady} chosen={chosenApprovals} failed={approvalsFailed} onChoose={(mode) => { void chooseApprovals(mode) }} />
          )}
          {uiStep === 'ready' && (
            <ReadyStep
              modelReady={modelReady}
              chosen={chosenApprovals}
              computer={sequence.includes('computer') || state.done.includes('computer') ? computerDoneForSummary : 'off'}
              onChooseModel={() => setBackTo('model')}
            />
          )}
          {uiStep === 'computer' && <GuideComputerStep />}
          {daemonStep === 'memory' && (
            <GuideStep testId="guide-step-memory" titolo={t`Prossimamente`} frase={t`Questo passo arriva con un aggiornamento prossimo: per ora puoi proseguire.`} />
          )}
          </div>
        </div>

        {/* in basso: la navigazione */}
        <footer className="flex shrink-0 items-center gap-2 px-8 pt-4 pb-6">
          {canBack && <Button variant="ghost" onClick={onBack} data-testid="guide-back"><Trans>Indietro</Trans></Button>}
          <span className="flex-1" />
          {canSkip && <Button variant="ghost" data-testid="guide-skip" onClick={onSkip}><Trans>Salta per ora</Trans></Button>}
          <Button ref={continueRef} data-testid="guide-continue" disabled={nextDisabled} onClick={onContinue}>{nextLabel}</Button>
        </footer>
      </main>
    </div>
  )
}
