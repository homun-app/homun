// Tool del daemon — i comandi: esecuzione in primo piano, in background e attesa.
// tools.ts unisce le definizioni di tutte le famiglie e le chiama dallo switch di executeTool.

import type { ToolDef } from '../llm'
import { resolveSecretRefs } from '../secrets'
import type { ToolExecResult, ToolTurnContext } from './types'

export const shellDefs: ToolDef[] = [
  {
    name: 'run-command',
    // fase comandi leggibili (C1): la guida dei comandi lunghi e la regola della
    // descrizione stanno insieme qui (303 caratteri: tetto di 320 in prompts.test,
    // come i documenti di D6); i parametri `command` e `description` non hanno una
    // descrizione propria (la regola di `description` è qui sopra, per esteso) e gli
    // altri restano di poche parole: è quello che tiene il turno dentro il budget
    // dei token (TURN_TOKEN_BUDGET non cambia)
    description: 'Runs a sandbox command. Long commands (builds, tests, downloads): background: true returns a shellId at once; await_shell reads the outcome. Always give `description`: 4–10 words in the user\'s language saying what it does and why, not how. Example: "Scarica l\'annuncio della moto", not "curl subito.it".',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string' },
        description: { type: 'string' },
        workingDirectory: { type: 'string', description: 'Working dir' },
        timeout: { type: 'number', description: 'Timeout s (default 120; bg cap 6h)' },
        background: { type: 'boolean', description: 'Background' }
      },
      required: ['command']
    }
  },
  {
    name: 'await_shell',
    description: 'Waits for a background command (max 60 s, then the current state): status, exit code, last log lines. kill: true terminates; if still running, report and move on.',
    parameters: {
      type: 'object',
      properties: {
        shellId: { type: 'string', description: 'Id returned by run-command with background: true' },
        timeout_sec: { type: 'number', description: 'Seconds to wait (default 60, maximum 60)' },
        kill: { type: 'boolean', description: 'True to terminate the command (optional)' }
      },
      required: ['shellId']
    }
  },
]

export async function runCommandTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  const raw = String(input.command ?? '')
  // §5.6: i riferimenti {{secret:NOME}} si risolvono SOLO qui, al momento
  // dell'esecuzione — il valore entra nell'env del processo, mai nel comando
  const { revealSecret, listSecretNames } = await import('../../vault')
  const res = await resolveSecretRefs(raw, revealSecret)
  if (res.missing.length) {
    return {
      output: `Credentials not present in the vault: ${res.missing.join(', ')}. Available names: ${listSecretNames().join(', ') || '(empty)'}`,
      meta: { vault: true, missing: res.missing }
    }
  }
  const description = typeof input.description === 'string' ? input.description : null
  // fase 11 (punto 3): i comandi LUNGHI girano in background — lo STESSO
  // gate permessi è già passato (sta a monte, nel loop); qui parte e torna
  // subito lo shellId, l'esito arriverà come job SHELL_DONE (o await_shell)
  if (input.background === true) {
    const { startBackgroundShell, backgroundShellPaths } = await import('../shells')
    const started = await startBackgroundShell(agentId, res.command, res.env, res.used.map((s) => s.name), {}, { description, confined: ctx.confined === true, automatic: ctx.automatic === true, squadId: ctx.squadId ?? null })
    if (!started.ok) return { output: started.error, meta: {} }
    return {
      output: `Command started in background (shellId ${started.shellId}): the turn continues. When it finishes you receive a system message with the outcome and last lines, or read it right away with await_shell({shellId: "${started.shellId}"}). Log: ${backgroundShellPaths(started.shellId).log}. Cap: 6 hours.`,
      meta: { shellId: started.shellId, background: true }
    }
  }
  // fase 11b (0a): anche il foreground parte col wrapper costante delle
  // shell in background (riga shell_jobs compresa) e il daemon attende al
  // più la soglia di promozione: finisce → result come prima; non finisce
  // → resta in background (SHELL_DONE / await_shell); tetti pieni → come
  // prima, col timeout e la nota del perché
  const timeoutMs = Math.min(600, Number(input.timeout ?? 120)) * 1000
  const { runForegroundShell } = await import('../shells')
  const r = await runForegroundShell(agentId, res.command, res.env, res.used.map((s) => s.name), { timeoutMs, description, confined: ctx.confined === true, automatic: ctx.automatic === true, squadId: ctx.squadId ?? null })
  return { output: r.output, meta: r.meta }
}

export async function awaitShellTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  // fase 11 (punto 3): attesa/kill di un comando in background — i comandi
  // sono già passati dal gate di run-command all'avvio
  const { awaitShell } = await import('../shells')
  const out = await awaitShell(agentId, String(input.shellId ?? ''), {
    ...(input.timeout_sec !== undefined && input.timeout_sec !== null ? { timeoutSec: Number(input.timeout_sec) } : {}),
    ...(input.kill === true ? { kill: true } : {})
  })
  return { output: out, meta: { shell: true } }
}
