import type { ComponentProps, ReactNode } from 'react'
import { DialogContent } from './dialog'

/** DialogContent keeps the viewport gutter and vertical scrolling at small sizes. */
export function ReviewDialogContent({ wide, ...props }: Omit<ComponentProps<typeof DialogContent>, 'className'> & {
  wide?: boolean
}) {
  return <DialogContent {...props} className={wide
    ? 'max-w-[min(42rem,calc(100%-2rem))]'
    : 'max-w-[min(36rem,calc(100%-2rem))]'} />
}

/** Static starting point for focus when reviewing a long document. */
export function ReviewHeading({ id, children }: { id: string; children: ReactNode }) {
  return <span id={id} tabIndex={-1} className="break-all outline-none">{children}</span>
}

export function ReviewList({ children }: { children: ReactNode }) {
  return <div className="max-h-[50dvh] space-y-4 overflow-y-auto scroll-thin">{children}</div>
}

/** `lines`: one fact per line, with a hairline below, as in the right column of a page. */
export function ReviewDetails({ rows, lines }: { rows: { label: ReactNode; value: ReactNode }[]; lines?: boolean | 'dialog' }) {
  if (lines) return <dl className={lines === 'dialog' ? 'text-chat' : undefined}>
    {rows.map(({ label, value }, i) => <div key={i} className={`flex gap-4 border-b border-border ${lines === 'dialog' ? 'py-item-pad' : 'py-nav-inset'}`}>
      <dt className="w-28 shrink-0 text-muted-foreground">{label}</dt>
      <dd dir="auto" className={lines === 'dialog' ? 'min-w-0 flex-1 wrap-anywhere' : 'min-w-0 wrap-anywhere'}>{value}</dd>
    </div>)}
  </dl>
  return <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
    {rows.map(({ label, value }, i) => <div key={i} className="contents">
      <dt className="text-muted-foreground">{label}</dt>
      <dd dir="auto">{value}</dd>
    </div>)}
  </dl>
}

/** Render file contents as plain text, with each scroll area reachable by keyboard. */
export function ReviewFiles({ files }: { files: readonly { path: string; text: string }[] }) {
  return <div className="divide-y divide-border/60 rounded-control bg-muted">
    {files.map(file => (
      <details key={file.path}>
        <summary className="cursor-pointer px-3 py-2"><bdi>{file.path}</bdi></summary>
        <pre tabIndex={0} className="max-h-60 overflow-auto whitespace-pre-wrap break-all px-3 pb-3 font-mono text-small">{file.text}</pre>
      </details>
    ))}
  </div>
}
