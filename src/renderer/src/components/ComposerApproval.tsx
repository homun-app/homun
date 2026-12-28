// The request that waits for you, attached to the writing field of the chat it belongs to: a bot's own (and
// its helpers'), or the team's. It stays there while the messages scroll and the field stays usable. With more
// than one, the most urgent comes first and the arrows go through the others.
import { useLingui } from '@lingui/react/macro'
import { useLayoutEffect, useRef, useState } from 'react'
import { defaultAvatar } from '../../../shared/avatar'
import type { TranscriptEntry } from '../../../shared/types'
import { useBotInfo } from '../bot/use-bot'
import { requestsOfChat, visibleApprovalsRows } from '../lib/approvals-center'
import { useStore } from '../store'
import { ApprovalRequestContent } from './ApprovalCard'
import { Avatar } from './ui/avatar'
import { Button } from './ui/button'
import { ChevronLeft, ChevronRight } from './ui/glyphs'
import { Icon } from './ui/icon'
import { Text } from './ui/text'

export function ComposerApproval({ botId = null, groupId = null, more }: {
  botId?: string | null
  groupId?: number | null
  /** the way to all the requests of a team */
  more?: React.ReactNode
}): React.ReactNode {
  const { t } = useLingui()
  const approvalsAll = useStore((s) => s.approvalsAll)
  const approvalsSnoozed = useStore((s) => s.approvalsSnoozed)
  const chosen = useStore((s) => s.composerApprovalId)
  const setChosen = useStore((s) => s.setComposerApprovalId)
  const rows = requestsOfChat(visibleApprovalsRows(approvalsAll, approvalsSnoozed, Date.now()), { botId, groupId })
  // The request on show stays until it is decided, or until the person goes to another: a more urgent one that
  // arrives meanwhile must not take its place under the pointer.
  const i = Math.max(0, rows.findIndex((x) => x.approvalId === chosen))
  const r = rows[i]
  const shown = r?.approvalId ?? null
  const picked = useRef<string | null>(null)
  const [settling, setSettling] = useState(false)
  useLayoutEffect(() => {
    if (shown === null) return
    setChosen(shown)
    if (picked.current === shown) return
    // it came by itself, perhaps just as the person was clicking: for a moment it takes no answer
    setSettling(true)
    const timer = setTimeout(() => setSettling(false), 600)
    return () => { clearTimeout(timer); setSettling(false) }
  }, [shown, setChosen])
  const go = (to: number): void => {
    picked.current = rows[to]!.approvalId
    setChosen(picked.current)
  }
  const avatar = useBotInfo(r?.botId)?.avatar
  if (!r) return null
  const { family, color } = avatar ?? defaultAvatar(r.botId, false)
  const entry: TranscriptEntry = {
    id: r.entryId,
    agentId: r.agentId,
    kind: 'approval',
    role: 'system',
    content: r.phrase,
    meta: {
      ...r.meta,
      tool: String(r.meta?.tool ?? r.tool),
      approvalId: r.approvalId,
      status: (r.meta?.status as string | undefined) ?? 'pending'
    },
    createdAt: r.when
  }
  const step = rows.length > 1 && (
    <span className="flex items-center" data-testid="composer-approval-count">
      <Button variant="ghost" size="sm" icon data-testid="composer-approval-prev" aria-label={t`Richiesta precedente`}
        onClick={() => go((i - 1 + rows.length) % rows.length)}>
        <Icon icon={ChevronLeft} />
      </Button>
      <Text as="span" size="small" tone="muted" testId="composer-approval-step">{t`${i + 1} di ${rows.length}`}</Text>
      <Button variant="ghost" size="sm" icon data-testid="composer-approval-next" aria-label={t`Richiesta successiva`}
        onClick={() => go((i + 1) % rows.length)}>
        <Icon icon={ChevronRight} />
      </Button>
    </span>
  )
  return (
    // focused by the row that stays in the messages
    <div className="outline-none" data-testid="composer-approval" tabIndex={-1} inert={settling}>
      <ApprovalRequestContent
        key={r.approvalId}
        docked={{ portrait: <Avatar family={family} color={color} size="sm" />, step: <>{step}{more}</> }}
        entry={entry} agentName={r.botName} fromSubagent={r.fromSubagent} testId="composer-approval-card"
      />
    </div>
  )
}
