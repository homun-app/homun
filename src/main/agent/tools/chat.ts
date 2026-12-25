// Tool del daemon — i tool della conversazione con l'utente (li gestisce il loop: nessun caso in executeTool).
// tools.ts unisce le definizioni di tutte le famiglie e le chiama dallo switch di executeTool.

import type { ToolDef } from '../llm'

export const chatDefs: ToolDef[] = [
  {
    name: 'send_to_user',
    description: 'Sends a message to the user in chat (markdown). In group turns it is the ONLY way to talk to the user: free text stays private. A brief progress message before long work, then the final result.',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'The message (markdown) to show in chat' },
        urgent: { type: 'boolean', description: 'true only for what the user must act on within hours (never summaries)' }
      },
      required: ['text']
    }
  },
  // fase risposta (R2): il progresso dei lavori lunghi, fuori dai gruppi —
  // la descrizione segue il senso di Rakazo (longWorkProgressGuidance): mai
  // la risposta finale, mai un report; la risposta completa va nel testo
  // normale della risposta
  {
    name: 'message_user',
    description: 'Sends the user a SHORT progress message while long work is still running: a sentence or two, a few per turn, never the final answer (that is the text of your final reply). Capped at 500 characters.',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'The progress note to show in chat (max 500 characters)' },
        urgent: { type: 'boolean', description: 'true only for what the user must act on within hours (never summaries)' }
      },
      required: ['text']
    }
  },
  {
    name: 'ask_user',
    description: 'Ask one question. Prefer clickable choices. ENDS the turn. The reply starts a new turn.',
    parameters: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'Question' },
        helpText: { type: 'string', description: 'Why you ask' },
        options: {
          type: 'array',
          description: '2-4 choices',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string', description: 'Button label' },
              value: { type: 'string', description: 'Defaults to label' },
              description: { type: 'string', description: 'Short hint' },
              style: { type: 'string', enum: ['primary', 'default'], description: 'primary recommends this option' }
            },
            required: ['label']
          }
        },
        multiSelect: { type: 'boolean', description: 'Confirm multiple choices' },
        allowCustom: { type: 'boolean', description: 'Allow free text' },
        dismissOnMoveOn: { type: 'boolean', description: 'Dismiss if the user changes topic' }
      },
      required: ['prompt']
    }
  },
  {
    name: 'draft_external',
    description: 'Prepares an outbound send (email, message, …) as a DRAFT with Send/Discard/Edit buttons: it is sent ONLY when the user clicks Send. If a send tool exists for the channel, set via to it.',
    parameters: {
      type: 'object',
      properties: {
        channel: { type: 'string', enum: ['email', 'slack', 'other'], description: 'Send channel' },
        to: { type: 'string', description: 'Recipient' },
        subject: { type: 'string', description: 'Subject (email, optional)' },
        body: { type: 'string', description: 'Message body' },
        via: {
          type: 'object',
          description: 'Send tool to run on confirmation (optional: filled when only one exists)',
          properties: {
            tool: { type: 'string', description: 'the send tool name for this channel' },
            args: { type: 'object', description: 'Arguments of the send tool', additionalProperties: true }
          },
          required: ['tool', 'args']
        }
      },
      required: ['channel', 'to', 'body']
    }
  },
]
