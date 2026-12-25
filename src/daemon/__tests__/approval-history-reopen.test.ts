import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { expect, it, vi } from 'vitest';
import { TEST_TMP_BASE } from '../../test-tmp';
import type { JobWorker } from '../worker';

const mocks = vi.hoisted(() => ({ executeTool: vi.fn() }));

// Only the tool boundary is mocked; the permission gate and the local
// draft:send RPC (explicit user consent, distinct from approvals:resolve) stay real.
vi.mock('../../main/agent/tools', () => ({ executeTool: mocks.executeTool, toolDefs: [] }));

type Store = typeof import('../../main/store/db');
type Delivery = typeof import('../../main/store/delivery');
type DraftApi = ReturnType<typeof import('../api/draft').draftMethods>;

type Handles = { binding: (tool: string, agent: string) => object; connection: DatabaseSync; store: Store; delivery: Delivery; api: DraftApi };
type Via = { tool: string; args: { to: string; subject: string; body: string } };
type DraftMeta = {
  status?: string;
  requestRoot?: number;
  dispatchPending?: boolean;
  sendResult?: unknown;
  message?: { via?: Via };
};

// Fresh modules plus a fresh connection to the same data directory.
async function open(dir: string): Promise<Handles> {
  vi.resetModules();
  const store = await import('../../main/store/db');
  store.setDataDir(dir);
  const connection = store.db();
  const { bindDraft, readDraftServers } = await import('../../main/mcp/draft-route')
  if (!readDraftServers().length) store.setSetting('mcp.servers', [{id:'gmail', name:'gmail', enabled:true, transport:'stdio', draftRevision:'A'}])
  const binding = (tool:string, agent:string) => bindDraft(readDraftServers(),tool,agent)
  const delivery = await import('../../main/store/delivery');
  const { draftMethods } = await import('../api/draft');
  const { createApiContext } = await import('../api/context');
  const api = draftMethods(createApiContext(() => {}, { poke: () => undefined } as unknown as JobWorker));
  return { connection, store, delivery, api, binding };
}

function readMeta(store: Store, agentId: string, id: number): DraftMeta {
  const entry = store.getEntries(agentId).find((e) => e.id === id);
  if (!entry) throw new Error(`missing entry ${id}`);
  return (entry.meta ?? {}) as DraftMeta;
}

function mustVia(meta: DraftMeta): Via {
  const via = meta.message?.via;
  if (!via) throw new Error('missing via');
  return via;
}

