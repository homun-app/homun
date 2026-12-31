import assert from 'node:assert/strict'

function matches(row, slug) {
  return row?.tool === `mcp__${slug}__*` && row.target === '*' && row.scope === 'readOnly' &&
    row.agentId == null && row.expiresAt == null
}

export async function verifyGrants(api) {
  const rows = await api.grantsList()
  assert.ok(Array.isArray(rows) && rows.length === 1 && matches(rows[0], 'keep'),
    'Unexpected permissions after revocation')
}

export async function seedRevocation(session) {
  const initial = await session.rpc('grantsList()')
  assert.ok(Array.isArray(initial) && !initial.length, 'Expected a fresh preview profile')
  for (const slug of ['keep', 'gone']) {
    assert.ok((await session.rpc(`grantServerReads("${slug}")`))?.ok === true)
  }
  const both = await session.rpc('grantsList()')
  assert.ok(Array.isArray(both) && both.length === 2 && both.some(row => matches(row, 'keep')))
  const gone = both.find(row => matches(row, 'gone'))
  assert.ok(Number.isSafeInteger(gone?.id) && gone.id > 0)
  assert.ok((await session.rpc(`grantRevoke(${gone.id})`))?.ok === true)
  await checkRevocation(session)
}

export function checkRevocation(session) {
  return verifyGrants({ grantsList: () => session.rpc('grantsList()') })
}
