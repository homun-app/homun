import { afterAll, it, expect, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { TEST_TMP_BASE } from '../../test-tmp'
import { CHUNK } from '../../shared/attachments'
import { createAgent, db, setDataDir, setSetting, updateAgent } from '../../main/store/db'
import { claimDueJobs, listJobs } from '../../main/store/jobs'
import { createGroup, deleteGroup, groupMessages, publicGroupMessage, updateGroup } from '../../main/store/groups'
import { deleteLibraryItem } from '../../main/store/library'
import { writeDocument } from '../../main/agent/library'
import { chatFiles, transfer, packetMap, sendAttachments } from '../../main/store/group-attachments'
import { readWindow } from '../group-runner'
import { makeJobRunner } from '../run-job'
import { validateAnswer } from '../attachment-turn'
import { localModelCatalogEntry } from '../local-model'
import { llmStream } from '../../main/agent/llm'

const conditions = [{ col: 1, op: 'equals', value: '0' }]
vi.mock('../local-model', async (original) => ({
  ...(await original<typeof import('../local-model')>()),
  localModelInstalledPathOf: () => 'fixture',
  ensureLocalTurnProvider: async (p: unknown) => p
}))
vi.mock('../../main/agent/llm', async (original) => ({
  ...(await original<typeof import('../../main/agent/llm')>()),
  llmStream: vi.fn(() => ({
    drain: async () => ({
      finishReason: 'stop',
      toolCalls: [],
      text: JSON.stringify({ answer: 'Low stock', links: [{ index: 0, conditions, count: 777 }] })
    })
  }))
}))
vi.mock('../../main/agent/worker-runner', async (original) => ({
  ...(await original<typeof import('../../main/agent/worker-runner')>()),
  runExtraction: async (_: string, { buf }: { buf: Uint8Array<ArrayBuffer> }) => {
    const { readBlocks } = await import('../../shared/sheets/blocks')
    return (await readBlocks({ file: new File([buf], 'a.csv'), tab: 0, start: 1, separator: '' }).next()).value
  }
}))
const dir = mkdtempSync(join(TEST_TMP_BASE, 'sandbot-attachments-'))
setDataDir(dir)
afterAll(() => {
  db().close()
  rmSync(dir, { recursive: true, force: true })
})
function fixture() {
  const recipient = createAgent('Lia', '').id,
    peer = createAgent('Marco', '').id
  const group = createGroup('Studio', '', 'user', [recipient, peer], recipient).id
  const batch = crypto.randomUUID()
  const write = (data: Buffer, offset = 0) =>
    transfer({ group, batch, op: 'write', index: 0, offset, recipient, data: data.toString('base64') })
  const post = (size: number, text = 'Question') =>
    sendAttachments(group, text, { recipient, batch, files: [{ name: 'a.csv', size }] })
  return { recipient, peer, group, batch, write, post }
}
it('commits once, runs only the local coordinator and excludes private roots and quotes from subsequent windows', async () => {
  const { recipient, peer, group, write, post } = fixture()
  setSetting('providers', [{ id: 'homun-local', enabled: true, kind: 'homun-local', name: 'Local' }])
  updateAgent(recipient, { providerId: 'homun-local', model: localModelCatalogEntry().id })
  const input = Buffer.from('SKU,Stock\na,0\nb,4\nc,0')
  write(input)
  expect(() => post(input.length, '@Marco check')).toThrow()
  expect(() => post(input.length + 1)).toThrow()
  expect(groupMessages(group)).toHaveLength(0)
  const root = post(input.length)
  expect(() => post(input.length)).toThrow()
  const jobs = claimDueJobs(db(), Date.now() + 1000, 60000)
  expect(jobs.map((j) => j.agent_id)).toEqual([recipient])
  expect(JSON.stringify(jobs)).not.toContain('SKU')
  const run = makeJobRunner(db())
  await run(jobs[0], () => {})
  await run(jobs[0], () => {})
  expect(llmStream).toHaveBeenCalledTimes(1)
  expect(vi.mocked(llmStream).mock.calls[0][3]).toEqual([])
  expect(packetMap(group).get(root)).toMatchObject({ status: 'answered', evidence: [{ conditions, count: 2 }] })
  const posts = groupMessages(group)
  expect(posts).toHaveLength(2)
  expect(posts[1].text).toBe('Low stock')
  for (const m of posts) expect(publicGroupMessage(group, m.id)).toBeNull()
  for (const member of [peer, recipient]) expect(readWindow(group, member).messages).toEqual([])
})
it('recovers complete chunks on a separate connection, rejects cross-team reads and purges copies', () => {
  const { group, write, post } = fixture()
  write(Buffer.alloc(CHUNK, 1))
  write(Buffer.from('end'), CHUNK)
  const root = post(CHUNK + 3)
  const read = { op: 'read' as const, group, index: 0, offset: CHUNK, root }
  expect(transfer(read)?.data).toBe('ZW5k')
  expect(() => transfer({ ...read, group: fixture().group })).toThrow()
  const connection = new DatabaseSync(join(dir, 'sandbot.db'), { readOnly: true })
  try {
    expect(connection.prepare('SELECT sum(length(data)) n FROM private_chunks WHERE root=?').get(root)?.n).toBe(
      CHUNK + 3
    )
  } finally {
    connection.close()
  }
  deleteGroup(db(), group)
  expect(db().prepare('SELECT * FROM private_chunks WHERE root=?').get(root)).toBeUndefined()
  expect(packetMap(group).size).toBe(0)
})
it('pins the selected revision, never copies Library data and respects deletion', () => {
  const { recipient, group, batch } = fixture()
  const first = writeDocument(recipient, { title: 'Terms', content: 'Original' })
  if (!first.ok) throw Error(first.error)
  const id = first.value.id
  const file = transfer({ op: 'library', group, id, version: 1, offset: 0 })!.file
  const root = sendAttachments(group, 'Check', { recipient, batch, files: [file] })
  expect(writeDocument(recipient, { id, title: 'Terms', content: 'Changed' }).ok).toBe(true)
  const read = { op: 'read' as const, group, root, index: 0, offset: 0 }
  expect(Buffer.from(transfer(read)!.data, 'base64').toString()).toBe('Original')
  expect(db().prepare('SELECT * FROM private_chunks WHERE root=?').get(root)).toBeUndefined()
  deleteLibraryItem(id)
  expect(() => transfer(read)).toThrow()
})
it('refuses to reroute staged bytes after a coordinator change', () => {
  const { group, peer, write, post } = fixture()
  write(Buffer.from('x'))
  updateGroup(group, { coordinator_id: peer })
  expect(() => post(1)).toThrow()
  expect(listJobs(db()).filter((j) => j.payload.groupId === group)).toEqual([])
})
it('keeps only verifiable page references', () => {
  const link = { index: 0, page: 2, quote: 'split delivery' }
  const answer = validateAnswer(
    JSON.stringify({ answer: 'Terms', links: [link, { ...link, page: 3 }, { ...link, quote: 'made up' }] }),
    [{ name: 'a.pdf', parts: [{ label: 'page 2', text: 'accept split delivery' }] }]
  )
  expect(answer.evidence).toEqual([link])
})

it('indexes a private upload once, reuses only the original in its own team and purges it on deletion', () => {
  const { group, recipient, write, post } = fixture()
  write(Buffer.from('abc'))
  const root = post(3)
  const source = { root, index: 0 }
  const reuse = (target: number, agent: string, name = 'a.csv', from = source) =>
    sendAttachments(target, 'Recheck', {
      batch: crypto.randomUUID(),
      recipient: agent,
      files: [{ name, size: 3, source: from }]
    })
  const other = fixture()
  expect(() => reuse(other.group, other.recipient)).toThrow()
  expect(() => reuse(group, recipient, 'a.md')).toThrow()
  const repeated = reuse(group, recipient)
  expect(() => reuse(group, recipient, 'a.csv', { root: repeated, index: 0 })).toThrow()
  expect(chatFiles().filter((f) => f.group === group)).toMatchObject([{ root, index: 0, file: { name: 'a.csv' } }])
  expect(db().prepare('SELECT count(*) n FROM private_chunks WHERE root=?').get(repeated)?.n).toBe(0)
  expect(transfer({ op: 'read', group, root: repeated, index: 0, offset: 0 })?.data).toBe('YWJj')
  expect(readWindow(group, recipient).messages).toEqual([])
  deleteGroup(db(), group)
  expect(chatFiles().some((f) => f.group === group)).toBe(false)
  expect(() => transfer({ op: 'read', group, root: repeated, index: 0, offset: 0 })).toThrow()
})
