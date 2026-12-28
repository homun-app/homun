// U7: the saved consents are ordered by bot, «Tutti i bot» last (lib/approval-app, pure).
import './render-helper-install'
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { groupGrantsByBot, type GrantLike } from '../lib/approval-app'

const CARD = readFileSync(fileURLToPath(new URL('../components/ApprovalCard.tsx', import.meta.url)), 'utf8')

const g = (id: number, tool: string, target: string, agentId: string | null): GrantLike =>
  ({ id, tool, target, createdAt: id, scope: null, expiresAt: null, agentId })

describe('U7: groupGrantsByBot (pura)', () => {
  it("un gruppo per bot, nell'ordine in cui compaiono; «Tutti i bot» (NULL) per ULTIMO", () => {
    const groups = groupGrantsByBot([
      g(1, 'run-command', 'curl', null),
      g(2, 'run-command', 'curl', 'bot-a'),
      g(3, 'use-app', 'app:Posta', 'bot-b'),
      g(4, 'run-command', 'grep', 'bot-a')
    ])
    expect(groups.map((x) => x.agentId)).toEqual(['bot-a', 'bot-b', null])
    expect(groups[0]!.grants.map((x) => x.id)).toEqual([2, 4])
    expect(groups[2]!.grants.map((x) => x.id)).toEqual([1])
  })

  it("una riga per concessione: i doppioni non esistono più (l'indice unico del DB), e il gruppo è la fonte unica", () => {
    const groups = groupGrantsByBot([g(7, 'run-command', 'head', 'bot-a')])
    expect(groups).toHaveLength(1)
    expect(groups[0]!.grants).toHaveLength(1)
  })
})

describe('U7: la card (guarda sul sorgente)', () => {
  it("la card dice «Consenti sempre a <bot>» (per un aiutante: il bot che l'ha lanciato)", () => {
    // A1 (fase approvazioni-chiare): l'etichetta vive nel t`…` del modello unico
    expect(CARD).toMatch(/Consenti sempre a \$\{agentName\}/)
    expect(CARD).not.toMatch(/<Trans>Sempre<\/Trans>/)
  })
})
