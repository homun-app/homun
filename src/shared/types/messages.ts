// Tipi condivisi — messages. Riesportati da src/shared/types.ts.

import type { ChatGalleryImage } from '../chat-images'

export type EntryKind =
  | 'message'        // messaggio user o assistant (formato pre-fase 3)
  | 'thinking'       // testo libero generato dal modello: NON arriva all'utente, nascosto di default (toggle "mostra ragionamento")
  | 'send-message'   // messaggio del bot all'utente (message.type: text | widget | draft) — nasce SOLO da tool
  | 'tool-call'      // chiamata tool richiesta dal modello
  | 'tool-result'    // esito del tool
  | 'notice'         // nota di sistema (permesso negato, ecc.)
  | 'approval'       // card di approvazione
  | 'event'          // evento (cambio stato, interrupt, fine turno con meta.turnEnd)
  | 'summary'        // fase 4: riepilogo dei turni più vecchi (compaction), visibile solo col toggle ragionamento

/** Esito di fine turno (come GrokBotTaskListTurnEnd + awaiting_user dell'originale). */
export type TurnEnd = 'FINISHED' | 'STOPPED' | 'SUPERSEDED' | 'AWAITING_USER'

// ---- payload dei messaggi del bot (entry kind 'send-message', in meta.message) ----

export interface WidgetOption {
  label: string
  value: string
  description?: string
  style?: 'primary' | 'default'
}

/** Il tool di invio associato a una bozza: eseguito SOLO al click dell'utente. */
export interface DraftVia {
  tool: string
  args: Record<string, unknown>
}

/**
 * Review fase 3 (D1): quali argomenti di via.args alimentano i campi visibili
 * to/subject/body della card (es. { to: 'to', subject: 'subject', body: 'text' }).
 * Unica fonte di verità: via.args, ciò che verrà davvero inviato.
 */
export interface DraftFieldMap {
  to?: string
  subject?: string
  body?: string
}

/** Review fase 3 (D1): argomento di via.args non mappato sui campi visibili, mostrato in "Altri parametri". */
export interface DraftExtraArg {
  key: string
  value: string
}

/**
 * Fase 0.3.1001 (M1): perché una bozza è senza via — riga visibile nella
 * card, così l'utente lo scopre subito e non al clic su Invia.
 */
export type DraftSendHint = 'no-tool' | 'pick' | 'missing-required'

