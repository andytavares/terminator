# Constitution amendment history

Newest first. The rules in force are in [CONSTITUTION.md](CONSTITUTION.md).

## 12.0.0

```text
Version change: 11.1.0 → 12.0.0 (MAJOR: rules of Principles II and VIII and the workflow redefined)

Modified principles:
  - II: extensions do not reach each other. SDK 6.0.0 removed the way to do it (ADR 133).
    Core source is `packages/core-*/`; `src/**` no longer exists.
  - VIII: a change updates the docs it makes wrong. The author checks them against the code.
  - X: a change removes the dead code it leaves behind.
  - Workflow: feature work starts from an agreed scope. Spec Kit, which ratified specs, is gone.
  - The NON-NEGOTIABLE tags are removed. Every principle binds equally.
Moved: the amendment reports, from docs/CONSTITUTION.md to this file.
```

## 11.1.0

```text
Version change: 11.0.0 → 11.1.0 (MINOR: "One run decides" says what a verdict is, ADR 171)

Modified principles:
  - XIV "One run decides": a job that never got a runner has no verdict. On a push to main,
    rerun-unstarted.yml reruns such jobs, up to six attempts, and only when no job failed.
    No check repeats. Approved by the maintainer on 2026-12-16, after runs 49835235474,
    49847554766 and 49852636674 passed every check and shipped nothing.
Added sections: none
Removed sections: none
Templates requiring updates: none
Follow-up TODOs: none
```

## 11.0.0

```text
Version change: 10.0.1 → 11.0.0 (MAJOR: three rules of Principle XIV redefined, ADR 154)

Modified principles:
  - XIV "Every run tests everything" becomes "A pull request checks what it reaches; main
    checks everything": a pull request and the pre-commit hook run what `turbo --affected`
    selects; a push to main runs everything before the release.
  - XIV "One run decides": a pull request may replay a passed task whose inputs are
    byte-identical from the Turborepo cache; main replays nothing. Retries stay forbidden.
  - XIV "Local checks and CI run the same npm scripts" becomes "... the same tasks": every pull
    request job runs on Ubuntu, E2E and story screenshots included; Start, the `@mac` specs and
    the release run on macOS on main only.
  Approved by the maintainer on 2026-11-08 in the design interview ("Affected on PRs, all on
  main", "E2E on Linux too", "Screenshots to Linux", "macOS job on main only").
Added sections: none
Removed sections: none
Templates requiring updates: none
Follow-up TODOs: none
```

## 10.0.1

```text
Version change: 10.0.0 → 10.0.1 (PATCH: paths corrected; no rule changed)

Modified principles:
  - XIV: the core moved into workspace packages (packages/core-*, packages/test-support), so the
    paths of the tier guard, eventually(), the hang bounds and the integration test folders follow.
Added sections: none
Removed sections: none
Templates requiring updates: none
Follow-up TODOs: none
```

## 10.0.0

```text
Version change: 9.0.0 → 10.0.0 (MAJOR: Principles XIII and XIV redefined by the test audit, ADR 150)

Modified principles:
  - XIII: a story is a test only when its play function asserts something; a screenshot test
    first asserts the story rendered and is never the only check of behaviour.
  - XIV: tests run in tiers that tests/setup.ts enforces (a unit test opens no socket, starts no
    process, watches no file, opens no database; an integration test reaches only this machine);
    every mock is reset before each test; a skip that depends on the machine is forbidden too.
  Approved by the maintainer on 2026-11-07 ("Apply and amend": the audit's rules win).
Added sections: none
Removed sections: none
Templates requiring updates: none
Follow-up TODOs: none
```

## 9.0.0

```text
Version change: 8.0.0 → 9.0.0 (MAJOR: Principle XIV's CI rules removed and redefined, ADR 151)

Modified principles:
  - XIV: removed "Only the tests a change can reach" (test selection), the stability gate, the
    nightly sweep, quarantine, the real-order Foundry canary, and the local CI simulation
    (`npm run ci:local`, its pre-push hook and its local-check status). "CI and the local check
    are the same check" becomes "Local checks and CI run the same npm scripts": the pre-commit
    hook runs `npm run check` (every lint, `format:check`, `typecheck` and `npm test`), and
    ci.yml runs each of those scripts, which `npm run lint:workflows` enforces. Every CI run
    tests everything, once. CI runs on Ubuntu except the jobs that need a Mac.
  - VI: the coverage gate text no longer names ci:local.
  Kept: one run decides, random order, no test depends on another, signals never time, one
  sealed environment, outside services never gate, enforced lint rules.
  Approved by the maintainer on 2026-11-08: "Refactor ci entirely, make everything that can
  run on Ubuntu images do that and simplify everything. Remove the burn in and flake detection
  stuff, simplify everything, nothing fancy." The canary and the local CI simulation were
  removed at the maintainer's instruction of the same day.
Added sections: none
Removed sections: none
Templates requiring updates: none
Follow-up TODOs: none
```

## 8.0.0

```text
Version change: 7.0.1 → 8.0.0 (MAJOR: where complexity deviations are recorded is redefined)

Modified principles:
  - Simplicity and Governance: complexity deviations are recorded in the pull request
    description, not in the plan's Complexity Tracking table. Spec Kit is removed from the
    repository, so no plan.md exists. Approved by the maintainer on 2026-10-30.
Moved: `.specify/memory/constitution.md` → `docs/CONSTITUTION.md`
Added sections: none
Removed sections: none
Templates requiring updates: none (the Spec Kit templates are removed)
Follow-up TODOs: none
```

## 7.0.1

```text
Version change: 7.0.0 → 7.0.1 (PATCH: prose rewritten to the plain-language writing rules; no rule changed)

Modified principles: none
Added sections: none
Removed sections: none
Templates requiring updates: none
Follow-up TODOs: none
```

## 7.0.0

```text
Version change: 6.0.0 → 7.0.0 (MAJOR: Principle XIV's "Only the tests a change can reach" redefined)

Modified principles:
  - XIV: the release no longer runs every test. It is the last job of CI on a push to `main`
    and runs after the checks that push ran, which are the tests its change reaches. The
    nightly sweep still runs everything. Approved by the maintainer on 2026-10-29, so one
    pipeline tests and releases each merge. ADR 134.

Added sections: none
Removed sections: none
Templates requiring updates: none
Follow-up TODOs: none
```

## 5.0.0

```text
Version change: 4.0.0 → 5.0.0 (MAJOR: Principle XIV's "Only the tests a change can reach" redefined)

Modified principles:
  - XIV: a push to `main` no longer runs everything. It runs what its change reaches, compared
    with the commit `main` was at before, as a pull request does. The nightly sweep and the
    release run everything. The stability gate repeats each changed spec up to ten times,
    not thirty, and runs in CI only; `npm run ci:local` leaves it out. Approved by the
    maintainer on 2026-10-27 to keep every CI run within five minutes on GitHub's free macOS
    runners, and every local run short. ADR 132.

Added sections: none
Removed sections: none
Templates requiring updates: none
Follow-up TODOs: none
```

## 4.0.0

```text
Version change: 3.0.0 → 4.0.0 (MAJOR: Principle XIV's "One run" redefined)

Modified principles:
  - XIV: "One run" becomes "One run decides": the first run is still the verdict and nothing
    retries a failure, but the stability gate and the nightly sweep repeat tests to find
    flaky ones. A new rule allows a short, capped, visible quarantine. ADR 124.

Added sections: none
Removed sections: none
Templates requiring updates: none
Follow-up TODOs: none
```

## 3.0.0

```text
Version change: 2.0.1 → 3.0.0 (MAJOR: Principle VI's coverage gate redefined; Principle XIV added)

Modified principles:
  - VI: the coverage gate is Vitest's threshold on the changed files, which CI and ci:local
    both run. Codecov reports but no longer gates: an outside service never decides a check
    (Principle XIV).

Added sections:
  - XIV. Deterministic Tests (NON-NEGOTIABLE): one run, random order on every run, no test
    depends on another, signals never time, one sealed environment, CI and the local check
    alike, outside services never gate, only the tests a change can reach. ADR 123.

Removed sections: none
Templates requiring updates: none
Follow-up TODOs: none
```

## 2.0.1

```text
Version change: 2.0.0 → 2.0.1 (PATCH: a file path corrected)

Modified principles:
  - X: the extension build script is `scripts/build-extensions.cjs`; the text named
    `scripts/build-extensions.js`, which does not exist. No rule changed.

Added sections: none
Removed sections: none
Templates requiring updates: none
Follow-up TODOs: none
```

## 2.0.0

```text
Version change: 1.4.1 → 2.0.0 (MAJOR: Principles II and VI redefined)

Modified principles:
  - II. Extension Isolation → II. Extension Model. Redefined on VS Code's model: the SDK is the
    single API declaration the core implements; extensions import only the SDK, the design system
    and their own packages; backends run in an extension host process; extensions reach each
    other only through exports and a declared dependency. Built-in extensions get no exception.
  - IV. Dependency Stewardship: "pinned" now means an exact version, and one version per
    dependency across all workspaces is required.
  - VI. Test-Driven Development: the four-metric whole-file 80% gate and the per-file rule are
    replaced by the Codecov statuses; tests must cover reachable behavior; unreachable code is
    deleted, not tested.

Added sections:
  - XIII. One Design System

Removed sections: none

Templates requiring updates:
  ⚠ .specify/templates/tasks-template.md still marks tests OPTIONAL, against Principle VI
    (carried over from 1.4.1).

Follow-up TODOs (code and docs that now contradict this version):
  - vitest.config.ts coverage thresholds and the pre-commit `scripts/check-patch-coverage.cjs`
    gate whole files on four metrics (Principle VI).
  - codecov.yml sets `if_ci_failed: success` and `if_not_found: success`, so the Codecov
    statuses can pass without a coverage report (Principle VI).
  - The version-per-dependency CI check does not exist yet; it will be syncpack, an approved
    Principle IV exception recorded in ADR-097.
  - 11 dependencies are declared at more than one version and 48 specs are ranges (Principle IV).
  - Extension backends still run in the main process; 32 extension source files import core source
    (Principle II). ADR-002 is superseded by ADR-094.
  - No Storybook, core does not use the design system, fonts are fetched (Principle XIII).
  - docs/CONTRIBUTING.md and docs/EXTENSION-DEVELOPMENT.md describe the old Principle II.
```
