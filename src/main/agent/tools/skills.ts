// Tool del daemon — le skill del bot.
// tools.ts unisce le definizioni di tutte le famiglie e le chiama dallo switch di executeTool.

import type { ToolDef } from '../llm'
import { readSkillFor, readSkillFileFor, writeSkillFromBot, SKILL_USER_ONLY_REFUSAL } from '../skills'
import type { ToolExecResult, ToolTurnContext } from './types'

export const skillsDefs: ToolDef[] = [
  {
    name: 'skill',
    description: 'Loads an available skill. Without file: its full instructions and support-file list. With file: that file content — file must be one of the listed paths.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Skill name (as listed in "# Available skills")' },
        file: { type: 'string', description: 'Optional support file to read (exactly one of the listed paths)' }
      },
      required: ['name']
    }
  },
  {
    name: 'update_skill',
    description: 'Creates or updates a skill (reusable procedure) whose description says WHEN to use it, not only what it does. Needs the user\'s approval; your skills only, imported ones cannot change.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Skill name (1-64 chars, [a-z0-9-], single hyphens)' },
        description: { type: 'string', description: 'When to use the skill — what it does AND when (one line, shown in the system prompt)' },
        content: { type: 'string', description: 'The complete skill instructions (markdown)' }
      },
      required: ['name', 'description', 'content']
    }
  },
]

export async function skillTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // fase skill (S3.2): senza file le istruzioni + l'elenco dei file di
  // supporto; con file SOLO se il percorso è esattamente uno dell'elenco.
  // fase 12: le skill del figlio sono quelle del PADRE. Una skill
  // importata (GitHub o plugin) è testo NON FIDATO: meta.webContent → il
  // loop mette il blocco dati esterni e contamina il turno (decisione 3).
  // K5 (fase skill · catalogo): una skill «solo con /» NON si carica da
  // qui — né intera né a pezzi col tool
  const name = String(input.name ?? '')
  const file = input.file === undefined ? undefined : String(input.file)
  const base = readSkillFor(agentId, name)
  if (base?.userOnly) return { output: SKILL_USER_ONLY_REFUSAL, meta: {} }
  if (file === undefined) {
    if (!base) return { output: `Skill "${name}" not found (or not enabled for this bot).`, meta: {} }
    return { output: base.output, meta: { skill: name, ...(base.webContent ? { webContent: true } : {}) } }
  }
  const f = readSkillFileFor(agentId, name, file)
  if (!f) {
    return {
      output: base
        ? `No file "${file}" in this skill. The files are:\n${base.files.map((x) => `- ${x}`).join('\n')}`
        : `Skill "${name}" not found (or not enabled for this bot).`,
      meta: {}
    }
  }
  return { output: f.output, meta: { skill: name, file, ...(f.webContent ? { webContent: true } : {}) } }
}

export async function updateSkillTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // fase skill (S3.3): la libreria unica — crea con enabledFor [questo
  // bot] e source 'bot'; aggiorna mantenendo enabledFor; rifiuta plugin
  // e importate; un nome già usato da una skill NON visibile è un errore
  const r = writeSkillFromBot(agentId, {
    name: String(input.name ?? ''),
    description: String(input.description ?? ''),
    content: String(input.content ?? '')
  })
  if (!r.ok) return { output: r.error, meta: {} }
  return {
    output: `Skill "${r.name}" ${r.created ? 'created (enabled for this bot only: the user chooses which other bots use it)' : 'updated'} — immediately available in "# Available skills".`,
    meta: { skill: r.name }
  }
}
