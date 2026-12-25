// Test PURI della policy del punto 3 (fase 13): add_mcp_server e
// install_plugin sono offerti SOLO nei turni nati da un messaggio diretto
// dell'utente in chat — regola 9 dell'onboarding di Grok, in CODICE.
import { describe, expect, it } from 'vitest'
import { requestsDocumentationIntegration, connectorProposalOffered, toolsForTurnSource, CONNECTOR_PROPOSAL_DENIED, CONNECTOR_PROPOSAL_TOOLS } from '../connectors-policy'
import { toolDefs } from '../tools'

const base = { source: 'user' as const }

describe('connectorProposalOffered (pura)', () => {
  it('true SOLO nel turno dell\'utente diretto in chat', () => {
    expect(connectorProposalOffered({ ...base })).toBe(true)
  })
  it('fuori: routine, gruppo, task-run, figli, catene e initiator di sistema', () => {
    expect(connectorProposalOffered({ source: 'routine' })).toBe(false)
    expect(connectorProposalOffered({ ...base, groupTurn: { groupId: 1, readMaxDepth: 0, rootId: null } })).toBe(false)
    expect(connectorProposalOffered({ ...base, subagent: { id: 'sub_x', parentId: 'p' } })).toBe(false)
    expect(connectorProposalOffered({ ...base, taskId: 3 })).toBe(false)
    expect(connectorProposalOffered({ ...base, automatic: true })).toBe(false)
    expect(connectorProposalOffered({ ...base, agentMessage: { fromAgentId: 'a', fromAgentName: 'A', hop: 1 } })).toBe(false)
    expect(connectorProposalOffered({ ...base, initiator: 'SUBAGENTS_DONE' })).toBe(false)
    expect(connectorProposalOffered({ ...base, initiator: 'SHELL_DONE' })).toBe(false)
    expect(connectorProposalOffered({ ...base, initiator: 'CONNECTOR_CONNECTED' })).toBe(false)
    expect(connectorProposalOffered({ ...base, initiator: 'LOOK_AROUND' })).toBe(false)
  })
})

describe('toolsForTurnSource (pura): la lista dei tool per sorgente di turno', () => {
  const has = (tools: ReturnType<typeof toolsForTurnSource>): boolean =>
    tools.some((t) => CONNECTOR_PROPOSAL_TOOLS.has(t.name))

  it('i due tool sono nelle definizioni e nel turno utente ci RESTANO', () => {
    expect(toolDefs.some((t) => t.name === 'add_mcp_server')).toBe(true)
    expect(toolDefs.some((t) => t.name === 'install_plugin')).toBe(true)
    expect(has(toolsForTurnSource(toolDefs, { ...base }))).toBe(true)
  })
  it('assenti nei turni di routine, gruppo e figlio', () => {
    expect(has(toolsForTurnSource(toolDefs, { source: 'routine' }))).toBe(false)
    expect(has(toolsForTurnSource(toolDefs, { ...base, groupTurn: { groupId: 1, readMaxDepth: 0, rootId: null } }))).toBe(false)
    expect(has(toolsForTurnSource(toolDefs, { ...base, subagent: { id: 'sub_x', parentId: 'p' } }))).toBe(false)
    expect(has(toolsForTurnSource(toolDefs, { ...base, taskId: 2 }))).toBe(false)
    expect(has(toolsForTurnSource(toolDefs, { ...base, initiator: 'SUBAGENTS_DONE' }))).toBe(false)
    expect(has(toolsForTurnSource(toolDefs, { ...base, initiator: 'SHELL_DONE' }))).toBe(false)
  })
  it('gli ALTRI tool restano (si tolgono solo i due di proposta, più la coppia R2)', () => {
    // fase risposta (R2): fuori dai gruppi si offre message_user e NON
    // send_to_user; nei gruppi il contrario. Il resto resta.
    const kept = toolsForTurnSource(toolDefs, { source: 'routine' })
    expect(kept.some((t) => t.name === 'message_user')).toBe(true)
    expect(kept.some((t) => t.name === 'send_to_user')).toBe(false)
    expect(kept.some((t) => t.name === 'search_connectors')).toBe(true)
    expect(kept.length).toBe(
      toolDefs.filter((t) => !CONNECTOR_PROPOSAL_TOOLS.has(t.name) && t.name !== 'send_to_user').length
    )
  })

  it('fase risposta (R2): nei turni di GRUPPO resta send_to_user, mai message_user', () => {
    const group = toolsForTurnSource(toolDefs, { ...base, groupTurn: { groupId: 1, readMaxDepth: 0, rootId: null } })
    expect(group.some((t) => t.name === 'send_to_user')).toBe(true)
    expect(group.some((t) => t.name === 'message_user')).toBe(false)
    const plain = toolsForTurnSource(toolDefs, base)
    expect(plain.some((t) => t.name === 'message_user')).toBe(true)
    expect(plain.some((t) => t.name === 'send_to_user')).toBe(false)
  })
  it('il testo del rifiuto è quello della specifica', () => {
    expect(CONNECTOR_PROPOSAL_DENIED).toBe('you may propose connectors only when the user asks you in chat')
  })
})

