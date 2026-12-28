// How free a team is, chosen from the row under the text. Its page in Settings says what each choice means.
import { useState } from 'react'
import { useLingui, Trans } from '@lingui/react/macro'
import { msg } from '@lingui/core/macro'
import type { MessageDescriptor } from '@lingui/core'
import { useStore } from '../store'
import type { GroupAutonomy, GroupInfo } from '../../../shared/types'
import { PermissionPill } from './ui/draft-sheets'
import { ChoiceRow } from './ui/flat-list'
import { Text } from './ui/text'

const AUTONOMY_CHOICES: ReadonlyArray<{
  value: GroupAutonomy
  title: MessageDescriptor
  description: MessageDescriptor
}> = [
  {
    value: 'ask',
    title: msg`Chiede tutto`,
    description: msg`Ogni azione con effetti passa da te. Per provare una squadra nuova.`
  },
  {
    value: 'box',
    title: msg`Libera nel computer`,
    description: msg`Fa da sola ciò che resta nel computer isolato. Fuori dal computer chiede.`
  },
  {
    value: 'box_review',
    title: msg`Libera, con un revisore`,
    description: msg`In più, un revisore controlla ogni clic sui siti. I dubbi arrivano a te.`
  }
]

export function TeamAccess({ group }: { group: GroupInfo }) {
  const { i18n } = useLingui()
  const groupUpdate = useStore((s) => s.groupUpdate)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, fail] = useState(false)
  const current = AUTONOMY_CHOICES.find((c) => c.value === group.autonomy) ?? AUTONOMY_CHOICES[1]!
  const save = async (autonomy: GroupAutonomy): Promise<void> => {
    if (autonomy === group.autonomy) return setOpen(false)
    setBusy(true)
    fail(false)
    try { await groupUpdate(group.id, { autonomy }); setOpen(false) }
    catch { fail(true) }
    finally { setBusy(false) }
  }
  return (
    <PermissionPill label={i18n.t(current.title)} open={open} setOpen={setOpen}>
      <div className="flex flex-col gap-1">
        {AUTONOMY_CHOICES.map((c) => (
          <ChoiceRow key={c.value} selected={c.value === group.autonomy} disabled={busy} testId={'team-mode-' + c.value}
            label={i18n.t(c.title)} description={i18n.t(c.description)} onClick={() => void save(c.value)} />
        ))}
      </div>
      {failed && <Text role="alert" size="small" tone="destructive"><Trans>Permesso non salvato. Riprova.</Trans></Text>}
    </PermissionPill>
  )
}
