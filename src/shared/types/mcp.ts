// Tipi condivisi — mcp. Riesportati da src/shared/types.ts.

export interface McpServerInfo {
  id: string
  name: string
  transport: 'stdio' | 'http'
  command?: string
  args?: string[]
  url?: string
  enabled: boolean
  /**
   * V4 (fase stato-vivo): CHI ha spento il server — 'user' (l'utente, non si
   * tocca MAI), 'add-failed' (aggiunta fallita, disableFailedServer),
   * 'never-connected' (migrazione P7). Assente = acceso, o spento dalle
   * versioni di prima della fase (la riparazione V4 lo riaccende se risponde).
   */
  disabledReason?: 'user' | 'add-failed' | 'never-connected'
  /** P7: la PRIMA connessione riuscita del server http — la prova che funziona */
  firstOkAt?: number
  /** fase 5: autenticazione http — i valori segreti vivono cifrati, non qui */
  auth?: { kind: 'oauth' | 'bearer' | 'headers' }
  /** fase 5: id del connettore del catalogo che ha creato questo server */
  catalogId?: string
  /** fase 13 (punto 5): per quali bot è abilitato (['*'] = tutti) */
  enabledFor?: string[]
  /** fase 13: da dove arriva il server (registro, plugin, gateway, npm) */
  source?:
    | { kind: 'registry'; name: string; version?: string }
    | { kind: 'plugin'; plugin: string; marketplace: string; sha: string }
    | { kind: 'gateway'; preset?: string }
    /** E4 (fase mcp-env): pacchetto npm proposto dal bot, versione FISSATA */
    | { kind: 'npm'; package: string; version: string; allowHosts?: string[] }
  /** fase 13: server stdio che gira nel box (docker exec) */
  box?: { workdir: string; command: string; args?: string[]; envKeys?: string[] }
  /**
   * E4 (fase mcp-env): l'USCITA DI RETE del server nel box — SOLO gli host
   * dichiarati (più registry.npmjs.org finché non è installato), dal proxy
   * per-server. installedAt si segna al primo avvio riuscito.
   */
  egress?: { allowHosts: string[]; installedAt?: number }
  /**
   * fase 13 (correzione L1): la DICHIARAZIONE del server di plugin (template
   * pubblici del repository, placeholder NON sostituiti — mai valori dell'utente):
   * url, headers ed env si ricalcolano alla connessione con i valori dello store.
   */
  pluginSpec?: { url?: string; headers?: Record<string, string>; env?: Record<string, string> }
  /**
   * E1 (fase mcp-env): le VARIABILI del server stdio manuale — solo la
   * DICHIARAZIONE (nome + segreto sì/no); i valori SEGRETI vivono solo nello
   * store cifrato (mai qui, mai nei settings in chiaro)
   */
  envSpec?: Array<{ name: string; secret: boolean }>
  /** E1: i valori NON segreti delle variabili dichiarate in envSpec */
  envValues?: Record<string, string>
  /**
   * fase mcp-setup (M1): template `{var}` dell'URL del registro + valori NON
   * segreti; i segreti vivono solo nello store cifrato
   */
  urlTemplate?: string
  vars?: Record<string, string>
  headerTemplates?: Array<{ name: string; valueTemplate: string; isRequired?: boolean; isSecret?: boolean; description?: string; variables?: Array<{ name: string; description?: string; isSecret?: boolean }> }>
  /** fase 13: installato ma in attesa di valori; fase mcp-setup: 'setup' = il modulo della card/foglio */
  needsAuth?: { kind: 'key' | 'env' | 'settings' | 'setup'; keys: string[] }
  /** fase 13: fiducia della scheda Installati */
  trustLabel?: string
  /** fase 17c (C5): il kind della fiducia — la UI lo traduce */
  trustKind?: 'verified-domain' | 'github-account' | 'unverified'
  /** fase mcp-setup (M6.1) / V1: lo stato dell'ultima prova (connectors.state) e il suo errore in parole — come li manda connectors:installed */
  stateStatus?: string
  stateError?: string
  /** fase 13 (correzione L1): OAuth scaduto/da rifare → bottone "Riconnetti" nella scheda Installati */
  needsReauth?: boolean
  /**
   * fase 13 (correzione 2, M2): il server OAuth non ha MAI avuto token
   * (appena installato da un plugin) — lo stesso bottone dice "Connetti"
   * invece di "Riconnetti" (che resta per la sessione scaduta).
   */
  neverAuthorized?: boolean
  /**
   * fase mcp-setup ritocchi (R1): il prefisso STABILE degli strumenti
   * (mcp__&lt;toolSlug&gt;__), deciso all'installazione e mai più cambiato — il
   * nome mostrato può cambiare (titolo del registro) senza cambiare i tool.
   */
  toolSlug?: string
}

// ---- fase mcp-setup (M3): il modulo di configurazione di un server ----

/** Un campo del modulo: variabile dell'URL (http) o d'ambiente (stdio). */
export interface McpServerSetupField {
  name: string
  description?: string
  placeholder?: string
  isRequired: boolean
  isSecret: boolean
  /** il valore NON segreto già salvato nella config (i segreti non tornano MAI) */
  value?: string
  /** una variabile segreta già salvata si mostra «•••• salvato · cambia» */
  saved?: boolean
}

/** Il campo del token: l'header col template e la sua variabile segreta. */
export interface McpServerSetupTokenHeader {
  name: string
  valueTemplate: string
  description?: string
  variable: string
  variableDescription?: string
  /** c'è già un valore risolto nello store cifrato */
  saved: boolean
}

/** Lo spec del modulo di un server installato (per la card M4 e il foglio M6). */
export interface McpServerSetupSpec {
  serverId: string
  name: string
  transport: 'http' | 'stdio'
  /** variabili dell'URL (http) o d'ambiente (stdio, M6.3) */
  variables: McpServerSetupField[]
  auth: 'oauth' | 'headers' | 'env'
  tokenHeader?: McpServerSetupTokenHeader
  /** fase mcp-setup ritocchi (R6): il template `{var}` dell'URL — il ruolo di ogni variabile nasce dalla POSIZIONE */
  urlTemplate?: string
  /** true quando manca qualcosa: il modulo si apre, il server non è partito */
  needsSetup: boolean
  /** fase mcp-setup (M6.1): lo stato dell'ultima prova (connectors.state) */
  stateStatus?: string
}

/** L'esito del collegamento dal modulo: codice per la UI, dettaglio tecnico. */
export interface McpServerConnectResult {
  ok: boolean
  /** i nomi completi degli strumenti quando il collegamento riesce */
  tools?: string[]
  error?: string
  /** il codice dell'errore UMANO (la UI lo traduce) */
  reason?: 'invalid-value' | 'unreachable' | 'unauthorized' | 'not-mcp' | 'oauth' | 'needs-window'
  /** campo → errore di validazione (M1.4) */
  fieldErrors?: Record<string, string>
}

/**
 * Segreto di un server MCP manuale (fase 5): bearer token o header statici.
 * Viaggia una sola volta dal renderer al daemon e viene conservato CIFRATO
 * (mai nei settings in chiaro).
 */
export interface McpServerSecret {
  bearerToken?: string
  headers?: Record<string, string>
  /** E1 (fase mcp-env): i valori SEGRETI delle variabili del server stdio manuale (cifrati nello store, kind 'env') */
  env?: Record<string, string>
}
