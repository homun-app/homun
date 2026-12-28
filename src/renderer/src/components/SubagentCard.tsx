import { useEffect, useState } from 'react'
import { useStore } from '../store'
import { useLingui, Trans } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import type { TranscriptEntry, SendMessageMeta, SendMessagePayload, SubagentInfo } from '../../../shared/types'
import { ApprovalCard } from './ApprovalCard'
import { activityPhrase } from '../lib/activity'
import { Button } from './ui/button'
import { Notice } from './ui/notice'
import { ChatCard } from './ui/chat-card'
import { Text, type TextTone } from './ui/text'
// P6 (fase uso-permessi): lo stato col SEGNO della barra, niente emoji
import { StateSign } from './StateSign'

const STATUS_LABEL: Record<SubagentInfo['status'], MessageDescriptor> = {
  queued: msg`in coda`,
  running: msg`al lavoro`,
  done: msg`finito`,
  failed: msg`fallito`,
  stopped: msg`fermato`,
  // fase chat-limiti (CL5): fermato dal controllo anti-loop — l'esito si VEDE
  'stopped-loop': msg`interrotto`,
  expired: msg`scaduto`
}
/** K4a: il colore dello stato è un TONO del catalogo (Text): chi lavora nell'inchiostro dell'app, finito in verde, gli esiti negativi in rosso. */
const STATUS_TONE: Record<SubagentInfo['status'], TextTone> = {
  queued: 'muted',
  running: 'primary',
  done: 'ok',
  failed: 'destructive',
  stopped: 'muted',
  'stopped-loop': 'destructive',
  expired: 'destructive'
}

/**
 * P6 (fase uso-permessi): lo stato della card come stato della BARRA — lo
 * stesso StateSign (lavora / aspetta te / finito / fermo), mai emoji.
 */
const STATUS_SIGN: Record<SubagentInfo['status'], 'lavora' | 'aspetta-te' | 'finito' | 'fermo'> = {
  queued: 'fermo',
  running: 'lavora',
  done: 'finito',
  failed: 'fermo',
  stopped: 'fermo',
  'stopped-loop': 'fermo',
  expired: 'fermo'
}

function fmtAgo(at: number, now: number): MessageDescriptor {
  const s = Math.max(0, Math.round((now - at) / 1000))
  if (s < 60) return msg`${s} s`
  if (s < 3600) return msg`${Math.round(s / 60)} min`
  return msg`${Math.round(s / 3600)} h`
}

