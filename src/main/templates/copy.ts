// The whole office in one folder: Markdown a person can read with any program,
// plus homun.json to open it in another Homun. Permissions, keys, connections,
// models never travel. What arrives is paused and asks first, and what was said is only read.
import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, lstat, mkdir, open, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { mkdirSync, rmSync } from 'node:fs'
import { dirname, extname, join, sep } from 'node:path'
import { fields, text } from '../../shared/portable-role'
import { triggerShapeErrors } from '../../shared/triggers'
import { describeTrigger } from '../../shared/cron-human'
import { BOT_COLORS, BOT_FAMILIES } from '../../shared/avatar'
import type { AgentAvatar, RoutineTrigger } from '../../shared/types'
import { NEWER_COPY, type CopyMade, type CopyOpened, type CopySeen } from '../../shared/types/copy'
import { parseCron } from '../../daemon/cron'
import { deliveryTransaction } from '../store/delivery'
import { createAgent, createRoutine, db, getSetting, listAgents, listAgentsIncludingRemoved, listRoutines, setSetting, updateAgent } from '../store/db'
import { createGroup, groupMemberIds, listGroups, updateGroup } from '../store/groups'
import { allLibraryItems, insertLibraryItem, libraryItemDir, newLibraryId, type LibraryItem } from '../store/library'
import { DOCUMENT_MAX_BYTES, validateDocumentCharts, validateMermaidSource, validateVegaLiteSpec } from '../agent/charts'
import { LIBRARY_FILE_MAX_BYTES, chartSourceOf, chartSvgOf, fileOfItem, mimeOf, renderVegaLiteSvg, sanitizeFileName } from '../agent/library'
import { botCellByUser, enqueueStoryBackfill, listAll, userCell, type EngrammaCell, type EngrammaNoteView } from '../memory/engine'
import { markEmbedDirtyFor } from '../memory/embed-dirty'
import { teamColorOf, teamIconOf, type TeamColor, type TeamIcon } from '../../shared/team-look'
import { UI } from '../../shared/ui-messages'
import { uiLanguage, uiText } from '../ui-language'
import { COPY_INTO_BOX_MAX_BYTES } from '../sandbox'
import { cleanup, retire, serial, stage } from './personal'
import { SHARED, dropAbandoned, exportFiles, keepFiles, landNow, plainPath, roomFor, verifiedFile, type CopiedFile } from './copy-files'
import { SAID_MAX_CHARS, chatLines, chatOf, checkedChat, portable, restoreChat, restoreTeamChat, teamChatOf, type Said } from './copy-chats'

type Note = { body: string; tier: 'core' | 'log'; confidence: 'stated' | 'inferred' | 'external'; createdAt: string; validFrom?: string; validTo?: string }
type Process = { title: string; prompt: string; description: string; schedule: string; timezone: string; trigger?: RoutineTrigger }
type Bot = { key: string; name: string; instructions: string; section: string; avatar?: AgentAvatar; notes: Note[]; routines: Process[] }
type Squad = { name: string; description: string; coordinator: string; members: string[]; icon?: TeamIcon; color?: TeamColor }
type Doc = {
  title: string; kind: LibraryItem['kind']; chart?: 'vega-lite' | 'mermaid'; name?: string; bot?: string
  file: string; sha256: string; bytes: number; pinned: boolean; archived: boolean; createdAt: number; updatedAt: number
}
/** `of`: an assistant (b1) or a team (s1, in the order of `squads`). */
type Chat = { of: string; file: string; sha256: string; bytes: number; messages: number }
// Version 1 had no chats and no files, and still opens.
type Manifest = { format: 'homun-copy'; version: 1 | 2 | 3; createdAt: string; bots: Bot[]; shared: Note[]; squads: Squad[]; documents: Doc[]; chats: Chat[]; files: CopiedFile[] }

const MANIFEST = 'homun.json'
const SOURCE = 'homun:copy-import'
const MANIFEST_BYTES = 64 * 1024 * 1024
// Every chat is loaded whole when it opens: past these, one stays out and is listed.
const CHAT_BYTES = 128 * 1024 * 1024
const CHAT_MESSAGES = 200_000
const sha = (data: Buffer | string) => createHash('sha256').update(data).digest('hex')

