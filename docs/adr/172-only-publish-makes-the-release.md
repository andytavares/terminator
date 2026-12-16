# ADR 172: Only publish makes the release

**Status**: Accepted

**Date**: 2026-12-16

Amends ADR 165 ("A failed run deletes its own draft") and ADR 171.

## Context

Run 49883422076 was the first run on `main` with `rerun-unstarted.yml`. `Package` got a macOS runner, but `macOS Start` didn't. So in attempt 1 `Publish` was skipped, and `release-discard` deleted the v0.1.264 draft. A minute later the rerun started attempt 2. `Package` wasn't rerun, so its output still said v0.1.264. `Publish` then asked for a draft that was gone and failed with "release not found". A failed attempt had destroyed what the next attempt needed.

## Decision

- **`package` makes no release.** It keeps the signed app, its update feed and the release notes as the run's `release-files` artifact, for 7 days.
- **`publish` makes the release.** It downloads `release-files` and runs `gh release create` on the bump commit, once every check has passed.
- **Nothing deletes the release.** `release-discard` is gone. A failed run leaves only an artifact, and GitHub expires it on its own.
- **A rerun reads the earlier attempt's files.** Probe run 49898990187 showed it: attempt 2 downloaded the file attempt 1 uploaded.
- **`npm run lint:workflows` guards it.** It fails if any job but `publish` makes a release, or if `ci.yml` deletes this run's tag.

## Alternatives

- **Keep the draft, and let `rerun-unstarted.mjs` delete it.** A cancelled run would leave its draft behind, and a manual rerun after the delete would still fail.
- **Have `publish` ignore "release not found".** The job goes green, but there's still nothing to publish.

## Consequences

- A manual rerun, an automatic rerun and a cancelled run all behave the same way.
- About 423 MiB of artifact is kept for each push to `main`, for 7 days.
- A rerun more than 7 days after the run can't publish. The next push to `main` ships its merge instead.
- Installed apps still see nothing until `publish`, because no release exists before it.
