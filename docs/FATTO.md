# Verification during development and at release milestones

Choose checks by the decision they inform. A task, a commit or a new chat does not by itself close a phase. Before running anything, identify the changed behavior, the risk and the observation that would change the next action.

| Work | Evidence to collect |
| --- | --- |
| Prose or report only | Review the diff, links and cited evidence. Check document guards if affected. Skip the application suites. |
| Investigation | Isolate one hypothesis with a control and one changed variable. Preserve failed attempts. |
| Fix | Reproduce the failure, then run the regression and affected tests. Inspect the relevant captures for visible changes. |
| Feature | Exercise the affected modules and contracts, including failure paths. Inspect the changed journey in both themes and check keyboard access. |
| Significant integration, explicit phase closure or beta candidate | Run the complete checks below once on the final code, with scoped probes. One qualifying run can cover several milestones. |

Widen coverage when the change crosses boundaries, such as persistence, permissions, shared UI or startup. Run heavy suites and probes serially across checkouts. Use disposable profiles and offline fixtures. Keep existing guards, thresholds and approved images intact. Never force focus or change a probe to turn a failure green.

For draft editing or dispatch changes, use the `draft-save` probe after the desktop build (`node scripts/draft-save-probe.mjs`). It checks that saving in the approvals center and chat leaves the same draft pending after restart, including after a failed edit. The local stdio recorder must receive zero tool calls.

For changes to quitting, to the window's process or to what the daemon stops, use the `quit` probe after the desktop build (`node scripts/quit-probe.mjs`). It checks the question with a bot at work, its three answers, the work resumed at the next start and a quit with nobody at work. Turning off a real Mac stays a manual check.

## Reusing evidence and stopping

Record the tested revision, environment, scope, outcome and evidence location. Compare the actual diff with the tested revision, including local edits. Reuse a result only when relevant code, fixtures, tools, dependencies and conditions still match. Cite the original revision. A targeted pass cannot certify a candidate. A report-only commit does not invalidate technical results. CI and PR checks tied to a specific head and base still require those exact revisions.

After two inconclusive attempts at the same question, stop repeating it. Preserve the observations, assess user impact and either change the hypothesis or record the unresolved risk and its reopening condition. A failed gate stays failed until investigated and verified. Never repeat a full run just to obtain a pass. A predefined stability series counts as one experiment. Keep every failure visible.

## Complete verification

Use a clean checkout after the last code change. Report measured results from that run. Reuse qualifying evidence above when the candidate is unchanged. Select extra checks such as restart, data migration, model evaluation and packaged startup according to the affected risks and release plan. Record their scope separately.

`scripts/fatto.mjs [--sonde phase-x,phase-y]` runs steps 1–7 **one at a time** (never two together), saves the full output of every step in a file and writes outcome, duration and path in `fatto-esito.md` (in `.gitignore`, at the repo root).

1. **typecheck** — `tsc --noEmit` without errors.
2. **suite** — `npm test` and `npm run test:ci-sim` green, **even with the user's Docker Desktop not answering** (the sandbox guard makes it unreachable by construction, it is not a reason to skip or to tweak tests by hand).
3. **build** — `electron-vite build` run directly (without hooks that write into `vendor/`) without errors.
4. **gallery** — `node scripts/galleria.mjs` without differences, or differences approved in a commit with the list of scenes and the reason.
5. **probes** — the behavior probes of the phase (the ones in `--sonde`), **one at a time**, with the output on file. Probes run **once** as verification. The stability of a probe is proven only once, when the probe is born or is converted to the engine (`scripts/lib/sonda.mjs`): **three green runs in a row**, and that proof is in the REPORT of the phase that touches it. The behavior probes of old phases are **not redone** at every phase: the gallery and the suite cover regressions; only the ones of the area touched by the phase are redone.
6. **processes at 0** — Electron and `--homun-daemon` processes OF THE REPO, counted by executable (`ps -axo pid=,comm=`): 0 and 0.
7. **temp dirs at 0** — the run has its own root (a `fatto-*` with mkdtemp in the constraints base, passed as `TMPDIR` to every step): at the end it must be **empty**, and then it is deleted. In the shared `T/` only what carries a repo prefix counts (`sandbot-*`, `fatto-*`: everything the code creates, read by the code): every NEW folder with those prefixes, compared with the snapshot taken before step 1, is an error. The rest — other apps' folders — does not count: a check that fails because of someone else teaches to ignore it.

Review these items separately at closure.

8. Inspect actual captures and measures. Preserve earlier evidence and check for unintended changes under `docs/`.
9. At phase closure, prepend the verified section to REPORT with a **byte-identical tail**. Keep CHANGELOG changes for release preparation. Verification grants no authority to tag, push, sign, upload or publish.

Rule for components: **a new component in `src/renderer/src/components/ui/` enters the components page (F2) with all its states**, in light and dark; the guard (`src/__tests__/guardie/componenti.test.ts`) fails if a file of `components/ui/` is not imported by the page. New gallery scenes have their approved image before entering a phase that touches them.
