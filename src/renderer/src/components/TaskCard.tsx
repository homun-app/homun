import { taskTitle } from '../lib/task-list'
import { useStore } from '../store'
import { useLingui, Trans } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import type { TranscriptEntry, SendMessageMeta, SendMessagePayload } from '../../../shared/types'
import type { TaskInfo } from '../../../shared/types'
import { ChatCard } from './ui/chat-card'
import { Button } from './ui/button'
// P6 (fase uso-permessi): lo stato col SEGNO della barra, niente emoji
import { StateSign } from './StateSign'
import { Text, type TextTone } from './ui/text'

const STATUS_LABEL: Record<TaskInfo['status'], MessageDescriptor> = {
  working: msg`in corso`,
  needs_input: msg`attende la tua risposta`,
  done: msg`completato`,
  failed: msg`non riuscito`,
  cancelled: msg`annullato`
}
const STATUS_TONE: Record<TaskInfo['status'], TextTone> = {
  working: 'primary',
  needs_input: 'waiting',
  done: 'ok',
  failed: 'destructive',
  cancelled: 'muted'
}

/** P6 (fase uso-permessi): lo stato della card come stato della BARRA (StateSign, mai emoji). */
const STATUS_SIGN: Record<TaskInfo['status'], 'lavora' | 'aspetta-te' | 'finito' | 'fermo'> = {
  working: 'lavora',
  needs_input: 'aspetta-te',
  done: 'finito',
  failed: 'fermo',
  cancelled: 'fermo'
}

function fmtAgo(at: number, now: number): MessageDescriptor {
  const s = Math.max(0, Math.round((now - at) / 1000))
  if (s < 60) return msg`${s} s fa`
  if (s < 3600) return msg`${Math.round(s / 60)} min fa`
  return msg`${Math.round(s / 3600)} h fa`
}

export function TaskCard({ entry }: { entry: TranscriptEntry }) {
  const { t, i18n } = useLingui()
  const tasks = useStore((s) => s.tasks)
  const openTask = useStore((s) => s.openTask)
  const cancelTask = useStore((s) => s.cancelTask)
  const meta = (entry.meta ?? {}) as Partial<SendMessageMeta>
  const message = meta.message as Extract<SendMessagePayload, { type: 'task' }> | undefined
  if (!message) return null
  // stato live dalla tabella tasks (fallback per task rimossi)
  const task = tasks.find((t) => t.id === message.taskId)
  const status = task?.status ?? 'working'
  const open = status === 'working' || status === 'needs_input'
  const now = Date.now()

  return (
    <ChatCard
      tone={status === 'failed' ? 'error' : 'muted'}
      titolo={task?.title.trim() ? taskTitle(task, tasks) : message.title}
      sottotitolo={<Trans>Attività</Trans>}
      nota={
        <Text as="span" size="small" weight="medium" tone={STATUS_TONE[status]} className="flex items-center gap-2" testId="task-stato">
          <StateSign state={STATUS_SIGN[status]} testid="task-segno" />
          {i18n.t(STATUS_LABEL[status])}
        </Text>
      }
      azioni={
        <>
          <Button variant={status === 'failed' ? 'secondary' : 'primary'} onClick={() => openTask(message.taskId)}>
            <Trans>Apri</Trans>
          </Button>
          {open && (
            <Button variant="secondary" onClick={() => cancelTask(message.taskId)}>
              <Trans>Interrompi</Trans>
            </Button>
          )}
        </>
      }
    >
      {task && (
        <Text size="small" tone="muted">
          <Trans>Ultima attività {i18n.t(fmtAgo(task.updatedAt, now))}</Trans>
          {status === 'needs_input' && t` · Premi «Apri» per rispondere.`}
        </Text>
      )}
    </ChatCard>
  )
}
