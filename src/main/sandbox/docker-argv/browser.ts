// Sandbox — il browser del bot nel box: stato, profilo, wrapper, Playwright MCP e file.
// docker-argv.ts riesporta i nomi pubblici di tutti i moduli.

import { CONTAINER_USER, TEST_BOX_PREFIX, BOX_CONTAINER, BOX_MOUNT, boxHomePath } from './box'

// ---- fase 11b (punto 2) + fase 14 correzioni (P2): il browser del bot ----
//
// REGOLA DEL MODULO (P2): un one-shot di root non tocca MAI un percorso che
// il bot può scrivere. I one-shot di root (dockerBoxChownArgv, i helper dei
// plugin, dockerBrowserRootArgv) lavorano SOLO sulla radice di volumi interi
// o in contenitori usa-e-getta separati: chown -R / chmod -R / rm -rf di root
// su percorsi controllabili dal bot sarebbero attaccabili via symlink. Il box
// gira con --cap-drop ALL e no-new-privileges: root lì DENTRO non ha poteri,
// quindi nel container del box non c'è NESSUN exec di root.
//
// REGOLA DEL MODULO (Q1, fase 14 correzioni 2): il `-w` di un `docker exec` è
// SOLO un percorso che esiste SEMPRE — /box o /browser, i punti di mount —
// oppure una cartella che un passo PRECEDENTE ha già creato: la home del bot
// (dockerEnsureHomeArgv, H2) o la cartella di un plugin (l'installazione,
// fase 13). MAI una cartella che crea il processo stesso: l'OCI runtime fa
// chdir PRIMA di eseguire il comando, quindi un `-w` ancora inesistente
// fallisce con rc 127 (chdir to cwd … no such file or directory) prima che
// un mkdir del wrapper possa rimediare — è esattamente Q1: `-w
// /browser/<owner>`, dove /browser/<owner> lo crea il wrapper. Il test di
// guardia in docker-argv.test.ts scorre tutti gli argv esportati col `-w`.

/**
 * Chiusura per inattività: 10 minuti senza azioni, lato NOSTRO (il timer della
 * sessione). Fase 19a (V2): con lo schermo aperto la chiusura la decide il
 * daemon — il timer può essere SOSPESO (vista/controllo/presa di controllo in
 * corso, al massimo 30 minuti) — quindi il --idle-timeout del SERVER principale
 * sale a BROWSER_SERVER_IDLE_MS (rete di sicurezza); i FIGLI restano headless
 * con il tetto breve di qui.
 */
export const BROWSER_IDLE_MS = 10 * 60_000

/**
 * Fase 19a (V2): il --idle-timeout del server del browser PRINCIPALE, che con
 * il desktop ha la finestra aperta: 60 minuti di rete di sicurezza. La chiusura
 * vera la decide il timer nostro (sospeso mentre c'è una vista o un controllo).
 */
export const BROWSER_SERVER_IDLE_MS = 60 * 60_000

/** Al massimo 3 browser contemporanei per box (Chromium pesa e il box ha 4g). */
export const BROWSERS_PER_BOX_MAX = 3

/** Il volume persistente dello stato del browser (montato /browser rw nel box). */
export const BROWSER_VOLUME = TEST_BOX_PREFIX ? `${TEST_BOX_PREFIX}-browser` : 'sandbot-browser'

/** Punto di montaggio del volume del browser nel container del box. */
export const BROWSER_MOUNT = '/browser'

/** Il volume del browser si crea se manca (volume create è idempotente). */
export function dockerBrowserVolumeCreateArgv(): string[] {
  return ['volume', 'create', BROWSER_VOLUME]
}

/**
 * L'utente di TUTTI i processi del browser (P1+P2): pwuser, il non-root
 * 1001:1001 che l'immagine base Playwright prevede apposta per il browser
 * (il Dockerfile ne VERIFICA uid e gid a build time). La shell del bot resta
 * 1000 e NON vede niente di ciò che sta sotto /browser (0700 di 1001): nemmeno
 * il cookie di sessione di un login, e nemmeno le uscite del server MCP
 * (snapshot .yml con i campi compilati).
 */
