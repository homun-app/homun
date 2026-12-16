# Contributing to Homun

Thanks for helping improve Homun. Choose the route that matches what you want to contribute.

| Contribution | Where it belongs |
| --- | --- |
| Product idea | [Structured idea form](https://github.com/homun-app/homun/issues/new?template=roadmap-idea.yml) |
| Bug or crash | [Issue chooser](https://github.com/homun-app/homun/issues/new/choose) |
| General question | [GitHub Discussions](https://github.com/homun-app/homun/discussions) |
| Source change | A pull request to this repository |
| Website or public documentation | An issue in this repository |
| Security vulnerability | [Private security reporting](./SECURITY.md) |

## Product ideas

Describe the user problem and the outcome that would become easier or possible.
Search existing issues first. Ideas are moderated before publication, may be merged
or archived.

## Bug and crash reports

Include reproducible steps, expected and actual behavior, the version shown in
Settings, and your operating system. Homun can create a local diagnostic archive from
Settings → Report a problem. Review it before attaching it because technical logs may
contain file paths or message fragments.

## Source contributions

For larger changes, open an issue first so we can agree on the direction. The internal
documentation in `docs/` is in English; code comments and test names are still in Italian.

### Requirements

- Node.js 24 and macOS on Apple Silicon. The app, the test suite and the CI runners
  are macOS arm64 only; there is no Windows or Linux build yet.
- `npm install` in a fresh clone.

### What the first run does

`npm test` and `npm run dev` run `pretest`/`predev` first. Both steps are
idempotent and write only into `vendor/`, which is gitignored:

| Step | What it does |
| --- | --- |
| `scripts/prepare-wasm.mjs` | Copies the tree-sitter WebAssembly files from `node_modules` into `vendor/` (no network). |
| `scripts/prepare-engramma.mjs` | Prepares the native Engramma module in `vendor/engramma/`: from a local Engramma checkout when you have one, otherwise by downloading the pinned public release assets (about 51 MB). Every file is verified against `vendor/engramma/engramma.lock.json` (SHA256 and size) before it is used. |
| `scripts/fetch-llama.mjs` | Not part of `npm test` or `npm run dev`. `npm run dist` and the CI build run it to fetch the pinned llama.cpp bundle into `vendor/llama/`, verified the same way. |

You do not need Docker Desktop or a local model to run the suite: the tests make the
container CLI unreachable by construction, and `npm run test:ci-sim` runs the suite
the way CI does, with local models absent.

### Checks to run before a pull request

```bash
npm run typecheck      # tsc --noEmit
npm test               # the full suite
npm run test:ci-sim    # the same suite the way CI runs it
```

During development, select checks using [FATTO](docs/FATTO.md).
For significant integrations and beta candidates, `node scripts/fatto.mjs`
includes the three checks above. Avoid running them twice on the same inputs.
Include the relevant probes with `--sonde` and review the evidence separately.
PR requirements still apply to the submitted revision.

### Rules that make the suite fail

Every rule below is enforced by a test that fails on its own when the rule is broken.
`docs/REGOLE.md` lists all of them with the guard that enforces each one
and its exceptions. The ones a first pull request usually hits:

- No hand-written colors (`#…`, `rgb(`, `oklch()`) and no raw measures
  (`h-[52px]`, `text-[…]`, `p-[…]`) in renderer `.tsx` files: the design tokens
  and the components in `src/renderer/src/components/ui/` decide.
- No personal paths in the source (never `/Users/<name>`).
- Tests create temporary directories only through `src/test-tmp.ts`.
- Tests and probes never use the ports of real local models (11434, 1234).
- No unused components or exports: `scripts/esporta-inutilizzati.mjs` takes a census
  and a guard fails on anything dead.
- Visible renderer text comes from `useLingui()`, so the catalogs stay truthful.
- A new component in `src/renderer/src/components/ui/` must appear in the component
  page with all its states.

### Commit messages and pull requests

- Start the subject with a conventional prefix (`fix:`, `docs:`, `test:`,
  `refactor:`, `ci:`, `chore:`). The description language is free: the history
  mixes Italian and English.
- Keep a pull request focused on one change, describe what changes and why, and link
  the issue it closes.
- The pull request template lists the checks to tick. CI runs typecheck and the suite
  on `macos-15`, plus an unsigned build for pull requests; the maintainer reviews
  every pull request.

## Participation

Be concrete, respectful, and patient. Do not publish credentials, personal data, or
another person's private information. Maintainers may close duplicates, unsupported
requests, or disruptive discussions with an explanation. The
[Code of Conduct](./CODE_OF_CONDUCT.md) applies to every project space.