const words = () => ({
  bots: uiText(UI.copyFileBots),
  docs: uiText(UI.copyFileDocs),
  shared: uiText(UI.copyFileShared),
  readme: uiText(UI.copyFileReadme),
  instructions: uiText(UI.copyFileInstructions),
  processes: uiText(UI.copyFileProcesses),
  memory: uiText(UI.copyFileMemory),
  main: uiText(UI.copyFileMain),
  team: uiText(UI.copyFileTeam),
  coordinator: uiText(UI.copyFileCoordinator),
  left: uiText(UI.copyFileLeft),
  intro: uiText(UI.copyFileIntro),
  back: uiText(UI.copyFileBack),
  chats: uiText(UI.copyFileChats),
  files: uiText(UI.copyFileFiles),
  common: uiText(UI.copyFileCommon),
  you: uiText(UI.copyFileYou),
  secret: uiText(UI.copyFileSecret),
  archived: uiText(UI.copyFileArchived),
  archivedTeam: uiText(UI.copyFileArchivedTeam),
  off: uiText(UI.copyFileOff),
  out: uiText(UI.copyFileOut),
})

// A portable, readable file name; the counter keeps same-titled items apart.
function namer() {
  const used = new Set<string>()
  return (raw: string, ext = '') => {
    const base = raw.normalize('NFC').replace(/[/\\:*?"<>|\p{Cc}]+/gu, '-').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 80).trim() || 'Homun'
    let name = base + ext
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} ${n}${ext}`
    used.add(name.toLowerCase())
    return name
  }
}

const passes = (value: string, limit: number, single = false) => {
  try { return text(value, limit, single) === value.trim() } catch { return false }
}

function checkedProcess(value: unknown): Process {
  fields(value, ['title', 'prompt', 'description', 'schedule', 'timezone', 'trigger'])
  const r = value as Process
  const optional = (v: unknown, limit: number) => v === '' ? '' : text(v, limit)
  const trigger = r.trigger
  if (trigger !== undefined && (trigger?.type !== 'schedule' || triggerShapeErrors(trigger).length ||
    (trigger.kind === 'cron' && !parseCron(trigger.cron)) || (trigger.secondCron !== undefined && !parseCron(trigger.secondCron)))) throw Error('Invalid trigger')
  if (typeof r.schedule !== 'string' || r.schedule.length > 120 || (trigger ? r.schedule !== '' && !parseCron(r.schedule) : !parseCron(r.schedule))) throw Error('Invalid schedule')
  if (typeof r.timezone !== 'string') throw Error('Invalid timezone')
  if (r.timezone) new Intl.DateTimeFormat('en', { timeZone: r.timezone })
  return { title: text(r.title, 200, true), prompt: text(r.prompt, 64000), description: optional(r.description, 4000),
    schedule: r.schedule, timezone: r.timezone, ...(trigger ? { trigger } : {}) }
}

function toNote(n: EngrammaNoteView): Note {
  return { body: n.body, tier: n.tags.includes('core') ? 'core' : 'log',
    confidence: n.confidence === 'stated' || n.confidence === 'inferred' ? n.confidence : 'external', createdAt: n.createdAt,
    ...(n.validFrom ? { validFrom: n.validFrom } : {}), ...(n.validTo ? { validTo: n.validTo } : {}) }
}

export async function exportCopy(parent: string): Promise<CopyMade> {
  const w = words()
  const left: string[] = []
  const now = new Date()
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-')
  let folder = ''
  for (let n = 1; !folder; n++) {
    const wanted = join(parent, `Homun ${day}${n > 1 ? ` ${n}` : ''}`)
    try { await mkdir(wanted, { mode: 0o700 }); folder = wanted }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST' || n > 999) throw e }
  }
  const put = (path: string, data: string) => writeFile(join(folder, path), data, { flag: 'wx', mode: 0o600 })
  try {
    const keepNotes = async (cell: EngrammaCell, owner: string) => {
      const all = (await listAll(cell, { status: ['active'] })).map(toNote)
      const kept = all.filter(n => passes(n.body, 64000))
      if (kept.length < all.length) left.push(`${owner}: ${w.memory} (${all.length - kept.length})`)
      return kept
    }
    const agents = listAgents()
    const keys = new Map(agents.map((a, i) => [a.id, 'b' + (i + 1)]))
    const bots: Bot[] = []
    for (const a of agents) {
      const routines: Process[] = []
      for (const r of listRoutines(a.id).filter(r => r.agent_id === a.id)) {
        try {
          routines.push(checkedProcess({ title: r.title, prompt: r.prompt, description: r.description ?? '', schedule: r.schedule, timezone: r.timezone ?? '',
            ...(r.trigger ? { trigger: r.trigger } : {}) }))
        } catch { left.push(`${a.name}: ${w.processes}, ${passes(r.title, 200, true) ? r.title : '—'}`) }
      }
      const readable = !a.description || passes(a.description, 64000)
      if (!readable) left.push(`${a.name}: ${w.instructions}`)
      bots.push({ key: keys.get(a.id)!, name: passes(a.name, 200, true) ? a.name : 'Homun', instructions: readable ? a.description.trim() : '',
        section: a.section && passes(a.section, 200, true) ? a.section : '',
        ...(a.avatar ? { avatar: { family: a.avatar.family, color: a.avatar.color } } : {}), notes: await keepNotes(await botCellByUser(a.id), a.name), routines })
    }
    const shared = await keepNotes(await userCell(null), w.shared)
    const squads: Squad[] = []
    const talks: Array<{ of: string; name: string; said: Said[] }> = agents.map(a => ({ of: keys.get(a.id)!, name: a.name, said: chatOf(a.id) }))
    for (const g of listGroups().filter(g => !g.archived_at && !g.deleted_at)) {
      const members = groupMemberIds(g.id).flatMap(id => keys.get(id) ?? [])
      if (!members.length || !passes(g.name, 200, true) || (g.description && !passes(g.description, 16000))) { left.push(w.team); continue }
      squads.push({ name: g.name, description: g.description, members, coordinator: keys.get(g.coordinator_id ?? '') ?? members[0]!,
        // Only when chosen: an earlier Homun refuses a copy with a field it does not know.
        ...(g.icon ? { icon: g.icon } : {}), ...(g.color ? { color: g.color } : {}) })
      talks.push({ of: 's' + squads.length, name: g.name, said: teamChatOf(g.id, keys) })
    }
    for (const a of listAgentsIncludingRemoved()) if (a.archivedAt != null && a.deletedAt == null) left.push(`${a.name}: ${w.archived}`)
    for (const g of listGroups()) if (g.archived_at && !g.deleted_at) left.push(`${g.name}: ${w.archivedTeam}`)

    await mkdir(join(folder, w.docs), { mode: 0o700 })
    await mkdir(join(folder, w.bots), { mode: 0o700 })
    const documents: Doc[] = []
    const docName = namer()
    for (const item of allLibraryItems()) {
      const title = passes(item.title, 400, true) ? item.title.trim() : null
      const source = item.kind === 'document' ? join(libraryItemDir(item.id), `v${item.currentVersion}.md`) : item.kind === 'file' ? fileOfItem(item) : null
      const spec = item.kind === 'chart' ? chartSourceOf(item.id) : null
      const limit = item.kind === 'file' ? LIBRARY_FILE_MAX_BYTES : DOCUMENT_MAX_BYTES
      const size = source ? await lstat(source).then(s => s.isFile() ? s.size : Infinity, () => Infinity) : spec === null ? Infinity : Buffer.byteLength(spec)
      if (!title || size > limit) { left.push(`${w.docs}: ${title ?? '—'}`); continue }
      const ext = item.kind === 'document' ? '.md' : item.kind === 'file' ? extname(item.fileName!) : item.chartKind === 'mermaid' ? '.mmd' : '.json'
      const file = `${w.docs}/${docName(item.kind === 'file' ? item.fileName!.slice(0, item.fileName!.length - ext.length) : title, ext)}`
      if (source) await copyFile(source, join(folder, file), constants.COPYFILE_EXCL)
      else await put(file, spec!)
      const svg = item.kind === 'chart' ? chartSvgOf(item.id) : null
      if (svg) await put(`${w.docs}/${docName(title, '.svg')}`, svg)
      const data = await readFile(join(folder, file))
      documents.push({ title, kind: item.kind, ...(item.chartKind ? { chart: item.chartKind } : {}), ...(item.fileName ? { name: item.fileName } : {}),
        ...(keys.has(item.authorAgentId) ? { bot: keys.get(item.authorAgentId)! } : {}), file, sha256: sha(data), bytes: data.length,
        pinned: item.pinned, archived: item.archived, createdAt: item.createdAt, updatedAt: item.updatedAt })
    }

    const nameOf = (key: string) => bots.find(b => b.key === key)?.name
    await mkdir(join(folder, w.chats), { mode: 0o700 })
    const chats: Chat[] = []
    const chatName = namer()
    let aside = false
    for (const talk of talks) {
      let hiddenOnes = 0
      const said = talk.said.map(({ by, ...s }): Said => {
        const body = portable(s.text)
        if (body === null || s.text.length > SAID_MAX_CHARS) hiddenOnes++
        return { ...s, text: body ?? w.secret, ...(by && passes(by, 200, true) ? { by: by.trim() } : {}) }
      })
      if (hiddenOnes) left.push(`${talk.name}: ${w.chats} (${hiddenOnes})`)
      if (!said.length) continue
      const name = chatName(talk.name), file = `${w.chats}/${name}.jsonl`, raw = chatLines(said)
      const total = (k: 'bytes' | 'messages') => chats.reduce((n, c) => n + c[k], 0)
      if (total('bytes') + Buffer.byteLength(raw) > CHAT_BYTES || total('messages') + said.length > CHAT_MESSAGES) { left.push(`${talk.name}: ${w.chats}`); continue }
      await put(`${w.chats}/${name}.md`, `# ${talk.name}\n\n` + said.map(s =>
        `**${s.who === 'user' ? w.you : s.by ? nameOf(s.by) ?? s.by : talk.name}**, ${new Date(s.at).toLocaleString(uiLanguage())}\n\n${s.text}`).join('\n\n') + '\n')
      await put(file, raw)
      if (said.some(s => s.to)) aside = true
      chats.push({ of: talk.of, file, sha256: sha(raw), bytes: Buffer.byteLength(raw), messages: said.length })
    }
    const folderName = namer()
    const owners = new Map([...bots.map(b => [b.key, `${w.files}/${folderName(b.name)}`] as const), [SHARED, `${w.files}/${folderName(w.common)}`] as const])
    const files = await exportFiles(folder, keys, owners, path => { left.push(path) })
    if (!files) left.unshift(w.off)

    const lines = (notes: Note[]) => notes.map(n => `- ${n.body.replace(/\n/g, '\n  ')}`).join('\n')
    const botName = namer()
    const main = keys.get(getSetting('mainAgentId', ''))
    for (const b of bots) {
      await put(`${w.bots}/${botName(b.name, '.md')}`, [`# ${b.name}`, b.key === main ? `*${w.main}*` : '', `## ${w.instructions}`, b.instructions || '—',
        `## ${w.processes}`, b.routines.map(r => `### ${r.title}\n\n${describeTrigger(r.trigger, r.schedule, uiLanguage())}\n\n${r.prompt}`).join('\n\n') || '—',
        `## ${w.memory}`, lines(b.notes) || '—'].filter(Boolean).join('\n\n') + '\n')
    }
    if (shared.length) await put(`${w.shared}.md`, `# ${w.shared}\n\n${lines(shared)}\n`)
    await put(`${w.readme}.md`, [`# Homun, ${day}`, w.intro, w.back, w.out,
      squads.length ? `## ${w.team}\n\n` + squads.map(s => `- ${s.name}: ${s.members.map(nameOf).join(', ')} (${w.coordinator} ${nameOf(s.coordinator)})`).join('\n') : '',
      left.length ? `## ${w.left}\n\n` + left.map(l => `- ${l}`).join('\n') : ''].filter(Boolean).join('\n\n') + '\n')
    // Version 3 holds messages between the person and one bot of a team: a Homun that does not know them must not open it.
    const manifest: Manifest = { format: 'homun-copy', version: aside ? 3 : 2, createdAt: now.toISOString(), bots, shared, squads, documents, chats, files: files ?? [] }
    const raw = JSON.stringify(manifest, null, 2)
    if (Buffer.byteLength(raw) > MANIFEST_BYTES) throw Error('Copy too large')
    // Last on purpose: a copy that stopped halfway cannot be opened as if it were whole.
    await put(MANIFEST, raw)
    return { folder, bots: bots.length, notes: shared.length + bots.reduce((n, b) => n + b.notes.length, 0),
      routines: bots.reduce((n, b) => n + b.routines.length, 0), squads: squads.length, documents: documents.length,
      messages: chats.reduce((n, c) => n + c.messages, 0), files: files?.length ?? null, skipped: left.length }
  } catch (e) {
    await rm(folder, { recursive: true, force: true })
    throw e
  }
}

