// Sandbox — il terminale del box: programma Python e gestione dei pid.
// docker-argv.ts riesporta i nomi pubblici di tutti i moduli.

import { CONTAINER_USER, BOX_CONTAINER, BOX_MOUNT, boxHomePath } from './box'

// ---- fase 19b (T2): il TERMINALE del bot — una shell interattiva nel box ----

/**
 * La cartella dei pid file dei terminali di un proprietario, nella SUA home
 * (fase 19b, T2.3): il programma Python scrive lì `<pid>.pid` (il nome È il
 * pgid: il processo di docker exec è leader di gruppo) e lo cancella
 * all'uscita; all'avvio del daemon i pid rimasti sono orfani da chiudere.
 */
export function terminalPidDir(owner: string): string {
  return `${boxHomePath(owner)}/.sandbot/terminals`
}

/**
 * Il programma del terminale nel box (fase 19b, T2.1): un PTY con una shell di
 * login BASH che gira con la STESSA identità dei comandi del bot (uid 1000,
 * HOME nella home del proprietario — la mette l'argv di dockerTerminalArgv).
 * Ingresso su stdin come frame `[kind:u8][len:u32be][payload]` (kind 0 = byte
 * per il pty, kind 1 = resize TIOCSWINSZ con cols:u16be rows:u16be, limitati
 * 1–1000); un frame più grande di 1 MiB chiude la sessione. L'uscita del pty
 * va su stdout come BYTE GREZZI (os.write, mai print). Alla chiusura (EOF di
 * stdin o pty morto): SIGHUP al gruppo della shell, attesa del figlio,
 * rimozione del pid file, uscita.
 * Adattato da Rakazo (Apache-2.0), src/terminal/server.ts (TERMINAL_SERVER_PROGRAM).
 */
export const TERMINAL_PROGRAM_PY = [
  'import fcntl, os, pty, select, signal, struct, sys, termios',
  '',
  'cwd = sys.argv[1] if len(sys.argv) > 1 else ""',
  'MAX_FRAME = 1 << 20',
  '',
  'def write_all(fd, data):',
  '    while data:',
  '        data = data[os.write(fd, data):]',
  '',
  '# pid file for orphans: the file NAME is the pid (which, with docker exec,',
  '# is also the pgid); on a clean exit the file is removed here',
  'pid_dir = os.path.join(cwd or os.path.expanduser("~"), ".sandbot", "terminals")',
  'pid_file = ""',
  'try:',
  '    os.makedirs(pid_dir, exist_ok=True)',
  '    pid_file = os.path.join(pid_dir, "%d.pid" % os.getpid())',
  '    with open(pid_file, "w") as h:',
  '        h.write(str(os.getpid()))',
  'except OSError:',
  '    pid_file = ""',
  '',
  'pid, fd = pty.fork()',
  'if pid == 0:',
  '    try:',
  '        os.chdir(cwd)',
  '    except OSError:',
  '        os.chdir(os.path.expanduser("~"))',
  '    env = dict(os.environ, TERM="xterm-256color")',
  '    os.execvpe("/bin/bash", ["bash", "-l"], env)',
  '',
  'def cleanup():',
  '    try:',
  '        os.killpg(pid, signal.SIGHUP)',
  '    except OSError:',
  '        pass',
  '    try:',
  '        os.close(fd)',
  '    except OSError:',
  '        pass',
  '    try:',
  '        os.waitpid(pid, 0)',
  '    except OSError:',
  '        pass',
  '    if pid_file:',
  '        try:',
  '            os.unlink(pid_file)',
  '        except OSError:',
  '            pass',
  '',
  'try:',
  '    pending = b""',
  '    while True:',
  '        ready = select.select([0, fd], [], [])[0]',
  '        if fd in ready:',
  '            try:',
  '                data = os.read(fd, 65536)',
  '            except OSError:',
  '                break',
  '            if not data:',
  '                break',
  '            write_all(1, data)',
  '        if 0 in ready:',
  '            data = os.read(0, 65536)',
  '            if not data:',
  '                break',
  '            pending += data',
  '            while len(pending) >= 5:',
  '                kind = pending[0]',
  '                size = struct.unpack(">I", pending[1:5])[0]',
  '                if size > MAX_FRAME:',
  '                    sys.exit(0)',
  '                if len(pending) < 5 + size:',
  '                    break',
  '                payload, pending = pending[5:5 + size], pending[5 + size:]',
  '                if kind == 0:',
  '                    write_all(fd, payload)',
  '                elif kind == 1 and len(payload) == 4:',
  '                    cols, rows = struct.unpack(">HH", payload)',
  '                    cols = min(1000, max(1, cols))',
  '                    rows = min(1000, max(1, rows))',
  '                    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))',
  'finally:',
  '    cleanup()'
].join('\n')

/**
 * L'argv del terminale (fase 19b, T2.2): docker exec -i COME 1000:1000, con
 * `-w` e HOME sulla home del PROPRIETARIO (la stessa identità dei comandi del
 * bot: mai root, mai 1001 — /browser resta illeggibile — e NESSUN
 * SANDBOT_SECRET_*). Argv puri, nessuna shell intermedia; il programma è la
 * COSTANTE TERMINAL_PROGRAM_PY e il cwd viaggia come argomento. Q1: la home
 * esiste PRIMA dell'exec (ensureBotHome, come i comandi del bot).
 */
export function dockerTerminalArgv(owner: string): string[] {
  const home = boxHomePath(owner)
  return [
    'exec', '-i',
    '-u', CONTAINER_USER,
    '-w', home,
    '-e', `HOME=${home}`,
    '-e', 'TERM=xterm-256color',
    BOX_CONTAINER,
    'python3', '-c', TERMINAL_PROGRAM_PY, home
  ]
}

/** L'elenco dei pid file dei terminali di un proprietario (nomi `<pid>.pid`). */
export function dockerTermPidListArgv(container: string, owner: string): string[] {
  return ['exec', '-i', '-u', CONTAINER_USER, '-w', BOX_MOUNT, container, 'find', terminalPidDir(owner), '-maxdepth', '1', '-name', '*.pid', '-printf', '%f\\n']
}

/** L'eliminazione dei pid file dei terminali di un proprietario (orfani al boot). */
export function dockerTermPidCleanArgv(container: string, owner: string): string[] {
  return ['exec', '-i', '-u', CONTAINER_USER, '-w', BOX_MOUNT, container, 'find', terminalPidDir(owner), '-maxdepth', '1', '-name', '*.pid', '-delete']
}
