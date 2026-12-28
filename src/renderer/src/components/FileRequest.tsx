// The file a bot wants to save on the Mac, the same wherever you decide: its name, whether it is new or
// replaces one, the folder. In a chat also its first lines.
import { Trans, useLingui } from '@lingui/react/macro'
import { markHiddenCharacters } from '../../../shared/hidden-characters'
import { Code } from './ui/code'
import { File } from './ui/glyphs'
import { Icon } from './ui/icon'
import { Text } from './ui/text'

type Meta = Record<string, unknown> | null | undefined

/** The facts of the file, only when they are all there: with one missing the request keeps its own words. */
export function fileFacts(meta: Meta): { path: string; name: string; folder: string; replacing: boolean; size: number; preview?: string[] } | null {
  const file = meta?.fileWrite as { shortPath?: string; replacing?: boolean; size?: number; preview?: string[] } | undefined
  const path = file?.shortPath && markHiddenCharacters(file.shortPath)
  const name = path ? path.split('/').pop() : undefined
  const folder = path && name ? path.slice(0, -name.length - 1) : undefined
  if (!path || !name || !folder || file?.replacing == null || file.size == null) return null
  return { path, name, folder: folder.replaceAll('/', ' › '), replacing: file.replacing, size: file.size, preview: file.preview }
}

export function FileRequest({ meta, phrase, preview = false }: {
  meta: Meta
  /** the words of the request, when they say more than the facts */
  phrase?: string
  preview?: boolean
}) {
  const { t } = useLingui()
  const file = fileFacts(meta)
  if (!file) return null
  return (
    <div className="flex flex-col gap-2" data-testid="file-write">
      <div className="flex items-start gap-nav-inset">
        <Text as="span" tone="muted" className="mt-px shrink-0"><Icon icon={File} /></Text>
        <div className="min-w-0">
          <Text size="chat" title={file.path} testId="file-write-path">{file.name}</Text>
          <Text size="small" tone={file.replacing ? 'waiting' : 'muted'}>
            {file.replacing
              ? t`Sostituisce il file esistente nella cartella ${file.folder}. Il file precedente va nel Cestino.`
              : t`File nuovo, nella cartella ${file.folder}`}
            {' '}<Trans>({file.size} byte)</Trans>
          </Text>
          {phrase && <Text>{markHiddenCharacters(phrase)}</Text>}
        </div>
      </div>
      {preview && !!file.preview?.length && <Code aCapo testId="file-write-preview" className="max-h-40">{markHiddenCharacters(file.preview.join('\n'))}</Code>}
    </div>
  )
}
