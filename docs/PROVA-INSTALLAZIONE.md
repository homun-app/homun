# Installation test — Homun 0.3 (macOS arm64)

> A list to follow BY HAND (you or me) with the **signed** build on a clean Mac
> or on a test user, BEFORE publishing the release draft.
> Taken from the Homunbot list and rewritten for Homun 0.3 (no Python engine, no
> Linux/Windows: the first version is macOS arm64 only).
> Every point ✅ or ❌ with one line of notes; a ❌ blocks the publication.
>
> **The updater tests (§6, §7, §9) are NOT done in the everyday user**, only in
> the Mac's test user or in a virtual machine.
> With the `SANDBOT_TEST_*` variables the updater is off by design
> (`shouldAutoCheckUpdates` in `src/main/updater.ts`): it does not check the feed
> and does not download, nothing can be tested there. Without them, the app uses
> real data. All three need releases ALREADY published: §6 and §7 right after
> publishing the stable, before announcing it.

## Preparation

- [ ] A Mac test user (Settings › Users & Groups › add, Standard), WITHOUT
      development tools: it is the “clean” user.
- [ ] The signed build to test: download it from the **draft** on
      `homun-app/homun-releases` (for the update from the feed use the published
      one, see below).
- [ ] If you need to start from scratch: drag `Homun.app` to the trash, remove
      `~/Library/Application Support/sandbot` and the “Homun” entry in
      Settings › General › Login Items. NEVER delete `…/Homun2` or `…/Homun`:
      they are Homun 2's data (point 7 uses them).

## 1. Gatekeeper

- [ ] Download the `.dmg` with Safari (it sets the quarantine, like a real user).
- [ ] Open the dmg, drag `Homun.app` to Applications, eject the volume.
- [ ] First open with a double click: no Gatekeeper warning (signed + notarized);
      if “Homun cannot be opened” appears, ❌ — the notarization is not valid.
- [ ] Verify signatures from Terminal (in the test user or in yours):
      `codesign -dv --verbose=4 /Applications/Homun.app` shows
      “Developer ID Application: …” and
      `spctl --assess --verbose /Applications/Homun.app` says
      “accepted, source=Notarized Developer ID”.
- [ ] `shasum -a 256 -c` against the line of the downloaded `SHA256SUMS-mac.txt`.

## 2. First launch

- [ ] The window opens, the Dock shows Homun, no Terminal window.
- [ ] The main bot appears in the chat; onboarding proposes the provider
      (without real networks configure a local provider or skip).
- [ ] **The renewal row**: with a Homun 2 folder present
      (`~/Library/Application Support/Homun2/engine`), at the FIRST launch
      “Homun è stato rinnovato…” (“Homun has been renewed…”) appears once.
      “Mostra nel Finder” (“Show in Finder”) opens the RIGHT folder (Homun2).
      The ✕ makes it disappear forever (it does not come back at the next launch).
      Homun 2's data stays INTACT (check by hand).
- [ ] The 0.3 data folder is `…/Application Support/sandbot` (new, empty).

## 3. Login items (Start at login)

- [ ] Settings › General › “Avvia all'accesso” (“Start at login”): turn it on.
- [ ] macOS 13+ shows the request in Settings › General › Login Items: if the
      Homun row says “richiede approvazione” (“requires approval”), the app says
      so in words and “Apri Elementi login” (“Open Login Items”) opens the right page.
- [ ] Log out and back in to your user: the daemon starts by itself (no window,
      but the bot answers the routine / the message).
- [ ] Turn it off in the app: the entry disappears from Login Items too.
- [ ] At the right moment (after the uninstall, point 8) the entry disappears by
      itself when you delete the app.

## 4. The bots' computer

> A Mac with an Apple chip and macOS 26 or later. Docker is not needed: Homun
> uses Apple's own tool and offers to install it. About 19 GB free are needed
> while the computer is built; about 5 GB stay in use afterwards.

- [ ] Without Apple's tool: open a bot's Computer tab. It says “Il computer è da
      installare” (“The computer needs installing”) with “Installa” (“Install”); NO technical error.
- [ ] In the first setup, the computer step says how much it will download and
      waits for a yes. Then Apple's installer opens and macOS asks for the password.
- [ ] Close Homun while the preparation waits, and open it again: the Computer tab
      still says “In preparazione” (“Preparing”) and the preparation goes on.
- [ ] When it is ready, ask the bot to open a website: the screen shows it, and
      Files, Commands and Terminal answer.
