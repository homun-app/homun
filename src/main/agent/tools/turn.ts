// Tool del daemon — i tool che il loop gestisce da sé (nessun caso in executeTool).
// tools.ts unisce le definizioni di tutte le famiglie e le chiama dallo switch di executeTool.

import type { ToolDef } from '../llm'

export const turnDefs: ToolDef[] = [
  {
    // fase chat-limiti (CL3): le foto di una pagina letta, IN CHAT — solo url
    // di immagini visti in un web_fetch DI QUESTO TURNO; le scarica il bot con
    // le guardie di web_fetch (la chat non contatta mai il sito)
    name: 'show_images',
    description: 'Shows the user photos in chat as a gallery (1-6 total): urls seen in a web_fetch of this turn, and/or image files of your computer (your home or /workspace, e.g. browser_screenshot files).',
    parameters: {
      type: 'object',
      properties: {
        urls: { type: 'array', items: { type: 'string' }, description: 'Image urls copied from the web_fetch result of this turn' },
        paths: { type: 'array', items: { type: 'string' }, description: 'Files of your computer: /box/home/<you>/… or /workspace/…' },
        caption: { type: 'string', description: 'Short caption shown under the gallery (optional)' }
      },
      required: []
    }
  },
  {
    name: 'post_to_group',
    description: 'Writes a message in one of your groups: the ONLY way to write in the group. In a group turn the group is set; otherwise pass groupId. One message per turn; @name calls a member, @tutti everyone.',
    parameters: {
      type: 'object',
      properties: {
        groupId: { type: 'number', description: 'Group id (outside group turns; inside it is implicit)' },
        text: { type: 'string', description: 'The message for the group' },
        replyTo: { type: 'number', description: 'Id of the message you reply to (optional)' }
      },
      required: ['text']
    }
  },
  {
    name: 'pass',
    description: 'In group turns: stay silent for this turn (explicit choice). Free text does NOT publish anything in the group: you write only with post_to_group.',
    parameters: {
      type: 'object',
      properties: {},
      required: []
    }
  },
  {
    name: 'propose_rule_change',
    description: 'Proposes an approval rule in natural language ("continue on your own when…", "always stop when…"), e.g. after many approvals. Saved only if the user accepts.',
    parameters: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['allow', 'block'], description: "allow = continue when it matches; block = always ask" },
        text: { type: 'string', description: 'The rule in natural language (one sentence)' },
        why: { type: 'string', description: 'Why it helps (shown in the card)' }
      },
      required: ['kind', 'text']
    }
  },
]
