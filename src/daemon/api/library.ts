// Le RPC della libreria delle pagine: elenco, lettura, versioni, grafici.
import * as store from '../../main/store/db'
// fase 17c (C2/C3): testi del catalogo UI — errori RPC nella lingua
// dell'interfaccia, meta.ui sui messaggi [sistema] (il testo per il modello
// resta inglese) e sulle notice
import { uiError } from '../../main/ui-language'
import { UI } from '../../shared/ui-messages'
import type { ApiContext } from './context'

export function libraryMethods(ctx: ApiContext): Record<string, (params: unknown[]) => unknown> {
  return {
    // ---- fase 14 (punti 1-5): la libreria ----
    // B4 (fase b20-bug): il terzo argomento è il filtro «Archiviati» — `true`
    // chiede SOLO le archiviate, 'all' tutte (la pagina aperta cerca la sua
    // voce anche tra quelle: un link a un documento archiviato resta
    // apribile); senza (o con qualunque altro valore) la vista normale, le
    // archiviate escluse
    'library:list': async ([query, kind, archived]) => {
      const libraryStore = await import('../../main/store/library')
      return libraryStore.listLibraryItems({
        all: true,
        ...(typeof query === 'string' && query.trim() ? { query } : {}),
        ...(kind === 'document' || kind === 'chart' || kind === 'file' ? { kind } : {}),
        ...(archived === true || archived === 'all' ? { archived } : {})
      }).map((i): import('../../shared/types').LibraryItemInfo => ({
        id: i.id, kind: i.kind, title: i.title, authorAgentId: i.authorAgentId,
        createdAt: i.createdAt, updatedAt: i.updatedAt, pinned: i.pinned, tainted: i.tainted,
        currentVersion: i.currentVersion, chartKind: i.chartKind ?? null,
        fileName: i.fileName ?? null, fileSize: i.fileSize ?? null, fileMime: i.fileMime ?? null,
        archived: i.archived, isNew: i.seenVersion! < i.currentVersion
      }))
    },
    'library:seen': async ([id, version]) => {
      const { markLibrarySeen } = await import('../../main/store/library')
      if (Number.isSafeInteger(version)) markLibrarySeen(String(id), version as number)
    },
    'library:get': async ([id, version]) => {
      const lib = await import('../../main/agent/library')
      const item = lib.getLibraryItemPublic(String(id))
      if (!item) throw uiError(UI.rpcItemNotFound)
      if (item.kind === 'document') {
        const r = lib.readDocument({ id: String(id), ...(version !== undefined && version !== null ? { version } : {}) })
        if (!r.ok) throw new Error(r.error)
        return {
          kind: 'document', content: r.value.content, svg: null, fileBase64: null, fileMime: null,
          versions: r.value.versions, authorName: r.value.authorName
        }
      }
      if (item.kind === 'chart') {
        const src = lib.chartSourceOf(String(id))
        return {
          kind: 'chart', content: src, svg: item.chartKind === 'vega-lite' ? lib.chartSvgOf(String(id)) : null,
          fileBase64: null, fileMime: item.chartKind === 'vega-lite' ? 'image/svg+xml' : 'text/plain',
          versions: [1], authorName: store.getAgent(item.authorAgentId)?.name ?? item.authorAgentId
        }
      }
      const file = lib.fileOfItem(item)
      if (!file) throw uiError(UI.rpcItemInconsistent)
      const { readFileSync } = await import('node:fs')
      const isImage = /^image\/(png|jpeg|svg\+xml)$/.test(item.fileMime ?? '')
      return {
        kind: 'file', content: null, svg: null,
        fileBase64: isImage ? readFileSync(file).toString('base64') : null,
        fileMime: item.fileMime ?? 'application/octet-stream',
        versions: [1], authorName: store.getAgent(item.authorAgentId)?.name ?? item.authorAgentId
      }
    },
    'library:delete': async ([id]) => {
      const libraryStore = await import('../../main/store/library')
      if (!libraryStore.deleteLibraryItem(String(id))) throw uiError(UI.rpcItemNotFound)
      return { ok: true }
    },
    'library:rename': async ([id, title]) => {
      const libraryStore = await import('../../main/store/library')
      if (!libraryStore.getLibraryItem(String(id))) throw uiError(UI.rpcItemNotFound)
      libraryStore.updateLibraryItem(String(id), { title: String(title ?? '').trim() || 'Senza titolo', updatedAt: Date.now() })
      return { ok: true }
    },
    'library:pin': async ([id, pinned]) => {
      const libraryStore = await import('../../main/store/library')
      if (!libraryStore.getLibraryItem(String(id))) throw uiError(UI.rpcItemNotFound)
      libraryStore.updateLibraryItem(String(id), { pinned: pinned === true, updatedAt: Date.now() })
      return { ok: true }
    },
    /**
     * B4 (fase b20-bug): archivia (`archived` true) o ripristina (false) una
     * voce — azione dell'UTENTE dalla UI, come pin/rename/delete. Non cancella
     * niente: la voce sparisce solo dalla vista normale. Il flag dev'essere un
     * booleano (un valore mancante o spurio non cambia lo stato: errore).
     */
    'library:archive': async ([id, archived]) => {
      const libraryStore = await import('../../main/store/library')
      if (typeof archived !== 'boolean') throw uiError(UI.rpcArchiveFlagInvalid)
      if (!libraryStore.getLibraryItem(String(id))) throw uiError(UI.rpcItemNotFound)
      libraryStore.updateLibraryItem(String(id), { archived })
      return { ok: true }
    },
    /** Fase 14: "ripristina come nuova versione" — la versione vecchia diventa l'ultima (MAI sovrascritta). */
    'library:restore-version': async ([id, version]) => {
      const lib = await import('../../main/agent/library')
      const item = lib.getLibraryItemPublic(String(id))
      if (!item || item.kind !== 'document') throw uiError(UI.rpcDocumentNotFound)
      const read = lib.readDocument({ id: String(id), version: Number(version) })
      if (!read.ok) throw new Error(read.error)
      const r = lib.writeDocument(item.authorAgentId, { id: String(id), title: item.title, content: read.value.content }, { userTurn: true })
      if (!r.ok) throw new Error(r.error)
      // brought back by the person: not news to them
      ;(await import('../../main/store/library')).markLibrarySeen(item.id, r.value.version)
      return { ok: true, version: r.value.version }
    },
    // Only the reader UI receives these values. They are never appended to Markdown.
    'library:page-marks': async ([id, version, marks]) => {
      const library = await import('../../main/store/library')
      const item = typeof id === 'string' && library.getLibraryItem(id)
      if (!item || item.kind !== 'document' || typeof version !== 'number' ||
          !Number.isSafeInteger(version) || version < 1 || version > item.currentVersion) throw uiError(UI.rpcItemNotFound)
      const db = store.db()
      if (marks === undefined || marks === null) {
        const row = db.prepare('SELECT marks FROM page_marks WHERE page=? AND version=?').get(item.id, version)
        return row ? JSON.parse(String(row.marks)) : { note: '', checks: {} }
      }
      const { note, checks } = marks as import('../../shared/types/library').PageMarks
      if (typeof note !== 'string' || note.length > 8000 || !checks || Array.isArray(checks) ||
          typeof checks !== 'object' || Object.keys(checks).length > 4096 ||
          Object.entries(checks).some(([key, value]) => !/^\d{1,8}:\d{1,8}$/.test(key) || typeof value !== 'boolean')) {
        throw new Error('Invalid page annotations')
      }
      db.prepare('INSERT OR REPLACE INTO page_marks(page,version,marks) VALUES(?,?,?)')
        .run(item.id, version, JSON.stringify({ note, checks }))
      return { note, checks }
    },
    'library:export': async ([id, format, version]) => {
      // il bottone Esporta della UI: stessa strada dell'export del bot, SENZA
      // la card (l'ha già cliccata l'utente qui); l'esito torna alla UI
      const lib = await import('../../main/agent/library')
      const pre = lib.prepareLibraryExport({ id, format }, version == null ? undefined : typeof version === 'number' ? version : NaN)
      if (!pre.ok) throw new Error(pre.error)
      const { getPrintToPdf } = await import('../host-bridge')
      const fn = getPrintToPdf()
      const r = await lib.runLibraryExport(pre.value, fn ? { printToPdf: fn } : {})
      return { ok: true, path: r.finalPath, output: r.output }
    },
    // fase pagine (G2): il SVG di un blocco ```vega-lite di un documento — lo
    // produce il daemon perché la CSP del renderer vieta eval (vega usa new
    // Function); STESSE difese di sempre (validateVegaLiteSpec: dati solo
    // inline, niente url/href/loader) e loader che rifiuta ogni richiesta
    'library:render-chart': async ([specText]) => {
      const { validateVegaLiteSpec } = await import('../../main/agent/charts')
      const { renderVegaLiteSvg } = await import('../../main/agent/library')
      const check = validateVegaLiteSpec(String(specText ?? ''))
      if (!check.ok) throw new Error(check.error)
      return { svg: await renderVegaLiteSvg(check.spec) }
    },
    'library:stats': async () => {
      const lib = await import('../../main/agent/library')
      const bytes = lib.libraryTotalBytes()
      return { bytes, warn: bytes > lib.LIBRARY_TOTAL_WARN_BYTES, warnBytes: lib.LIBRARY_TOTAL_WARN_BYTES }
    }
  }
}