- [ ] Settings › “Dati e computer” (“Data and computer”) › “Spazio su disco” (“Disk space”) shows how
      much the bots' computer and their files take.
- [ ] On a Mac that cannot run it (Intel chip or an older macOS), Homun says so
      in words and the chat works without the bots' computer.
- [ ] Accessibility and Screen Recording permissions are asked ONLY when a
      feature really uses them (use-app / screen): never at launch.

## 5. The key migration (with a real datum created before)

- [ ] BEFORE installing 0.3, in the test user, create the old condition: install
      a build ≤16c of the same data series and save a key in the vault (or a
      provider key). This leaves the `sandbot-*-key` entries in the Keychain.
- [ ] Open 0.3: the keys migrate to `…/sandbot/data/keys.json` (permissions 600)
      and the `sandbot-vault-key`, `sandbot-connectors-key`, `sandbot-providers-key`
      entries DISAPPEAR from the Keychain
      (`security find-generic-password -s sandbot-vault-key` → not found).
- [ ] The secret created before can be read again (the vault works).

## 6. Update from Homun 2 (0.2.1004 → 0.3.1002) from the feed

> Already verified by the reviewer statically, without running the update: same
> `appId` (`app.homun.desktop`), same feed (`homun-app/homun-releases`), same
> designated requirement (Team `MQ5CGAH889`), Homun 2 without LaunchAgent.
> Not enough: the real update is tested below, by hand.

- [ ] In the Mac's test user (or in a virtual machine) install Homun 2 0.2.1004 —
      the last stable of Homun 2, from 10/10 — and launch it once.
- [ ] Publish the stable 0.3.1002 (CI leaves it as a draft: it is published by
      hand). Homun 2 sees neither drafts nor prereleases: as long as 0.3.1002 is
      a draft nothing reaches it. The test is done RIGHT AFTER the publication
      and BEFORE announcing it.
- [ ] Open Homun 2: the proposal “Nuova versione di Homun: 0.3.1002” (“New Homun
      version: 0.3.1002”) arrives shortly (the notes are on the release page:
      “Apri le note”, “Open the notes”) → “Scarica adesso” (“Download now”) →
      visible progress → “Riavvia adesso e installa” (“Restart now and install”)
      (the other button is “Installa alla chiusura”, “Install on quit”).
- [ ] After the installation: the new app opens in place of the old one (same
      bundle id, same install folder), the renewal row appears (point 2), Homun 2's
      data stays where it is.
- [ ] The old version's daemon does not linger:
      `ps aux | grep -i homun` shows only 0.3 processes.

## 7. Update from the beta channel to the stable (0.3.1001-beta.26 → 0.3.1002)

> Two rounds, with “Ricevi le versioni di prova” (“Receive test versions”) off and
> on. In both, 0.3.1002 is expected to be OFFERED: whoever has a beta running
> keeps seeing test versions even with the switch off, until the stable arrives,
> which as a version number is newer. This holds for the automatic check and for
> “Controlla aggiornamenti” (“Check for updates”): at every check the channel is
> applied FIRST (`allowPrereleaseFor` in `src/shared/update-channel.ts`;
> `applyUpdateChannel` and `checkNow` in `src/main/updater.ts`; `updater-channel.test.ts`
> proves it: from a beta the stable is offered with both channels). One condition:
> 0.3.1002 must be the most recent release of the feed. If a beta comes out after
> it, with a beta running THAT one is offered instead of the stable, in both rounds.

- [ ] Before every round: the stable 0.3.1002 is published and is the most recent
      release of the feed (the first one on the releases page). Start from scratch
      (see Preparation) and install `0.3.1001-beta.26` from the dmg (it is a
      prerelease published on `homun-app/homun-releases`) in Applications, where
      the updater works. In Settings › General you must read `0.3.1001-beta.26`:
      everything that follows depends on that “beta”.
- [ ] **Round 1 — “Ricevi le versioni di prova” OFF** (as it is after the
      installation). Open the app: the proposal arrives by itself (the check starts
      at launch and repeats every 6 hours; to have it immediately, “Controlla
      aggiornamenti” in Settings › General). 0.3.1002 is expected to be OFFERED:
      “È disponibile Homun 0.3.1002” (“Homun 0.3.1002 is available”) with the notes →
      “Scarica e installa” (“Download and install”) → progress (window + Dock) →
      “Riavvia ora” (“Restart now”). After clicking “Riavvia ora” (“Restart now”),
      the app must reopen by itself on `0.3.1002` within 30 seconds, Settings ›
      General reads `0.3.1002`, and `~/Library/Caches/app.homun.desktop.ShipIt/ShipIt_stderr.log`
      must contain `Installation completed successfully`.
