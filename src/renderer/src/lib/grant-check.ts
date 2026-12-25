// A lost reply can follow a committed revocation. Always verify against the store.
export async function checkGrants<T extends { id: number }>(
  client: { grantsList(): Promise<T[]>; grantRevoke(id: number): Promise<{ ok: boolean }> },
  revokeId?: number
): Promise<{ rows: T[]; error: null | 'revoke' } | { rows: null; error: 'load' }> {
  let revokeFailed = false
  if (revokeId !== undefined) {
    try { revokeFailed = !(await client.grantRevoke(revokeId)).ok }
    catch { revokeFailed = true }
  }
  try {
    const rows = await client.grantsList()
    if (revokeId !== undefined && (revokeFailed || rows.some(r => r.id === revokeId))) {
      return { rows, error: 'revoke' }
    }
    return { rows, error: null }
  } catch {
    return { rows: null, error: 'load' }
  }
}
