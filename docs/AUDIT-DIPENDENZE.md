# Dependency audit — triage of 9 December 2026

`npm audit` on the Homun repo: **14 vulnerabilities (3 high, 11 moderate), 0 critical**.
None is in the runtime path of the shipped app, except zod inside sandbox-runtime (point 2).
Decision taken: **accepted and documented**, no change to `package.json` or to the lock.

## The three distinct problems

### 1. `tar@7.5.22` — high, build-time only

It is brought in by `electron-builder → app-builder-lib` (`^7.5.7`) and `@electron/rebuild → node-gyp` (`^7.5.4`).
23 advisories, all about archive extraction: symlinks escaping the extraction folder, malformed PAX
headers, memory exhaustion. The fix exists only from `tar 8.0.2` up (latest `8.1.6`),
outside the `^7` range of the two dependents.

### 2. `zod@3.25.76` inside `@anthropic-ai/sandbox-runtime@0.0.83` — high, counted twice

It is the only **runtime** dependency among the flagged packages. The advisory is a memory
exhaustion when validating very large constrained collections. There is no remedy today:
sandbox-runtime declares `zod: ^3.25.0`, the fix is in zod ≥ 4.6.6, and `0.0.83` is already the
latest published version. The other 8 copies of zod in the tree are `4.6.7`, already fine. In
Homun's code zod is never imported: sandbox-runtime is loaded in `src/main/agent/host-engines.ts:261`
and validates the sandbox configuration Homun builds itself, so the input is not untrusted.

### 3. The 11 moderate — the whole `electron-builder` chain (devDependency)

`@electron/asar 3.4.1`, `@electron/universal 2.0.3`, `app-builder-lib 26.18.0`, `dmg-builder`,
`electron-builder 26.18.0`, `electron-builder-squirrel-windows`, `electron-winstaller`, `glob 7.2.3`,
`minimatch 10.2.6`, `rimraf 2.6.3`, `temp 0.9.4`. Two real advisories: `glob` (an absolute `ignore`
pattern is ignored if the path contains braces) and `minimatch` (DoS and imprecise `escape()`).
The fix npm proposes is `electron-builder 25.1.0`, that is a **downgrade** from 26.18.0; the only
version outside the vulnerable range is `27.0.0-alpha.17`. Updating to `26.18.1` changes nothing:
it keeps `tar ^7.5.7`, `minimatch ^10.2.5` and `@electron/asar 3.4.1`.

## Why tar 8 cannot be forced with an `overrides`

Test done on a branch with `overrides: { "tar": "^8.1.6" }`, then discarded:

- the audit went down to 13 vulnerabilities and the typecheck stayed green;
- `tar.extract({ file, cwd, strip: 1 })` — the form used by `app-builder-lib` in `electronGet.js:217` — works;
- `tar.create({ file, portable, cwd, prefix }, [dir])` — the form used by `app-builder-lib` in `archive.js:39` — works and returns a Promise;
- `pipeline(stream, tar.extract({ strip, cwd, filter, onwarn }))` — the form used by `node-gyp` in `lib/install.js:234` — **fails** with `The "streams" argument must be specified`.

In tar 8 `extract` always returns a Promise (`(opt, files?) => Promise<void>`) and the input is passed
with `opt.input`; without `file`, `create` returns a web `ReadableStream` and not a Node stream.
`node-gyp` comes from `@electron/rebuild@4.2.1`, which electron-builder uses in packaging to
rebuild native modules, and from the install scripts of `tree-sitter-bash` and `fsevents`: with
the override those paths break when node-gyp has to extract the Node headers.

## What to watch

- **electron-builder**: a 26.x or a stable 27 that moves to tar 8, `@electron/asar` ≥ 4.3.2 and `minimatch` ≥ 11.0.8.
- **@anthropic-ai/sandbox-runtime**: a version with zod 4 (today the latest published is `0.0.83`).
- **`npm audit fix` alone does not close any of the 3 high**: it brings tar to `7.5.24` (1 advisory out of 23)
  and changes 21 packages.