export type SendMessagePayload =
  | { type: 'text'; text: string; urgent?: boolean }
  | {
      type: 'widget'
      prompt: string
      helpText?: string
      options: WidgetOption[]
      multiSelect?: boolean
      allowCustom?: boolean
      dismissOnMoveOn?: boolean
    }
  | {
      type: 'draft'
      channel: 'email' | 'slack' | 'other'
      to: string
      subject?: string
      body: string
      via?: DraftVia
      /** D1: mappa campo visibile → argomento di via.args (calcolata alla creazione) */
      fieldMap?: DraftFieldMap
      /** D1: argomenti di via.args non coperti dalla fieldMap — sempre visibili in card ("Altri parametri") */
      extraArgs?: DraftExtraArg[]
      /** D1: true se nessun argomento è mappato sul corpo: modifica del testo disabilitata, argomenti grezzi */
      bodyLocked?: true
      /** M1: la bozza non ha una via e questo è il motivo (riga visibile in card) */
      sendHint?: DraftSendHint
    }
  | {
      /** fase 5: offerta di connessione (funnel §3ter T2-T3) — il bottone "Connetti" è dell'utente */
      type: 'connector'
      connectorId: string
      name: string
      reason?: string
    }
  | {
      /** fase 8 (§3bis L7): apertura di un task thread — card nella chat principale */
      type: 'task'
      taskId: number
      title: string
    }
  | {
      /** fase 8 (§3bis L5): regola di auto-review proposta dall'agente — si salva SOLO al click dell'utente */
      type: 'rule'
      kind: 'allow' | 'block'
      text: string
      why?: string
    }
  | {
      /**
       * Fase 13 (punto 2): proposta di aggiungere un server MCP del registro
       * (o un URL). Tutto in codice tranne `reason`; l'installazione parte
       * SOLO dal click su Aggiungi (mai "sempre").
       */
      type: 'mcp-server'
      /** registry:<nome> oppure url:https://… */
      id: string
      name: string
      /** fase mcp-setup (M2): il nome tecnico del registro (piccolo e grigio nel dettaglio) */
      technicalName?: string
      publisher?: string
      /** fase mcp-setup (M2): icona data: del registro, se c'è (nessuna fetch nuova) */
      logo?: string
      /** fase mcp-setup (M4): l'id del server creato dall'installazione (lo stato si legge da lui) */
      serverId?: string
      /** label di fiducia per il modello (inglese); la UI traduce da trustKind */
      trust: string
      trustKind: 'verified-domain' | 'github-account' | 'unverified'
      /** il dettaglio del kind (dominio verificato o utente GitHub) */
      trustDetail?: string
      siteUrl?: string
      /**
       * N3 (fase mcp-egress-sicurezza): il runtime box-npm è ARGV — command +
       * args separati (npx --yes <pacchetto>@<versione>), MAI una stringa da
       * far interpretare a una shell.
       */
      runtime: { kind: 'remote'; host: string } | { kind: 'box-npm'; command: string; args: string[] }
      /** E4 (fase mcp-env): gli host che il server npm potrà raggiungere dal box */
      allowHosts?: string[]
      /** E4 (fase mcp-env): i metadati del pacchetto npm per la conferma */
      npmMeta?: { version: string; author: string | null; maintainers?: string[]; publishedAt: string | null; weeklyDownloads: number }
      needs:
        | { kind: 'oauth' }
        | { kind: 'key'; header: string }
        | { kind: 'env'; vars: Array<{ name: string; required: boolean; description?: string }> }
      /**
       * fase mcp-setup (M1/M3): il modulo che la card diventa dopo «Aggiungi»
       * (variabili dell'URL e accesso). Solo i server del registro col remote.
       */
      setup?: {
        urlVariables: Array<{
          name: string
          description?: string
          placeholder?: string
          isRequired: boolean
          isSecret: boolean
          default?: string
        }>
        auth: 'oauth' | 'headers'
        /** fase mcp-setup ritocchi (R6): il template dell'URL — il ruolo di ogni variabile (etichetta e validazione) nasce dalla POSIZIONE, non dal nome */
        urlTemplate?: string
        /** l'header col token facoltativo/obbligatorio (template + variabile segreta) */
        tokenHeader?: {
          name: string
          valueTemplate: string
          description?: string
          variable: string
          variableDescription?: string
        }
      }
      /** fiducia ≠ dominio verificato: l'avviso che il server è di terzi */
      thirdPartyWarning?: true
      /** proposta nata in un turno contaminato: avviso in cima alla card */
      untrusted?: true
      /**
       * modalità host: il server stdio non si installa, bottone disattivato.
       * Fase 17c: CODICE (es. 'host-mode') — la UI lo traduce
       */
      disabledReason?: string
      reason?: string
    }
  | {
      /**
       * M3 (fase beta12-correzioni): il bot indica la finestra «Server MCP»
       * quando un connettore non c'è né nel catalogo né in Composio. La card
       * NON collega niente da sola: un solo bottone «Apri Server MCP» che
       * apre la finestra — l'aggiunta resta un gesto dell'utente.
       */
      type: 'mcp-window'
      /** il servizio che manca, come lo nomina il bot (es. "Mattermost") */
      service?: string
      reason?: string
    }
  | {
      /**
       * V6 (fase stato-vivo): la scheda per accendere un plugin PRESENTE ma
       * SPENTO (tool offer_enable_plugin) — logo, nome, riga grigia PL1 e la
       * frase del bot (ripulita come X2), coi bottoni Attiva / Non ora. Non
       * accende niente da sola: il click fa quello che fa l'interruttore V5
       * e, se il test riesce, accoda il turno PLUGIN_ENABLED_RESUME.
       */
      type: 'enable-plugin'
      /** l'id del server/plugin come lo nomina la riga «switched off» */
      pluginId: string
      /** il nome per la scheda (il id non si mostra) */
      name: string
      reason?: string
    }
  | {
      /**
       * Fase 13 (punto 4): proposta di installare un plugin di un marketplace
       * (formato Claude Code). L'installazione parte SOLO dal click su
       * Installa; hook/bin/monitor/LSP non si importano MAI (elenco "ignored").
       */
      type: 'plugin'
      /** plugin:<nome>@<marketplace> */
      id: string
      name: string
      marketplace: string
      trust: string
      /** fase 17c (C5): true = marketplace ufficiale — la UI traduce la fiducia da qui */
      official?: boolean
      repoUrl?: string
      /** i primi 12 caratteri dello sha effettivo */
      sha12: string
      /** Local review identity. Older cards require a fresh proposal. */
      reviewRef?: string
      skills: string[]
      /** fase 17c (C5): codice del runtime del server (la UI traduce); runtimeDetail = host o comando */
      servers: Array<{ name: string; runtimeKind: 'unsupported' | 'remote' | 'box'; runtimeDetail: string; runtimeLabel?: string }>
      settings: Array<{ key: string; description?: string; sensitive?: boolean }>
      /** componenti presenti ma NON importate (non girano in SandBot) */
      ignored: string[]
      untrusted?: true
      reason?: string
    }
  | {
      /** fase 12 (punto 2): card del sottoagente lanciato — l'unica riga del figlio nella chat del padre */
      type: 'subagent'
      subagentId: string
      title: string
    }
  | {
      /**
       * Fase chat-limiti (CL3): galleria di immagini lette dal web e mostrate
       * in chat. Il file è in <dataDir>/chat-images col nome dall'hash: il
       * renderer lo carica da homun:// (shared/chat-images), MAI dall'URL
       * remoto del sito (privacy: il sito non deve vedere l'IP dell'utente).
       */
      type: 'images'
      images: ChatGalleryImage[]
      caption?: string
    }
  | {
      /** fase 14 (punto 2): card del documento salvato in libreria, col bottone Apri */
      type: 'document'
      id: string
      title: string
      version: number
      /** parts asked for that the saved version does not hold */
      missing?: string[]
      /** the saved version could not be read back */
      unread?: boolean
      /** the job that was writing it did not finish */
      partial?: boolean
    }
  | {
      /** fase 14 (punto 3): card del grafico salvato in libreria */
      type: 'chart'
      id: string
      title: string
    }
  | {
      /**
       * Fase 14 (punto 7d): card del fill di un login — "Compilo il login
       * «label» su origin?". Consenti = per questo turno; Sempre per questo
       * sito = concessione (loginId, origin) revocabile; Nega.
       */
      type: 'fill'
      /** id del login nel vault */
      id: string
      label: string
      origin: string
      /** quali campi verranno compilati (username/password/totp) */
      fields: string[]
    }
  | {
      /**
       * Fase 14 (punto 7e): modulo sicuro — l'utente compila un dato sensibile
       * che NON passa dalla chat (campi di tipo password, salvati via RPC nel
       * vault). Il modello riceve solo l'esito.
       */
      type: 'secure-input'
      kind: 'login' | 'secret'
      /** login: etichetta; secret: nome proposto (modificabile) */
      label?: string
      name?: string
      /** login: origine precompilata e modificabile */
      origin?: string
      reason: string
      /** P5 (fase 14 correzioni): richiesta nata in un turno contaminato — la UI avvisa di controllare l'origine */
      untrusted?: true
    }
  | {
      /** fase 14 (punto 7f): card di conferma del contatto che il bot vuole salvare */
      type: 'contact'
      name: string
      emails: string[]
      phones: string[]
      address?: string
      notes?: string
      /** proposta nata in un turno contaminato: avviso in card */
      untrusted?: true
    }
  | {
      /**
       * Fase 19a (V5): il bot chiede all'utente di prendere il controllo del
       * SUO schermo (login, 2FA, CAPTCHA, pagamento). Il turno finisce in
       * attesa; il bottone «Apri lo schermo» apre il pannello già in controllo
       * e «Ho finito» (screen:release) riapre il turno del bot.
       */
      type: 'takeover-request'
      /** il motivo breve scritto dal bot (dato, mostrato com'è) */
      reason: string
    }
  | {
      /**
       * fase cartelle-mac (CM5): la card di permesso «Posso cercare in
       * <cartella>?» — nasce quando cerca_file o leggi_file non hanno
       * cartelle (o il percorso sta fuori da tutte). Il turno aspetta;
       * «Solo questa volta» (allow/turn), «Collega a questo bot» (l'RPC di
       * CM1, poi allow/link), «No» (deny). `wellKnown` dice se è una delle
       * tre cartelle note, che la card nomina tradotte.
       */
      type: 'folder-ask'
      purpose: 'cerca' | 'leggi'
      /** il percorso REALE della cartella proposta */
      path: string
      name: string
      shortPath: string
      wellKnown: 'documents' | 'desktop' | 'downloads' | null
      tool: string
    }

