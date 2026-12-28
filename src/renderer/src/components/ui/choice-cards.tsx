// ChoiceCards: one choice among a few that often need a sentence each (how much the bots do alone, the
// autonomy of a team). The chosen card has the green border, 2 px, and nothing moves when it
// changes. A radiogroup with a name, by default every card reached with Tab, like Segmented.
import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { Text } from './text'

export function ChoiceCards<T extends string>({ options, value, onChange, label, disabled, radioName }: {
  options: ReadonlyArray<{ value: T; label: ReactNode; description?: ReactNode; testId?: string }>
  /** the chosen one; null until it is known */
  value: T | null
  onChange(value: T): void
  /** the accessible name of the group */
  label: string
  /** nothing can be chosen (while it saves) */
  disabled?: boolean
  /** Compact dialog cards keep a single Tab stop and native arrow navigation. */
  radioName?: string
}): ReactNode {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-col gap-2">
      {options.map((o) => {
        const content = <>
          <Text as="span" size="chat" weight="medium" className="block">{o.label}</Text>
          {o.description && <Text as="span" size="small" tone="muted" shrink={false} className="block">{o.description}</Text>}
        </>
        const border = o.value === value ? 'border-primary inset-ring-1 inset-ring-primary' : 'border-input hover:bg-accent'
        if (radioName) return (
          <label key={o.value} className={cn(
            'relative w-full rounded-choice border px-btn-inset py-nav-inset transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring',
            border, disabled ? 'pointer-events-none opacity-45' : 'cursor-pointer'
          )}>
            <input className="sr-only" type="radio" name={radioName} value={o.value} checked={o.value === value}
              disabled={disabled} data-testid={o.testId} onChange={() => onChange(o.value)} />
            {content}
          </label>
        )
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={o.value === value}
            disabled={disabled}
            {...(o.testId ? { 'data-testid': o.testId } : {})}
            className={cn(
              'w-full rounded-choice border px-4 py-choice-pad text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-45',
              border
            )}
            onClick={() => onChange(o.value)}
          >
            {content}
          </button>
        )
      })}
    </div>
  )
}
