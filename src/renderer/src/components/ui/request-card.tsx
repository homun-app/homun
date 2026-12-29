// One request that waits for your yes, open in «To approve» (mockups approved on 29 December 2026): who asks
// and from where, the exact thing in a grey box, what to watch out for, and the answers on one line.
import { useLayoutEffect, type ReactNode } from 'react'
import { isStrayClick, requestsMoved } from '../../lib/request-clicks'
import { cn } from '../../lib/utils'
import { Code } from './code'
import { PanelButton, PanelToggle } from './side-panel'
import { Text } from './text'

export function RequestCard({ mark, title, place, children, alert, actions, id, testId }: {
  mark: ReactNode
  title: ReactNode
  /** the team or the chat it comes from, and since when */
  place: ReactNode
  /** all that is asked */
  children?: ReactNode
  /** what to look at before answering, right above the answers */
  alert?: ReactNode
  actions: ReactNode
  id?: string
  testId?: string
}): ReactNode {
  useLayoutEffect(() => { requestsMoved(); return requestsMoved }, [id])
  return (
    <article data-testid={testId} data-approval-id={id} onClickCapture={(e) => { if (isStrayClick(e.detail)) { e.preventDefault(); e.stopPropagation() } }}
      className="flex flex-col gap-3 rounded-surface border border-input p-4 wrap-anywhere">
      <div className="flex items-center gap-nav-inset">
        {mark}
        <Text as="h2" size="chat" weight="semibold" shrink={false} className="min-w-0 flex-1">{title}</Text>
        <Text as="span" size="small" tone="muted" className="max-w-1/2 text-right">{place}</Text>
      </div>
      {children}
      {alert}
      <div className="flex flex-wrap items-center gap-2">{actions}</div>
    </article>
  )
}

/** The team it comes from: a word of the line that also brings you there. */
export function RequestPlace(props: Omit<React.ComponentProps<'button'>, 'className' | 'type'>): ReactNode {
  return <button type="button" {...props} className="cursor-pointer rounded-control outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring" />
}

/** The grey box with what leaves or what changes. `pairs`: to whom, about what. */
export function RequestPaper({ pairs = [], children, testId }: { pairs?: ReadonlyArray<{ label: string; value: string } | false | null | undefined>; children?: ReactNode; testId?: string }): ReactNode {
  const said = pairs.filter((x) => !!x)
  return (
    <div data-testid={testId} className="flex flex-col gap-nav-inset rounded-field bg-muted px-side-group py-3">
      {said.length > 0 && <dl className="grid grid-cols-[70px_1fr] gap-x-nav-inset gap-y-1">
        {said.map((x) => <div key={x.label} className="contents"><dt className="text-muted-foreground">{x.label}</dt><dd className="min-w-0">{x.value}</dd></div>)}
      </dl>}
      {children}
    </div>
  )
}

/** The exact text, letter by letter. */
export function RequestCode({ children, testId }: { children: ReactNode; testId?: string }): ReactNode {
  return <Code aCapo testId={testId} className={cn('max-h-60 rounded-control border-transparent bg-muted py-nav-inset')}>{children}</Code>
}

/** At the end of the line, quiet: it takes the request away for a while and decides nothing. */
export function RequestLater({ children, ...rest }: Omit<React.ComponentProps<typeof PanelToggle>, 'pressed' | 'caret' | 'className'>): ReactNode {
  return <span className="ml-auto flex"><PanelToggle {...rest}>{children}</PanelToggle></span>
}

/** An answer: the button of the column, without a ground of its own, like the ones in the chat. */
export function RequestButton(props: Omit<React.ComponentProps<typeof PanelButton>, 'bare'>): ReactNode {
  return <PanelButton bare {...props} />
}
