# DONE — the definition of “done”, the same for every phase

The phase specs cite this document instead of rewriting it: “a phase is finished when `scripts/fatto.mjs` is green” — and when it is really green, not from memory: the numbers in the REPORT come from the run made **AFTER the last code commit** (no number declared by hand, no run before the last commit).

`scripts/fatto.mjs [--sonde phase-x,phase-y]` runs steps 1–7 **one at a time** (never two together), saves the full output of every step in a file and writes outcome, duration and path in `fatto-esito.md` (in `.gitignore`, at the repo root).

1. **typecheck** — `tsc --noEmit` without errors.
2. **suite** — `npm test` and `npm run test:ci-sim` green, **even with the user's Docker Desktop not answering** (the sandbox guard makes it unreachable by construction, it is not a reason to skip or to tweak tests by hand).
3. **build** — `electron-vite build` run directly (without hooks that write into `vendor/`) without errors.
4. **gallery** — `node scripts/galleria.mjs` without differences, or differences approved in a commit with the list of scenes and the reason.
5. **probes** — the behavior probes of the phase (the ones in `--sonde`), **one at a time**, with the output on file. Probes run **once** as verification. The stability of a probe is proven only once, when the probe is born or is converted to the engine (`scripts/lib/sonda.mjs`): **three green runs in a row**, and that proof is in the REPORT of the phase that touches it. The behavior probes of old phases are **not redone** at every phase: the gallery and the suite cover regressions; only the ones of the area touched by the phase are redone.
6. **processes at 0** — Electron and `--homun-daemon` processes OF THE REPO, counted by executable (`ps -axo pid=,comm=`): 0 and 0.
7. **temp dirs at 0** — the run has its own root (a `fatto-*` with mkdtemp in the constraints base, passed as `TMPDIR` to every step): at the end it must be **empty**, and then it is deleted. In the shared `T/` only what carries a repo prefix counts (`sandbot-*`, `fatto-*`: everything the code creates, read by the code): every NEW folder with those prefixes, compared with the snapshot taken before step 1, is an error. The rest — other apps' folders — does not count: a check that fails because of someone else teaches to ignore it.

Not covered by `fatto.mjs` (the phase spec carries them, and the closing checks them):

8. the captures and measures of the other phases brought back to HEAD (`git status` clean on `docs/`);
9. the REPORT with the phase section **on top** and the **byte-identical tail**, the CHANGELOG unchanged, the annotated tag of the phase, no push, no `v*` tag.

Rule for components: **a new component in `src/renderer/src/components/ui/` enters the components page (F2) with all its states**, in light and dark; the guard (`src/__tests__/guardie/componenti.test.ts`) fails if a file of `components/ui/` is not imported by the page. New gallery scenes have their approved image before entering a phase that touches them.
