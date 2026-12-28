import { RoleTransfer } from './RoleTransfer'
import { useRef, useState } from 'react'
import { Input } from './ui/input'
import { Textarea } from './ui/textarea'
import { ChoiceCards } from './ui/choice-cards'
import { Field } from './ui/field'
import { ReviewDetails } from './ui/review'
import { Row } from './ui/row'
import { Switch } from './ui/switch'
import { nextLook } from '../bot/next-look'
import { useLingui, Trans } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog'
import { api, useStore } from '../store'
import { Button } from './ui/button'
import { Bot } from '../bot/Bot'
import { BOT_FAMILIES } from '../../../shared/avatar'
import type { BotColor, BotFamily, ApprovalsMode } from '../../../shared/types'
import { Text } from './ui/text'

/**
 * Le 5 famiglie con il loro nome per la UI (come in Lovable). Fase 17a:
 * descriptor (msg) — le traduce chi le mostra.
 */
export const FAMILY_NAMES: Record<BotFamily, MessageDescriptor> = {
  'h-creature': msg`Arco`,
  'h-robo': msg`Capsula`,
  'h-device': msg`Onda`,
  jelly: msg`Cerchio`,
  pixel: msg`Gemma`
}

const dialogSize = 'w-130 max-w-[calc(100%_-_--spacing(12))] max-h-[calc(100dvh_-_--spacing(12))]'
const footer = 'flex-row items-center justify-between pt-2 sm:justify-between'
const colors: BotColor[] = ['c1', 'c2', 'c6', 'c4', 'c5', 'c7', 'c3']

/** La griglia famiglia+colore condivisa dai due dialoghi. */
function AvatarPicker({
  primary,
  family,
  color,
  onFamily,
  onColor
}: {
  primary: boolean
  family: BotFamily
  color: BotColor
  onFamily(f: BotFamily): void
  onColor(c: BotColor): void
}) {
  const { t, i18n } = useLingui()
  return (
    <>
      <Row wrap gap="tight" role="group" aria-label={t`Forma`}>
        {BOT_FAMILIES.map((f) => (
          <Button key={f} variant="ghost" aria-label={i18n.t(FAMILY_NAMES[f])} aria-pressed={family === f} onClick={() => onFamily(f)}
            className="h-23 w-20 flex-col gap-2 rounded-menu px-0 aria-pressed:border-primary [&_svg]:size-control">
            <Bot primary={primary} family={f} color={color} state="idle" size={32} still />
            <Text as="span" size="small">{i18n.t(FAMILY_NAMES[f])}</Text>
          </Button>
        ))}
      </Row>
      <Row wrap gap="tight" role="group" aria-label={t`Colore`} className={primary ? 'bot-primary-swatches' : undefined}>
        {colors.map((c) => {
          const label = primary && c === 'c3' ? t`Verde` : i18n.t(tones[c])
          return (
            <Button key={c} variant="ghost" title={label} aria-label={label} aria-pressed={color === c}
              onClick={() => onColor(c)}
              className="size-row-nav rounded-full border-2 p-seg-pad hover:border-input aria-pressed:border-foreground"
              style={{ backgroundColor: `var(--bot-soft-${c})`, backgroundClip: 'content-box' }} />
          )
        })}
      </Row>
    </>
  )
}

const tones = {
  c1: msg`Pesca`, c2: msg`Rosa`, c3: msg`Menta`, c4: msg`Azzurro`,
  c5: msg`Miele`, c6: msg`Turchese`, c7: msg`Lavanda`
}

const options = [
  ['ask', msg`Chiede prima`, msg`Chiede prima delle azioni con effetti esterni, salvo i consensi già dati.`],
  ['auto', msg`Approva per me`, msg`Procede quando può verificare la richiesta. Se ha dubbi, chiede.`],
  ['never', msg`Accesso completo`, msg`Agisce senza conferma, anche modificando dati. Restano i blocchi e le protezioni obbligatorie.`]
] as const

