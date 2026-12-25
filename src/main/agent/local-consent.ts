export function grantsCurrent(required: readonly number[], live: readonly { id: number; expiresAt?: number | null }[], now: number): boolean {
  if (!Number.isFinite(now) || !required.length) return false
  const ok = (n: number): boolean => Number.isSafeInteger(n) && n > 0
  const expiry = new Map<number, number | null | undefined>()
  for (const g of live) if (ok(g.id)) expiry.set(g.id, g.expiresAt)
  return required.every(id => {
    if (!ok(id)) return false
    const e = expiry.get(id)
    return expiry.has(id) && (e == null || (Number.isFinite(e) && e > now))
  })
}
