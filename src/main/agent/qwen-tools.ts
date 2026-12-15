// Descrizioni corte dei tool del nucleo per Qwen3.5 4B in chat diretta: un
// modello piccolo paga a ogni turno ogni token di descrizione, e la prosa che
// non cambia la chiamata (esempi, dettagli dell'interfaccia, consigli già
// detti da un altro tool) è peso sprecato.
//
// Regole della mappa (QWEN_SHORT_DESCRIPTIONS):
// - SOLO tool di CORE_ORDER, e SOLO il testo descrittivo ridondante: nome,
//   ordine, parametri, schema, regole di sicurezza, permessi, conferme e
//   vincoli della chiamata restano parola per parola;
// - la sostituzione avviene solo se la descrizione ricevuta è ESATTAMENTE
//   l'originale statico: un tool cambiato, una facciata (descrizione
//   dinamica), find_tools, MCP o tool di terze parti passano intonsi;
// - nessun taglio arbitrario: le descrizioni già brevi non sono in mappa.
import type { ToolDef } from './llm'

export interface ShortToolDescription {
  /** La descrizione statica originale del tool: la sostituzione avviene solo se coincide al carattere. */
  original: string
  /** La descrizione corta: stessi vincoli e stesse regole, senza esempi, dettagli dell'interfaccia e ripetizioni. */
  short: string
}

export const QWEN_SHORT_DESCRIPTIONS: ReadonlyMap<string, ShortToolDescription> = new Map([
  ['send_to_user', {
    original: 'Sends a message to the user in chat (markdown). In group turns it is the ONLY way to talk to the user: free text stays private. A brief progress message before long work, then the final result.',
    // il consiglio sul messaggio di avanzamento è già la descrizione di message_user
    short: 'Sends a message to the user in chat (markdown). In group turns it is the ONLY way to talk to the user: free text stays private.'
  }],
  ['message_user', {
    original: 'Sends the user a SHORT progress message while long work is still running: a sentence or two, a few per turn, never the final answer (that is the text of your final reply). Capped at 500 characters.',
    short: 'Sends the user a SHORT progress message while long work is still running: a sentence or two, a few per turn, never the final answer. Capped at 500 characters.'
  }],
  ['ask_user', {
    original: 'Asks the user a question with clickable choices: creates a widget in chat and ENDS the turn (the answer arrives as a new message). Prefer options over free text.',
    short: 'Asks the user a question with clickable choices and ENDS the turn (the answer arrives as a new message). Prefer options over free text.'
  }],
  ['run-command', {
    original: 'Runs a sandbox command. Long commands (builds, tests, downloads): background: true returns a shellId at once; await_shell reads the outcome. Always give `description`: 4–10 words in the user\'s language saying what it does and why, not how. Example: "Scarica l\'annuncio della moto", not "curl subito.it".',
    // via solo l'esempio: la regola su `description` resta parola per parola
    short: 'Runs a sandbox command. Long commands (builds, tests, downloads): background: true returns a shellId at once; await_shell reads the outcome. Always give `description`: 4–10 words in the user\'s language saying what it does and why, not how.'
  }],
  ['web_search', {
    original: 'Searches the web: title, URL and excerpt per result (5 by default, max 10) with the source used. If disabled or unavailable, say so in one line.',
    short: 'Searches the web: title, URL and excerpt per result (5 by default, max 10). If disabled or unavailable, say so in one line.'
  }],
  ['write_document', {
    original: 'Saves a library document (Markdown, max 200 KB): no id creates it, with id a NEW version. Charts as ```vega-lite or ```mermaid blocks. To link another library document write [title](lib_<id>); links to box files are shown as paths, not opened. The text goes here, NOT in chat: one or two sentences there.',
    short: 'Saves a library document (Markdown, max 200 KB): no id creates it, with id a NEW version. Charts as ```vega-lite or ```mermaid blocks. Link another library document as [title](lib_<id>); box file links only show as paths. The text goes here, NOT in chat: one or two sentences there.'
  }],
  ['edit_document', {
    original: 'Modifies a library document with EXACT replacements: each edits[i].old must appear EXACTLY ONCE (the error says how many times); edits apply in order as ONE new version. To link another library document write [title](lib_<id>); links to box files are shown as paths, not opened.',
    short: 'Modifies a library document with EXACT replacements: each edits[i].old must appear EXACTLY ONCE; edits apply in order as ONE new version. Link another library document as [title](lib_<id>); box file links only show as paths.'
  }]
])

/**
 * Pura: stesso ordine e stessi nomi; la descrizione cambia solo per i tool in
 * mappa la cui descrizione è l'originale statico. I tool non toccati escono
 * come lo stesso oggetto, e `parameters` è sempre lo stesso riferimento (lo
 * schema JSON non viene mai ricopiato). Non muta l'input.
 */
export function compactQwenTools(tools: ToolDef[]): ToolDef[] {
  return tools.map((tool) => {
    const entry = QWEN_SHORT_DESCRIPTIONS.get(tool.name)
    if (!entry || tool.description !== entry.original) return tool
    return { ...tool, description: entry.short }
  })
}

// The system prompt already covers when to activate each built-in group.
// The searchable catalog, including connected accounts, stays verbatim.
const hints = new Map(Object.entries({
  browser: 'refs, click, type, login takeover',
  documents: 'charts, library',
  tasks: 'threads, routines, background shells',
  credentials: 'vault: list, fill, save securely',
  outside: 'drafts, contacts',
  subagents: 'manage started helpers',
  bots: 'list, create, update, delete, message',
  connectors: 'apps, services, MCP, plugins',
  apps: 'use-app with user account',
  mac: 'linked files and shell commands',
  admin: 'skills, permissions, file exchange',
  history: 'search past conversations'
}))

export function compactGroupLine(group: {id: string; description: string}): string {
  return group.id + ': ' + (hints.get(group.id) ?? group.description)
}
