// What the person wrote, on the right of a chat: the soft green bubble, as wide as its words up to
// 84% of the column. A long word wraps inside and never widens the column.
import type { ReactNode } from 'react'

export function UserBubble({ children, dir }: {
  children: ReactNode
  /** the direction of the words, from their first letters */
  dir?: 'ltr' | 'rtl' | 'auto'
}): ReactNode {
  return (
    <div className="flex justify-end">
      <div data-chat-text="" dir={dir} className="min-w-0 max-w-[84%] rounded-menu bg-[var(--bubble-user)] px-bubble-inset py-nav-inset text-chat wrap-anywhere whitespace-pre-wrap text-[var(--bubble-user-foreground)]">
        {children}
      </div>
    </div>
  )
}