export const BROWSER_USER = '1001:1001'

/** La cartella dello stato del browser di un proprietario: /browser/<owner>. */
export function browserStateDir(owner: string): string {
  return `${BROWSER_MOUNT}/${owner}`
}

/**
 * Il profilo del browser del PROPRIETARIO (principale): nel volume del
 * browser, MAI sotto /box/home — lo crea il wrapper stesso come 1001 con
 * mkdir -p (nessun root), e il bot (1000) non può né leggerlo né prepararlo.
 */
export function browserProfilePath(owner: string): string {
  return `${browserStateDir(owner)}/profile`
}

/**
 * Il one-shot ROOT della RADICE del volume del browser (P2), sul modello di
 * dockerBoxChownArgv: chown e chmod della SOLA radice /browser, stringa sh -c
 * COSTANTE, contenitore usa-e-getta separato (--rm), eseguito quando si crea
 * (o ricrea) il box — idempotente. Tutto ciò che sta sotto /browser lo crea
 * il wrapper del server come 1001: la regola del modulo (niente root su
 * percorsi del bot) resta intatta perché /browser NON è scrivibile dal bot.
 */
export const DOCKER_BROWSER_ROOT_SH = `chown ${BROWSER_USER} ${BROWSER_MOUNT} && chmod 0700 ${BROWSER_MOUNT}`

/** L'argv del one-shot della radice del volume del browser (P2). */
export function dockerBrowserRootArgv(image: string): string[] {
  return ['run', '--rm', '-v', `${BROWSER_VOLUME}:${BROWSER_MOUNT}`, image, 'sh', '-c', DOCKER_BROWSER_ROOT_SH]
}

/**
 * Il controllo del terreno del browser DOPO lo start, come 1001 (P2), sul
 * modello del controllo di scrivibilità di /box (H1): argv PURO, `test` con
 * `-a` (AND del test POSIX) dentro il container con l'utente GIUSTO — la
 * radice del volume è PROPRIETÀ di 1001 (-O) e scrivibile (-w).
 */
export function dockerBrowserWritableArgv(container: string): string[] {
  return ['exec', '-u', BROWSER_USER, container, 'test', '-O', BROWSER_MOUNT, '-a', '-w', BROWSER_MOUNT]
}

/**
 * La cancellazione del profilo VECCHIO (fase 14 7a) rimasto nella home del
 * bot dalle versioni precedenti (P2): file del BOT (1000), quindi via exec
 * come 1000 — nessun privilegio in gioco, nessun symlink da sfruttare, e un
 * rm di una cartella assente non costa nulla. Si esegue prima di ogni avvio
 * del browser PRINCIPALE: quel profilo non si migra, quei cookie li ha già
 * visti la shell del bot.
 */
export function dockerBrowserOldProfileRmArgv(container: string, owner: string): string[] {
  return ['exec', '-u', CONTAINER_USER, container, 'rm', '-rf', '--', `${boxHomePath(owner)}/.browser/profile`]
}

/**
 * BRB2 (fase browser-riavvio-box): i lock di un avvio PRECEDENTE si tolgono
 * dal volume del browser PRIMA dell'avvio del browser PRINCIPALE (i figli
 * --isolated non usano il profilo e non ne hanno bisogno). Il volume
 * /browser sopravvive allo stop del box: Chromium legge SingletonLock
 * («hostname-pid»), e se nella VM NUOVA un processo qualsiasi ha quel pid,
 * crede il profilo IN USO e l'avvio muore con «Browser is already in use»
 * (il difetto visto dal vivo, 1 corsa su 4). Con l'avvio di BRB1 si SA che
 * il pid file non è di questa VM: i lock sono necessariamente stantii. Si
 * tolgono anche i lock di xauth (Xauthority-c/-l), l'altra traccia di un
 * avvio precedente («xauth: timeout in locking authority file»). Come 1001
 * (BROWSER_USER, i file sono suoi) e argv PURI: un solo rm -f -- coi CINQUE
 * path esatti, chiamato SOLO senza un MCP vivo di QUESTO avvio.
 */
