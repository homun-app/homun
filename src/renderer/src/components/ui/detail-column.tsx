// Approved mockups (27 December 2026): DetailColumn — THE RIGHT COLUMN of a
// page (the panel of the mockups): the title of what is open, the ✕, and below
// the body that scrolls on the panel lines (panel-edge, 20). PageShell takes
// it as `panel`: the page gives up its place on the right; under 860 px of
// area the column lies over the page instead of squeezing it (styles.css).
import type { ReactNode } from 'react'
import { X } from './glyphs'
import { Button } from './button'
import { ColumnHead } from './column-head'
import { Icon } from './icon'
import { PageColumn } from './page-shell'
import { Stack } from './stack'
import { Text } from './text'

export function DetailColumn({ titolo, chiudi, onClose, children, testId }: {
  /** the title of the column: what is open (a string becomes the accessible name too) */
  titolo: ReactNode
  /** the accessible name of the ✕ («Chiudi la colonna») */
  chiudi: string
  onClose(): void
  /** the body: who, the summary, the facts, the action — 16 px apart */
  children: ReactNode
  testId?: string
}): ReactNode {
  return (
    <aside
      aria-label={typeof titolo === 'string' ? titolo : undefined}
      data-testid={testId}
      className="page-panel @container flex min-h-0 shrink-0 flex-col border-l border-border bg-background text-body"
    >
      {/* pl-5 pr-2: the title on the L line (20), the ✕ 8 from the edge */}
      <ColumnHead name="colonna" className="gap-1 pl-5 pr-2">
        <Text as="span" weight="medium" truncate className="flex-1">{titolo}</Text>
        <Button variant="ghost" size="sm" icon className="no-drag" aria-label={chiudi} onClick={onClose}>
          <Icon icon={X} />
        </Button>
      </ColumnHead>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto overflow-x-hidden" data-detail-column="scroll">
        <PageColumn inset="panel-scroll" className="pt-4 pb-6">
          <Stack gap="block">{children}</Stack>
        </PageColumn>
      </div>
    </aside>
  )
}
