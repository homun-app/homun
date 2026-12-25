import { createHash, randomUUID } from 'node:crypto'
import { runExtraction, workerScriptPath } from '../agent/worker-runner'
import type { ExtractResult } from '../agent/file-extract'
import type { MissionDocument, DocumentCheck } from '../../shared/types/groups'

// Keep only short-lived verification receipts in memory. Document bytes, paths
// and surrounding text never enter the conversation, job payloads or database.
interface Receipt {
  group: number
  citation: string
  excerpt: string
  root: number
  version: number
  document: MissionDocument
}
const receipts = new Map<string, Receipt>()

function extract(bytes: Buffer, ext: string): Promise<ExtractResult> {
  return runExtraction(workerScriptPath(), { buf: new Uint8Array(bytes), ext, opts: {} })
}

export async function inspectMissionDocument(group: number, name: string, data: string, citation: string,
  excerpt: string, root: number, version: number, read = extract): Promise<DocumentCheck> {
  const ext = typeof name === 'string' && name.match(/\.(?:txt|md|csv|pdf|docx)$/i)?.[0].toLowerCase()
  if (!ext || name.length > 255 || /[\\/\p{Cc}]/u.test(name) || typeof data !== 'string' ||
      data.length > 6990508 || typeof excerpt !== 'string' || !excerpt.trim() || excerpt.length > 300 ||
      typeof citation !== 'string' || !citation.trim() || citation.length > 120) return { error: 'invalid' }
  const bytes = Buffer.from(data, 'base64')
  if (!bytes.length || bytes.length > 5 * 1024 ** 2 || bytes.toString('base64') !== data) return { error: 'invalid' }
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  try {
    const result = await read(bytes, ext)
    const quote = excerpt.trim().normalize('NFC')
    // A complete CSV line is more specific than an earlier substring (P vs XP).
    // Keep partial excerpts valid, including for previously recorded missions.
    const csv = ext === '.csv'
    let index = -1
    for (const [i, part] of result.parts.entries()) {
      const text = part.text.normalize('NFC')
      if (csv && text.trim() === quote) {
        index = i
        break
      }
      if (index < 0 && text.includes(quote)) {
        index = i
        if (!csv) break
      }
    }
    if (index < 0) return { error: 'missing' }
    const document: MissionDocument = { name, sha256, unit: result.unit === 'pagine' ? 'page' : 'line', position: result.first + index }
    const token = randomUUID()
    if (receipts.size >= 128) receipts.delete(receipts.keys().next().value!)
    receipts.set(token, { group, citation: citation.trim().normalize('NFC'), excerpt: quote, root, version, document })
    return { token, document }
  } catch {
    return { error: 'invalid' }
  }
}

export function checkedDocument(token: string, group: number, citation: string | null, excerpt: string | null,
  root = 0, version = 0): MissionDocument {
  const proof = receipts.get(token)
  if (!proof || proof.group !== group || proof.citation !== citation || proof.excerpt !== excerpt ||
      proof.root !== root || proof.version !== version) throw Error('Recheck the original document')
  return proof.document
}
