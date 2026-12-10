// Sandbox — il sistema della CLI Apple: accensione, kernel, versione e stato, col parsing del JSON e della tabella.
// apple-container-argv.ts riesporta i nomi pubblici di tutti i moduli.

/** BX1.4: l'accensione del servizio MAI scarica il kernel di nascosto. */
export function appleSystemStartArgv(): string[] {
  return ['system', 'start', '--disable-kernel-install']
}

/** BX1.4: il kernel raccomandato si installa SOLO dopo il consenso esplicito. */
export function appleKernelSetRecommendedArgv(): string[] {
  return ['system', 'kernel', 'set', '--recommended']
}

/** La versione della CLI (sonda: risponde → installata). */
export function appleVersionArgv(): string[] {
  return ['--version']
}

/** Lo stato del servizio (sonda: la TABELLA di default, il fallback). */
export function appleSystemStatusArgv(): string[] {
  return ['system', 'status']
}

/**
 * OBV1 (fase onboarding-b-dal-vivo): lo status si chiede in JSON —
 * `container system status --format json`. È il formato che la sonda usa
 * PER PRIMO; la tabella di default resta il fallback per una CLI che il
 * flag non lo conosce.
 */
export function appleSystemStatusJsonArgv(): string[] {
  return ['system', 'status', '--format', 'json']
}

/** Lo status letto dall'uscita della CLI (PURO): running, appRoot e arch. */
export interface SystemStatusParsed {
  running: boolean
  /** `paths.appRoot` (dove vive il kernel): null se l'uscita non lo dice */
  appRoot: string | null
  /** `host.architecture`: null se l'uscita non lo dice */
  arch: string | null
}

/**
 * OBV1: il parse del JSON VERO di `system status --format json` (PURO). Le
 * uscite della prova dal vivo sono le fixture dei test
 * (system-status-fixtures.ts): `status === "running"` accende il servizio,
 * `paths.appRoot` e `host.architecture` dicono DOVE guardare il kernel.
 * null = non è JSON valido (o manca lo status): il chiamante prova la
 * tabella. MAI euristiche sul testo.
 */
export function parseSystemStatusJson(stdout: string): SystemStatusParsed | null {
  let o: unknown
  try { o = JSON.parse(stdout) } catch { return null }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null
  const j = o as { status?: unknown; paths?: { appRoot?: unknown }; host?: { architecture?: unknown } }
  if (typeof j.status !== 'string') return null
  return {
    running: j.status === 'running',
    appRoot: typeof j.paths?.appRoot === 'string' && j.paths.appRoot !== '' ? j.paths.appRoot : null,
    arch: typeof j.host?.architecture === 'string' && j.host.architecture !== '' ? j.host.architecture : null
  }
}

/**
 * OBV1: il parse della TABELLA VERA di `system status` (il formato di
 * default, PURO): righe «campo valore» SENZA separatori — `status running`,
 * `paths.appRoot <percorso>`, `host.architecture arm64`. La riga dello
 * status è `^status\s+(\S+)$`: il valore è UNA parola. null = non è la
 * tabella (nessuna riga dello status).
 */
export function parseSystemStatusTable(stdout: string): SystemStatusParsed | null {
  // OBD4d: [ \t]+ — \s+ attraversava il fine riga: con paths.appRoot VUOTO
  // il valore diventava quello della RIGA DOPO (paths.installRoot /usr/local/).
  // Il valore può contenere SPAZI («Application Support»): il gruppo prende
  // la riga (il punto non attraversa \n) e si ripulisce dei bordi [ \t]
  const status = /^status[ \t]+(\S+)[ \t]*$/m.exec(stdout)
  if (!status) return null
  const rawAppRoot = /^paths\.appRoot[ \t]+(.*)$/m.exec(stdout)?.[1] ?? null
  const appRoot = rawAppRoot !== null && rawAppRoot.trim() !== '' ? rawAppRoot.trim() : null
  const arch = /^host\.architecture[ \t]+(\S+)[ \t]*$/m.exec(stdout)?.[1] ?? null
  return { running: status[1] === 'running', appRoot, arch }
}

/**
 * OBV1: il parse dello status, PRIMA il JSON poi la tabella (PURO). Le
 * vecchie euristiche sul testo (`running:` seguito da `:` o `=`, le parole
 * missing/not installed per il kernel) sono VIA: la CLI vera stampa una
 * tabella senza separatori e NON parla mai del kernel.
 */
export function parseSystemStatus(stdout: string): SystemStatusParsed {
  return parseSystemStatusJson(stdout) ?? parseSystemStatusTable(stdout) ?? { running: false, appRoot: null, arch: null }
}