export function dockerBrowserLocksRmArgv(container: string, owner: string): string[] {
  return [
    'exec', '-u', BROWSER_USER, container, 'rm', '-f', '--',
    `${browserProfilePath(owner)}/SingletonLock`,
    `${browserProfilePath(owner)}/SingletonSocket`,
    `${browserProfilePath(owner)}/SingletonCookie`,
    `${browserStateDir(owner)}/Xauthority-c`,
    `${browserStateDir(owner)}/Xauthority-l`
  ]
}

/**
 * Il pid file dell'istanza browser di un proprietario, nel volume del browser
 * (P2): per un FIGLIO il nome porta il suo id. È di 1001 e sta in 0700 di
 * 1001: la shell del bot NON può leggerlo né scriverlo (non può nemmeno
 * fingere un orfano da uccidere).
 */
export function browserPidFile(owner: string, child?: string): string {
  return `${browserStateDir(owner)}/${child ? `mcp-${child}.pid` : 'mcp.pid'}`
}

/**
 * Il wrapper COSTANTE del server browser (punto 2): il pid va nel file del
 * volume del browser (per uccidere gli orfani: se il daemon muore, il
 * processo nel container NON muore da solo), poi `exec playwright-mcp "$@"`.
 * NIENTE setsid (I2): il processo di docker exec è GIÀ leader di sessione e di
 * gruppo, setsid in quel caso forka e il padre esce subito CHIUDENDO lo stdio
 * del client MCP; il pid scritto è anche il pgid, quindi il kill di gruppo
 * (G1) resta valido. P2: gira come 1001 (pwuser) e la cartella del pid se la
 * crea LUI con mkdir -p — nessun root, nessun gruppo supplementare.
 * Q1 (fase 14 correzioni 2): il `-w` del exec è /browser (esiste sempre: è
 * il punto di mount); la cartella del proprietario la crea il wrapper STESSO
 * e poi ci ENTRA con cd — la cwd del server diventa /browser/<owner>, dove
 * finisce il `filename` RELATIVO dello screenshot, come assume
 * copyBrowserScreenshot. Se mkdir o cd falliscono il wrapper esce SUBITO
 * (`|| exit 1`): meglio un errore chiaro che un server vivo nella cartella
 * sbagliata (screenshot dispersi, pid file altrove).
 * BRB1 (fase browser-riavvio-box): accanto al pid si scrive il BOOT_ID del
 * kernel («$$ <boot_id>») — il volume /browser SOPRAVVIVE allo stop e i pid
 * della VM nuova ripartono bassi: senza l'avvio, il pid di un riavvio
 * precedente ammazzerebbe il gruppo di un processo qualunque di pwuser.
 */
export const DOCKER_BROWSER_WRAPPER_SH = [
  'mkdir -p "$(dirname "$1")" && cd "$(dirname "$1")" || exit 1',
  'echo "$$ $(cat /proc/sys/kernel/random/boot_id 2>/dev/null)" >"$1"',
  'shift',
  'exec playwright-mcp "$@"'
].join('\n')

/**
 * BRB1 (fase browser-riavvio-box): lo script COSTANTE che legge pid file e
 * boot_id del box in UN SOLO exec — il pid file (se c'è) e poi la riga
 * «boot <id>» col boot_id di ADESSO. Il path del pid file entra come $1:
 * MAI dati composti in una shell, e il confronto dei DUE valori (quello del
 * file e quello del box) non può vederli di due exec diversi (il box
 * potrebbe riavviarsi in mezzo). Se il boot_id non si legge, la riga esce
 * col valore VUOTO: avvio sconosciuto, niente kill.
 */
export const DOCKER_BROWSER_PID_BOOT_SH = [
  'if [ -f "$1" ]; then cat "$1"; fi',
  "printf 'boot %s\\n' \"$(cat /proc/sys/kernel/random/boot_id 2>/dev/null)\""
].join('\n')

/**
 * BRB1: l'argv della lettura pid+boot, COME 1001 (il pid file sta nella
 * cartella 0700 di pwuser), `-w /browser` (esiste sempre) e lo script
 * COSTANTE col pid file come argomento posizionale.
 */