// ---- B2 (fase beta.4): il turno di presentazione ----

describe('B2: nel turno di presentazione (initiator BOT_INTRO) SOLO ask_user e update_self', () => {
  it('la lista si riduce ai DUE tool della presentazione', () => {
    const intro = toolsForTurnSource(toolDefs, { source: 'user', initiator: 'BOT_INTRO' })
    expect(intro.map((t) => t.name).sort()).toEqual(['ask_user', 'update_self'])
  })

  it('create_agent, i connettori e il resto NON ci sono; gli altri initiator restano normali', () => {
    const intro = toolsForTurnSource(toolDefs, { source: 'user', initiator: 'BOT_INTRO' })
    expect(intro.some((t) => t.name === 'create_agent')).toBe(false)
    expect(intro.some((t) => t.name === 'search_connectors')).toBe(false)
    expect(intro.some((t) => t.name === 'send_to_agent')).toBe(false)
    const normal = toolsForTurnSource(toolDefs, { source: 'user' })
    expect(normal.some((t) => t.name === 'create_agent')).toBe(true)
    expect(normal.some((t) => t.name === 'ask_user')).toBe(true)
  })
})

describe('requestsDocumentationIntegration', () => {
  it('accepts explicit Italian integration requests', () => {
    expect(requestsDocumentationIntegration('Voglio la documentazione Zephyr dentro di te: cercala e proponmela.')).toBe(true)
    expect(requestsDocumentationIntegration('Collega la documentazione Nimbus al tuo knowledge base')).toBe(true)
  })
  it('accepts explicit English integration requests', () => {
    expect(requestsDocumentationIntegration('I want Quasar documentation inside you: search for it and propose it to me.')).toBe(true)
    expect(requestsDocumentationIntegration('Integrate the Lumen docs into your knowledge')).toBe(true)
  })
  it('rejects simple lookups, links alone, and how-it-works questions', () => {
    expect(requestsDocumentationIntegration('Cerca la documentazione di Zephyr sul web')).toBe(false)
    expect(requestsDocumentationIntegration('https://docs.nimbus.example')).toBe(false)
    expect(requestsDocumentationIntegration('How does the Lumen integration work?')).toBe(false)
  })
  it('rejects negations and quoted requests', () => {
    expect(requestsDocumentationIntegration('Non voglio la documentazione Quasar dentro di te')).toBe(false)
    expect(requestsDocumentationIntegration('Do not add Zephyr documentation to your knowledge')).toBe(false)
    expect(requestsDocumentationIntegration("'Collega la documentazione Nimbus' era solo un esempio")).toBe(false)
    expect(requestsDocumentationIntegration('He said "integrate the Lumen docs" as a joke')).toBe(false)
  })
})
