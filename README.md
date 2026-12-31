<div align="center">

<img src="build/icon.png" alt="Homun" width="112" />

# Homun

**A team of AI agents that lives on your Mac.**<br/>
Each bot uses the model you choose — local or cloud —<br/>
and nothing important happens without your OK.

[![Release](https://img.shields.io/github/v/release/homun-app/homun-releases?label=release&color=157A6E)](https://github.com/homun-app/homun-releases/releases)
[![Platform](https://img.shields.io/badge/macOS-Apple%20Silicon-black?logo=apple)](https://github.com/homun-app/homun-releases/releases)
[![License](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue)](LICENSE)
[![Stars](https://img.shields.io/github/stars/homun-app/homun?style=social)](https://github.com/homun-app/homun)

[**Download**](https://github.com/homun-app/homun-releases/releases) · [Features](#what-you-can-do) · [How it works](#how-it-works) · [Roadmap](#roadmap) · [Italiano](README.it.md)

</div>

<!-- hero: docs/readme/hero.png — a team at work (coming soon) -->

## Why Homun

Most AI assistants are one chat with one model on someone else's server. Homun is different:

- **Your models, your data, your bill.** Run fully local with Ollama or LM Studio, or plug in any OpenAI-compatible API or Anthropic. Mix them per bot: a small local model for private or simple work, a big cloud model only where it pays off.
- **A team, not a chatbot.** Create bots with their own role, put them in a team with a coordinator, and watch them split the work, ask each other for help and hand you finished documents.
- **A shared computer for your bots.** In sandbox mode, bots work in one Linux container with files, a shell, a browser and controlled network access.
- **You stay in charge.** By default every action that matters asks first. Allow it once, for a turn, for a site, for one mission or always. A request nobody answers in 30 minutes counts as a no. Every decision lands in a log, and saved consents can be revoked.

## What you can do

**Bots and teams**
- Give each bot a name, a look, a job and a model.
- **The chat stays free while a job runs.** Longer work becomes a job of its own, and you can follow it on the right with its steps and its document. Meanwhile you can add a detail in the chat, ask for something else or ask what there is so far.
- Write to a single job from its own panel. Stop just that one from there, or by writing it in the chat, such as "stop the trip". With a model on your Mac or your network, the bot works in the chat, one thing at a time.
- When a model or the connection fails, the bot says what it had already done and **Retry** continues from there.
- Group bots into a **team**: a coordinator plans, members execute, and the team chat tells the story of the work.
- Assign a team a **mission**: the coordinator proposes a plan, the work starts when you confirm it, and you check the delivery against your own criteria.
- For work between bots the built-in model always goes first. You can add up to three models after it, with a spending limit per job ($0.20 at the start).
- Bots delegate to each other honestly: when one is busy, the message is queued with a visible start time you can cancel.
- **Routines**: jobs that start at a set time, or when an email arrives, a calendar event is near, a file changes, a price moves, an item is back in stock, a connector has news, a webhook is called or you return to the computer. Homun can also suggest routines from your chats.
  - In the optional webhook filter, choose JSON, GitHub CI, GitHub Push, GitHub PR or GitHub Review. The GitHub buttons fill the field name. Enter your own value using the example. Switching buttons keeps each draft while the editor is open. Only the displayed pair is saved.
  - For a local webhook receiving GitHub CI payloads, open the optional filter. Enter `github:ci` as the field and e.g. `owner/repo#42:success` as the value. This requires a completed check run, check suite or workflow run for pull request 42 in that repository. A check run can also reference the pull request through its suite. Other supported conclusions are `failure`, `cancelled`, `timed_out`, `skipped`, `neutral`, `action_required`, `stale` and `startup_failure`.
  - For a branch push, use `github:push` with `owner/repo:Feature/Intro`. Repository names ignore case. Branch names match exactly, so `Main` and `main` are distinct. Use letters and digits from ASCII or `._/+@-` in the branch name, without wildcards. The filter requires the full branch ref, a nonzero commit ID in `after` and `deleted: false`. Branch creation can match. Tags and deletions are excluded.
  - For a specific pull request, use `github:pr` with `owner/repo#42:merged`. Choose `opened` for the initial opening, `closed` for closure without merging or `merged` for a completed merge. The payload must identify the same number at the top level and in the pull request, with consistent action, state and boolean merge status. The job receives only the repository, pull request number and event. Keep the original payload identical when retrying.
  - Select GitHub Review and enter `owner/repo#42:approved` or `owner/repo#42:changes_requested`. The filter matches a single submitted review. An approval from one reviewer does not establish that the pull request can be merged. The job receives the repository, pull request number, event, review state and review ID.
  - The local forwarder must authenticate with the routine token. GitHub Review also requires the original body and its `X-Hub-Signature-256` signature. Use a separate webhook secret and preserve the original bytes on retries. Signed deliveries are deduplicated by body while the receipt is retained. For unsigned filters, reuse the same `Idempotency-Key` on retries. Unsigned JSON alone cannot prove origin.

**Plugins**
- One **Plugins** page for everything that gives bots new abilities: app connectors, MCP servers and skills.
- Preview a local OpenAPI or GraphQL JSON file without contacting the service. Check the bot, exact HTTPS destination and operation before enabling a read. Only enter a Bearer token for a service you trust. Homun discards its authorization after ten minutes or one request attempt, whichever comes first. The service may still accept the token elsewhere. Each request requires approval. Response data may reach a cloud model and remain in chat history.
- Connect apps directly over MCP or through Composio's catalog; import the MCP servers and skills you already use in other apps.
- For each service Homun prefers the vendor's own server, then a verified server in the sandboxed computer, and Composio only when neither exists.
- Per-plugin permissions by group (read / write / other), per-bot access, and a live status that tells you *why* something is off.

**The bot's computer**
- Bots share one container and `/workspace`. Each top-level bot has a working directory that its subagents also use.
- Recreating the container reuses the current data volume. Unarchiving a bot leaves files as they are. Neither operation recovers an older file or a lost volume. Keep a separate backup of important files.
- A real browser the bot can drive, with a live view of its screen in a separate window.
- Files a site offers land in the bot's `Downloads` (up to 25 MB, no programs). Sending a file to a site always asks, showing name, size and site.
- If the bots' network goes down, Homun restores it by itself when no bot is working.
- Folders of your Mac are linked per bot, read-only or read and write. Without one, a bot neither searches nor reads your files.
- Optional control of the apps on your Mac (screenshots, clicks, typing), each action approved by you.

**Safety by design**
- Three levels, for all bots or for one: **Ask for approval**, **Approve for me** (a model checks each action against your request and asks when in doubt) and **Full access**. Blocks and mandatory protections remain at every level.
- Approvals in one place, wherever you are: right above the message box, in "To approve", on the Dock badge and in notifications.
- **Taint tracking**: after a bot reads untrusted content (a web page, an email), its write actions ask again — even the ones you had allowed. A first line of defense against prompt injection.
- The **vault** encrypts logins, secrets and contacts with AES-256-GCM. On macOS, Homun stores the key in `keys.json`, protected by `safeStorage` and Keychain. Bots see names and metadata when listing credentials. When looking up a contact for a draft, they can read contact details and notes.
- Chat protection is a separate, optional setting in the Vault. It encrypts existing and future personal and team message bodies in this profile. Save the recovery key on a separate device, reopen it to verify it and confirm the conversion. Losing both device access and the key can make chats unreadable. Keep a separate backup of your data. The key alone cannot restore lost files.
- Attachments, Library documents, metadata, work records, logs, memory and older copies may still contain readable text. Anyone with a bot’s personal export file can read it. Keep the file private.

**Your work, kept**
- A **Library** of the documents your bots produce, with previews and versions you can restore.
- **Your Homun, always yours**: save bots, teams, conversations, memory, documents, files and routines to a folder, in plain files, and open it on another Mac. Nothing there is replaced, routines arrive paused, and permissions, keys, connections and models stay out. The folder is not encrypted.
- Long-term memory powered by **[Engramma](https://github.com/homun-app/engramma)**, our open-source memory engine written in Rust. It also works on its own, shared by Claude, Cursor, Codex and other MCP clients.
- The cost of each job next to its result, and usage by model, bot or origin.

## How it works

```mermaid
flowchart LR
  UI["Homun app<br/>Electron + React"] <-- local RPC --> D["Homun daemon<br/>agents · approvals · vault"]
  D --> M["Models<br/>Ollama · LM Studio<br/>OpenAI-compatible · Anthropic"]
  D --> B["Shared sandbox<br/>shell · files · browser"]
  D --> P["Plugins<br/>MCP servers · connectors · skills"]
  D --> E["Engramma<br/>memory"]
```

- The **daemon** keeps your bots working in the background, even with the window closed. Quitting Homun stops bots, routines and their computer; if a bot is working Homun asks first, and the work can resume at the next start.
- Every tool call goes through the **permission gate**: shell commands are parsed with tree-sitter, so allowing `git status` never silently allows `git push`.
- Conversations are **event-sourced** in a local SQLite database. What leaves your Mac: requests to the models and apps you configure, the pages bots open, web searches (free services are on by default and can be turned off), update checks and the downloads you start.

## Install

1. Download the latest `.dmg` from [Releases](https://github.com/homun-app/homun-releases/releases) (macOS on Apple Silicon). 0.3.1002 is the first stable release.
2. Drag Homun to Applications and open it. The app is signed and notarized.
3. The setup guide helps you pick a model, local or cloud, and create your first bot.

Homun checks for updates and installs them when you say so. Pre-release versions can be turned on in Settings. The [guide](https://homun.app/docs/) covers everyday use.

### Build from source

Requires Node.js 24 and macOS on Apple Silicon.

```bash
git clone https://github.com/homun-app/homun.git
cd homun
npm install
npm run dev
```

Run the checks with `npm run typecheck` and `npm test`.

## Roadmap

- **Windows and Linux** — the same sandbox design (WSL2 on Windows, Podman on Linux).
- **More local models**, chosen for your hardware. Today there is one, Qwen3.5 4B, good for simple questions rather than long jobs.
- **Smart routing** between local and cloud models in every chat, with a clear "why it went there". Today it covers work between bots.
- **Homun for the office** — a Homun on every computer, sharing memory and tasks peer-to-peer, with no central server holding your data.

## Community

- **Need a change to a mission draft?** Choose **Request changes** on the draft in team chat. Describe what to fix. The team receives the correction for that version. Keep private drafts and conversations out of public issues.
- **An idea for Homun?** Use the [idea form](https://github.com/homun-app/homun/issues/new?template=roadmap-idea.yml). We read every idea; the ones we pick up show up in the [changelog](https://homun.app/vision/).
- **A bug or a crash?** [Open an issue](https://github.com/homun-app/homun/issues/new/choose) with the version shown in Settings.
- **A question?** Start a [discussion](https://github.com/homun-app/homun/discussions).
- **A security issue?** Don't open a public issue: see [SECURITY.md](SECURITY.md).

## Contributing

Pull requests are welcome. For larger changes, please open an issue first so we can agree on the direction, and run `npm run typecheck` and `npm test` before submitting. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[AGPL-3.0-or-later](LICENSE) — © The Homun authors. Releases up to 0.3.1003 keep the license they were published with.

Code and libraries by others keep their own licenses: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
