import type { ReactNode } from 'react'

/** Multi-field settings with the same vertical spacing as a single row. */
export function SettingsBlock({ testId, children }: { testId: string; children: ReactNode }) {
  return <div data-testid={testId} className="flex min-w-0 flex-col gap-2 px-4 py-row-pad">{children}</div>
}