- [ ] **Round 2 — “Ricevi le versioni di prova” ON**. Open the app and in
      Settings › General turn the switch on: it applies immediately, without a
      restart (if the proposal already appeared, close it with “Più tardi”, “Later”),
      then “Controlla aggiornamenti”. 0.3.1002 is expected to be OFFERED as in round 1 →
      “Scarica e installa” → progress → “Più tardi” (“Later”): quit Homun normally
      (⌘Q stops the daemon too, and ShipIt does NOT run on a normal quit), reopen Homun and confirm the update is offered again → install via
      “Riavvia ora” (“Restart now”) and verify it reopens on `0.3.1002` within 30 s
      with `Installation completed successfully` in `ShipIt_stderr.log`.
- [ ] **Note for upgrading from beta ≤ 29**: versions up to `0.3.1001-beta.29`
      could respawn the daemon during “Riavvia ora”, leaving ShipIt waiting until
      the old daemon exits. If the app closes and does not reopen within 30 s when
      upgrading from a beta ≤ 29, stop the leftover daemon manually with
      `pkill -f "Homun.app/Contents/MacOS/Homun --homun-daemon"`; ShipIt then
      finishes installing and relaunches the new version within seconds.
- [ ] After every round the data is in place: bots, chats, routines and keys as
      before; `ps aux | grep -i homun` shows a single daemon, the one of 0.3.1002
      (no beta process lingers). The switch stays as you left it: from round 2 on
      the next betas arrive too, from round 1 only the stable ones.
- [ ] During an update with a bot turn IN PROGRESS: the daemon gives the turn up
      to 10 s to close; if that is not enough, the turn resumes after the restart
      as after a crash (no work lost).

## 8. Uninstallation (what stays and how to remove it)

- [ ] Drag Homun.app to the trash: the Login Items entry disappears by itself
      (the plist is in the bundle); no process stays active.
- [ ] `~/Library/Application Support/sandbot` stays (bots, routines, vault):
      delete it BY HAND if you want — inside there are the DB and `keys.json`.
- [ ] `security find-generic-password -s sandbot-vault-key` → not found
      (the keys migrated to keys.json, nothing stays in the Keychain).
- [ ] Homun 2 was never touched: `…/Homun2` is still there, intact.

## 9. Beta channel (0.3.1001-beta.1 → 0.3.1001-beta.2)

> Prereleases are received ONLY by whoever turns the switch on: with the stable
> channel (and in Homun 2) they never appear. To follow by hand, like the rest.

- [ ] Install `0.3.1001-beta.1` from the dmg (it is a prerelease published on
      `homun-app/homun-releases`) in the Mac's test user. Open Settings › General:
      under “Controlla aggiornamenti” turn on “Ricevi le versioni di prova”, then
      close the app.
- [ ] After the tag of `0.3.1001-beta.2` (released as a prerelease), reopen the
      app and use “Controlla aggiornamenti”: 0.3.1001-beta.2 is OFFERED with the
      notes → “Scarica e installa” → progress → “Riavvia ora”. After reopening the
      app, Settings › General reads `0.3.1001-beta.2`.
- [ ] After the update the data is in place: bots, chats, routines and keys as
      before; `ps aux | grep -i homun` shows a single daemon, the one of the new
      version (no beta.1 process lingers).
- [ ] The integrated model (if installed) still answers and the Engramma memory
      works (the bot remembers what it remembered before).
- [ ] The switch from Homun 2 to 0.3 CANNOT be tested here: Homun 2 does not see
      prereleases — it stays for the stable (section 6).

## Outcomes

| Section | Outcome | Notes |
| --- | --- | --- |
| 1 Gatekeeper | ⏸ | |
| 2 First launch | ⏸ | |
| 3 Login items | ⏸ | |
| 4 The bots' computer | ⏸ | |
| 5 Key migration | ⏸ | |
| 6 From Homun 2: 0.2.1004 → 0.3.1002 | ⏸ | |
| 7 From the beta to the stable: 0.3.1001-beta.26 → 0.3.1002 | ⏸ | |
| 8 Uninstallation | ⏸ | |
| 9 Beta channel | ⏸ | |

Every ❌ blocks the publication of the draft: no “we fix it later”.
