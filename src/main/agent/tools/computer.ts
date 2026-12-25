// Tool del daemon — lo schermo: use-app sul Mac dell'utente e i tool del computer nel box.
// tools.ts unisce le definizioni di tutte le famiglie e le chiama dallo switch di executeTool.

import type { ToolDef } from '../llm'
import type { ToolExecResult, ToolTurnContext } from './types'

export const computerDefs: ToolDef[] = [
  {
    name: 'use-app',
    description: 'Controls the user own Mac: screenshot, open_url {url} (instead of typing an address), open_app, type, key, click {x,y}. type/key/click REQUIRES `app`: it comes to the front.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['screenshot', 'open_url', 'open_app', 'type', 'key', 'click', 'double_click', 'right_click'], description: 'Action to perform' },
        url: { type: "string", description: "URL to open in the user's browser (action open_url; only http: and https:)" },
        x: { type: 'number', description: 'X coordinate in screenshot pixels' },
        y: { type: 'number', description: 'Y coordinate in screenshot pixels' },
        text: { type: 'string', description: 'Text to type (action type)' },
        key: { type: 'string', description: 'Key combo (action key)' },
        app: { type: 'string', description: 'REQUIRED for type/key/click: the app (e.g. Safari)' }
      },
      required: ['action']
    }
  },
]

/**
 * Fase 19a (V5/V6/V7): i tool dello SCHERMO del bot — il computer NEL BOX
 * (dove gira il suo browser), da non confondere con use-app che controlla il
 * MAC dell'utente. Offerti SOLO dove esiste il browser (il loop li aggiunge
 * insieme ai browser_*): senza desktop non hanno senso. request_takeover è
 * per TUTTI i modelli (anche senza visione); computer_observe e computer_act
 * restituiscono un'immagine e vengono tolti quando la visione è falsa.
 */
export const computerToolDefs: ToolDef[] = [
  {
    name: 'request_takeover',
    description:
      'Asks the user to take over your screen for logins, 2FA, CAPTCHA, payments or other human steps. The turn ends; when they are done you receive a message and continue.',
    parameters: {
      type: 'object',
      properties: {
        reason: { type: 'string', description: 'Short reason shown to the user (e.g. "login needed on example.com")' }
      },
      required: ['reason']
    }
  },
  {
    name: 'computer_observe',
    description:
      'Captures the screen of YOUR computer in the sandbox (where the browser runs — NOT the user Mac, that is use-app): screen size and the image. Look before coordinate actions.',
    parameters: { type: 'object', properties: {}, required: [] }
  },
  {
    name: 'computer_act',
    description:
      'Up to 24 ordered actions on the sandbox screen: click {x,y}, move, down, up, type, key, scroll, wait. Pixel coordinates from computer_observe; ends with a fresh screenshot (observe: false skips).',
    parameters: {
      type: 'object',
      properties: {
        actions: {
          type: 'array',
          description: 'The actions in order',
          items: {
            type: 'object',
            properties: {
              kind: { type: 'string', enum: ['click', 'move', 'down', 'up', 'type', 'key', 'scroll', 'wait'], description: 'Action kind' },
              x: { type: 'number', description: 'X in screen pixels (click/move/down/up/scroll)' },
              y: { type: 'number', description: 'Y in screen pixels (click/move/down/up/scroll)' },
              button: { type: 'string', enum: ['left', 'right'], description: 'Mouse button (click)' },
              double: { type: 'boolean', description: 'Double click (click)' },
              text: { type: 'string', description: 'Text to type (type), max 2000 characters' },
              key: { type: 'string', description: 'Key or combo in xdotool syntax (key), e.g. ctrl+l, Return, Tab' },
              direction: { type: 'string', enum: ['up', 'down', 'left', 'right'], description: 'Scroll direction' },
              amount: { type: 'number', description: 'Wheel notches 1-20 (scroll, default 3)' },
              ms: { type: 'number', description: 'Milliseconds to wait (wait), max 5000' }
            },
            required: ['kind']
          }
        },
        observe: { type: 'boolean', description: 'True (default) to capture the screen at the end' }
      },
      required: ['actions']
    }
  }
]

export async function useAppTool(
  agentId: string,
  tool: string,
  input: Record<string, unknown>,
  ctx: ToolTurnContext
): Promise<ToolExecResult> {
  const { executeUseApp } = await import('../../computeruse')
  const r = await executeUseApp(input as unknown as Parameters<typeof executeUseApp>[0], ctx.localGrantCurrent)
  // fase use-app (U4): la bandierina dell'Accessibilità mancante arriva al
  // loop, che conta gli errori del turno e ferma tutto al secondo
  return { output: r.output, meta: { computerUse: true, error: r.error ?? false, ...(r.accessibilityError ? { accessibilityError: true } : {}) }, images: r.images }
}
