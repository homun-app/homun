// A settings page: its groups, 30 px apart (mockups approved on 27 December 2026).
import type { ReactNode } from 'react'

export function SettingsPage({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-group">{children}</div>
}
