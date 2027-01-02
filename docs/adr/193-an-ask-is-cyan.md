# ADR 193: An ask is cyan

**Status**: Accepted

**Date**: 2027-01-02

**Amends**: [ADR 174](174-night-and-day-colours-and-type.md), [ADR 179](179-a-quiet-night.md), [ADR 180](180-an-ask-is-marked-not-filled.md)

## Context

The maintainer found the amber of an ask tacky. It also sat close to the orange of a warning: about 19 degrees of hue apart. ADR 180 took the fill off the ask cards, but the agent's permission prompt and question form kept it. Several "Needs you" marks used the warning colour, so one state had two colours. The maintainer chose cyan on 2027-01-02, after comparing it with rose, white, lime and blue.

## Decision

- Cyan marks an Ask or a Handoff and nothing else. `--tm-ask` and `--tm-ask-text` are `#73d8f0` in Night and `#026789` in Day.
- The text on a cyan fill is `#04202a` in Night and white in Day.
- The agent's permission prompt and question form take ADR 180's frame and wash. Their buttons are the normal ones, so Allow is the primary button.
- Every "Needs you" mark uses the ask colour: the state chip, the sidebar rows, the task list and the time breakdown.
- The token names stay, so an extension outside this repository keeps working.
- The Foundry monitor and hall keep their own amber. They are pixel art with their own palette.

## Consequences

- `tests/integration/lint/ask-color-rule.spec.ts` replaces the amber rule. It keeps the ask colour at least 30 degrees of hue from the warning, danger and accent colours, and it holds the "Needs you" marks to the ask colour.
- In Day, cyan sits close to the teal of a teammate's lane. An ask always carries words, so colour is never its only signal.
- Every AskSheet and token screenshot baseline changes.