function list(value: unknown, limit: number): unknown[] {
  if (!Array.isArray(value) || value.length > limit) throw Error('Invalid list')
  return value
}
const flag = (v: unknown) => { if (typeof v !== 'boolean') throw Error('Invalid flag'); return v }
const when = (v: unknown) => { if (typeof v !== 'string' || !Number.isFinite(Date.parse(v))) throw Error('Invalid date'); return new Date(v).toISOString() }
const stamp = (v: unknown) => { if (!Number.isSafeInteger(v) || (v as number) < 0) throw Error('Invalid date'); return v as number }

// The model would read what the review cannot show. Single joiners and emoji selectors are ordinary writing.
const hidden = (body: string) => /[\u200c\u200d\ufe0f]{2}/u.test(body) ||
  /[\p{Cf}\p{Default_Ignorable_Code_Point}]/u.test(body.replace(/[\u200c\u200d\ufe0f]/gu, ''))

function checked(raw: string): Manifest {
  const m = JSON.parse(raw) as Manifest
  if (m?.format === 'homun-copy' && Number.isInteger(m.version) && m.version > 3) throw Error(NEWER_COPY)
  fields(m, ['format', 'version', 'createdAt', 'bots', 'shared', 'squads', 'documents', 'chats', 'files'])
  if (m.format !== 'homun-copy' || (m.version !== 2 && m.version !== 3 && (m.version !== 1 || 'chats' in m || 'files' in m))) throw Error('Unsupported copy')
  const notes = (v: unknown) => list(v, 100000).map(n => {
    fields(n, ['body', 'tier', 'confidence', 'createdAt', 'validFrom', 'validTo'])
    if ((n.tier !== 'core' && n.tier !== 'log') || !['stated', 'inferred', 'external'].includes(n.confidence as string)) throw Error('Invalid note')
    const body = text(n.body, 64000)
    return { body, tier: n.tier, confidence: hidden(body) ? 'external' : n.confidence, createdAt: when(n.createdAt),
      ...(n.validFrom !== undefined ? { validFrom: when(n.validFrom) } : {}), ...(n.validTo !== undefined ? { validTo: when(n.validTo) } : {}) } as Note
  })
  const optional = (v: unknown, limit: number) => v === '' ? '' : text(v, limit)
  const bots = list(m.bots, 200).map((v, i) => {
    fields(v, ['key', 'name', 'instructions', 'section', 'avatar', 'notes', 'routines'])
    const look = v.avatar as AgentAvatar | undefined
    if (look !== undefined) {
      fields(look, ['family', 'color'])
      if (!BOT_FAMILIES.includes(look.family) || !BOT_COLORS.includes(look.color)) throw Error('Invalid avatar')
    }
    if (v.key !== 'b' + (i + 1)) throw Error('Invalid assistant')
    return { key: v.key, name: text(v.name, 200, true), instructions: optional(v.instructions, 64000), section: optional(v.section, 200), ...(look ? { avatar: look } : {}),
      notes: notes(v.notes), routines: list(v.routines, 1000).map(checkedProcess) }
  })
  if (!bots.length) throw Error('Empty copy')
  const known = (v: unknown) => { if (typeof v !== 'string' || !bots.some(b => b.key === v)) throw Error('Unknown assistant'); return v }
  const squads = list(m.squads, 200).map(v => {
    fields(v, ['name', 'description', 'coordinator', 'members', 'icon', 'color'])
    // A look from a later Homun is no reason to refuse a whole copy.
    const icon = teamIconOf(v.icon), color = teamColorOf(v.color)
    const members = [...new Set(list(v.members, 10).map(known))]
    if (!members.includes(known(v.coordinator))) throw Error('Invalid squad')
    return { name: text(v.name, 200, true), description: optional(v.description, 16000), coordinator: v.coordinator as string, members,
      ...(icon ? { icon } : {}), ...(color ? { color } : {}) }
  })
  const documents = list(m.documents, 100000).map(v => {
    fields(v, ['title', 'kind', 'chart', 'name', 'bot', 'file', 'sha256', 'bytes', 'pinned', 'archived', 'createdAt', 'updatedAt'])
    const parts = typeof v.file === 'string' ? v.file.split('/') : []
    if (parts.length !== 2 || parts.some(p => !p || p.startsWith('.') || /[\\\p{Cc}]/u.test(p))) throw Error('Invalid path')
    if (v.kind !== 'document' && v.kind !== 'chart' && v.kind !== 'file') throw Error('Invalid document')
    if (v.kind === 'chart' ? v.chart !== 'vega-lite' && v.chart !== 'mermaid' : v.chart !== undefined) throw Error('Invalid chart')
    if (v.kind === 'file' ? typeof v.name !== 'string' || sanitizeFileName(v.name) !== v.name || v.name.length > 255 : v.name !== undefined) throw Error('Invalid file name')
    if (typeof v.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(v.sha256) || stamp(v.bytes) > (v.kind === 'file' ? LIBRARY_FILE_MAX_BYTES : DOCUMENT_MAX_BYTES)) throw Error('Invalid document')
    return { ...v, title: text(v.title, 400, true), pinned: flag(v.pinned), archived: flag(v.archived),
      createdAt: stamp(v.createdAt), updatedAt: stamp(v.updatedAt), ...(v.bot !== undefined ? { bot: known(v.bot) } : {}) } as Doc
  })
  const hash = (v: unknown) => { if (typeof v !== 'string' || !/^[0-9a-f]{64}$/.test(v)) throw Error('Invalid fingerprint'); return v }
  const chats = list(m.version === 1 ? [] : m.chats, 400).map(v => {
    fields(v, ['of', 'file', 'sha256', 'bytes', 'messages'])
    const parts = typeof v.file === 'string' ? v.file.split('/') : []
    if (parts.length !== 2 || !plainPath(v.file)) throw Error('Invalid path')
    if (!bots.some(b => b.key === v.of) && !squads.some((_, i) => v.of === 's' + (i + 1))) throw Error('Unknown chat')
    return { of: v.of as string, file: v.file, sha256: hash(v.sha256), bytes: stamp(v.bytes), messages: stamp(v.messages) }
  })
  if (new Set(chats.map(c => c.of)).size !== chats.length) throw Error('Repeated chat')
  if (chats.reduce((n, c) => n + c.bytes, 0) > CHAT_BYTES || chats.reduce((n, c) => n + c.messages, 0) > CHAT_MESSAGES) throw Error('Too many messages')
  const files = list(m.version === 1 ? [] : m.files, 50_000).map(v => {
    fields(v, ['of', 'path', 'file', 'sha256', 'bytes', 'run'])
    const top = typeof v.file === 'string' && plainPath(v.path) && v.file.endsWith('/' + v.path) ? v.file.slice(0, -v.path.length - 1).split('/') : []
    if (top.length !== 2 || top.some(p => !p || p.startsWith('.') || /[\\\p{Cc}]/u.test(p))) throw Error('Invalid path')
    if (stamp(v.bytes) > COPY_INTO_BOX_MAX_BYTES || (v.run !== undefined && v.run !== true)) throw Error('Invalid file')
    return { of: v.of === SHARED ? SHARED : known(v.of), path: v.path as string, file: v.file as string, sha256: hash(v.sha256), bytes: v.bytes as number, ...(v.run ? { run: true as const } : {}) }
  })
  return { format: 'homun-copy', version: m.version, createdAt: when(m.createdAt), bots, shared: notes(m.shared), squads, documents, chats, files }
}

