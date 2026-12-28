import { useEffect, useRef } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import { useStore, api } from '../store'
import { i18n } from '../lib/i18n'
import { widgetDecidedLabel } from '../lib/widget-decision'
import type { TranscriptEntry, SendMessageMeta, SendMessagePayload } from '../../../shared/types'
import { DecidedRow } from './DecidedRow'
import { Button } from './ui/button'
import { ChatCard } from './ui/chat-card'
import { ChoiceRow } from './ui/choice-row'
import { Notice } from './ui/notice'
import { Input } from './ui/input'
import { Stack } from './ui/stack'
import { Text } from './ui/text'

type Widget = Extract<SendMessagePayload, { type: 'widget' }>

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as const

export function WidgetCard({ entry }: { entry: TranscriptEntry }) {
  const { t } = useLingui()
  const respond = useStore((s) => s.widgetRespond)
  // OA4 (fase onboarding-a): la card del focus si può CHIUDERE senza scegliere
  const focus = ((entry.meta ?? {}) as Record<string, unknown>).onboardingFocus === true
  const meta = (entry.meta ?? {}) as Partial<SendMessageMeta>
  const widget = meta.message as Widget | undefined
  const draft = useStore(s => s.widgetDrafts[entry.id])
  const edit = useStore(s => s.editWidget)
  const selected = draft?.selected ?? []
  const custom = draft?.custom ?? ''
  const confirming = draft?.status === 'sending' || draft?.status === 'unknown'
  const actions = useRef<HTMLDivElement>(null)
  useEffect(() => {
    actions.current?.scrollIntoView({ block: 'nearest' })
  }, [selected.length, draft?.status])

  if (!widget) return null
  const responded = meta.respondedValue !== undefined
  const dismissed = !!meta.widgetDismissed
  const taskClosed = useStore(s => {
    const id = entry.meta?.taskId
    if (id == null) return false
    const task = s.tasks.find(t => t.id === id && t.agentId === entry.agentId)
    return !task || (task.status !== 'working' && task.status !== 'needs_input')
  })
  const closed = responded || dismissed || taskClosed
  const saved = Array.isArray(meta.respondedValue) ? meta.respondedValue : [meta.respondedValue]

  const send = (value: string | string[]): void => {
    if (closed || confirming) return
    void respond(entry.agentId, entry.id, value)
  }

  const toggle = (value: string): void => {
    if (closed || confirming) return
    edit(entry.id, { selected: selected.includes(value) ? selected.filter(v => v !== value) : [...selected, value] })
  }

  const letterOf = (value: string): string => LETTERS[widget.options.findIndex((o) => o.value === value)] ?? '·'

  const reply = (
    <>
      {widget.allowCustom && !closed && (
        <div className="flex gap-2">
          {/* «Scrivi tu…» è tratteggiato: un campo che non è una delle scelte */}
          <Input
            dashed
            data-testid="widget-custom-input"
            placeholder={t`Scrivi tu…`}
            value={custom}
            disabled={confirming}
            onChange={(e) => edit(entry.id, { custom: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && custom.trim()) send(custom.trim())
            }}
          />
          <Button variant="secondary" surface="card" disabled={confirming || !custom.trim()} onClick={() => send(custom.trim())}>
            <Trans>Invia</Trans>
          </Button>
        </div>
      )}
      {!closed && draft?.status === 'retry' && (
        <Notice fill tone="destructive"><Trans>Risposta non registrata. Riprova.</Trans></Notice>
      )}
      {!closed && draft?.status === 'unknown' && (
        <div ref={actions}>
          <Notice fill tone="warning" action={
            <Button variant="secondary" onClick={() => void respond(entry.agentId, entry.id)}>
              <Trans>Verifica risposta</Trans>
            </Button>
          }>
            <Trans>Esito della risposta da verificare.</Trans>
          </Notice>
        </div>
      )}
    </>
  )

  if (focus && !closed) {
    // The topic codes determine which apps the bot offers to connect.
    const examples = new Map([
      ['posta', t`Riassumere la posta e preparare gli appuntamenti`],
      ['lavoro', t`Scrivere un sollecito gentile per una fattura non pagata`],
      ['ricerca', t`Confrontare fornitori, prezzi o offerte`],
      ['tutto', t`Organizzare la settimana e preparare una riunione`]
    ])
    const order = [...examples.keys()]
    const rank = (value: string) => examples.has(value) ? order.indexOf(value) : order.length
    return (
      <Stack className="gap-6">
        <Stack gap="tight" role="group" aria-label={widget.prompt}>
          {widget.helpText && <Text size="small" tone="muted">{widget.helpText}</Text>}
          {[...widget.options].sort((a, b) => rank(a.value) - rank(b.value)).map(o => (
            <ChoiceRow key={o.value} data-testid={`widget-option-${o.value}`} disabled={confirming}
              example={o.description || examples.get(o.value)} onClick={() => send(o.value)}>
              {o.label}
            </ChoiceRow>
          ))}
        </Stack>
        <Stack gap="tight">
          <div className="flex items-center justify-between gap-2">
            <Text size="chat" tone="muted"><Trans>Oppure scrivi qui sotto quello che ti serve.</Trans></Text>
            {/* OA4: il focus si può CHIUDERE senza scegliere */}
            <Button variant="ghost" data-testid="focus-dismiss" onClick={() => { void api.onboardingFocusDismiss(entry.id) }}>
              <Trans>Chiudi</Trans>
            </Button>
          </div>
          {reply}
        </Stack>
      </Stack>
    )
  }

  const body = (
    <ChatCard
      // DS4: la domanda è il titolo grande della card
      titoloGrande
      titolo={widget.prompt}
      azioni={!closed && widget.multiSelect && selected.length > 0 && !confirming
        ? (
            <div ref={actions}>
              <Button onClick={() => send(selected)}>
                <Trans>Conferma ({selected.length})</Trans>
              </Button>
            </div>
          )
        : undefined}
    >
      {widget.helpText && <Text size="small" tone="muted">{widget.helpText}</Text>}
      {widget.options.map((o) => {
        const chosen = closed ? saved.includes(o.value) : selected.includes(o.value)
        // la risposta raccomandata dal bot è piena solo nelle domande a risposta sola
        const primaria = !closed && o.style === 'primary' && !widget.multiSelect
        return (
          // una riga-scelta (ChoiceRow): alta quanto un controllo, raggio di
          // controllo, su fondo card; nelle domande a più risposte la scelta
          // fatta si vede dal filetto fermo
          <ChoiceRow
            key={o.value}
            lettera={letterOf(o.value)}
            data-testid={`widget-option-${o.value}`}
            disabled={closed || confirming}
            title={o.description}
            primaria={primaria}
            scelta={closed || widget.multiSelect ? chosen : undefined}
            onClick={() => (widget.multiSelect ? toggle(o.value) : send(o.value))}
          >
            {o.label}
          </ChoiceRow>
        )
      })}
      {reply}
    </ChatCard>
  )

  // dopo: UNA riga («Hai scelto: B · Preparare le fatture»), riapribile (S6)
  // B3 (fase beta.4): la risposta LIBERA dice «Hai scritto: Alle 8» — niente
  // lettera né «·» vuoti; con un'opzione resta «Hai scelto: B · …»
  if (responded) {
    const values = meta.respondedValue as string | string[]
    return (
      <DecidedRow ok label={i18n.t(widgetDecidedLabel(values, widget.options))} at={entry.createdAt}>
        {body}
      </DecidedRow>
    )
  }
  if (dismissed) {
    const label = meta.widgetDismissalReason === 'newer-return'
      ? msg`C’è una domanda più recente. Routine invariate.`
      : msg`domanda scavalcata, hai proseguito senza rispondere`
    return (
      <DecidedRow ok={false} label={i18n.t(label)} at={entry.createdAt}>
        {body}
      </DecidedRow>
    )
  }

  return body
}