export function dockerBrowserPidBootReadArgv(container: string, pidFile: string): string[] {
  return ['exec', '-i', '-u', BROWSER_USER, '-w', BROWSER_MOUNT, container, 'sh', '-c', DOCKER_BROWSER_PID_BOOT_SH, 'sh', pidFile]
}

// ---- fase 19a (V2): il DESKTOP del bot — solo per il browser PRINCIPALE ----

/** Il socket VNC in sola lettura del desktop di un proprietario (fase 19a, V2.5). */
export function browserViewSocket(owner: string): string {
  return `${browserStateDir(owner)}/vnc-view.sock`
}

/** Il socket VNC di CONTROLLO del desktop di un proprietario (fase 19a, V3.1). */
export function browserControlSocket(owner: string): string {
  return `${browserStateDir(owner)}/vnc-control.sock`
}

/** Il pid file del x11vnc di controllo, nella cartella del proprietario (V3.1). */
export function browserControlPidFile(owner: string): string {
  return `${browserStateDir(owner)}/vnc-control.pid`
}

/**
 * Il wrapper COSTANTE del desktop del browser PRINCIPALE (fase 19a, V2) — i
 * FIGLI restano col wrapper headless di oggi. Gira come 1001 nella cartella del
 * proprietario e, in ordine: le righe di oggi (mkdir+cd con || exit 1, pid nel
 * file), il cookie MIT-MAGIC-COOKIE casuale di 32 hex VALIDO PER QUALUNQUE
 * display (trucco di xvfb-run: famiglia `ffff`, così non si può preparare un
 * display in anticipo cambiando numero), Xvfb SENZA listener tcp né unix
 * (resta solo il socket astratto di Linux: niente file in /tmp/.X11-unix che
 * la shell del bot potrebbe preparare o sostituire), l'attesa che il display
 * risponda (max 5 s), il visualizzatore x11vnc in SOLA LETTURA su socket unix
 * nella cartella 0700 di 1001 (nessuna porta TCP nel container: la shell del
 * bot, uid 1000 nello stesso namespace di rete, non può vedere né comandare
 * lo schermo), poi DISPLAY/XAUTHORITY ed exec playwright-mcp.
 * Correzione L1 (fase 19a correzioni, misurato sull'immagine noble): x11vnc
 * 0.9.16 NON ha `-unixsockonly` (lo rifiuta ed esce: visualizzatore morto) e
 * col ripiego `-rfbport 0 -unixsock` resta in ascolto su `[::]:5900` —
 * `-noipv6` DA SOLO non la chiude, la chiude `-rfbportv6 -1` (zero listener
 * TCP in /proc/net/tcp*). Ogni x11vnc parte quindi con
 * `-rfbport 0 -rfbportv6 -1 -noipv6 -unixsock ./<nome>.sock`.
 * Xvfb e x11vnc restano nello STESSO gruppo di processi del wrapper: il kill
 * di gruppo di oggi (chiusura dopo inattività, orfani) li chiude insieme al
 * browser.
 */
/**
 * R9 (fase ritocchi-beta31): ripulisce il file Chromium `Preferences` del
 * profilo persistente (PURA), segnando `profile.exit_type = "Normal"` e
 * `profile.exited_cleanly = true` così Chromium non mostra «Restore pages?».
 * Restituisce il JSON aggiornato, oppure `null` se già pulito o non valido.
 */
export function cleanChromiumPreferencesJson(raw: string): string | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const doc = parsed as Record<string, unknown>
  const curProfile = doc.profile
  const profile: Record<string, unknown> =
    curProfile && typeof curProfile === 'object' && !Array.isArray(curProfile)
      ? (curProfile as Record<string, unknown>)
      : {}
  if (profile.exit_type === 'Normal' && profile.exited_cleanly === true) return null
  profile.exit_type = 'Normal'
  profile.exited_cleanly = true
  doc.profile = profile
  return JSON.stringify(doc)
}

/**
 * R9 (fase ritocchi-beta31): programma Node COSTANTE eseguito come utente 1001
 * in `/browser/<owner>` subito prima di `exec playwright-mcp` (solo browser
 * principale, profilo persistente). Aggiorna atomicamente
 * `./profile/Default/Preferences` senza toccare il Dockerfile né ricostruire
 * l'immagine (vale uguale per Docker e per Apple container). Ignora file
 * assenti, corrotti o symlink (regola P2).
 */
