// Summarize only the most recent UI process that acquired the single-instance lock.
// Never print log text, timestamps, session identifiers, paths or process details.
import { closeSync, openSync, readSync, fstatSync } from 'node:fs'
import { join } from 'node:path'

// Bound unfinished lines before decoding. A stream of bytes without LF
// must never turn into an equally large string or a plausible event suffix.
function* lines(dir, skipped) {
  const block = Buffer.alloc(65536)
  const line = Buffer.alloc(16384)
  for (const name of ['main.log.1', 'main.log']) {
    let fd
    try {
      fd = openSync(join(dir, name), 'r')
    } catch (error) {
      if (name === 'main.log.1' && error.code === 'ENOENT') continue
      throw error
    }
    try {
      const file = fstatSync(fd)
      if (!file.isFile()) throw Error()
      let remaining = file.size
      let length = 0
      while (remaining > 0) {
        const size = readSync(fd, block, 0, Math.min(remaining, block.length), null)
        if (!size) { skipped.shortRead++; break }
        remaining -= size
        for (let i = 0; i < size; i++) {
          if (block[i] === 10) {
            if (length <= line.length) yield line.toString('utf8', 0, length)
            else skipped.oversized++
            length = 0
          } else if (length < line.length) line[length++] = block[i]
          else length = line.length + 1
        }
      }
      if (length) skipped.partial++
    } finally { closeSync(fd) }
  }
}

function report(dir) {
  const pending = new Set()
  const skipped = { partial:0, oversized:0, malformed:0, evicted:0, extraSteps:0, shortRead:0 }
  let owner, session
  for (const line of lines(dir, skipped)) {
    const match = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z ([a-z-]+) (.*)session=([a-f0-9-]{36})$/.exec(line)
    if (!match) { skipped.malformed++; continue }
    const [, event, fields, id] = match
    if (event === 'boot' && fields.endsWith(' mode=ui ')) {
      if (pending.size >= 32) {
        pending.delete(pending.values().next().value)
        skipped.evicted++
      }
      pending.add(id)
    }
    if (event === 'lock-denied') pending.delete(id)
    if (event === 'lock') {
      owner = pending.delete(id) ? id : undefined
      session = owner ? { renderer:'unknown', engine:'unknown', faults:0, connectionsFailed:0, steps:[] } : undefined
    }
    if (owner !== id || !session || session.quit) continue
    if (event === 'csp-block') {
      const match = /^category=((?:script|style)-src(?:-elem|-attr)?|(?:default|img|font|connect|worker|object|frame|media|manifest)-src|base-uri|other) $/.exec(fields)
      if (!match) skipped.malformed++
      else {
        session.cspBlocks ??= []
        if (!session.cspBlocks.includes(match[1])) session.cspBlocks.push(match[1])
      }
    }
    if (event === 'renderer-watchdog') {
      const step = /^step=(reload|recreate|stop) reason=(no-first-paint|did-fail-load|render-process-gone) ms=(\d{1,10}) $/.exec(fields)
      if (!step) skipped.malformed++
      else if (session.steps.length >= 3) skipped.extraSteps++
      else session.steps.push({ action:step[1], reason:step[2], ms:Number(step[3]) })
      session.renderer = 'unconfirmed'
    }
    if (event === 'render-process-gone' || (event === 'did-fail-load' && fields.includes(' main=true '))) {
      session.faults++
      session.renderer = 'unconfirmed'
    }
    if ((event === 'renderer-ready' || event === 'renderer-remounted') && /^ms=\d{1,10} (?:frame=0 )?$/.test(fields)) {
      session.renderer = fields.includes('frame=0') ? 'mounted-without-frame'
        : session.faults || session.steps.length ? 'recovered' : 'ready'
    }
    if (event === 'daemon-connect-start') session.engine = 'connecting'
    if (event === 'daemon-connect-failed') {
      session.connectionsFailed++
      session.engine = 'unconfirmed'
      session.failure = / reason=(rejected|startup-timeout|handshake-timeout) $/.exec(fields)?.[1] ?? 'unavailable'
    }
    if (event === 'daemon-connected') session.engine = session.connectionsFailed ? 'reconnected' : 'connected'
    if (event === 'quit') session.quit = true
  }
  const result = session ?? { session:'unknown' }
  if (Object.values(skipped).some(Boolean)) result.skipped = skipped
  return result
}

try {
  console.log(JSON.stringify(report(process.argv[2])))
} catch {
  console.error('Session unavailable. Expected a readable folder containing main.log.')
  process.exitCode = 1
}
