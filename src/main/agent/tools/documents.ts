// Tool del daemon — i documenti, la visualizzazione e la libreria.
// tools.ts unisce le definizioni di tutte le famiglie e le chiama dallo switch di executeTool.

import type { ToolDef } from '../llm'
import type { ToolExecResult, ToolTurnContext } from './types'

/**
 * Fase token · nucleo (R8.1): l'istruzione al momento giusto — il result
 * RIUSCITO di write_document/edit_document chiude con questa riga (quello
 * fallito no): per i modelli piccoli l'istruzione più recente vince, e la
 * regola del messaggio breve arriva DOPO il salvataggio, quando serve. Il
 * simulatore dell'eval usa le stesse righe.
 */
export const WRITE_DOCUMENT_REPLY_RULE =
  'Saved: the user sees the document card. Reply with one or two sentences; do not repeat or summarize the content.'

export const EDIT_DOCUMENT_REPLY_RULE =
  'Saved: the user sees the document card. Reply with one or two sentences; do not repeat or summarize what you changed.'

const partsParam = {
  type: 'array',
  description: 'Every part the user asked for: Homun looks for each in the saved document. Always give them all',
  items: {
    type: 'object',
    properties: {
      asked: { type: 'string', description: 'The part, in a few words of the user' },
      at: { type: 'string', description: 'Its heading, or a few exact words of it. Leave it out if you could not do the part' }
    },
    required: ['asked']
  }
}

/** The card shows what is missing even when the reply does not say it. */
async function savedDocument(value: import('../library').DocumentWriteResult, parts: unknown, rule: string, ctx: ToolTurnContext): Promise<ToolExecResult> {
  const { documentResultText } = await import('../library')
  const { checkSavedDocument, documentCheckText } = await import('../document-check')
  const check = checkSavedDocument(value, parts, ctx)
  return {
    output: `${documentResultText(value)}\n${documentCheckText(check, rule)}`,
    meta: {
      libraryCard: {
        type: 'document', id: value.id, title: value.title, version: value.version,
        ...(check.missing.length ? { missing: check.missing.map(p => p.asked) } : {}),
        ...(check.read ? {} : { unread: true })
      },
      // The names of the parts are in the output: they stay outside data, as when the document is read
      ...(check.tainted && check.read ? { libraryTainted: value.id } : {})
    }
  }
}

export const documentsDefs: ToolDef[] = [
  {
    name: 'write_document',
    description: 'Saves a library document (Markdown, max 200 KB): no id creates it, with id a NEW version. Charts as ```vega-lite or ```mermaid blocks. To link another library document write [title](lib_<id>); links to box files are shown as paths, not opened. The text goes here, NOT in chat: one or two sentences there.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Document title' },
        content: { type: 'string', description: 'The complete GFM Markdown' },
        id: { type: 'string', description: 'Existing document id (lib_…) for a new version (optional)' },
        parts: partsParam
      },
      required: ['title', 'content']
    }
  },
  {
    name: 'edit_document',
    description: 'Modifies a library document with EXACT replacements: each edits[i].old must appear EXACTLY ONCE (the error says how many times); edits apply in order as ONE new version. To link another library document write [title](lib_<id>); links to box files are shown as paths, not opened.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Document id (lib_…)' },
        edits: {
          type: 'array',
          description: 'The edits in order',
          items: {
            type: 'object',
            properties: {
              old: { type: 'string', description: 'The text to replace (unique in the document)' },
              new: { type: 'string', description: 'The new text' }
            },
            required: ['old', 'new']
          }
        },
        parts: partsParam
      },
      required: ['id', 'edits']
    }
  },
  {
    name: 'read_document',
    description: "Reads a library document: the Markdown with title, version and author (version? for a previous version). A document coming from external data arrives as untrusted data.",
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Document id (lib_…) or title' },
        version: { type: 'number', description: 'Specific version (defaults to the open page revision, otherwise the latest)' }
      },
      required: ['id']
    }
  },
  {
    name: 'visualize',
    description: 'Creates a chart in the library and a card in chat. vega-lite: JSON spec, data only inline (max 5000 rows); mermaid: the source. Never HTML or JavaScript.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Chart title' },
        kind: { type: 'string', enum: ['vega-lite', 'mermaid'], description: 'The chart type' },
        spec: { type: 'string', description: "The Vega-Lite spec (JSON) or the Mermaid source" }
      },
      required: ['title', 'kind', 'spec']
    }
  },
  {
    name: 'save_to_library',
    description: 'Brings a file you produced into the user library (max 50 MB). path like read-file (relative to home or /workspace/…).',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: "File path on the bots' computer" },
        title: { type: 'string', description: 'Library title (default: file name)' }
      },
      required: ['path']
    }
  },
  {
    name: 'list_library',
    description: 'Lists the user library (documents, charts, files): id, type, title, author, version, pinned first (max 20 rows). Filter by kind or title query.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Title filter' },
        kind: { type: 'string', enum: ['document', 'chart', 'file'], description: 'Only this type' },
        limit: { type: 'number', description: 'Max rows (default 20)' }
      },
      required: []
    }
  },
  {
    name: 'export_from_library',
    description: "Exports a library entry to ~/Downloads/Homun (user confirmation): documents as md/html/pdf, charts as svg/mmd, files as they are.",
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Entry id (lib_…)' },
        format: { type: 'string', enum: ['md', 'html', 'pdf', 'svg', 'mmd', 'file'], description: 'Export format' }
      },
      required: ['id', 'format']
    }
  },
]