/**
 * meta di una entry 'send-message':
 * - call: la tool-call che l'ha prodotta (per ricostruire la storia del modello)
 * - message: il payload (text | widget | draft)
 * - respondedValue / widgetDismissed: stato del widget dopo l'azione dell'utente
 * - status: per le bozze, 'pending' → 'sent' | 'discarded' | 'error'
 * - fallback: true se il testo è il recupero di un turno senza send_to_user
 */
export interface SendMessageMeta {
  call?: { id: string; name: string; arguments: string }
  message: SendMessagePayload
  respondedValue?: string | string[]
  widgetDismissed?: boolean
  widgetDismissalReason?: 'newer-return'
  status?: 'pending' | 'sent' | 'discarded' | 'error'
  fallback?: boolean
  /** fase 6: true finché il messaggio è trattenuto nell'outbox (consegna alla finestra) */
  held?: boolean
  /**
   * Fase 7 (correzione A2): delega send_to_agent — entry visibile nella chat
   * del MITTENTE come "A <nome bot>", con destinatario e hop del messaggio.
   */
  toAgentId?: string
  toAgentName?: string
  hop?: number
  agentSend?: boolean
  /**
   * Fase 8 (§3bis L5): l'azione è stata approvata/inviata dall'auto-review
   * con una regola dell'utente (approvazioni e bozze auto-inviate).
   */
  autoApproved?: boolean
  ruleMatched?: string
  /**
   * RW (fase revisore sulla richiesta): SECONDO COSA l'auto-review ha
   * approvato — 'request' (giudizio sulla richiesta del proprietario: in
   * chat si vede il reason del revisore) o 'rule' (regola citata, in
   * ruleMatched). Le entry vecchie senza il campo sono a regola.
   */
  autoBasis?: 'rule' | 'request'
  /**
   * R2 (fase app — ritocchi): l'esito dell'invio di una bozza (output dello
   * strumento, troncato a 2 KB e ripulito) — si vede nei «Dettagli» della
   * card, mai come notice né JSON grezzo in chat.
   */
  sendResult?: string
  reason?: string
  /** fase 8: esito della regola proposta dall'agente (aggiunta o scartata dall'utente) */
  ruleStatus?: 'added' | 'dismissed'
  /** fase 8 (§3bis L7): l'entry appartiene al sotto-transcript di questo task */
  taskId?: number
  /**
   * Fase 19a (V5): stato della card takeover-request — 'pending' alla
   * richiesta, 'done' quando l'utente ha finito, 'expired' dopo 30 minuti.
   */
  takeover?: 'pending' | 'done' | 'expired'
  /**
   * Fase Composio OAuth (C5): la chiave del link di collegamento di una card
   * «Collega <app> tramite Composio» — il clic dell'utente la apre nel
   * browser e il daemon aspetta il login (WAIT_FOR_CONNECTIONS).
   */
  gatewayKey?: string
  /**
   * Fase risposta (R1): la entry È la risposta finale del turno (il testo
   * della chiamata senza strumenti, promosso da thinking a send-message).
   */
  final?: boolean
  /**
   * Fase risposta (R9): il result ESATTO che il modello ha visto per la
   * consegna di questa entry (message_user: tetto dei 500 caratteri
   * dichiarato) — la storia lo ricostruisce identico.
   */
  resultText?: string
}