export const DOCKER_BROWSER_CLEAN_PREFS_NODE_JS =
  'const fs=require("fs"),p="./profile/Default/Preferences";' +
  'try{' +
  'if(!fs.lstatSync(p).isFile())process.exit(0);' +
  'const d=JSON.parse(fs.readFileSync(p,"utf8"));' +
  'if(!d||typeof d!=="object"||Array.isArray(d))process.exit(0);' +
  'const pr=(d.profile&&typeof d.profile==="object"&&!Array.isArray(d.profile))?d.profile:(d.profile={});' +
  'if(pr.exit_type==="Normal"&&pr.exited_cleanly===true)process.exit(0);' +
  'pr.exit_type="Normal";pr.exited_cleanly=true;' +
  'const t=p+".tmp."+process.pid;' +
  'fs.writeFileSync(t,JSON.stringify(d));fs.renameSync(t,p);' +
  '}catch{}'

export const DOCKER_BROWSER_DESKTOP_WRAPPER_SH = [
  'mkdir -p "$(dirname "$1")" && cd "$(dirname "$1")" || exit 1',
  // BRB1: il pid col BOOT_ID del kernel (il volume sopravvive al riavvio del box)
  'echo "$$ $(cat /proc/sys/kernel/random/boot_id 2>/dev/null)" >"$1"',
  'if command -v mcookie >/dev/null 2>&1; then cookie="$(mcookie)"; else cookie="$(od -An -N16 -tx1 /dev/urandom | tr -d \' \\n\')"; fi',
  // The wildcard family does not wildcard the display number. Create a
  // fresh private authority, never race xauth's reader against its writer.
  "umask 077",
  "[ \"$(printf %s \"$cookie\" | wc -c)\" -eq 32 ] || exit 1",
  "authdir=$(mktemp -d ./.auth.XXXXXXXX) || exit 1",
  "trap 'rm -f -- \"$authdir/Xauthority\" \"$authdir/Xauthority-c\" \"$authdir/Xauthority-l\"; rmdir \"$authdir\" 2>/dev/null || true' EXIT",
  "(",
  "  cd \"$authdir\" || exit 1",
  "  : > ./Xauthority || exit 1",
  "  xauth -f ./Xauthority add \":0\" . \"$cookie\" || exit 1",
  "  entries=$(xauth -f ./Xauthority nlist | sed -e 's/^..../ffff/') || exit 1",
  "  [ -n \"$entries\" ] && printf \"%s\\n\" \"$entries\" | xauth -f ./Xauthority nmerge - || exit 1",
  "  chmod 600 ./Xauthority",
  ") || exit 1",
  "mv -fT \"$authdir/Xauthority\" ./Xauthority || exit 1",
  "rmdir \"$authdir\" || exit 1",
  "trap - EXIT",
  ": > ./display || exit 1",
  // T8.1 (fase 19b): lo stderr di Xvfb e dei due x11vnc finisce nei file della
  // cartella 0700 di 1001, RISCRITTI a ogni avvio (2>): gli avvisi di xkbcomp
  // riempivano daemon.log. «Xvfb did not start» resta sullo stderr del wrapper.
  'Xvfb -displayfd 3 -auth ./Xauthority -nolisten tcp -nolisten unix -screen 0 1280x960x24 3>./display 2>./xvfb.log &',
  "xpid=$!",
  "trap 'kill \"$xpid\" 2>/dev/null || true' EXIT",
  "bound=0",
  "ready=0; i=0",
  'while [ "$i" -lt 50 ]; do',
  '  if [ -s ./display ]; then',
  '    n=$(cat ./display)',
  '    case "$n" in \'\'|*[!0-9]*) ;; *)',
  "      if [ \"$n\" != \"$bound\" ]; then",
  "        xauth -f ./Xauthority add \":$n\" . \"$cookie\" || exit 1",
  "        bound=$n",
  "      fi",
  '      if XAUTHORITY=./Xauthority xdpyinfo -display ":$n" >/dev/null 2>&1; then ready=1; break; fi',
  '    ;; esac',
  '  fi',
  '  i=$((i+1)); sleep 0.1',
  'done',
  '[ "$ready" = 1 ] || { echo "Xvfb did not start" >&2; exit 1; }',
  'unset cookie',
  'n=$(cat ./display)',
  'x11vnc -display ":$n" -auth ./Xauthority -rfbport 0 -rfbportv6 -1 -noipv6 -unixsock ./vnc-view.sock -viewonly -shared -forever -nopw -quiet 2>./x11vnc-view.log &',
  'shift',
  'export DISPLAY=":$n"',
  'export XAUTHORITY="$PWD/Xauthority"',
  // R9: prima di lanciare Chromium col profilo persistente, ripulisce
  // exit_type/exited_cleanly in Preferences così non appare «Restore pages?»
  `node -e '${DOCKER_BROWSER_CLEAN_PREFS_NODE_JS}' || true`,
  'exec playwright-mcp "$@"'
].join('\n')

