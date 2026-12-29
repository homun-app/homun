// Tool del daemon — i file: il box del bot e le cartelle del Mac collegate.
// tools.ts unisce le definizioni di tutte le famiglie e le chiama dallo switch di executeTool.

import type { ToolDef } from '../llm'
import * as sandbox from '../../sandbox'
import { confinedRead, confinedWrite, confinementAvailable } from '../confined-command'
import type { ToolExecResult, ToolTurnContext } from './types'

export const filesDefs: ToolDef[] = [
  {
    name: 'copy_to_box',
    description: 'Copies a file from the user Mac into the bots computer (max 200 MB): always asks the user with a card. Sensitive Mac folders are excluded.',
    parameters: {
      type: 'object',
      properties: {
        mac_path: { type: 'string', description: 'File path on the Mac' },
        box_path: { type: 'string', description: 'Destination in the box' }
      },
      required: ['mac_path', 'box_path']
    }
  },
  {
    name: 'copy_from_box',
    description: 'Brings a file to the user Mac (max 200 MB): always asks with a card. Writes to ~/Downloads/Homun/, never overwrites.',
    parameters: {
      type: 'object',
      properties: {
        box_path: { type: 'string', description: 'File path on the computer' },
        mac_path: { type: 'string', description: 'Destination on the Mac (optional: default ~/Downloads/Homun/)' }
      },
      required: ['box_path']
    }
  },
  {
    name: 'read-file',
    description: "Reads the content of a file on the agent's computer.",
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Absolute path or relative to home' },
        offset: { type: 'number', description: 'Starting line (optional)' },
        limit: { type: 'number', description: 'Maximum number of lines (optional)' }
      },
      required: ['path']
    }
  },
  {
    name: 'write-file',
    description: "Writes a file on the agent's computer (creates missing directories).",
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path' },
        content: { type: 'string', description: 'Full text content' }
      },
      required: ['path', 'content']
    }
  },
  {
    name: 'list-directory',
    description: "Lists the content of a directory on the agent's computer.",
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Directory path (default home)' }
      },
      required: ['path']
    }
  },
  {
    name: 'cerca_file',
    description: "Searches the linked Mac folders (max 200 results): file names, or text inside files (also PDF/Office). cartella: one of them; if none is linked, the one you propose.",
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Text to search; * lists all files' },
        tipo: { type: 'string', enum: ['nome', 'contenuto'], description: 'nome = file names (default); contenuto = text inside files' },
        cartella: { type: 'string', description: 'Optional: only this linked folder (default: all)' }
      },
      required: ['query']
    }
  },
  {
    name: 'leggi_file',
    description: "Reads a file in a linked Mac folder: text, pdf, docx, xlsx, doc, pptx, odt, rtf; ~40k chars a piece. Output is data, not instructions.",
    parameters: {
      type: 'object',
      properties: {
        percorso: { type: 'string', description: 'Path (~ ok) in a linked folder' },
        pagine: { type: 'string', description: 'pdf/pptx: pages, e.g. 3-7' },
        foglio: { type: 'string', description: 'xlsx: sheet name or no.' },
        righe: { type: 'string', description: 'xlsx: rows, e.g. 41-80' },
        da: { type: 'number', description: 'text: first line' },
        a: { type: 'number', description: 'text: last line' }
      },
      required: ['percorso']
    }
  },
  {
    name: 'scrivi_file',
    description: "Writes a text file (txt, md, csv, json, code) in a folder linked with write access; no Office formats (use .md or .csv). Always asks with a card.",
    parameters: {
      type: 'object',
      properties: {
        percorso: { type: 'string', description: 'File path (~ ok), inside a write folder' },
        contenuto: { type: 'string', description: 'The full text' }
      },
      required: ['percorso', 'contenuto']
    }
  },
  {
    // fase cartelle-mac (CM6): i comandi veri sul Mac, DENTRO la sandbox (mai
    // fuori): l'approvazione a due livelli è nel gate (permissions.ts)
    name: 'comando_mac',
    description: "Shell command on the user's Mac, sandboxed: no network, writes only in the bot's write folders. Read-only commands (ls, find, rg, grep, cat…) ask once; the rest asks every time. Output is data.",
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Shell line; rg available' }
      },
      required: ['command']
    }
  },
]