// Never follow a link: only regular files that really live in the chosen folder.
async function regular(root: string, path: string, limit: number): Promise<Buffer> {
  const wanted = join(root, path)
  if (!(await realpath(dirname(wanted)) + sep).startsWith(root + sep)) throw Error('Outside the copy')
  const handle = await open(wanted, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const s = await handle.stat()
    if (!s.isFile() || s.size > limit) throw Error('Invalid file')
    return await handle.readFile()
  } finally { await handle.close() }
}

async function read(folder: string) {
  const root = await realpath(folder)
  const raw = new TextDecoder('utf-8', { fatal: true }).decode(await regular(root, MANIFEST, MANIFEST_BYTES))
  const manifest = checked(raw)
  const document = async (d: Doc) => {
    const data = await regular(root, d.file, d.bytes)
    if (data.length !== d.bytes || sha(data) !== d.sha256) throw Error('Changed document')
    if (d.kind === 'document' && !validateDocumentCharts(data.toString('utf8')).ok) throw Error('Invalid document')
    if (d.kind === 'chart' && !(d.chart === 'mermaid' ? validateMermaidSource : validateVegaLiteSpec)(data.toString('utf8')).ok) throw Error('Invalid chart')
    return data
  }
  const chat = async (c: Chat) => {
    const data = await regular(root, c.file, c.bytes)
    if (sha(data) !== c.sha256 || data.reduce((n, b) => b === 10 ? n + 1 : n, 0) !== c.messages) throw Error('Changed chat')
    const said = checkedChat(new TextDecoder('utf-8', { fatal: true }).decode(data))
    if (said.length !== c.messages) throw Error('Changed chat')
    return said
  }
  return { root, manifest, digest: sha(raw), document, chat }
}

