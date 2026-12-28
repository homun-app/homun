import { useState } from 'react'
import { useStore } from '../store'
import { Trans } from '@lingui/react/macro'
import { parseSubagentBrief } from '../../../shared/agent-message'
import type { TranscriptEntry } from '../../../shared/types'
import { ChatCard } from './ui/chat-card'
import { Button } from './ui/button'
import { Text } from './ui/text'

/** Le righe del compito mostrate prima di «mostra tutto». */
const PREVIEW_LINES = 3

export function BriefCard({ entry }: { entry: TranscriptEntry }) {
  const agents = useStore((s) => s.agents)
  // il figlio NON è nel roster (AH2): il padre si trova dai subagents e, in
  // mancanza, dalla riga dell'agente stessa
  const subagents = useStore((s) => s.subagents)
  const brief = parseSubagentBrief(entry.content)
  const [open, setOpen] = useState(false)
  if (!brief) return null
  // chi ha affidato il compito: il PADRE del sottoagente (il brief è testo del
  // padre, non dell'utente)
  const parentId = subagents.find((x) => x.id === entry.agentId)?.parentId
    ?? agents.find((a) => a.id === entry.agentId)?.parentId
  const parentName = agents.find((a) => a.id === parentId)?.name
  const lines = brief.body.split('\n')
  const shown = open ? lines : lines.slice(0, PREVIEW_LINES)
  return (
    <ChatCard
      testId="card-compito-affidato"
      titolo={brief.title}
      sottotitolo={parentName ? <Trans>Compito affidato da {parentName}</Trans> : <Trans>Compito affidato</Trans>}
      azioni={lines.length > PREVIEW_LINES ? (
        <Button variant="secondary" data-testid="compito-mostra-tutto" onClick={() => setOpen(v => !v)}>
          {open ? <Trans>mostra meno</Trans> : <Trans>mostra tutto</Trans>}
        </Button>
      ) : undefined}
    >
      <Text className="whitespace-pre-wrap" testId="compito-righe">{shown.join('\n')}</Text>
    </ChatCard>
  )
}
