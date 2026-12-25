import { RoleTransfer } from './RoleTransfer'
import { useRef, useState } from 'react'
import { Input } from './ui/input'
import { Textarea } from './ui/textarea'
import { Checkbox } from './ui/checkbox'
import { nextLook } from '../bot/next-look'
import { useLingui, Trans } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog'
import { Check, Shuffle } from 'lucide-react'
import { api, useStore } from '../store'
import { Button } from './ui/button'
import { Bot } from '../bot/Bot'
import { BOT_FAMILIES, BOT_COLORS } from '../../../shared/avatar'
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

const btn = 'rounded-surface px-4 py-2 text-body transition hover:opacity-90'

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
      <div className="grid grid-cols-5 gap-2">
        {BOT_FAMILIES.map((f) => (
          <button
            key={f}
            onClick={() => onFamily(f)}
            aria-label={i18n.t(FAMILY_NAMES[f])}
            className={`grid place-items-center gap-1 rounded-surface border p-2 text-caption transition ${
              family === f ? 'border-foreground' : 'border-border hover:border-muted-foreground'
            }`}
          >
            <Bot primary={primary} family={f} color={color} state="idle" size={48} track={false} />
            {i18n.t(FAMILY_NAMES[f])}
          </button>
        ))}
      </div>
      <div className={`flex flex-wrap gap-2 ${primary ? 'bot-primary-swatches' : ''}`}>
        {BOT_COLORS.map((col) => (
          <button
            key={col}
            aria-label={t`Colore ${col}`}
            onClick={() => onColor(col)}
            className={`size-7 rounded-full transition ${color === col ? 'ring-2 ring-foreground ring-offset-2 ring-offset-background' : ''}`}
            style={{ background: `var(--bot-soft-${col})` }}
          />
        ))}
      </div>
    </>
  )
}

const tones = {
  c1: msg`Pesca`, c2: msg`Rosa`, c3: msg`Menta`, c4: msg`Azzurro`,
  c5: msg`Miele`, c6: msg`Turchese`, c7: msg`Lavanda`
}

