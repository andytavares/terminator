# ADR 192: One macOS job checks and packages the app

**Status**: Accepted

**Date**: 2027-01-01

**Amends**: [ADR 165](165-macos-jobs-start-with-the-checks.md) (`mac-start` and `package` side by side)

## Context

A push to `main` needed two `macos-26` runners, one for `mac-start` and one for `package`. In 18 of the last 40 runs on `main`, GitHub had no runner for at least one of them within 15 minutes, and the job was cancelled. `rerun-unstarted.yml` reruns it (ADR 171), but two runs needed all six attempts.

## Decision

- **`package` is the only macOS job.** It runs Start and the specs tagged `@mac`, then bumps the version, packages and signs. `mac-start` is gone.
- **The checks come before the bump.** A failed check uses no version.
- **The checks leave nothing behind.** `electron-builder` packs all of `out/` and `extensions/`, so `git clean` removes everything but `node_modules` before the bump.
- **`npm run lint:workflows` guards it.** It fails if any other job runs on macOS.

## Alternatives

- **A self-hosted Mac, through a private release repository.** It ends the wait for GitHub, but needs a Mac that is always on.
- **The paid `macos-26-xlarge` runner.** It is billed per minute, and nothing shows that its queue is shorter.

## Consequences

- A push waits for one runner, not two. A shortage can still delay a release, and ADR 171 still reruns it.
- The checks add about two minutes to `package`.
- `package` runs one at a time (`concurrency: release`), so the macOS checks now do too. When a third merge lands while one packages and one waits, the waiting one is cancelled, and its macOS checks run with the next merge.
