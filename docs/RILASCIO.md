# Release — Homun 0.3 (macOS arm64)

How a release goes out, in short. Everything goes through the CI of `homun-app/homun` (the
workflow `.github/workflows/build.yml`): signing, notarization, update feed and
checksums are born there, never on the developer's Mac.

## Cutting a test version (the beta channel)

```
git tag v0.3.1001-beta.1
git push origin v0.3.1001-beta.1
```

- CI prints the version FROM THE TAG (`npm version` on the tag), builds, signs
  and notarizes, and publishes on `homun-app/homun-releases` as a **draft**
  (`EP_DRAFT`). **A test version is born as a draft and becomes a public prerelease only
  when every check is green**: the LAST step of CI — after notarization and stapling of the
  dmg, `verify-release`, notes from the CHANGELOG and `SHA256SUMS-mac.txt` — runs
  `gh release edit … --draft=false --prerelease` and VERIFIES that the release is
  `isDraft=false` and `isPrerelease=true` (otherwise CI is red). So an unverified test
  version is never in the feed, and there is never a window with the channel file uploaded
  but the zip missing.
- With `0.3.1001-beta.N` electron-builder does NOT publish `beta-mac.yml`: CI publishes with
  `EP_DRAFT` (draft, prerelease only at the last step), so it stays on the `latest` channel
  and the release only contains `latest-mac.yml`. Whoever has `allowPrerelease` on (the
  “Receive test versions” switch) reads it anyway: electron-updater's `GitHubProvider` asks
  for `beta-mac.yml` first and, if it does not find it (404), falls back to `latest-mac.yml`
  of the same release.
- Whoever is on the stable channel — and Homun 2, which does not set `allowPrerelease` —
  does not see it at all: prereleases stay out of `releases/latest`.
- A `## [0.3.1001-beta.N] — date` section is required in the CHANGELOG: without it, CI
  stops (never a release without notes).

## Cutting a stable version

```
git tag v0.3.1002
git push origin v0.3.1002
```

A tag without `-beta.` comes out as a **draft**, as always: you review the release on
`homun-app/homun-releases` (stapled dmg, `SHA256SUMS-mac.txt`, notes from the CHANGELOG)
and publish it BY HAND. Only then does it enter everyone's feed.

## Uploading the Engramma assets (once per engine version)

CI takes `engramma.darwin-arm64.node` (59 MB), `index.js` and `index.d.ts`
from the release assets pinned in `vendor/engramma/engramma.lock.json`
(`release: { repo, tag }` + hashes and sizes: never an unverified file).
The assets are uploaded BY HAND, with `gh`, from the files in `vendor/engramma`
(which the lock has already verified):

```
gh release create engramma-v0.8.0-beta.6 \
  --repo homun-app/homun-core \
  --title "Engramma v0.8.0-beta.6" \
  --notes "Il motore Engramma agganciato da Homun (lock: v0.8.0-beta.6, commit 89a3e0e)." \
  vendor/engramma/engramma.darwin-arm64.node \
  vendor/engramma/index.js \
  vendor/engramma/index.d.ts
```

Before publishing, check against the lock (the hashes must ALREADY be equal:
`prepare-engramma` exits without touching anything):

```
shasum -a 256 vendor/engramma/engramma.darwin-arm64.node vendor/engramma/index.js vendor/engramma/index.d.ts
node -p "JSON.stringify(require('./vendor/engramma/engramma.lock.json').files, null, 2)"
```

If the engine changes version: update the crate, rebuild it, then
`node scripts/prepare-engramma.mjs --update-lock` (rewrites hashes AND sizes from the
source) and update `tag`, `version` and `release.tag` in the lock.
Careful: `--update-lock` reads from the local SOURCE — if you are working on a new version
there, the lock pins that one: do it only when the version is decided.

## What to check in CI

- **Green** on typecheck + tests (never a release from red code).
- The step *Prepare native vendor assets* downloaded Engramma and llama-server
  from the public assets (no secrets) and verified hash and size.
- The step *Verify packaged app* prints the JSON of `verify-release`: in
  `vendor.machO` every binary (llama-server, the dylibs, Engramma's .node) with
  `arch: arm64`, the app's Team ID and `runtime: true`; `notarized: true`.
- The step *Notarize and staple DMG* notarized and stapled the dmg and re-uploaded
  the good one on the release (`--clobber`).
- The release contains: the dmg, the zip, `SHA256SUMS-mac.txt` and `latest-mac.yml`
  — in test versions too, where `beta-mac.yml` is not there (see above: `EP_DRAFT`
  keeps electron-builder on the `latest` channel).
- The release: **public prerelease** for `v*-beta.*` (the last step *Publish prerelease*
  publishes it, with its green `isDraft`/`isPrerelease` check), **draft** for stable ones;
  the notes come from the CHANGELOG.
- Outside CI, on the Mac: `spctl -a -t open --context context:primary-signature -v <Homun.app>`.

## The manual test

Before publishing a stable (or after every test version), the list is in
[PROVA-INSTALLAZIONE.md](PROVA-INSTALLAZIONE.md) — section 9 included
(beta channel: 0.3.1001-beta.1 → beta.2 with the switch on).
