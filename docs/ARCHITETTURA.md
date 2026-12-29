# Architecture — the map

One Electron executable, two modes (src/main/mode.ts: `--homun-daemon`); the UI is a thin client of the daemon.

## The processes

- **main (Electron, no flag)** — window, tray, deep links, updater; runs in the `src/main/index.ts` process. It serves the UI over the `homun://app/` protocol and acts as a client of the daemon.
- **daemon (`--homun-daemon`)** — same executable, no windows (accessory activation): agent loop, durable queue, scheduler/routines, sandbox, MCP, memory, local model (`src/daemon/runtime.ts`). It keeps running with the window closed; main spawns it and supervises it (`src/main/daemon-client.ts`). **Quit** stops it, together with routines, commands and the bots' computer (`src/daemon/quit.ts`); work in progress stays in the queue and resumes at the next start. If a bot is working Homun asks first (`src/main/quit-flow.ts`); while the Mac turns off the question ends by itself after 30 seconds. An update, a move to Applications and a signal to main skip the question and leave the bots' computer alone.
- **renderer** — React (src/renderer), page in `homun://app/`, sandbox: true, no bot network access.

Channels (who → whom, how):

- **renderer → main**: Electron IPC (`ipcRenderer.invoke` through preload; channels `agents:*`, `chat:send`…). RPCs are forwarded 1:1 to the daemon (`src/main/ipc.ts`); only windows/dialogs stay local. Push events from main on the `sandbot:event` channel.
- **main ↔ daemon**: WebSocket on **127.0.0.1, random port**; token in a 0600 file in the data dir, hello required within 5 s (`src/daemon/ws-server.ts`, `src/main/ws-client.ts`). RPC in **both** directions: the daemon calls the UI for the host APIs (notifications, safeStorage, screen — `src/daemon/host-bridge.ts`; without the UI it degrades: osascript, vault locked).
- **same HTTP port as the WS**: `GET /screen/<capability>` and `/term/<capability>` (live view and terminal of the box, noVNC/xterm) with a 32-byte base64url capability; `POST /hooks/<routineId>` for routine webhooks.
- **daemon → box**: spawn of the chosen engine's CLI (`src/main/sandbox/engine.ts`): `docker` (docker-engine.ts) or Apple `container` (apple-container-engine.ts, macOS ≥ 26); argv built by pure functions (docker-argv.ts, apple-container-argv.ts).
- **daemon → llama-server**: a side child process owned by the daemon (bundle in `vendor/llama`, downloaded by `scripts/fetch-llama.mjs`); OpenAI-compatible HTTP on 127.0.0.1 free port, random key in the `LLAMA_API_KEY` env (never in argv); shutdown after 10 min of inactivity (`src/daemon/local-model-server.ts`).
- **Engramma (memory)**: not a process — a native N-API `.node` module (vendor/engramma, prepared by `scripts/prepare-engramma.mjs`, verified via SHA256 against engramma.lock.json) loaded **in-process** by the daemon: `Engine.open` on `<data>/memory`, cells `bot-<id>` (`src/main/memory/engine.ts`).
- **daemon → internet**: only the deliberate channels — the configured LLM providers, web search (limits in `src/shared/web-limits.ts`), Composio, the MCP servers the user connects and the npm registry for connectors, GitHub for skills and plugins, and the model downloads the user starts.

## Where things live

