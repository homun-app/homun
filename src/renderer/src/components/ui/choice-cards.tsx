// ChoiceCards: one choice among a few that often need a sentence each (how much the bots do alone, the
// autonomy of a team). The chosen card has the green border, 2 px, and nothing moves when it
// changes. A radiogroup with a name, every card reached with Tab, like Segmented.
import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { Text } from './text'

export function ChoiceCards<T extends string>({ options, value, onChange, label, disabled }: {
  options: ReadonlyArray<{ value: T; label: ReactNode; description?: ReactNode; testId?: string }>
  /** the chosen one; null until it is known */
  value: T | null
  onChange(value: T): void
  /** the accessible name of the group */
  label: string
  /** nothing can be chosen (while it saves) */
  disabled?: boolean
}): ReactNode {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-col gap-2">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          disabled={disabled}
          {...(o.testId ? { 'data-testid': o.testId } : {})}
          className={cn(
            'w-full rounded-choice border px-4 py-choice-pad text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-45',
            o.value === value ? 'border-primary inset-ring-1 inset-ring-primary' : 'border-input hover:bg-accent'
          )}
          onClick={() => onChange(o.value)}
        >
          <span className="block text-chat font-medium">{o.label}</span>
          {o.description && <Text as="span" size="small" tone="muted" shrink={false} className="block">{o.description}</Text>}
        </button>
      ))}
    </div>
  )
}
