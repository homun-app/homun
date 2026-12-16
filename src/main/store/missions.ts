import { coordinatorRoute } from './mission-route'
import { productErrors } from './mission-quality'
import { compareDelivery } from './mission-comparison'
import { checkedDocument } from './mission-document'
import { checkSources, storedSources } from './mission-sources'
import type { MissionCommand, MissionCharge, MissionInfo, MissionSource, MissionSourceInput } from '../../shared/types/groups'
import { db } from './db'
import { enqueueJob } from './jobs'
import { deliveryTransaction } from './delivery'
import { groupMemberIds, addGroupMessage, getGroup, getGroupMessage, scheduleTurnsForMessage } from './groups'

interface MissionRow {
  root: number
  group_id: number
  coordinator: string
  citation: string | null
  excerpt: string | null
  document: string | null
  sources: string | null
  proposal_route: string | null
  plan: string | null
  criteria: string
  feedback: string | null
  revision_targets: string | null
  family: number
  previous: number | null
  state: 'planning' | 'open' | 'paused' | 'accepted' | 'cancelled' | 'revised'
  approved_message: number | null
}

function containsContent(delivery: string, sources: MissionSource[]): boolean {
  // An exact excerpt may itself be the requested deliverable. Bare labels cannot be.
  return /[\p{L}\p{N}\p{S}]/u.test(sources.reduce((text, source) =>
    text.replaceAll('[' + source.citation + ']', ' '), delivery.normalize('NFC')))
}

// Only offer the last post, never search backwards past a handoff or a reply.
// A completed turn establishes provenance, not intent. Only the user can
// decide that an unmarked answer is a draft worth reviewing.
function draftCandidate(m: MissionRow, sources: MissionSource[], delegations: MissionInfo['delegations']) {
  const post = db().prepare(`SELECT * FROM group_messages WHERE group_id=? AND root_id=?
    ORDER BY id DESC LIMIT 1`).get(m.group_id, m.root)
  if (!post || post.author_kind !== 'agent' || post.author_id !== m.coordinator || post.summary ||
      post.automatic || !post.depth || delegations.some(d => d.message === post.id)) return
  const text = String(post.text)
  if (/(?:^|\s)@\S/u.test(text) || !containsContent(text, sources)) return
  if (post.reply_to !== null) {
    const parent = getGroupMessage(Number(post.reply_to))
    if (parent?.group_id !== m.group_id || parent.root_id !== m.root) return
  }
  const turn = db().prepare(`SELECT t.outcome, t.started_at, t.ended_at FROM group_turns t
    JOIN group_messages src ON src.id=t.source_message_id AND src.group_id=t.group_id
    JOIN groups g ON g.id=t.group_id AND g.coordinator_id=t.member_id
    WHERE t.group_id=? AND src.root_id=? AND t.member_id=?
    ORDER BY t.rowid DESC LIMIT 1`).get(m.group_id, m.root, m.coordinator)
  if (turn?.outcome !== 'SENT' || turn.started_at == null || turn.ended_at == null ||
      Number(post.created_at) < Number(turn.started_at) || Number(post.created_at) > Number(turn.ended_at)) return
  return { message: Number(post.id), text }
}

