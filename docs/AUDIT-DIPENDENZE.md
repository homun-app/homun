# Audit delle dipendenze — triage del 9 dicembre 2026

`npm audit` sul repo di Homun: **14 vulnerabilità (3 high, 11 moderate), 0 critical**.
Nessuna è nel percorso runtime dell'app spedita, tranne zod dentro sandbox-runtime (punto 2).
Decisione presa: **accettate e documentate**, nessun cambiamento a `package.json` o al lock.

## I tre problemi distinti

### 1. `tar@7.5.22` — high, solo build-time

Lo portano `electron-builder → app-builder-lib` (`^7.5.7`) e `@electron/rebuild → node-gyp` (`^7.5.4`).
23 advisory, tutte sull'estrazione di archivi: symlink che escono dalla cartella di estrazione, PAX
malformati, esaurimento di memoria. La correzione esiste solo da `tar 8.0.2` in su (ultima `8.1.6`),
fuori dal range `^7` dei due dipendenti.

### 2. `zod@3.25.76` dentro `@anthropic-ai/sandbox-runtime@0.0.83` — high, contato due volte

È l'unica dipendenza **runtime** tra i pacchetti segnalati. L'advisory è un esaurimento di memoria
validando collezioni vincolate molto grandi. Non c'è rimedio oggi: sandbox-runtime dichiara
`zod: ^3.25.0`, il fix è in zod ≥ 4.6.6, e `0.0.83` è già l'ultima versione pubblicata. Le altre 8
copie di zod nell'albero sono `4.6.7`, già a posto. Nel codice di Homun zod non è mai importato:
sandbox-runtime si carica in `src/main/agent/host-engines.ts:261` e valida la configurazione della
sandbox che Homun costruisce da sé, quindi l'input non è untrusted.

### 3. Le 11 moderate — tutta la catena `electron-builder` (devDependency)

`@electron/asar 3.4.1`, `@electron/universal 2.0.3`, `app-builder-lib 26.18.0`, `dmg-builder`,
`electron-builder 26.18.0`, `electron-builder-squirrel-windows`, `electron-winstaller`, `glob 7.2.3`,
`minimatch 10.2.6`, `rimraf 2.6.3`, `temp 0.9.4`. Due advisory reali: `glob` (un pattern `ignore`
assoluto viene ignorato se il percorso contiene graffe) e `minimatch` (DoS e `escape()` impreciso).
Il fix che propone npm è `electron-builder 25.1.0`, cioè un **downgrade** da 26.18.0; l'unica
versione fuori dal range vulnerabile è `27.0.0-alpha.17`. Aggiornare a `26.18.1` non cambia nulla:
tiene `tar ^7.5.7`, `minimatch ^10.2.5` e `@electron/asar 3.4.1`.

## Perché tar 8 non si può forzare con un `overrides`

Prova fatta su un branch con `overrides: { "tar": "^8.1.6" }`, poi scartata:

- l'audit scendeva a 13 vulnerabilità e il typecheck restava verde;
- `tar.extract({ file, cwd, strip: 1 })` — la forma usata da `app-builder-lib` in `electronGet.js:217` — funziona;
- `tar.create({ file, portable, cwd, prefix }, [dir])` — la forma usata da `app-builder-lib` in `archive.js:39` — funziona e ritorna una Promise;
- `pipeline(stream, tar.extract({ strip, cwd, filter, onwarn }))` — la forma usata da `node-gyp` in `lib/install.js:234` — **fallisce** con `The "streams" argument must be specified`.

In tar 8 `extract` ritorna sempre una Promise (`(opt, files?) => Promise<void>`) e l'input si passa
con `opt.input`; senza `file`, `create` ritorna un `ReadableStream` web e non uno stream di Node.
`node-gyp` arriva da `@electron/rebuild@4.2.1`, che electron-builder usa nella pacchettizzazione per
ricostruire i moduli nativi, e dagli script di installazione di `tree-sitter-bash` e `fsevents`: con
l'override quei percorsi si rompono quando node-gyp deve estrarre gli header di Node.

## Cosa guardare

- **electron-builder**: una 26.x o 27 stabile che passi a tar 8, `@electron/asar` ≥ 4.3.2 e `minimatch` ≥ 11.0.8.
- **@anthropic-ai/sandbox-runtime**: una versione con zod 4 (oggi l'ultima pubblicata è `0.0.83`).
- **`npm audit fix` da solo non chiude nessuno dei 3 high**: porta tar a `7.5.24` (1 advisory su 23)
  e cambia 21 pacchetti.