export function NewBotDialog({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useLingui()
  const select = useStore(s => s.select)
  const [step, setStep] = useState(1)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [edited, setEdited] = useState<string>()
  const [{ family, color }, setLook] = useState<{ family: BotFamily; color: BotColor }>({ family: 'h-creature', color: 'c7' })
  const [mode, setMode] = useState<ApprovalsMode>('auto')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  const created = useRef<string | null>(null)
  const title = useRef<HTMLDivElement>(null)
  const botName = name.trim()
  const purpose = description.trim()
  const role = purpose ? (edited ?? t`Sei ${botName}. ${purpose}`).trim() : ''
  const full = mode === 'never'
  const canContinue = !busy && !!botName && (step !== 3 || !full || confirmed)

  function move(to: number) {
    setStep(to)
    setConfirmed(false)
    setError('')
    requestAnimationFrame(() => title.current?.focus())
  }

  async function advance() {
    if (!canContinue || pending.current) return
    if (step < 3) return move(step + 1)
    pending.current = true
    setBusy(true)
    setError('')
    try {
      if (!created.current) {
        const agent = await api.createConfiguredAgent(botName, role, { family, color }, mode, confirmed)
        created.current = agent.id
      }
      await select(created.current)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(false)
      pending.current = false
    }
  }

  const heading = step === 1 ? t`Come si chiamerà?` : step === 2 ? t`Che aspetto avrà?` : t`Quanto può fare da solo?`
  const hint = step === 1 ? t`Per iniziare basta il nome.` : step === 2 ? t`Lo cambi quando vuoi.` : t`Controlla e crea.`
  const locked = busy || !!created.current
  return (
    <Dialog open onOpenChange={open => { if (!open && !pending.current) onClose() }}>
      <DialogContent data-testid="new-bot" className={`${dialogSize} pt-2`} showCloseButton={!busy} aria-describedby={undefined}>
        <DialogHeader className="gap-2">
          <div ref={title} tabIndex={-1} className="outline-none">
            <DialogTitle className="flex min-h-control items-center pr-8" aria-live="polite">
              <Text as="span" tone="muted" weight="normal"><Trans>Nuovo bot, {step} di 3</Trans></Text>
            </DialogTitle>
          </div>
          <Row gap="block" className="text-left">
            <div key={family + color} className={step === 2 ? 'new-bot-face' : undefined} title={step === 2 ? botName : undefined}>
              <Bot family={family} color={color} state="idle" size={64} />
            </div>
            <div>
              <Text as="h2" size="title" weight="semibold">{heading}</Text>
              <Text size="chat" tone="muted">{hint}</Text>
              {step === 2 && <span className="sr-only" aria-live="polite">{botName} · {i18n.t(FAMILY_NAMES[family])} · {i18n.t(tones[color])}</span>}
            </div>
          </Row>
        </DialogHeader>
        {step === 1 && <>
          <Field label={t`Nome`} htmlFor="sandbot-new-bot-name">
            <Input autoFocus id="sandbot-new-bot-name" maxLength={40} placeholder={t`Viola`} value={name}
              onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void advance() } }}
              onChange={e => setName(e.target.value)} />
          </Field>
          <Field label={t`Descrizione, facoltativa`} htmlFor="bot-purpose" aiuto={t`Lascia vuoto per creare un bot generico.`}>
            <Textarea id="bot-purpose" data-testid="bot-purpose" rows={3} maxLength={400} value={description}
              placeholder={t`Es. Confronta i listini dei fornitori e segnalami gli aumenti di prezzo.`}
              onChange={e => { setDescription(e.target.value); setEdited(undefined) }} />
          </Field>
          <RoleTransfer close={onClose} disabled={busy} />
        </>}
        {step === 2 && <>
          <AvatarPicker primary={false} family={family} color={color}
            onFamily={f => setLook({ family: f, color })} onColor={c => setLook({ family, color: c })} />
          <Button variant="secondary" className="justify-self-start" data-testid="shuffle-look" onClick={() => setLook(nextLook({ family, color }))}>
            <Trans>Sorprendimi</Trans>
          </Button>
        </>}
        {step === 3 && <>
          <ReviewDetails lines="dialog" rows={[
            { label: t`Nome`, value: botName },
            {
              label: purpose ? <Text as="label" size="inherit" htmlFor="bot-role"><Trans>Compito</Trans></Text> : t`Compito`,
              value: purpose ? (
                <Textarea id="bot-role" data-testid="bot-role" rows={2} maxLength={2000} disabled={locked}
                  title={t`Ruolo (facoltativo)`} placeholder={t`Bot generico`}
                  value={edited ?? role} onChange={e => setEdited(e.target.value)} />
              ) : t`Bot generico`
            }
          ]} />
          <fieldset className="min-w-0" disabled={locked} data-testid="bot-autonomy">
            <ChoiceCards<ApprovalsMode> radioName="bot-mode" label={t`Autonomia`} value={mode} disabled={locked}
              options={options.map(([value, label, detail]) => ({ value, label: i18n.t(label), description: i18n.t(detail) }))}
              onChange={value => { setMode(value); setConfirmed(false) }} />
          </fieldset>
          {full && <Text as="label" size="chat" className="flex cursor-pointer items-center gap-3">
            <Switch label={t`Confermo l’accesso completo`} checked={confirmed} disabled={locked} onChange={setConfirmed} />
            <Trans>Confermo l’accesso completo per questo bot.</Trans>
          </Text>}
        </>}
        {error && <Text role="alert" tone="destructive" className="wrap-anywhere">{error}</Text>}
        <DialogFooter className={footer}>
          <Button variant="ghost" data-testid="bot-back" disabled={busy} onClick={() => step === 1 || created.current ? onClose() : move(step - 1)}>
            {created.current ? <Trans>Chiudi</Trans> : step === 1 ? <Trans>Annulla</Trans> : <Trans>Indietro</Trans>}
          </Button>
          <Button data-testid="bot-next" disabled={!canContinue} onClick={() => void advance()}>
            {created.current ? <Trans>Apri bot</Trans> : step < 3 ? <Trans>Continua</Trans> : <Trans>Crea bot</Trans>}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** "Cambia aspetto" del pannello destro: le stesse scelte, salva l'avatar del bot. */
export function ChangeAvatarDialog({ agentId, current, onClose }: { agentId: string; current: { family: BotFamily; color: BotColor }; onClose: () => void }) {
  const primary = useStore((s) => (s.mainAgentId ?? s.agents[0]?.id) === agentId)
  const [family, setFamily] = useState<BotFamily>(current.family)
  const [color, setColor] = useState<BotColor>(current.color)
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={dialogSize} aria-describedby={undefined}>
        <DialogHeader>
          <Row gap="block">
            <Bot primary={primary} family={family} color={color} state="happy" size={64} />
            <DialogTitle><Trans>Cambia aspetto</Trans></DialogTitle>
          </Row>
        </DialogHeader>
        <AvatarPicker primary={primary} family={family} color={color} onFamily={setFamily} onColor={setColor} />
        <DialogFooter className={footer}>
          <Button variant="ghost" onClick={onClose}>
            <Trans>Annulla</Trans>
          </Button>
          <Button
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                await api.updateAgent(agentId, { avatar: { family, color } })
                onClose()
              } finally {
                setBusy(false)
              }
            }}
          >
            <Trans>Salva</Trans>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
