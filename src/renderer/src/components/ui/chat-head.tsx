// The line on top of a chat, on the mockups approved on 27 December 2026: whose chat it is, and its
// commands on the right. The chat scrolls under it.
import type { ReactNode } from 'react'
import { Text } from './text'

export function ChatHead({ mark, title, testId, children }: { mark?: ReactNode; title: string; testId?: string; children: ReactNode }): ReactNode {
  return (
    <div data-col-head="chat" className="col-head-velo drag-region absolute inset-x-0 top-0 z-10 flex h-col-head border-b border-border">
      <div className="flex h-full w-full min-w-0 items-center gap-nav-inset pl-5 pr-row-gap">
        {mark && <span className="no-drag flex shrink-0">{mark}</span>}
        <Text as="h2" size="chat" weight="medium" truncate className="flex-1" data-testid={testId}>{title}</Text>
        <div className="no-drag flex shrink-0 gap-1">{children}</div>
      </div>
    </div>
  )
}