function describe(m: MissionRow): MissionInfo {
  // A correction must keep pointing to the draft actually reviewed, even if a
  // delayed summary arrives later. Legacy attempts have no review record.
  const revision = m.state === 'revised' ? db().prepare(
    "SELECT version, checks FROM mission_reviews WHERE root=? AND decision='revised'"
  ).get(m.root) : undefined
  const result = db().prepare(`SELECT id, text FROM group_messages WHERE group_id=? AND root_id=?
    AND author_kind='agent' AND author_id=? AND summary=1 AND (? IS NULL OR id=?) ORDER BY id DESC LIMIT 1`)
    .get(m.group_id, m.root, m.coordinator, revision?.version ?? null, revision?.version ?? null)
  const work = db().prepare(`SELECT count(*) AS pending FROM jobs WHERE status IN ('queued','leased')
    AND json_extract(payload_json,'$.missionId')=?`).get(m.root)!
  // The unique usage_id link is the accounting boundary. Never infer
  // ownership from a bot or time window, even for simultaneous missions.
  const charges = db().prepare(`SELECT r.root, u.source, u.agent_id AS agent, u.provider_id AS provider, u.model,
    count(*) AS calls, count(*)-count(u.cost_usd) AS unknown, sum(u.cost_usd) AS cost,
    sum(u.input) AS input, sum(u.output) AS output, sum(u.cache_read) AS cacheRead, sum(u.cache_write) AS cacheWrite
    FROM team_missions r JOIN mission_usage l ON l.root=r.root JOIN model_usage u ON u.id=l.usage_id
    WHERE r.family=? AND r.root<=? GROUP BY r.root, u.source, u.agent_id, u.provider_id, u.model
    ORDER BY r.root, min(u.id)`).all(m.family, m.root) as unknown as MissionCharge[]
  const delegations = db().prepare(`SELECT member, message, expires, status FROM mission_delegations
    WHERE root=? ORDER BY message,member`).all(m.root) as unknown as MissionInfo['delegations']
  for (const d of delegations) if (d.status === 'pending' && !work.pending) d.status = 'interrupted'
  const sources = checkSources(m, result ? String(result.text) : null)
  const citationMissing = sources.some(s => s.citationMissing)
  const excerptMissing = sources.some(s => s.excerptMissing)
  const version = Number(result?.id ?? 0)
  const attempts = db().prepare('SELECT count(*) AS n FROM team_missions WHERE family=? AND root<=?').get(m.family, m.root)!
  const inspection = version ? db().prepare('SELECT report FROM mission_quality WHERE root=? AND version=?').get(m.root, version) : null
  // Once the user requests independent checks, a replacement draft must
  // be checked too. Scheduling remains an explicit decision on each version.
  const needsInspection = !inspection && !!db().prepare(`SELECT 1 FROM mission_quality q
    JOIN team_missions m ON m.root=q.root WHERE m.family=? AND m.root<=? LIMIT 1`).get(m.family, m.root)
  const errors = inspection && (inspection.report || !work.pending) ? productErrors(String(result?.text ?? ''), sources) : []
  const quality: MissionInfo['quality'] = !inspection ? null : inspection.report ? JSON.parse(String(inspection.report))
    : { mode: work.pending ? 'pending' : 'failed', checks: errors }
  const criteria: string[] = JSON.parse(m.criteria)
  const delivery = String(result?.text ?? '')
  const hasContent = containsContent(delivery, sources)
  const decisions = inspection ? db().prepare(`SELECT criterion, kind, evidence, reason, decided_at AS decidedAt
    FROM mission_decisions WHERE root=? AND version=? ORDER BY criterion`).all(m.root, version) as unknown as MissionInfo['decisions'] : []
  const requiredDecisions = criteria.map((_, i) => {
    if (!quality || decisions.some(d => d.criterion === i) || errors.some(e => e.criterion === i)) return null
    const check = quality.checks.find(c => c.criterion === i)
    if (quality.mode === 'failed' || check?.status === 'uncertain') return 'manual' as const
    return quality.mode === 'model' && check?.status === 'issue' ? 'dispute' as const : null
  })
  const revisionTargets: number[] | null = m.revision_targets ? JSON.parse(m.revision_targets) : null
  // Pin both sides to their reviewed message IDs. Do not substitute late summaries.
  const prior = m.previous && result ? db().prepare(`SELECT r.version, r.checks, msg.text
    FROM team_missions p JOIN mission_reviews r ON r.root=p.root AND r.decision='revised'
    JOIN group_messages msg ON msg.id=r.version AND msg.root_id=p.root AND msg.group_id=p.group_id
      AND msg.summary=1 AND msg.author_kind='agent' AND msg.author_id=p.coordinator
    WHERE p.root=? AND p.group_id=? AND p.family=?`).get(m.previous, m.group_id, m.family) : null
  const comparison = prior ? { version: Number(prior.version),
    ...compareDelivery(String(prior.text), String(result!.text), sources, JSON.parse(String(prior.checks)), revisionTargets) } : null
  const state = m.state === 'accepted' && m.approved_message !== version ? 'open' : m.state
  return {
    specialistCount: groupMemberIds(m.group_id, m.root).filter(id => id !== m.coordinator).length,
    // Original delivery plus at most two explicitly requested corrections.
    correctionsLeft: Math.max(0, 3 - Number(attempts.n)), quality, needsInspection,
    revisionTargets, comparison,
    candidate: m.state === 'open' && !work.pending && !result ? draftCandidate(m, sources, delegations) : undefined,
    reviewedCriteria: revision ? JSON.parse(String(revision.checks)) : null,
    sources, document: sources[0]?.document ?? null,
    citation: sources[0]?.citation ?? null, citationMissing, excerpt: sources[0]?.excerpt ?? null, excerptMissing,
    ...(state === 'planning' && !/^[a-f0-9]{64}$/.test(m.proposal_route ?? '') ? { unboundPlan: true } : {}),
    plan: m.plan, feedback: m.feedback, root: m.root, coordinator: m.coordinator, criteria, decisions, requiredDecisions, previous: m.previous,
    state: state === 'planning' ? (work.pending ? 'planning' : 'plan-review') : state !== 'open' ? state : work.pending ? 'working' : version && hasContent && !citationMissing && !excerptMissing ? 'review' : 'incomplete',
    version, result: result ? String(result.text) : null,
    charges, delegations,
    calls: charges.reduce((sum,c) => sum + c.calls, 0),
    unknown: charges.reduce((sum,c) => sum + c.unknown, 0),
    cost: charges.some(c => c.cost !== null) ? charges.reduce((sum,c) => sum + (c.cost ?? 0), 0) : null
  }
}

