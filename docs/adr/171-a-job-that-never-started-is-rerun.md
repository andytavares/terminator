# ADR 171: A job that never got a runner is rerun

**Status**: Accepted, amended by ADR 172

**Date**: 2026-12-16

Amends ADR 165 ("The runner queue is not ours to fix").

## Context

On 2026-12-16 three runs on `main` in a row (49835235474, 49847554766, 49852636674) passed every check. But GitHub never gave `Package` or `macOS Start` a `macos-26` runner. After 15 minutes each job was cancelled with "The job was not acquired by Runner of type hosted even after multiple attempts", so `Publish` was skipped and no release shipped. Run 47837103807 failed the same way on 2026-12-07. Each merge then waited for a person to notice and rerun it.

## Decision

- **`rerun-unstarted.yml` reruns them.** It runs when a CI run on `main` completes as failed. `scripts/rerun-unstarted.mjs` reads the attempt's jobs and their annotations. It reruns the failed jobs (`gh run rerun --failed`) only when every job that didn't pass or skip was cancelled with GitHub's "was not acquired by Runner" annotation.
- **Any real verdict stands.** A failed check, or a job a person cancelled, keeps the run red. A job that never started has no verdict, so this repeats no check, and "One run decides" still holds.
- **Six attempts at most.** The first attempt plus five reruns. A GitHub outage that outlasts them still ends red.
- **Nothing else reruns.** `npm run lint:workflows` fails if any other workflow reruns a run.

## Alternatives

- **A self-hosted Mac runner.** It removes GitHub's queue, but needs a Mac that's always on. GitHub advises against self-hosted runners on a public repository.
- **The paid `macos-26-xlarge` runner.** It's a separate pool, billed per minute, and nothing shows it has more capacity.

## Consequences

- A merge that hits a runner shortage ships late instead of not at all.
- A rerun `Package` bumps the version again, so release numbers can skip.
- A rerun publishes the merge the starved run was for, together with any merge before it that also never shipped.
