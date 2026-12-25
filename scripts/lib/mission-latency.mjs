// Offline observer. The fixture, not the model or the mere presence of a
// citation, determines correctness. Never store message content in the report.
export function missionLatency(matches) {
  let family = null
  let started = null
  let current = null
  let lastTime = null
  let firstResponseMs = null
  let reviewMs = null
  let validMs = null
  let validVersion = null
  let closedMs = null
  let state = 'unobserved'
  const valid = new Map()
  const report = () => ({family, state, firstResponseMs, reviewMs, validMs, validVersion, closedMs})
  function observe(row, at, acceptance = null) {
    const m = row.mission
    if (family === null) {
      if (m.previous != null) throw Error('Missing family start')
      family = m.root
      started = row.createdAt
    } else if (m.root !== current && m.previous !== current) throw Error('Unrelated revision')
    current = m.root
    state = m.state
    closedMs = null
    if (!Number.isSafeInteger(started) || !Number.isSafeInteger(at) || at < started || at < lastTime) {
      state = 'invalid-clock'
      return report()
    }
    lastTime = at
    const elapsed = at - started
    if (m.version && m.result) firstResponseMs ??= elapsed
    if (m.state === 'review' && m.version && m.result && !m.citationMissing && !m.excerptMissing) {
      reviewMs ??= elapsed
      if (matches(m.result)) {
        if (!valid.has(m.version)) valid.set(m.version, at)
        validMs ??= elapsed
        validVersion ??= m.version
      }
    }
    if (m.state === 'accepted' && valid.has(m.version) && acceptance?.version === m.version &&
        acceptance.root === m.root && Number.isSafeInteger(acceptance.at) &&
        acceptance.at >= valid.get(m.version) && acceptance.at <= at) closedMs = acceptance.at - started
    return report()
  }
  return { observe, report }
}
