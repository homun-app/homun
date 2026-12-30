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
import { JobSign, type JobState } from './ui/job-sign'
import { JobLink } from './ui/side-panel'
import { JobPlanSteps } from './JobPlanSteps'
import { Text } from './ui/text'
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
const FAILED = new Set<SubagentInfo['status']>(['failed', 'stopped-loop', 'expired'])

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

const JOB_SIGN: Record<SubagentInfo['status'], JobState> = {
  queued: 'queued', running: 'running', done: 'done', failed: 'failed', stopped: 'cancelled', 'stopped-loop': 'failed', expired: 'failed'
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
  const openJob = useStore((s) => s.openJob)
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
  const failed = FAILED.has(status)

  return (
    <>
      {/* One line under the words that took it on: the details are in the column, one click away */}
      <JobLink
        testId="card-aiutante"
        name={message.title}
        onClick={() => openJob(message.subagentId)}
        mark={<><JobSign sign={waiting ? 'waiting' : JOB_SIGN[status]} /><StateSign state={waiting ? 'aspetta-te' : STATUS_SIGN[status]} className="sr-only" testid="card-aiutante-segno" /></>}
        says={<>
          <Text as="span" size="small" tone={waiting ? 'waiting' : failed ? 'destructive' : 'muted'} testId="card-aiutante-stato">
            {waiting ? t`aspetta te` : i18n.t(STATUS_LABEL[status])}
          </Text>
          {sub && open && !waiting && activity && (
            <Text as="span" size="small" tone="muted" testId="aiutante-attivita">
              · {i18n.t(activityPhrase(activity, 'present', i18n.locale === 'en' ? 'en' : 'it'))}
            </Text>
          )}
          {sub && (
            <Text as="span" size="small" tone="muted" testId="aiutante-tempo">
              · {i18n.t(fmtAgo(sub.startedAt ?? sub.createdAt, open ? now : sub.finishedAt ?? now))}
            </Text>
          )}
        </>}
        more={sub?.plan && <JobPlanSteps plan={sub.plan} state={waiting ? 'waiting' : open ? 'working' : status === 'done' ? 'done' : 'stopped'} />}
      />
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