export interface TranscriptEntry {
  id: number
  agentId: string
  kind: EntryKind
  role: 'user' | 'assistant' | 'system'
  content: string
  meta: Record<string, unknown> | null
  createdAt: number
}

/**
 * B2 (fase b20-bug): il «Riprova» di un avviso di risposta vuota — il job da
 * riaccodare per ripetere ESATTAMENTO il turno finito vuoto (lo stesso testo
 * e la stessa origine). Lo scrive il loop nel meta.retry dell'avviso; lo legge
 * l'RPC turn:retry.
 */
export interface TurnRetry {
  kind: 'user-message' | 'task-run'
  payload: Record<string, unknown>
}

/** B2: l'esito del «Riprova» (notRetryable = l'entry non è un avviso di risposta vuota; alreadyQueued = già in coda o in corso; notEnqueued = rifiutato dalla coda; busy = la stessa chat ha altro lavoro in coda). */
export interface TurnRetryResult {
  ok: boolean
  jobId?: number
  error?: 'notRetryable' | 'alreadyQueued' | 'notEnqueued' | 'busy'
}

/**
 * Fase 17c (C1): un testo della UI salvato o prodotto dal daemon/main, come
 * codice stabile + valori (lo stato dell'arte di Slack/Discord e ICU: chi
 * mostra il testo lo traduce col catalogo, così la storia cambia lingua con
 * l'utente). I valori sono SOLO stringhe e numeri; un valore che è a sua
 * volta testo da tradurre si scrive come `select` su un codice o come id
 * separato. I testi esterni (errori di provider, output di tool) entrano
 * come valori, invariati.
 */
export interface UiText {
  id: string
  values?: Record<string, string | number>
}

/**
 * Fase 17c (C5): un campo bilingue dei dati statici (catalogo connettori,
 * template). La forma stringa resta valida (dati preesistenti e nomi propri
 * che non si traducono): pickLang la sceglie.
 */
export type Localized = string | { it: string; en: string }
