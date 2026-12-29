// The artifacts in a right column, on the mockups approved on 29 December 2026: the last ones on top
// of the jobs, and all of them in their own tab, with the same actions as in the Library.
import type { ReactNode } from 'react'
import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import type { LibraryItemInfo } from '../../../shared/types'
import { LibraryItemMenu, LibraryPreview } from './LibraryPanel'
import { PanelGroup, PanelSheet, PanelStrip } from './ui/side-panel'
import { useWhen } from '../lib/use-when'

export interface SheetOf { key: string; item: Parameters<typeof LibraryPreview>[0]['item']; name: string; at: number; fresh: boolean; open(): void }

/** The last two, and the way to the others when there are more. */
export function ArtifactStrip({ sheets, onAll, testId }: { sheets: readonly SheetOf[]; onAll(): void; testId: string }): ReactNode {
  const { t } = useLingui()
  const when = useWhen()
  return (
    <PanelGroup testId={testId} title={<Trans>Artefatti</Trans>} onClick={onAll}>
      <PanelStrip all={sheets.length > 2} onAll={onAll}>
        {sheets.slice(0, 2).map((s) => <ArtifactSheet key={s.key} sheet={s} when={when(s.at)} fresh={s.fresh && t`Nuovo`} />)}
      </PanelStrip>
    </PanelGroup>
  )
}

export function ArtifactSheet({ sheet, when, fresh }: { sheet: SheetOf; when: string; fresh?: string | false }): ReactNode {
  return <PanelSheet preview={<LibraryPreview item={sheet.item} />} name={sheet.name} when={when} fresh={fresh} onClick={sheet.open} />
}

/** What it is, in one word. */
export function artifactKind(item: LibraryItemInfo): MessageDescriptor {
  if (item.kind === 'document') return msg`Documento`
  if (item.kind === 'chart') return msg`Grafico`
  const mime = item.fileMime ?? ''
  return mime.startsWith('image/') ? msg`Immagine` : /csv|excel|spreadsheet/.test(mime) ? msg`Tabella` : msg`File`
}

export function ArtifactMenu({ item, onOpen, onChanged, onError }: { item: LibraryItemInfo; onOpen(): void; onChanged(): void; onError(message: string): void }): ReactNode {
  return <LibraryItemMenu item={item} where="list" onOpen={onOpen} onChanged={onChanged} onError={onError} />
}
