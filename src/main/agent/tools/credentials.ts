// Tool del daemon — le credenziali e i contatti (li gestisce il loop con una card: nessun caso in executeTool).
// tools.ts unisce le definizioni di tutte le famiglie e le chiama dallo switch di executeTool.

import type { ToolDef } from '../llm'

export const credentialsDefs: ToolDef[] = [
  {
    name: 'fill_credential',
    description: 'Fills a vault login into the open browser page: value from vault to field, never through chat, only on its exact origin. On a registration form use id=new to generate and store a password, even if another login exists for the site. Homun checks permissions. Requires one of username_ref, password_ref, totp_ref.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Login id or new for signup. Use filled username_ref and password_ref to generate and save.' },
        username_ref: { type: 'string', description: 'Ref of the username field (optional)' },
        password_ref: { type: 'string', description: 'Ref of the password field (optional)' },
        confirm_password_ref: { type: 'string', description: 'Optional second new-password field for signup only, never a code or a current password.' },
        totp_ref: { type: 'string', description: 'Ref of the TOTP code field (optional)' }
      },
      required: ['id']
    }
  },
  {
    name: 'request_secure_input',
    description: 'Asks sensitive data with a SECURE FORM card (login: origin, username, password, TOTP; secret: name and value): encrypted into the vault; you see only the outcome. For existing credentials only. Never request a new registration password. Use fill_credential id=new instead.',
    parameters: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['login', 'secret'], description: 'What to ask for' },
        label: { type: 'string', description: 'Login label (for kind login)' },
        origin: { type: 'string', description: 'https origin of the site, pre-filled in the form (for kind login, optional)' },
        name: { type: 'string', description: 'Proposed secret name (for kind secret)' },
        reason: { type: 'string', description: 'Why it is needed (one sentence, shown in the form)' }
      },
      required: ['kind', 'reason']
    }
  },
  {
    name: 'save_contact',
    description: "Saves a contact in the user's vault (with their confirmation on a card): name, emails, phones, address and notes. A new contact is saved ONLY with this tool.",
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Contact name' },
        emails: { type: 'array', items: { type: 'string' }, description: 'Email addresses' },
        phones: { type: 'array', items: { type: 'string' }, description: 'Phone numbers' },
        address: { type: 'string', description: 'Address (optional)' },
        notes: { type: 'string', description: 'Notes (optional)' }
      },
      required: ['name']
    }
  }
]
