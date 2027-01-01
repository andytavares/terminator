# ADR 165: The macOS jobs start with the checks; the release ships last

**Status**: Accepted, amended by ADR 171, ADR 172 and ADR 192 (one macOS job)

**Date**: 2026-12-07

Amends ADR 154 (runner order) and ADR 134 (the release job).

## Context

A push to `main` took a median of 26.1 minutes in CI. Of that, 16.8 minutes ran on macOS, one job after another: the `mac` job (6.1 minutes) waited for every Ubuntu job, then `release` (10.7 minutes) waited for `mac`. The release also built the app twice. Its "Build" step ran `npm run build`, then `npm run package` rebuilt everything. And `mac` packaged an unsigned app only to start it.

Some runs also waited 19 to 81 minutes for a macOS runner (runs 47929223789, 46700819960 and 46969174894). No other macOS job ran on the account at those times (`gh run list` across the account's repos), so the wait was GitHub's runner capacity, not our own concurrency.

## Decision

- **The macOS jobs start with the Ubuntu jobs.** On a push to `main`, `mac-start` (Start and the specs tagged `@mac`) and `package` have no `needs:`. They start at once, beside Check, Stories, Story screenshots and E2E.
- **`package` builds once and starts the signed app.** It bumps the version, runs `npm run package`, and starts the signed app with `scripts/smoke-start.mjs exec`. This replaces the unsigned packaged app that `mac` started. It checks the signature and the update feed, then creates the GitHub release as a draft on the bump commit. Its `concurrency` group stays `release`, so one package runs at a time.
- **Nothing ships until every check passes.** `publish` needs every check job and `package`. It turns the draft into the release with `gh release edit --draft=false`. `npm run lint:workflows` fails if `publish` leaves a job out.
- **A failed run deletes its own draft.** `package` pushes the version bump before the checks finish. So a run that fails leaves an unused version, and `release-discard` deletes that run's draft. A run never deletes another run's draft, because that run may still be going.
- **Runs can publish out of order.** One run's `mac-start` can wait longer for a runner than the next run's. So `publish` marks a release Latest only when no newer one is out.

## Alternatives considered

- **Bump the version in `publish`.** The version is inside the signed app, so the bump must come before packaging.
- **Keep the macOS jobs after the checks, and only drop the double build.** It saves about 2 minutes but keeps the 16.8 minutes in a row.

## Consequences

The estimate is about 11 minutes for a push to `main`, with the macOS share down to about 3.8 minutes past the Ubuntu jobs. A failed run on `main` uses up a patch version, so release numbers can skip. A macOS runner now starts even when an Ubuntu check fails, so a red run costs more macOS minutes than before. A long wait for a macOS runner still delays the release. A job that never gets one is rerun (ADR 171).
