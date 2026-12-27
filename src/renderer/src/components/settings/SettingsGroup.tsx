// The settings group (mockups approved on 27 December 2026): the rows of ListGroup, and in the same
// last child what closes them — the button that adds, then the grey sentence. Being the last child
// they carry no hairline, and the row above keeps its own.
import type { ReactNode } from 'react'
import { ListGroup } from '../ui/list-group'
import { SettingsNote } from './SettingsRow'

export function SettingsGroup({ label, children, action, footer }: {
  label?: ReactNode
  children?: ReactNode
  /** under the rows: the button that adds or confirms */
  action?: ReactNode
  /** the grey sentence that closes the group */
  footer?: ReactNode
}) {
  return (
    <section>
      <ListGroup titolo={label}>
        {children}
        {(action !== undefined || footer !== undefined) && (
          <div>
            {action !== undefined && <div className="flex flex-wrap items-center gap-2 pt-3">{action}</div>}
            {footer !== undefined && <SettingsNote foot>{footer}</SettingsNote>}
          </div>
        )}
      </ListGroup>
    </section>
  )
}