export function SubagentCard({ entry }: { entry: TranscriptEntry }) {
  const { t, i18n } = useLingui()
  const subagents = useStore((s) => s.subagents)
  const openSubagent = useStore((s) => s.openSubagent)
  const stopSubagent = useStore((s) => s.stopSubagent)
  // P4 (fase uso-permessi): «Decidi» apre il centro «Da approvare» SU quella
  // richiesta — l'utente decide senza aprire l'aiutante
  const setApprovalsOpen = useStore((s) => s.setApprovalsOpen)
  const meta = (entry.meta ?? {}) as Partial<SendMessageMeta>
  const message = meta.message as Extract<SendMessagePayload, { type: 'subagent' }> | undefined
  // AH3: l'attività corrente del figlio (gli eventi activity arrivano per il
  // SUO id) — stessa etichetta della riga del bot. Hook PRIMA dell'early return
  const activity = useStore((s) => (message ? s.activity[message.subagentId] : undefined))
  // AH3: il tempo scorre — un tick al secondo finché la card è di un figlio aperto
  const sub = message ? subagents.find((x) => x.id === message.subagentId) : undefined
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!(sub === undefined || sub.status === 'queued' || sub.status === 'running')) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [sub?.status])
  if (!message) return null
  const open = sub === undefined || sub.status === 'queued' || sub.status === 'running'
  // stato live: il registro dice queued/running/…; un figlio fermo su una card
  // dell'utente è "in attesa di conferma" — AH3: colore e icona propri
  const waiting = sub?.status === 'running' && sub.agentStatus === 'paused-for-approval'
  const status = sub?.status ?? 'queued'
  const failed = STATUS_TONE[status] === 'destructive'

  return (
    <>
      {/* K4a: il guscio è ChatCard — il compito è il titolo (si clicca: apre il
          figlio), «Aiutante» la riga grigia sotto, lo stato col suo segno
          contro il bordo destro, le azioni in fondo */}
      <ChatCard
        testId="card-aiutante"
        tone={failed ? 'error' : 'muted'}
        titolo={
          <span className="cursor-pointer transition hover:underline" onClick={() => openSubagent(message.subagentId)}>
            {message.title}
          </span>
        }
        sottotitolo={<Trans>Aiutante</Trans>}
        nota={
          // P6: il segno della barra accanto alla parola — mai emoji di stato
          <span className="flex items-center gap-2">
            <StateSign state={waiting ? 'aspetta-te' : STATUS_SIGN[status]} testid="card-aiutante-segno" />
            <Text as="span" size="small" weight="medium" tone={waiting ? 'waiting' : STATUS_TONE[status]} testId="card-aiutante-stato">
              {waiting ? t`aspetta te` : i18n.t(STATUS_LABEL[status])}
            </Text>
          </span>
        }
        azioni={
          <>
            <Button variant={failed ? 'secondary' : 'primary'} onClick={() => openSubagent(message.subagentId)}>
              <Trans>Apri</Trans>
            </Button>
            {open && sub && (
              <Button variant="secondary" onClick={() => stopSubagent(message.subagentId)}>
                <Trans>Ferma</Trans>
              </Button>
            )}
          </>
        }
      >
        <div className="flex flex-col gap-1">
          {sub && (
            <Text size="small" tone="muted" testId="aiutante-tempo">
              <Trans>{i18n.t(fmtAgo(sub.startedAt ?? sub.createdAt, now))} trascorsi · {sub.steps} {sub.steps === 1 ? t`passo` : t`passi`}{sub.status === 'done' && sub.summary ? ` — ${sub.summary.slice(0, 120)}` : ''}</Trans>
            </Text>
          )}
          {sub && open && activity && (
            <Text size="small" tone="muted" testId="aiutante-attivita">
              {i18n.t(activityPhrase(activity, 'present', i18n.locale === 'en' ? 'en' : 'it'))}
            </Text>
          )}
        </div>
        {/* P4 (fase uso-permessi): l'aiutante che aspetta una decisione si VEDE
            qui, nella chat del padre — «aspetta te» (lo stato della barra) con
            la FRASE della richiesta e «Decidi» che apre il centro su di essa */}
        {waiting && (sub?.pendingApprovals?.length ?? 0) > 0 && (
          <Notice
            fill
            tone="warning"
            testId="card-aiutante-aspetta-te"
            description={sub!.pendingApprovals![0]!.content}
            action={
              <Button
                variant="secondary"
                data-testid="aiutante-decidi"
                onClick={() => setApprovalsOpen(true, String(sub!.pendingApprovals![0]!.meta?.approvalId ?? ''))}
              >
                <Trans>Decidi</Trans>
              </Button>
            }
          >
            <Trans>aspetta te</Trans>
          </Notice>
        )}
      </ChatCard>
      {/* AH2: le approvazioni del figlio, la STESSA card del suo transcript —
          decisa qui si risolve sul FIGLIO (entry.agentId) e, decisa altrove,
          sparisce da qui (il daemon emette subagents alla risoluzione) */}
      {(sub?.pendingApprovals ?? []).map((ap) => (
        <div key={ap.id} data-testid="aiutante-card-figlio" className="mt-3">
          <Text size="small" tone="muted" className="mb-2">
            <Trans>L’aiutante «{message.title}» chiede:</Trans>
          </Text>
          <ApprovalCard entry={ap} ownerName={message.title} />
        </div>
      ))}
    </>
  )
}
