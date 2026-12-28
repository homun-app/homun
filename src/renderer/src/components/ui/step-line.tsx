// A line of a list that is read, not opened: a step of a plan or a row of a checked delivery
// (approved mockups of 27 December 2026). A 20 px house holds the number or the sign, the text
// takes the rest and a grey note closes the line on the right. StepRow is the line whose MARK
// says a state; ListRow is the row that opens.
import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'

export function StepLine({ segno, nota, children, className, testId }: {
  /** what stands in the 20 px house on the left: the number of a step or the sign of a check; `null` keeps the house empty */
  segno?: ReactNode | null
  /** the grey words on the right: what is known of the check, a switch, a command */
  nota?: ReactNode
  children: ReactNode
  className?: string
  testId?: string
}): ReactNode {
  return (
    <div data-slot="step-line" className={cn('flex items-center gap-row-gap py-2 text-chat', className)} {...(testId ? { 'data-testid': testId } : {})}>
      {segno !== undefined && <span className="grid w-5 shrink-0 place-items-center text-muted-foreground tabular-nums">{segno}</span>}
      <span className="min-w-0 flex-1 wrap-anywhere">{children}</span>
      {nota !== undefined && <span className="shrink-0 text-body text-muted-foreground">{nota}</span>}
    </div>
  )
}

/** What goes under a line, flush with its text: a finding, the proofs, a decision to take. */
export function StepLineMore({ children }: { children: ReactNode }): ReactNode {
  return <div className="ms-8 flex flex-col gap-2 pb-2">{children}</div>
}