/**
 * I flag del server Playwright MCP (puro): tutti quelli OBBLIGATORI e NESSUNO
 * dei vietati. --no-sandbox perché il container hardened non concede gli user
 * namespace (il confine è il container); --no-webmcp perché una pagina ostile
 * non può offrire tool al modello; --proxy-server è il confine di rete del
 * browser (punto 3); il profilo è persistente PER BOT (come in Grok);
 * --output-max-size è il tetto di spazio delle uscite del server nel box
 * condiviso (snapshot .yml e log di console a ogni azione, I8).
 * Fase 12 (0e): --config obbligatorio col file /etc/sandbot/playwright-mcp.json
 * del Dockerfile — spegne il traffico di fondo di Chromium (component update,
 * sync, telemetry): connessioni non richieste, rumore nel proxy e privacy.
 * P2 (fase 14 correzioni): TUTTI i browser — principale e FIGLI — girano come
 * 1001 con lo stato nel volume /browser/<owner> (profilo, output con anche le
 * uscite dei figli, pid): MAI un path del browser sotto /box/home, dove la
 * shell del bot potrebbe leggerlo (le uscite .yml contengono i campi compilati).
 * Il figlio resta --isolated (due Chromium sullo stesso profilo si bloccano).
 */
export function browserMcpFlags(agentId: string, proxyPort: number, opts: { child?: boolean; owner?: string } = {}): string[] {
  const owner = opts.owner ?? agentId
  return [
    // fase 19a (V2): il browser PRINCIPALE è HEADFUL sul suo display Xvfb (il
    // desktop del bot); solo i FIGLI restano --headless col wrapper di oggi
    ...(opts.child ? ['--headless'] : []),
    '--browser', 'chromium',
    '--no-sandbox',
    // fase 12 (punto 1): il figlio usa --isolated AL POSTO del profilo
    // persistente (due Chromium sullo stesso profilo si bloccano a vicenda)
    ...(opts.child ? ['--isolated'] : ['--user-data-dir', browserProfilePath(owner)]),
    '--output-dir', opts.child ? `${browserStateDir(owner)}/output-${agentId}` : `${browserStateDir(owner)}/output`,
    '--output-max-size', '52428800',
    '--no-webmcp',
    '--block-service-workers',
    '--proxy-server', `http://host.docker.internal:${proxyPort}`,
    '--timeout-navigation', '30000',
    // correzione L2 (fase 19a correzioni): il PRINCIPALE headful NON ha più
    // --viewport-size — il viewport segue la finestra (con l'emulazione la
    // finestra usciva dallo schermo e outerHeight - innerHeight non era più
    // l'altezza della barra); solo i FIGLI headless lo tengono com'era
    ...(opts.child ? ['--viewport-size', '1280x800'] : []),
    '--image-responses', 'omit',
    // fase 19a (V2): col desktop aperto la chiusura la decide il daemon (il
    // timer nostro è SOSPESO con vista/controllo in corso): il server del
    // principale sale a 60 minuti di rete di sicurezza; i figli restano a 10
    '--idle-timeout', String(BROWSER_SERVER_IDLE_MS),
    '--config', PLAYWRIGHT_MCP_CONFIG
  ]
}