const options = [
  ['ask', msg`Richiedi approvazione`, msg`Chiede prima delle azioni con effetti esterni, salvo i consensi già dati.`],
  ['auto', msg`Approva per me`, msg`Procede quando può verificare la richiesta. Se ha dubbi, chiede.`],
  ['never', msg`Accesso completo`, msg`Il bot può agire senza conferma, anche modificando dati. Restano i blocchi e le protezioni obbligatorie.`]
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

  return (
    <Dialog open onOpenChange={open => { if (!open && !pending.current) onClose() }}>
      <DialogContent data-testid="new-bot" className="gap-5 rounded-surface [@media(max-height:700px)]:gap-3 [@media(max-height:700px)]:py-4" showCloseButton={!busy}>
        <DialogHeader>
          <div ref={title} tabIndex={-1} className="outline-none">
            <DialogTitle className="text-left" aria-live="polite">
              <Trans>Nuovo bot</Trans><span className="ml-3"><Trans>{step} di 3</Trans></span>
            </DialogTitle>
          </div>
        </DialogHeader>
        {step === 1 && <>
          <div className="flex items-center gap-4">
            <Bot family={family} color={color} state="idle" size={62} />
            <div>
              <Text as="h2" size="page" weight="semibold"><Trans>Come si chiamerà?</Trans></Text>
              <Text tone="muted"><Trans>Per iniziare basta il nome.</Trans></Text>
            </div>
          </div>
          <label className="grid gap-2">
            <Text as="span" weight="medium"><Trans>Nome</Trans></Text>
            <Input autoFocus id="sandbot-new-bot-name" maxLength={40} placeholder={t`Es. Viola`} value={name}
              onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void advance() } }}
              onChange={e => setName(e.target.value)} />
          </label>
          <label className="grid gap-2">
            <Text as="span" weight="medium"><Trans>Descrizione</Trans>{' '}
              <Text as="span" tone="muted"><Trans>(facoltativa)</Trans></Text>
            </Text>
            <Textarea data-testid="bot-purpose" min="md" rows={3} maxLength={400} value={description}
              placeholder={t`Es. Confronta i listini dei fornitori e segnalami gli aumenti di prezzo.`}
              onChange={e => { setDescription(e.target.value); setEdited(undefined) }} />
            <Text as="span" size="caption" tone="muted"><Trans>Lascia vuoto per creare un bot generico.</Trans></Text>
          </label>
          <div className="flex flex-col items-start"><RoleTransfer close={onClose} disabled={busy} /></div>
        </>}
        {step === 2 && <>
          <Text as="h2" size="page" weight="semibold" className="text-center"><Trans>Che aspetto avrà?</Trans></Text>
          <div className="grid justify-items-center gap-2">
            <div key={family + color} className="new-bot-face">
              <Bot family={family} color={color} state="idle" size={106} />
            </div>
            <span className="h-1.5 w-16 rounded-full bg-foreground/10" />
            <div className="flex max-w-full items-center gap-2" aria-live="polite">
              <Bot family={family} color={color} state="idle" still size={16} />
              <Text as="span" weight="medium" truncate>{botName}</Text>
              <span className="sr-only">{i18n.t(FAMILY_NAMES[family])} · {i18n.t(tones[color])}</span>
            </div>
          </div>
          <div className="grid grid-cols-5 gap-1" role="group" aria-label={t`Forma`}>
            {BOT_FAMILIES.map(f => (
              <button key={f} type="button" aria-label={i18n.t(FAMILY_NAMES[f])} aria-pressed={f === family} onClick={() => setLook({ family: f, color })}
                className="grid justify-items-center gap-1 rounded-control border border-transparent py-2 hover:border-primary/40 aria-pressed:border-primary aria-pressed:bg-primary/10">
                <Bot family={f} color={color} state="idle" size={34} still />
                <Text as="span" size="caption">{i18n.t(FAMILY_NAMES[f])}</Text>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap justify-center gap-3" role="group" aria-label={t`Colore`}>
            {BOT_COLORS.map(c => (
              <button key={c} type="button" title={i18n.t(tones[c])} aria-label={i18n.t(tones[c])} aria-pressed={c === color}
                onClick={() => setLook({ family, color: c })}
                className="grid size-8 place-items-center rounded-full ring-offset-background aria-pressed:ring-2 aria-pressed:ring-foreground aria-pressed:ring-offset-2"
                style={{ background: `var(--bot-soft-${c})`, color: 'var(--bot-ink)' }}>
                {c === color && <Check className="size-4" aria-hidden="true" />}
              </button>
            ))}
          </div>
          <Button variant="link" className="justify-self-center" data-testid="shuffle-look" onClick={() => setLook(nextLook({ family, color }))}>
            <span className="inline-flex items-center gap-2"><Shuffle className="size-4" aria-hidden="true" /><Trans>Sorprendimi</Trans></span>
          </Button>
        </>}
        {step === 3 && <>
          <div className="flex min-w-0 items-center gap-4">
            <Bot family={family} color={color} state="idle" size={48} />
            <div className="min-w-0">
              <Text size="small" tone="muted">{role ? <Trans>Riepilogo</Trans> : <Trans>Bot generico</Trans>}</Text>
              <Text as="h2" size="title" weight="semibold" className="wrap-anywhere">{botName}</Text>
            </div>
          </div>
          {purpose && <label className="grid gap-2">
            <Text as="span" weight="medium"><Trans>Ruolo (facoltativo)</Trans></Text>
            <Textarea data-testid="bot-role" rows={2} maxLength={2000} disabled={busy || !!created.current}
              value={edited ?? role} onChange={e => setEdited(e.target.value)} />
          </label>}
          <fieldset className="min-w-0" disabled={busy || !!created.current} data-testid="bot-autonomy">
            <Text as="legend" weight="semibold" className="mb-2"><Trans>Autonomia</Trans></Text>
            {options.map(([value, label, detail]) => (
              <div key={value} className={mode === value ? 'rounded-control bg-primary/10 ring-1 ring-inset ring-primary/40' : undefined}>
                <label className="group flex cursor-pointer items-center gap-3 p-3 [@media(max-height:700px)]:py-2">
                  <input type="radio" name="bot-mode" className="size-4 shrink-0 cursor-pointer accent-primary not-checked:group-hover:ring-4 not-checked:group-hover:ring-primary/15 rounded-full" value={value}
                    checked={mode === value} onChange={() => { setMode(value); setConfirmed(false) }} />
                  <span>
                    <Text as="span" className="block" weight="medium">{i18n.t(label)}</Text>
                    <Text as="span" className="block" size="caption" tone="muted">{i18n.t(detail)}</Text>
                  </span>
                </label>
                {value === 'never' && full && (
                  <label className="mx-3 flex cursor-pointer items-center gap-3 border-t border-primary/25 py-3 [@media(max-height:700px)]:py-2">
                    <Checkbox checked={confirmed} className="size-4 shrink-0 cursor-pointer" onChange={e => setConfirmed(e.target.checked)} />
                    <Text as="span" weight="semibold"><Trans>Confermo l’accesso completo per questo bot.</Trans></Text>
                  </label>
                )}
              </div>
            ))}
          </fieldset>
        </>}
        {error && <Text role="alert" tone="destructive" className="wrap-anywhere">{error}</Text>}
        <DialogFooter className="flex-row items-center justify-between border-t pt-4 sm:justify-between">
          <Button variant="ghost" disabled={busy} onClick={() => step === 1 || created.current ? onClose() : move(step - 1)}>
            {created.current ? <Trans>Chiudi</Trans> : step === 1 ? <Trans>Annulla</Trans> : <Trans>Indietro</Trans>}
          </Button>
          <Button data-testid="bot-next" className="bg-foreground text-background" disabled={!canContinue} onClick={() => void advance()}>
            {created.current ? <Trans>Apri bot</Trans> : step < 3 ? <Trans>Continua</Trans> :
              full ? <Trans>Crea con accesso completo</Trans> : <Trans>Crea bot</Trans>}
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
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle><Trans>Cambia aspetto</Trans></DialogTitle>
        </DialogHeader>
        <div className="grid place-items-center rounded-surface bg-muted p-5">
          <Bot primary={primary} family={family} color={color} state="happy" size={130} />
        </div>
        <AvatarPicker primary={primary} family={family} color={color} onFamily={setFamily} onColor={setColor} />
        <DialogFooter>
          <button className={`${btn} bg-muted`} onClick={onClose}>
            <Trans>Annulla</Trans>
          </button>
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