it('keeps draft:send consent outcomes durable across a connection reopen', async () => {
  const dir = mkdtempSync(join(TEST_TMP_BASE, 'approval-history-'));
  const agentId = 'agent-approval-history';
  const to = 'test@example.invalid';
  const tool = 'mcp__gmail__send_message';
  const subject = 'Trial';
  const originalBody = 'Initial trial body';
  const sentBody = 'Edited body one';
  const failedBody = 'Edited body two';

  let openHandles: Handles | undefined;
  try {
    const first = await open(dir);
    openHandles = first;

    const root = first.store
      .appendEntry({ agentId, kind: 'message', role: 'user', content: 'Prepare two drafts' })
      .id;
    const card = (): number =>
      first.store
        .appendEntry({
          agentId,
          kind: 'send-message',
          role: 'assistant',
          content: 'Trial',
          meta: {
            ...first.binding(tool, agentId), status: 'pending',
            requestRoot: root,
            message: {
              type: 'draft',
              channel: 'email',
              to,
              subject,
              body: originalBody,
              via: { tool, args: { to, subject, body: originalBody } },
            },
          },
        })
        .id;
    const sentId = card();
    const failedId = card();

    expect(mocks.executeTool).not.toHaveBeenCalled();

    // Capture dispatch-time facts inside the mock; every assertion stays outside.
    const dispatches: Array<{ agentId: string; tool: string; args: Record<string, unknown>; effect: unknown }> = [];
    const record = (calledAgentId: string, calledTool: string, calledArgs: Record<string, unknown>): void => {
      dispatches.push({
        agentId: calledAgentId,
        tool: calledTool,
        args: calledArgs,
        effect: first.delivery.effectState(
          first.connection,
          root,
          first.delivery.draftOperation(calledTool, calledArgs),
        ),
      });
    };
    mocks.executeTool
      .mockImplementationOnce((id: string, name: string, args: Record<string, unknown>, ctx: {reserveDraft: () => void}) => {
        ctx.reserveDraft()
        record(id, name, args);
        return { output: 'receipt-42', meta: { mcp: true, error: false } };
      })
      .mockImplementationOnce((id: string, name: string, args: Record<string, unknown>, ctx: {reserveDraft: () => void}) => {
        ctx.reserveDraft()
        record(id, name, args);
        throw new Error('connection lost');
      });

    const sent = await first.api['draft:send']!([agentId, sentId, sentBody, originalBody]);
    const failed = await first.api['draft:send']!([agentId, failedId, failedBody, originalBody]);

    expect(sent).toMatchObject({ ok: true });
    expect(failed).toMatchObject({ ok: false });
    expect(mocks.executeTool).toHaveBeenCalledTimes(2);
    expect(dispatches).toHaveLength(2);

    // Both dispatches carried the edited bodies and were uncertain while in flight.
    expect(dispatches[0]).toMatchObject({ agentId, tool, args: { to, subject, body: sentBody }, effect: 'uncertain' });
    expect(dispatches[1]).toMatchObject({ agentId, tool, args: { to, subject, body: failedBody }, effect: 'uncertain' });

    const checkDurable = (h: Handles): void => {
      // The original user entry survived untouched.
      const rootEntry = h.store.getEntries(agentId).find((e) => e.id === root);
      expect(rootEntry).toMatchObject({ kind: 'message', role: 'user', content: 'Prepare two drafts' });

      // Sent card: edited args persisted, linked to its root, success recorded.
      const sentMeta = readMeta(h.store, agentId, sentId);
      expect(sentMeta.status).toBe('sent');
      expect(sentMeta.requestRoot).toBe(root);
      expect(sentMeta.sendResult).toBe('receipt-42');
      expect(sentMeta.dispatchPending).not.toBeTruthy();
      const sentVia = mustVia(sentMeta);
      expect(sentVia).toEqual({ tool, args: { to, subject, body: sentBody } });
      expect(h.delivery.effectState(h.connection, root, h.delivery.draftOperation(sentVia.tool, sentVia.args))).toBe(
        'confirmed',
      );

      // Failed card: edited args persisted, error recorded, dispatch still pending.
      const failedMeta = readMeta(h.store, agentId, failedId);
      expect(failedMeta.requestRoot).toBe(root);
      expect(failedMeta.status).toBe('error');
      expect(failedMeta.dispatchPending).toBe(true);
      expect(failedMeta.sendResult).toBeUndefined();
      const failedVia = mustVia(failedMeta);
      expect(failedVia).toEqual({ tool, args: { to, subject, body: failedBody } });
      expect(h.delivery.effectState(h.connection, root, h.delivery.draftOperation(failedVia.tool, failedVia.args))).toBe(
        'uncertain',
      );

      // The pre-edit operation was never dispatched, so it has no effect record.
      const originalOperation = h.delivery.draftOperation(tool, { to, subject, body: originalBody });
      expect(h.delivery.effectState(h.connection, root, originalOperation)).not.toBe('confirmed');
      expect(h.delivery.effectState(h.connection, root, originalOperation)).not.toBe('uncertain');

      // Exactly one receipt row per dispatch, both from explicit consent clicks.
      expect(h.connection.prepare('SELECT COUNT(*) AS n FROM effect_receipts').get()).toEqual({ n: 2 });
    };

    // Close, then reopen the same directory through fresh modules and a new connection.
    first.connection.close();
    openHandles = undefined;
    const second = await open(dir);
    openHandles = second;

    expect(second.connection !== first.connection).toBe(true);
    checkDurable(second);
    expect(second.store.getEntries(agentId).filter(e=>e.kind === 'send-message').map(e=>e.meta?.manualConfirmedAt)).toEqual([expect.any(Number), expect.any(Number)]);

    // Retrying must not dispatch again or disturb the durable outcomes.
    await expect(second.api['draft:send']!([agentId, sentId, sentBody, sentBody])).rejects.toThrow();
    await expect(second.api['draft:send']!([agentId, failedId, failedBody, failedBody])).resolves.toMatchObject({
      ok: false,
    });
    expect(mocks.executeTool).toHaveBeenCalledTimes(2);
    checkDurable(second);
    expect(second.store.getEntries(agentId).filter(e=>e.kind === 'send-message').map(e=>e.meta?.manualConfirmedAt)).toEqual([expect.any(Number), expect.any(Number)]);
  } finally {
    openHandles?.connection.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

it('reconstructs identical manual sends from separate mission roots after reopening', async () => {
  mocks.executeTool.mockReset()
  const dir = mkdtempSync(join(TEST_TMP_BASE, 'mission-audit-'))
  let h = await open(dir)
  try {
    const { createGroup } = await import('../../main/store/groups')
    const { missionCommand } = await import('../../main/store/missions')
    const { inMission } = await import('../../main/store/mission-context')
    const { id: agentId } = h.store.createAgent('Chief', 'Coordinator')
    const { id: group } = createGroup('Studio', '', agentId, [], agentId)
    const tool = 'mcp__gmail__send_message'
    const args = { to: 'audit@example.invalid', subject: 'Trial', body: 'Original' }
    const body = 'Reviewed'
    const operation = h.delivery.draftOperation(tool, { ...args, body })
    // Group message IDs and transcript IDs are independent sequences.
    for (let i = 0; i < 4; i++) {
      h.store.appendEntry({ agentId, kind: 'message', role: 'user', content: 'Unrelated' })
    }
    const start = (objective: string) => {
      const root = missionCommand(group, { action: 'start', objective, criteria: ['Draft'] })
      // Supply the prepared draft at the turn boundary, inside the worker's scope.
      return inMission(root, () => {
        const requestRoot = h.store.appendEntry({ agentId, kind: 'message', role: 'user', content: objective }).id
        expect(requestRoot).not.toBe(root)
        const card = h.store.appendEntry({
          agentId, kind: 'send-message', role: 'assistant', content: 'Trial',
          meta: { ...h.binding(tool, agentId), requestRoot, status: 'pending', message: { type: 'draft', channel: 'email',
            ...args, via: { tool, args } } },
        })
        return { root, requestRoot, id: card.id }
      })
    }
    const a = start('Alpha')
    const b = start('Beta')
    const reopen = async () => {
      h.connection.close()
      h = await open(dir)
    }
    const lookup = (family: number) => {
      const rows = h.connection.prepare('SELECT root FROM team_missions WHERE group_id=? AND family=?').all(group, family)
      expect(rows).toEqual([{ root: family }])
      const entries = h.store.getEntries(agentId).filter(e => e.meta?.missionRoot === rows[0]!.root)
      const cards = entries.filter(e => e.kind === 'send-message')
      expect(cards).toHaveLength(1)
      const card = cards[0]!
      const request = entries.find(e => e.id === card.meta?.requestRoot)
      expect(request?.kind).toBe('message')
      const via = mustVia(card.meta as DraftMeta)
      return { id: card.id, requestRoot: request!.id, via, consent: card.meta?.manualConfirmedAt,
        status: card.meta?.status, pending: card.meta?.dispatchPending,
        effect: h.delivery.effectState(h.connection, request!.id, h.delivery.draftOperation(via.tool, via.args)) }
    }
    await reopen()
    expect(lookup(a.root).consent).toBeUndefined()
    expect(lookup(b.root).consent).toBeUndefined()
    expect(mocks.executeTool).not.toHaveBeenCalled()
    const attempts: unknown[] = []
    mocks.executeTool.mockImplementation((agent, name, input, ctx) => {
      ctx.reserveDraft()
      const trace = lookup(attempts.length ? b.root : a.root)
      attempts.push([agent, name, input, trace.consent, trace.effect])
      if (attempts.length === 2) throw Error('connection lost')
      return { output: 'receipt', meta: { mcp: true, error: false } }
    })
    const send = (family: number, expected: string) =>
      h.api['draft:send']!([agentId, lookup(family).id, body, expected])
    await expect(send(a.root, args.body)).resolves.toMatchObject({ ok: true })
    expect(lookup(b.root).consent).toBeUndefined()
    await expect(send(b.root, args.body)).resolves.toMatchObject({ ok: false })
    await reopen()
    const confirmed = lookup(a.root)
    const uncertain = lookup(b.root)
    for (const [i, result] of [confirmed, uncertain].entries()) {
      const source = i ? b : a
      expect(result).toMatchObject({ id: source.id, requestRoot: source.requestRoot, consent: expect.any(Number),
        via: { tool, args: { ...args, body } } })
      expect(attempts[i]).toEqual([agentId, tool, result.via.args, result.consent, 'uncertain'])
      expect(h.delivery.effectState(h.connection, source.root, operation)).toBeUndefined()
    }
    expect(confirmed).toMatchObject({ status: 'sent', effect: 'confirmed' })
    expect(uncertain).toMatchObject({ status: 'error', pending: true, effect: 'uncertain' })
    await expect(send(a.root, body)).rejects.toThrow()
    await expect(send(b.root, body)).resolves.toMatchObject({ ok: false })
    expect(mocks.executeTool).toHaveBeenCalledTimes(2)
    expect(lookup(a.root)).toEqual(confirmed)
    expect(lookup(b.root)).toEqual(uncertain)
  } finally {
    h.connection.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