/** Flag VIETATI del server MCP (punto 2): mai accesso ai file senza limiti, mai CDP esterno, mai estensioni, mai devtools. */
export const BROWSER_MCP_FORBIDDEN_FLAGS = [
  '--allow-unrestricted-file-access', '--cdp-endpoint', '--extension', '--caps'
] as const

/**
 * Fase 12 (0e): il file di configurazione del server MCP creato dal Dockerfile
 * (di root, leggibile da tutti): launchOptions.args che spegne il traffico di
 * fondo di Chromium. Flag obbligatorio del launcher.
 */
export const PLAYWRIGHT_MCP_CONFIG = '/etc/sandbot/playwright-mcp.json'

/**
 * Le launchOptions del file (pure, per il test sul contenuto del Dockerfile).
 * Fase 15 (S9): in coda c'è `"--disable-blink-features="` — valore VUOTO,
 * nessuna funzione disattivata. Playwright MCP 0.0.83 aggiunge DA SÉ, nel suo
 * coreBundle, quel flag con valore "AutomationControlled" quando non ne trova
 * uno negli args:
 *
 *   if (browserName === "chromium") {
 *     browser.launchOptions.args = browser.launchOptions.args ?? [];
 *     if (!browser.launchOptions.args.some((a) => a.includes("--disable-blink-features")))
 *       browser.launchOptions.args.push(`--disable-blink-features=AutomationControlled`);
 *   }
 *
 * Quel valore nasconde ai siti l'automazione (navigator.webdriver): un agente
 * che agisce per conto dell'utente si presenta come browser automatizzato,
 * niente misure anti-rilevamento. Il controllo cerca SOLO la stringa
 * "--disable-blink-features": con il nostro arg vuoto la trova e non aggiunge
 * più AutomationControlled.
 * Correzione L2 (fase 19a correzioni, misurato): in FONDO agli args ci sono
 * `"--window-position=0,0"` e `"--window-size=1280,960"` — col principale
 * headful Chromium apriva la finestra a (10,10) grande 1288×931, USCENDO dallo
 * schermo da 1280; così sta a (0,0) dentro lo schermo e l'offset reale è
 * outerHeight - innerHeight (0, 87 misurato). Sui figli headless sono innocui.
 * La STESSA stringa vive nel Dockerfile (il test le confronta).
 */
export const PLAYWRIGHT_MCP_CONFIG_JSON =
  '{"browser":{"launchOptions":{"args":["--disable-background-networking","--disable-component-update","--disable-sync","--no-pings","--disable-domain-reliability","--disable-features=OptimizationHints,MediaRouter,Translate,AutofillServerCommunication","--disable-blink-features=","--window-position=0,0","--window-size=1280,960"]}}}'

/**
 * L'argv del launcher del browser di un bot (puro): `docker exec -i` col
 * wrapper COSTANTE (pid file come $1, assoluto in /browser/<owner>) e i flag
 * del server MCP. P2: il browser — PRINCIPALE e FIGLIO — gira come 1001:1001
 * (pwuser) e il bot non vede nulla del suo stato. Q1 (fase 14 correzioni 2):
 * `-w /browser` (BROWSER_MOUNT), NON /browser/<owner> — l'OCI runtime fa
 * chdir PRIMA di avviare il wrapper, e al primo avvio quella cartella non
 * esiste ancora (la crea il mkdir del wrapper): `-w /browser/<owner>` faceva
 * morire OGNI avvio con rc 127 e il daemon vedeva solo `MCP error -32000:
 * Connection closed`. Nella cartella del proprietario ci entra il wrapper
 * col cd.
 */