export function teamMissions(group: number): Map<number, MissionInfo> {
  const rows = db().prepare('SELECT * FROM team_missions WHERE group_id=?').all(group) as unknown as MissionRow[]
  return new Map(rows.map(m => [m.root, describe(m)]))
}

function required(value: unknown, limit: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) throw new Error('Invalid mission input')
  return value.trim()
}

/** Only local UI commands may change the review. No permissions are granted. */
export function missionCommand(group: number, cmd: MissionCommand): number {
  return deliveryTransaction(db(), () => {
    const team = getGroup(group)
    if (!team?.coordinator_id || team.deleted_at !== null || team.archived_at !== null) throw new Error('Team unavailable')
    const start = (objective: string, criteria: string[], requestedPlan?: string, previous?: MissionRow, feedback?: string, targets?: number[]) => {
      if (!Array.isArray(criteria) || !criteria.length || criteria.length > 8) throw new Error('Invalid criteria')
      const plan = requestedPlan === undefined ? previous?.plan ?? null
        : requestedPlan === '' ? null : required(requestedPlan, 1500)
      let sources: MissionSource[] = []
      if (previous) sources = storedSources(previous)
      else if (cmd.action === 'start' || cmd.action === 'propose') {
        const legacy = cmd.citation !== undefined || cmd.excerpt !== undefined || cmd.documentToken !== undefined
        if (legacy && cmd.sources !== undefined) throw Error('Ambiguous sources')
        const inputs: MissionSourceInput[] = legacy ? [{criterion: null, citation: cmd.citation!, excerpt: cmd.excerpt, documentToken: cmd.documentToken}]
          : cmd.sources === undefined ? [] : cmd.sources
        if (!Array.isArray(inputs) || inputs.length > 16) throw Error('Invalid sources')
        for (const { criterion, citation: label, excerpt: text, documentToken } of inputs) {
          if (criterion !== null && (!Number.isInteger(criterion) || criterion < 0 || criterion >= criteria.length)) throw Error('Invalid criterion')
          const citation = required(label, 120).normalize('NFC')
          const excerpt = text === undefined ? null : required(text, 300).normalize('NFC')
          if (/[\[\]\p{Cc}]/u.test(citation) || (excerpt && /\p{Cc}/u.test(excerpt))) throw Error('Invalid source')
          const document = documentToken === undefined ? null : checkedDocument(documentToken, group, citation, excerpt)
          sources.push({ criterion, citation, excerpt, document })
        }
      }
      const checks = criteria.map(c => required(c, 300))
      const message = addGroupMessage({
        groupId: group, authorKind: 'user', authorId: null, authorName: 'user', text: required(objective, 4000)
      })
      db().prepare('INSERT INTO team_missions(root,group_id,coordinator,criteria,plan,sources,previous,feedback,family,revision_targets) VALUES(?,?,?,?,?,?,?,?,?,?)')
        .run(message.id, group, team.coordinator_id!, JSON.stringify(checks), plan, JSON.stringify(sources), previous?.root ?? null, feedback ?? null, previous?.family ?? message.id, targets ? JSON.stringify(targets) : null)
      if (previous) {
        if (previous.proposal_route) {
          if (previous.proposal_route !== coordinatorRoute(previous.coordinator)) throw Error('Mission model changed')
          db().prepare('UPDATE team_missions SET proposal_route=? WHERE root=?').run(previous.proposal_route, message.id)
        }
        if (previous.coordinator !== team.coordinator_id) throw new Error('Coordinator changed')
        db().prepare(`INSERT INTO mission_specialists(root,group_id,member)
          SELECT ?,group_id,member FROM mission_specialists WHERE root=? AND group_id=?`).run(message.id, previous.root, group)
      } else if (cmd.action === 'start' || cmd.action === 'propose') {
        if (cmd.allowSpecialists !== undefined && typeof cmd.allowSpecialists !== 'boolean') throw new Error('Invalid delegation choice')
        if (cmd.allowSpecialists !== false) db().prepare(`INSERT INTO mission_specialists(root,group_id,member)
          SELECT ?,group_id,agent_id FROM group_members WHERE group_id=? AND agent_id<>?`).run(message.id, group, team.coordinator_id!)
      }
      if (cmd.action === 'propose') {
        const route = coordinatorRoute(team.coordinator_id!)
        // Keep an unconfigured team’s brief durable, but never dispatch an unbound proposal.
        db().prepare("UPDATE team_missions SET state='planning', proposal_route=? WHERE root=?").run(route, message.id)
        const now = Date.now()
        if (!enqueueJob(db(), { kind: 'mission-plan', agentId: team.coordinator_id!, now, runAt: now,
          payload: { missionId: message.id } })) throw Error('Coordinator unavailable')
        return message.id
      }
      const scheduled = scheduleTurnsForMessage(message, () => undefined)
      if (!scheduled.jobs.length) throw new Error('Team cannot start this mission')
      return message.id
    }
    if (cmd.action === 'propose') return start(cmd.objective, cmd.criteria)
    if (cmd.action === 'start') return start(cmd.objective, cmd.criteria, cmd.plan)
    const row = db().prepare('SELECT * FROM team_missions WHERE root=? AND group_id=?').get(cmd.root, group) as unknown as MissionRow | undefined
    if (!row) throw new Error('Unknown mission')
    const info = describe(row)
    const set = (next: MissionRow['state'], approved: number | null = null) =>
      db().prepare('UPDATE team_missions SET state=?,approved_message=?,reviewed_at=? WHERE root=?')
        .run(next, approved, Date.now(), row.root)
    const record = (decision: 'accepted' | 'revised', checks: boolean[]) => {
      if (!Array.isArray(checks) || checks.length !== info.criteria.length ||
          !info.criteria.every((_, i) => typeof checks[i] === 'boolean')) throw new Error('Invalid criterion checks')
      if (!info.version && checks.some(Boolean)) throw new Error('No delivery to review')
      db().prepare('INSERT INTO mission_reviews(root,version,decision,checks,reviewed_at) VALUES(?,?,?,?,?)')
        .run(row.root, info.version, decision, JSON.stringify(checks), Date.now())
    }
    const issues = info.quality?.checks.filter(c => c.status === 'issue' && !info.decisions.some(d => d.criterion === c.criterion)) ?? []
    if (cmd.action === 'recover' && info.candidate && info.candidate.message === cmd.message) {
      // describe() revalidated the preview under BEGIN IMMEDIATE. Keep the
      // immutable message ID as the version, without posting or scheduling.
      const saved = db().prepare(`UPDATE group_messages SET summary=1 WHERE id=? AND group_id=? AND root_id=?
        AND author_kind='agent' AND author_id=? AND summary=0`).run(cmd.message, group, row.root, row.coordinator)
      if (saved.changes !== 1) throw Error('Mission changed')
    } else if (cmd.action === 'resolve-check' && info.state === 'review' && cmd.version === info.version &&
        Number.isInteger(cmd.criterion) && info.requiredDecisions[cmd.criterion]) {
      const evidence = required(cmd.evidence, 300)
      if (!info.result?.includes(evidence)) throw Error('Quote the current delivery')
      // Seal an interrupted job before recording the manual decision. Late results cannot replace it.
      db().prepare('UPDATE mission_quality SET report=? WHERE root=? AND version=? AND report IS NULL')
        .run(JSON.stringify(info.quality), row.root, info.version)
      db().prepare(`INSERT INTO mission_decisions(root,version,criterion,kind,evidence,reason,decided_at)
        VALUES(?,?,?,?,?,?,?)`).run(row.root, info.version, cmd.criterion, info.requiredDecisions[cmd.criterion]!,
          evidence, required(cmd.reason, 400), Date.now())
    } else if (cmd.action === 'inspect' && info.state === 'review' && cmd.version === info.version &&
        !info.quality && row.coordinator === team.coordinator_id) {
      db().prepare('INSERT INTO mission_quality(root, version) VALUES(?,?)').run(row.root, info.version)
      const now = Date.now()
      if (!enqueueJob(db(), { kind: 'mission-quality', agentId: row.coordinator, now, runAt: now,
        payload: { missionId: row.root, version: info.version } })) throw Error('Reviewer unavailable')
    } else if (cmd.action === 'confirm-plan' && info.state === 'plan-review' && row.coordinator === team.coordinator_id) {
      if (!row.proposal_route || row.proposal_route !== coordinatorRoute(row.coordinator)) throw Error('Mission model changed')
      const plan = required(cmd.plan, 1500)
      db().prepare("UPDATE team_missions SET plan=?, state='open' WHERE root=?").run(plan, row.root)
      const message = getGroupMessage(row.root)
      if (!message || !scheduleTurnsForMessage(message, () => undefined).jobs.length) throw Error('No coordinator turn')
    } else if (cmd.action === 'pause' && info.state === 'working') set('paused')
    else if (cmd.action === 'resume' && info.state === 'paused') set('open')
    else if (cmd.action === 'cancel' && ['working', 'paused', 'review', 'incomplete', 'plan-review'].includes(info.state)) {
      if (db().prepare("SELECT 1 FROM jobs WHERE status='leased' AND json_extract(payload_json,'$.missionId')=?").get(row.root)) {
        throw new Error('Pause and wait for active work before cancelling')
      }
      db().prepare(`UPDATE group_turns SET outcome='CANCELLED', ended_at=? WHERE outcome IS NULL AND nonce IN
        (SELECT json_extract(payload_json,'$.nonce') FROM jobs WHERE status='queued' AND json_extract(payload_json,'$.missionId')=?)`).run(Date.now(), row.root)
      db().prepare("UPDATE jobs SET status='failed',last_error='mission cancelled' WHERE status='queued' AND json_extract(payload_json,'$.missionId')=?").run(row.root)
      set('cancelled')
    } else if (cmd.action === 'approve' && !info.needsInspection && !info.requiredDecisions.some(Boolean) && !issues.length && info.state === 'review' && cmd.version === info.version &&
      Array.isArray(cmd.checked) && cmd.checked.length === info.criteria.length && info.criteria.every((_, i) => cmd.checked[i] === true)) {
      if (info.comparison?.needsReview && cmd.comparedVersion !== info.comparison.version) {
        throw Error('Review the changes to the previous delivery')
      }
      if (cmd.documentTokens !== undefined && (!Array.isArray(cmd.documentTokens) || cmd.documentTokens.length !== info.sources.length)) {
        throw Error('Invalid document checks')
      }
      info.sources.forEach((source, i) => {
        if (!source.document) return
        const token = cmd.documentTokens?.[i] ?? (info.sources.length === 1 ? cmd.documentToken : undefined)
        const verified = checkedDocument(token ?? '', group, source.citation, source.excerpt, row.root, info.version)
        if (verified.sha256 !== source.document.sha256) throw Error('Original document changed')
      })
      record('accepted', cmd.checked)
      set('accepted', info.version)
    } else if (cmd.action === 'revise' && ['review','incomplete'].includes(info.state) && cmd.version === info.version) {
      // Preserve the full contract, even when only part of the draft needs work.
      if (!info.correctionsLeft) throw Error('Correction limit reached')
      const targets = cmd.targets
      if (issues.some(c => cmd.checked?.[c.criterion] || !targets?.includes(c.criterion))) throw Error('Resolve review findings')
      if (targets !== undefined) {
        if (!info.result || !Array.isArray(targets) || !targets.length || targets.length > info.criteria.length ||
            new Set(targets).size !== targets.length || targets.some(i => cmd.checked?.[i]) ||
            Array.from(targets).some(i => !Number.isInteger(i) || i < 0 || i >= info.criteria.length) ||
            info.sources.some(s => s.criterion !== null && (s.citationMissing || s.excerptMissing) && !targets.includes(s.criterion))) {
          throw new Error('Invalid revision targets')
        }
      }
      const feedback = targets && cmd.feedback === '' ? undefined : required(cmd.feedback, 1000)
      const original = getGroupMessage(row.root)!
      record('revised', cmd.checked === undefined ? info.criteria.map(() => false) : cmd.checked)
      set('revised')
      return start(original.text, info.criteria, cmd.plan, row, feedback, targets)
    } else throw new Error('Mission changed or missing checks')
    return row.root
  })
}