const already = (digest: string, bots: Bot[]) => bots.some(b => db().prepare('SELECT id FROM agents WHERE role_key=?').get(sha(digest + b.key)))

export async function previewCopy(folder: string): Promise<CopySeen> {
  const { root, manifest: m, digest, document, chat } = await read(folder)
  for (const d of m.documents) await document(d)
  for (const c of m.chats) await chat(c)
  for (const f of m.files) await verifiedFile(root, f)
  return { digest, createdAt: m.createdAt, existing: already(digest, m.bots), names: m.bots.map(b => b.name),
    // Shown in full: once open they also guide the assistants already here.
    shared: m.shared.filter(n => n.confidence !== 'external').map(n => n.body),
    notes: m.shared.length + m.bots.reduce((n, b) => n + b.notes.length, 0),
    routines: m.bots.reduce((n, b) => n + b.routines.length, 0), squads: m.squads.length, documents: m.documents.length,
    messages: m.chats.reduce((n, c) => n + c.messages, 0), files: m.files.length }
}

async function install(folder: string, digest: string): Promise<CopyOpened> {
  const copy = await read(folder)
  if (copy.digest !== digest) throw Error('The copy changed after the review')
  const m = copy.manifest
  if (already(digest, m.bots)) return { status: 'existing', waiting: 0 }
  await cleanup()
  await dropAbandoned()
  await roomFor([...m.documents, ...m.files, ...m.chats].reduce((n, f) => n + f.bytes, 0))
  // The untouched assistant every Homun starts with is already here. One that a team or a
  // document names is always created anew: a copy never borrows an assistant with its permissions.
  const here = listAgents()
  const own = new Map(m.bots.flatMap(b => {
    const used = m.squads.some(s => s.members.includes(b.key)) || m.documents.some(d => (d.bot ?? m.bots[0]!.key) === b.key) || [...m.chats, ...m.files].some(x => x.of === b.key)
    const twin = !used && !b.notes.length && !b.routines.length ? here.find(a => a.name === b.name && a.description.trim() === b.instructions) : undefined
    return twin ? [[b.key, twin.id]] : []
  }))
  const bots = m.bots.filter(b => !own.has(b.key))
  const ids = new Map([...own, ...bots.map(b => [b.key, 'agent_' + randomUUID().replaceAll('-', '')] as const)])
  const folders: string[] = []
  const remember = (cell: EngrammaCell, n: Note, scope: 'agent' | 'user') => cell.put({ body: n.body, tags: [n.tier], source: SOURCE + ':' + digest, confidence: n.confidence, status: 'quarantined',
    createdAt: n.createdAt, ...(n.validFrom ? { validFrom: n.validFrom } : {}), ...(n.validTo ? { validTo: n.validTo } : {}),
    extensions: { 'x-homun': { tier: n.tier, scope } } })
  // Every note is born waiting and becomes active only once everything else is in place.
  // Those that came from outside keep waiting for the person.
  const waiting: Array<{ cell: EngrammaCell; id: string }> = []
  const shared: string[] = []
  const common = await userCell(null)
  let kept: Awaited<ReturnType<typeof keepFiles>> | undefined
  try {
    const talks = new Map<string, Said[]>()
    for (const c of m.chats) talks.set(c.of, await copy.chat(c))
    kept = await keepFiles(copy.root, m.files, ids, m.createdAt.slice(0, 10))
    for (const b of bots) {
      const id = ids.get(b.key)!
      stage(id)
      const cell = await botCellByUser(id)
      for (const n of b.notes) {
        const saved = await remember(cell, n, 'agent')
        if (saved.body !== n.body) throw Error('Note not saved')
        if (n.confidence !== 'external') waiting.push({ cell, id: saved.id })
      }
    }
    const items: LibraryItem[] = []
    for (const d of m.documents) {
      const data = await copy.document(d)
      const id = newLibraryId()
      const dir = libraryItemDir(id)
      mkdirSync(dir)
      folders.push(dir)
      await writeFile(join(dir, d.kind === 'document' ? 'v1.md' : d.kind === 'file' ? d.name! : d.chart === 'mermaid' ? 'diagram.mmd' : 'spec.json'), data, { flag: 'wx' })
      if (d.chart === 'vega-lite') {
        const spec = validateVegaLiteSpec(data.toString('utf8'))
        if (!spec.ok) throw Error('Invalid chart')
        await writeFile(join(dir, 'chart.svg'), await renderVegaLiteSvg(spec.spec), { flag: 'wx' })
      }
      items.push({ id, kind: d.kind, title: d.title, authorAgentId: ids.get(d.bot ?? m.bots[0]!.key)!, createdAt: d.createdAt, updatedAt: d.updatedAt, pinned: d.pinned,
        // The file cannot vouch for itself: its texts count as outside data.
        tainted: true, currentVersion: 1, chartKind: d.chart ?? null, fileName: d.name ?? null, fileSha256: d.kind === 'file' ? d.sha256 : null,
        fileSize: d.kind === 'file' ? d.bytes : null, fileMime: d.name ? mimeOf(d.name) : null, archived: d.archived })
    }
    const known = new Map((await listAll(common, { status: ['active', 'quarantined'] })).map(n => [n.body, n]))
    for (const n of m.shared) {
      const prior = known.get(n.body)
      const note = prior ?? await remember(common, n, 'user')
      if (!prior) { shared.push(note.id); known.set(n.body, note) }
      // Left by an interrupted import of this same copy: finish it. Anything else waiting stays the person's choice.
      if (n.confidence !== 'external' && note.confidence !== 'external' && note.status === 'quarantined' && note.source === SOURCE + ':' + digest) waiting.push({ cell: common, id: note.id })
    }
    deliveryTransaction(db(), () => {
      for (const b of bots) {
        const id = ids.get(b.key)!
        createAgent(b.name, b.instructions, { id, section: b.section })
        if (b.avatar) updateAgent(id, { avatar: b.avatar })
        setSetting('approvals.bot.' + id, 'ask')
        if (db().prepare('UPDATE agents SET role_key=? WHERE id=?').run(sha(digest + b.key), id).changes !== 1) throw Error('Missing role')
        for (const r of b.routines) createRoutine(id, r.title, r.prompt, r.schedule, { enabled: 0, provenance: 'template', description: r.description,
          timezone: r.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone, ...(r.trigger ? { trigger: r.trigger } : {}) })
        const said = talks.get(b.key)
        if (said) {
          restoreChat(id, said)
          enqueueStoryBackfill(db(), id, Date.now(), true)
        }
        markEmbedDirtyFor(db(), id)
        retire(id)
      }
      const names = new Map(m.bots.map(b => [b.key, b.name]))
      for (const [i, s] of m.squads.entries()) {
        const team = createGroup(s.name, s.description, 'user', s.members.map(k => ids.get(k)!), ids.get(s.coordinator)!)
        updateGroup(team.id, { autonomy: 'ask', icon: s.icon ?? null, color: s.color ?? null })
        restoreTeamChat(team.id, talks.get('s' + (i + 1)) ?? [], ids, names)
      }
      for (const item of items) insertLibraryItem(item)
      kept!.commit()
    })
  } catch (e) {
    await kept?.drop()
    for (const dir of folders) rmSync(dir, { recursive: true, force: true })
    for (const id of shared) await common.purge(id, 'failed copy import')
    await cleanup()
    throw e
  }
  // From here a crash loses nothing: what is left waits in Memory for a confirmation.
  let left = [...m.shared, ...bots.flatMap(b => b.notes)].filter(n => n.confidence === 'external').length
  for (const n of waiting) await n.cell.confirm(n.id).catch(() => { left++ })
  return { status: 'created', waiting: left, ...(await landNow() ? {} : { filesLater: true }) }
}

export const importCopy = (folder: string, digest: string) => serial(() => install(folder, digest))