export function dockerBrowserMcpArgv(agentId: string, proxyPort: number, opts: { child?: boolean; owner?: string } = {}): string[] {
  const owner = opts.owner ?? agentId
  return [
    'exec', '-i',
    '-u', BROWSER_USER,
    '-w', BROWSER_MOUNT,
    BOX_CONTAINER,
    // fase 19a (V2): il PRINCIPALE parte col wrapper del DESKTOP (Xvfb +
    // x11vnc -viewonly, stesso gruppo di processi del server); i FIGLI restano
    // col wrapper headless di oggi
    'sh', '-c', opts.child ? DOCKER_BROWSER_WRAPPER_SH : DOCKER_BROWSER_DESKTOP_WRAPPER_SH, 'sh',
    browserPidFile(owner, opts.child === true ? agentId : undefined),
    ...browserMcpFlags(agentId, proxyPort, opts)
  ]
}

/**
 * Lettura di un file del volume del browser COME 1001 (P2): il pid file degli
 * orfani è di 1001 in una cartella 0700 di 1001 — la shell del bot (1000) non
 * può arrivarci, il daemon ci arriva col suo exec. Path come argomento di
 * cat, mai shell.
 */
export function dockerBrowserReadFileArgv(container: string, path: string): string[] {
  return ['exec', '-i', '-u', BROWSER_USER, '-w', BROWSER_MOUNT, container, 'cat', '--', path]
}

// ---- P2: la copia dello screenshot (volume privato → home del bot) ----

/**
 * Lettura dei byte di un file del volume del browser come base64 (P2): il
 * daemon legge COME 1001 (il file è suo) e i byte PNG attraversano il canale
 * stdout CODIFICATI — un `cat` nudo finirebbe in una stringa JS UTF-8 e i
 * byte binari si corromperebbero. `-w 0`: niente a capo ogni 76 colonne.
 */
export function dockerBrowserReadB64Argv(container: string, path: string): string[] {
  return ['exec', '-u', BROWSER_USER, container, 'base64', '-w', '0', '--', path]
}

/**
 * La scrittura atomica dei byte decodificati, COME 1000, nella home del bot
 * (P2): la STESSA forma di DOCKER_WRITE_SH (temporaneo nella STESSA cartella,
 * poi rename atomico) ma stdin è base64 che `base64 -d` decodifica — così il
 * PNG attraversa il canale testale senza corrompersi e il file finale è di
 * 1000, leggibile dal bot come prima.
 */
export const DOCKER_WRITE_B64_SH = 'mkdir -p "$(dirname "$1")" && base64 -d >"$1.sandbot-tmp" && mv -f "$1.sandbot-tmp" "$1"'

/**
 * A new file in the home of the bot, never over another one: a temporary with a name nobody can guess,
 * then a link, which fails when the name is taken. A Downloads that points elsewhere is refused.
 */
export const DOCKER_NEW_B64_SH = 'd="$(dirname "$1")"; mkdir -p "$d" && [ ! -L "$d" ] && t="$(mktemp "$d/.in-XXXXXXXX")" || exit 1; base64 -d >"$t" && chmod 644 "$t" && ln -T "$t" "$1"; r=$?; rm -f "$t"; exit $r'

export function dockerBrowserWriteB64Argv(container: string, path: string): string[] {
  return ['exec', '-i', '-u', CONTAINER_USER, '-w', BOX_MOUNT, container, 'sh', '-c', DOCKER_NEW_B64_SH, 'sh', path]
}

/** The size of a file in the private space of the browser. */
export function dockerBrowserStatSizeArgv(container: string, path: string): string[] {
  return ['exec', '-u', BROWSER_USER, container, 'stat', '-c', '%s', '--', path]
}

/** A file of the bot handed to the browser, in its private space: the bot can no longer change it. */
export function dockerBrowserPutB64Argv(container: string, path: string): string[] {
  return ['exec', '-i', '-u', BROWSER_USER, '-w', BROWSER_MOUNT, container, 'sh', '-c', DOCKER_WRITE_B64_SH, 'sh', path]
}

/** Removes the files handed to the browser once it is closed. */
export function dockerBrowserRmDirArgv(container: string, path: string): string[] {
  return ['exec', '-u', BROWSER_USER, container, 'rm', '-rf', '--', path]
}

/** Cancellazione dell'originale nella copia dello screenshot, COME 1001 (P2). */
export function dockerBrowserRmFileArgv(container: string, path: string): string[] {
  return ['exec', '-u', BROWSER_USER, container, 'rm', '-f', '--', path]
}