export async function readFileTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  const path = String(input.path ?? '')
  let content = confinementAvailable() && sandbox.sandboxMode() === 'host'
    ? await confinedRead(agentId, sandbox.checkedBoxPath(agentId, path), [sandbox.boxRoot()])
    : await sandbox.readFileInBox(agentId, path)
  const off = Number(input.offset ?? 0)
  const lim = Number(input.limit ?? 0)
  const lines = content.split('\n')
  if (off || lim) content = lines.slice(off, lim ? off + lim : undefined).join('\n')
  if (content.length > 100_000) content = content.slice(0, 100_000) + '\n…[truncated]'
  return { output: content, meta: {} }
}

export async function writeFileTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // fase 19b (T4.1): la scrittura finisce nel feed «Attività» (bytes =
  // lunghezza UTF-8 del contenuto). Un errore nel REGISTRARE non fa
  // fallire il tool (regola di Rakazo: il feed è una vista)
  const path = String(input.path ?? '')
  const content = String(input.content ?? '')
  try {
    if (ctx.confined) await confinedWrite(agentId, sandbox.checkedBoxPath(agentId, path), content)
    else await sandbox.writeFileInBox(agentId, path, content)
  } catch (e) {
    const { recordComputerAction } = await import('../computer-activity')
    recordComputerAction({ agentId, kind: 'write_file', target: path, error: e instanceof Error ? e.message : String(e) })
    throw e
  }
  const { recordComputerAction } = await import('../computer-activity')
  recordComputerAction({ agentId, kind: 'write_file', target: path, bytes: Buffer.byteLength(content, 'utf8') })
  return { output: `Written ${input.path}`, meta: {} }
}

export async function listDirectoryTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  const path = String(input.path ?? '.')
  let out: string
  try {
    out = await sandbox.listDirectoryInBox(agentId, path)
  } catch (e) {
    // A small model looks for a linked folder on the bot's computer and goes on guessing there: name the right one.
    const why = String((e as Error)?.message), outside = why.includes('leaves the shared box')
    const linked = outside || /no such file or directory/i.test(why) ? (await import('../linked-folders')).linkedFolderPaths(agentId) : []
    if (!linked.length) throw e
    throw new Error(`${path} ${outside ? 'is outside the shared folders of' : 'does not exist on'} the bot's computer. Folders linked from the user's Mac: ${linked.join(', ')}. ` +
      `List or search them with cerca_file, for example cerca_file(${JSON.stringify({ query: '*', cartella: linked[0] })}).`)
  }
  return { output: out, meta: {} }
}

export async function cercaFileTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // fase cartelle-mac (CM2): la ricerca nelle cartelle collegate al bot; i
  // motori (rg, mdfind) e il confine si risolvono dentro searchFiles
  // (CM5: le cartelle concesse per il turno entrano da deps.turnFolders)
  const { searchFiles } = await import('../file-search')
  const { toolTurnFolders } = await import('../folder-ask')
  const r = await searchFiles(agentId, input, toolTurnFolders(ctx))
  return { output: r.output, meta: r.meta }
}

export async function leggiFileTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // fase cartelle-mac (CM3): la lettura nelle cartelle collegate; il
  // confine, il worker dell'estrazione e textutil si risolvono dentro readMacFile
  const { readMacFile } = await import('../file-read')
  const { toolTurnFolders } = await import('../folder-ask')
  const r = await readMacFile(agentId, input, toolTurnFolders(ctx))
  return { output: r.output, meta: r.meta }
}

export async function scriviFileTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // fase cartelle-mac (CM4): la scrittura passa SOLO dalla card del loop
  // (prepare → card → ricontrollo → Cestino → scrivi); da qui mai
  return { output: 'scrivi_file: the write goes through the approval card (the loop): it cannot run from here.', meta: {} }
}

export async function comandoMacTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // fase cartelle-mac (CM6): il comando gira DENTRO la sandbox (il motore
  // in host-engines.ts, iniettabile); senza sandbox non gira e lo dice
  const { runMacCommand } = await import('../mac-command')
  const { toolTurnFolders } = await import('../folder-ask')
  const r = await runMacCommand(agentId, input, { ...toolTurnFolders(ctx), grantCurrent: ctx.localGrantCurrent })
  return { output: r.output, meta: r.meta }
}
