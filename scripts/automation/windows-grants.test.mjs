import test from 'node:test'
import assert from 'node:assert/strict'
import { verifyGrants, seedRevocation } from './windows-grants.mjs'


const GOOD = { tool: 'mcp__keep__*', target: '*', scope: 'readOnly' };
const SECRET = 'acct-42/vault-k9';
const grants = (list) => ({ grantsList: async () => { return list; } });
const rejectsQuietly = async (list) => {
  const err = await verifyGrants(grants(list)).then(() => null, (e) => e);
  assert.ok(err instanceof Error, 'expected a rejection');
  assert.ok(!`${err.message}|${err.stack}|${Object.values(err).join('|')}`.includes(SECRET), 'target value leaked');
};
const bad = (name, ...lists) => test(`rejects ${name} without leaking the target`, async () => { for (const l of lists) await rejectsQuietly(l); });

test('accepts exactly one standing read-only grant from grantsList()', async () => {
  await verifyGrants(grants([GOOD]));
});
bad('a missing grant', []);
bad('a resurrected revoked grant', [GOOD, { tool: 'mcp__gone__*', target: SECRET, scope: 'readOnly' }], [{ tool: 'mcp__gone__*', target: SECRET, scope: 'readOnly' }]);
bad('broadening', [{ ...GOOD, scope: 'write' }], [{ ...GOOD, tool: 'mcp__*' }], [{ ...GOOD, target: SECRET }]);
bad('a duplicated standing grant', [GOOD, { ...GOOD }]);
bad('an unrelated extra grant', [GOOD, { tool: 'mcp__other__*', target: '*', scope: 'readOnly' }]);
bad('a malformed list', { grants: [GOOD] }, null);
test('rejects malformed grants without leaking the target', async () => {
  for (const g of [null, 'mcp__keep__*', 7, [], {}, { ...GOOD, scope: undefined }, { ...GOOD, target: SECRET, scope: true }]) await rejectsQuietly([g]);
});
bad('a scoped or expiring replacement', [{ ...GOOD, agentId: 'other' }], [{ ...GOOD, expiresAt: 123 }])
test('verifies both grants before revoking the correct row and checks the result', async () => {
  for (const ignore of [true, false]) {
    const rows = []
    const session = { async rpc(call) {
      if (call === 'grantsList()') return [...rows].reverse()
      if (call === 'grantServerReads("keep")') rows.push({ ...GOOD, id: 7 })
      else if (call === 'grantServerReads("gone")') rows.push({ ...GOOD, tool: 'mcp__gone__*', id: 12 })
      else if (call === 'grantRevoke(12)') {
        if (!ignore) rows.pop()
      } else assert.fail('Unexpected permission RPC')
      return { ok: true }
    } }
    if (ignore) await assert.rejects(seedRevocation(session), /Unexpected permissions/)
    else await seedRevocation(session)
  }
})