- `src/main/` — the Electron main: IPC, windows/tray, `store/` (SQLite + migrations), `sandbox/` (box), `agent/` (bot loop and tools), `connectors/` (apps/MCP/marketplace), `mcp/`, `memory/` (Engramma), `vault.ts`, `permissions.ts`.
- `src/daemon/` — the daemon runtime: ws-server, scheduler, run-job/worker, keychain, master-keys, local-model, presence, outbox.
- `src/renderer/` — the React UI (bots, chat, settings); `src/preload/` — the contextBridge bridge (the renderer's only API surface); `src/shared/` — shared types and pure modules; `src/types/` — ambient d.ts.
- **DB**: SQLite via `node:sqlite` in `<dataDir>/sandbot.db` (WAL, secure_delete). `dataDir` = `<userData>/data`, where userData is **`~/Library/Application Support/sandbot`** (lowercase, historical — `src/main/paths.ts`); override with `--data`, `SANDBOT_DATA_DIR`, `SANDBOT_TEST_USER_DATA`.
- **Main tables** (`src/main/store/db.ts` + imported DDL): `agents` (the bots, with soft archiving), `entries` (event-sourced transcript), `settings` (key/value), `grants` (granted permissions, per bot and with expiry), `approvals` (index of pending requests + log of decisions), `routines` (scheduler/triggers), `outbox`, `tasks`, `model_usage` (tokens/costs), `jobs`, `routine_runs`, `groups` + `group_members/group_messages/group_cursors/group_turns`, `shell_jobs`, `subagents`, `library_items`, `computer_actions`, `tool_use`.
- **User files** in Application Support/sandbot: `data/sandbot.db` (+ WAL), `data/keys.json` (0600 — master keys encrypted with safeStorage), `data/models/` (GGUF), `data/memory/` (Engramma: the cells, the copy Homun makes before a newer engine updates them and how to roll back — `docs/MEMORIA.md`), `logs/` (daemon, lifecycle, rotating llama-server). **Vault**: AES-256-GCM encrypted entries in the `vault.secrets` setting, master key in `data/keys.json` wrapped by safeStorage/Keychain (`src/main/vault.ts`, `src/daemon/master-keys.ts`).

## The invariants

- **DB migrations are additive only**: `CREATE TABLE IF NOT EXISTS` + `ALTER TABLE … ADD COLUMN` only if the column is missing (guard on `pragma_table_info`), never DROP/RENAME — you can read it in `src/main/store/db.ts` and in the targeted modules (`mcp-migrations.ts`, `settings-migrations.ts`, `skills-migrations.ts`); the migration tests create old DBs and verify they survive.
- **Keys**: never in clear on disk, never in a process's argv (`LLAMA_API_KEY` in env; `security -i` commands from stdin). A master key is **never regenerated** over sealed data or unreadable entries (K1 in `master-keys.ts`). safeStorage is the injectable backend: in tests `SANDBOT_TEST_FAKE_KEYCHAIN`/`FAKE_SAFESTORAGE`, never the real one.
- **What does not leave the machine**: data and keys do not leave the host except towards the providers and configurations the user chose; secret values never end up in transcripts/entries/logs; the Apple box's commands do not go to the network (`--internal` network), the Docker bridge does via NAT (`box-egress.ts`); connector tools are offered only in turns born from a direct user message (`connectors-policy.ts`).
- **No real Docker/container in tests**: argv are pure functions compared without spawning (`docker-argv.test.ts`); `src/test-setup.ts` points `HOMUN_CONTAINER_PATH` at a non-existent path (the real CLI answers ENOENT); `SANDBOT_DATA_DIR` always on a temp dir; `test-tmp-guard.ts` (globalSetup) fails the run if a `sandbot-*` folder is left behind.

## The commands

- **Development**: `npm run dev` (electron-vite; predev prepares wasm + Engramma) · `npm test` (vitest) · `npm run test:ci-sim` (like CI: fake macOS 15, no local models) · `npm run typecheck` · `npm run build` · `node scripts/fatto.mjs [--sonde <names>]` (closes a phase: one step at a time, outcome in `fatto-esito.md`, check of leftover temp dirs and processes).
- **Probes**: `node scripts/fase-<name>-probe.mjs` — the real app (`out/`) on temporary data, with a fake OpenAI-compatible model on 127.0.0.1 and UI flows via CDP; network only on 127.0.0.1. Fake environment variables (`SANDBOT_TEST_*`, the most used):

  - `SANDBOT_TEST_USER_DATA` — moves the app's whole data folder (userData override): the probes never touch real data.
  - `SANDBOT_TEST_FAKE_KEYCHAIN` — file that replaces the Keychain (fake `security` runner).
  - `SANDBOT_TEST_FAKE_SAFESTORAGE` — fake safeStorage backend for the master keys.
  - `SANDBOT_TEST_TMP_BASE` — base of the tests' mkdtemp (must exist; ci-sim and the guard use it).
  - `SANDBOT_TEST_NO_LOCAL_MODELS` — removes local models from the catalog (the CI condition).
  - `SANDBOT_TEST_FAKE_MACOS_MAJOR` — fake macOS version (decides the box engine).
  - `SANDBOT_TEST_FAKE_BROWSER_MCP` / `SANDBOT_TEST_FAKE_BROWSER` — fake browser MCP server / fake bot browser.
  - `SANDBOT_TEST_COMPOSIO_MCP_URL` — points the Composio gateway at a test MCP.
  - `SANDBOT_TEST_MCP_URLS` — JSON map id→url that moves connector catalog entries.
  - `SANDBOT_TEST_CONTAINER_LOG` / `SANDBOT_TEST_CONTAINER_MODE` — log and behavior of the fake `container` CLI (scripts/fake-container.mjs).
  - `SANDBOT_TEST_APP_CONNECT_TIMEOUT_MS` — shortens the app “Connect” timeout.
  - `SANDBOT_TEST_ENGRAMMA_V043_DIR` — the folder with the Engramma v0.4.3 `.node` (`index.js` next to it), which is not in the repo: tests that open cells with the old engine (the rollback of `docs/MEMORIA.md`) skip without it.

## Local team missions

In team chat, the **+** menu of the message box has **Assign a mission**. Sending a message normally starts a conversation. A mission requires a coordinator and one to eight user-defined criteria. The local daemon handles `groups:mission` commands and returns mission data on the corresponding root messages through `groups:messages`. Starting a mission grants no additional authority. The team’s existing tool approvals still apply.

In the interface a mission starts from **Request a plan**. It creates a durable planning job for the coordinator. The job receives the objective and criteria, without access to chat history or agent tools. It has a 60-second timeout and no transport retries. A recovered job with a prior attempt never repeats the planning call. The daemon records returned usage under the mission and leaves the proposal available for editing. Truncated or absent plans require manual input or cancellation. Only **Start** on the proposed plan schedules the first group turn.

The optional work plan contains up to 1,500 characters. Leave it empty to let the coordinator choose the steps. A correction starts with the previous plan. The user can edit it or clear it for the next attempt. An omitted plan on a revision preserves the prior value for older clients. Existing missions migrate with an empty plan. The plan is part of the task brief and grants no permissions.

Each attempt uses a new root message. The coordinator receives the goal first and can delegate through the existing team turn engine. Separate read cursors and pending-turn checks keep concurrent mission threads apart. This separation applies to turn scheduling and message windows. Agents can still share existing memory. Pausing blocks new claims while active turns finish. Cancellation requires active work to drain. Archiving or removing the team cancels open and paused missions.

When an open attempt has no summary and no pending work, the mission card can preview the last message from that attempt. It must be a non-automatic coordinator post within the latest successful coordinator turn. A delegation, a standalone @mention, a reply outside the attempt or a message containing only source labels cannot qualify. Homun never selects an earlier message if the last one fails these checks. A progress update can still look like a complete answer. The user decides whether to choose **Use as draft** or request a correction.

The local `recover` command rechecks the team, attempt and previewed message ID inside the write transaction. It marks that same message as the summary once, preserving its text and ID without scheduling work or consuming a correction. Missing evidence still blocks acceptance. Recovery grants no approval.

The latest coordinator summary identifies the version under review. The daemon checks the team, version, absence of pending work and all human confirmations before acceptance. A correction starts a linked attempt with the same goal and criteria, the earlier result when available, and review feedback. Accepting a draft records a decision. It does not dispatch the draft.

Jobs carry a mission ID across queue boundaries. AsyncLocalStorage associates recorded model calls with that attempt. The usage row ID is unique in `mission_usage`. The cost shown for a revision includes earlier attempts in its family. Missing prices remain unknown, and unlinked historical usage stays outside the total. These figures cannot enforce a spending limit.

A mission accepts up to sixteen sources. Each one applies to the whole delivery or to a saved criterion by index. Several references can support the same criterion. The model receives the criterion text with each source. A correction inherits every binding. Existing single-source records remain mission-wide. Every linked file must be rechecked against the current draft. The reviewer determines whether the evidence actually supports the associated criterion.

An optional source label requires the exact bracketed reference in the latest delivery. The check detects a missing citation. It cannot establish that the referenced material was read or that it supports a claim. Acceptance still requires human review. The user can also supply a single-line excerpt of up to 300 characters. The coordinator receives it as evidence. Approval then requires the exact pair `«excerpt» [label]` in the same version, with Unicode NFC normalization. Both fields survive revisions and restarts. Earlier missions have no excerpt requirement. A user can link a local PDF, DOCX, TXT, Markdown or CSV up to 5 MiB. The authenticated local daemon receives the selected bytes, never a path. Its bounded extraction worker finds the first matching page or extracted line. Only the name, location and SHA-256 digest are stored alongside the label and quote. The model receives the user-supplied label and quote without file metadata or surrounding document text. Approval of a linked draft requires selecting identical bytes again. In-memory receipts are scoped to the group, label, quote, root and draft version and expire on daemon restart or eviction. A correction retains the original fingerprint. This checks textual correspondence, leaving interpretation to the reviewer. Run `node scripts/automation/daemon-smoke.mjs --mission` after building to exercise pause and explicit resume across a daemon restart with a simulated provider.

Mission corrections retain the reviewed message ID and one human check per criterion. A delayed summary cannot replace the draft sent back to the coordinator. A corrected draft always starts with a fresh checklist. An unchecked item is unverified, not necessarily incorrect.

The team turn scheduler records eligible specialists at creation, including when a plan is requested. Turning off specialist turns leaves the coordinator as the only team respondent. Removal revokes eligibility and corrections inherit the remaining set. Older missions without a roster default to coordinator-only turns. This scope governs team turns only. It does not grant tool permissions, restrict separate subagent capabilities or impose a spending limit.