export async function writeDocumentTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // fase 14 (punto 2): crea o aggiorna il documento; la card la appende il
  // loop da meta.libraryCard (segue la destinazione dei messaggi del turno)
  const { writeDocument } = await import('../library')
  const save = () => writeDocument(agentId, input, { contaminated: ctx.contaminated, userTurn: ctx.userTurn, readingPage: ctx.readingPage })
  const r = ctx.saveDocument ? ctx.saveDocument(save) : save()
  if (!r.ok) return { output: `Document not saved: ${r.error}`, meta: { error: true } }
  // R8.1: il result riuscito chiude con la regola del messaggio breve
  return savedDocument(r.value, input.parts, WRITE_DOCUMENT_REPLY_RULE, ctx)
}

export async function editDocumentTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  const { editDocument } = await import('../library')
  const save = () => editDocument(agentId, input, { contaminated: ctx.contaminated, userTurn: ctx.userTurn, readingPage: ctx.readingPage })
  const r = ctx.saveDocument ? ctx.saveDocument(save) : save()
  if (!r.ok) return { output: `Document not modified: ${r.error}`, meta: { error: true } }
  // R8.1: il result riuscito chiude con la regola del messaggio breve
  return savedDocument(r.value, input.parts, EDIT_DOCUMENT_REPLY_RULE, ctx)
}

export async function readDocumentTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // fase 14 (punti 2 e 6): il contenuto; se la voce è tainted il meta lo
  // dice e il loop lo incarta nel blocco dato esterno (+ contaminazione)
  const { readDocument, listLibrary, formatLibraryRows } = await import('../library')
  const page = ctx.readingPage
  const r = readDocument(page && page.id === String(input.id ?? '').trim() && input.version == null
    ? { ...input, version: page.version }
    : input)
  if (!r.ok) {
    const { rows, anyTainted } = listLibrary({ kind: 'document' })
    return { output: `${r.error}\n${formatLibraryRows(rows)}`, meta: { error: true, ...(anyTainted ? { libraryTainted: 'list' } : {}) } }
  }
  const v = r.value
  const header = `# ${v.title}\n(version ${v.version} by ${v.authorName}${v.versions.length > 1 ? `, versions: ${v.versions.join(', ')}` : ''})\n\n`
  return {
    output: header + v.content,
    meta: { libraryRead: v.id, libraryReadVersion: v.version, ...(v.tainted ? { libraryTainted: v.id } : {}) }
  }
}

export async function visualizeTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // fase 14 (punto 3): validazione + resa SVG nel daemon; la card la
  // appende il loop da meta.libraryCard
  const { saveChart } = await import('../library')
  const r = await saveChart(agentId, input, { contaminated: ctx.contaminated, userTurn: ctx.userTurn })
  if (!r.ok) return { output: `Chart not created: ${r.error}`, meta: { error: true } }
  return {
    output: `Chart "${r.value.title}" (${r.value.id}, ${r.value.kind}) saved in the library.`,
    meta: { libraryCard: { type: 'chart', id: r.value.id, title: r.value.title } }
  }
}

export async function saveToLibraryTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // fase 14 (punto 4): nessuna card di conferma — la libreria è interna
  const { getSaveFileFromBox } = await import('../library')
  const r = await getSaveFileFromBox()(agentId, input, {}, { contaminated: ctx.contaminated, userTurn: ctx.userTurn })
  if (!r.ok) return { output: `File not saved to the library: ${r.error}`, meta: { error: true } }
  return {
    output: `File "${r.value.title}" (${r.value.id}, ${r.value.name}, ${r.value.size} bytes) saved in the library.`,
    meta: {}
  }
}

export async function listLibraryTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // fase 14 (punto 4): se c'è almeno una voce tainted l'INTERO result è
  // un dato esterno (il meta lo dice, il loop incarta e contamina)
  const { listLibrary, formatLibraryRows } = await import('../library')
  const { rows, anyTainted } = listLibrary(input)
  return { output: formatLibraryRows(rows), meta: { ...(anyTainted ? { libraryTainted: 'list' } : {}) } }
}
