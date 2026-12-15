# Local Mac verification

Use `npm run check:mac` on an Apple Silicon Mac with Node 24 and the locked dependencies installed. It runs the full checks, including simulated CI and the gallery, builds an unsigned installer in a temporary directory and verifies the packaged application. It removes that directory and keeps the local logs. By default the command sends no status to GitHub. Working changes are allowed in this mode.

For a trusted branch in the public Homun repository, push the commit before opening the PR. With explicit permission, the PR author can run `npm run check:mac -- --publish` instead. This requires a clean checkout containing current main. It repeats the checks and posts a success status to that commit only after confirming the checkout and base stayed unchanged. The status identifies the main SHA. No logs, credentials or binaries are attached. Run this only on code you trust.

On an internal PR, a Linux job reads the latest matching commit status for the head, base and PR author. A match avoids scheduling the hosted Mac. This is a maintainer assertion. Forks, missing results, mismatches and lookup errors retain the hosted Mac path. A status posted after the lookup does not cancel a queued build. Rerun the workflow to repeat the lookup. Tags and manual builds still use macOS. Signing, notarization and publishing stay in the release workflow.
