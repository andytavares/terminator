# ADR 177: A primary button is twilight

**Status**: Accepted

**Date**: 2026-12-17

**Amends**: [ADR 174](174-night-and-day-colours-and-type.md)

## Context

ADR 174 filled a primary button with ink, the text colour. In Night that's a near-white block, so it reads as a highlight rather than an action. A secondary button was transparent with a faint border, so it read as loose white text in a box. And list rows used primary buttons, so a screen of rows carried many primaries. The maintainer chose the accent fill for primary on 2026-12-17.

## Decision

- A primary button is filled with the twilight accent (`--tm-accent`), and its label is `--tm-on-accent`. On hover it takes `--tm-accent-hover`.
- A secondary button sits on the raised card fill (`--tm-bg-card`) and keeps its border. A ghost button stays transparent.
- A screen has at most one primary button, and a list row never holds one. A row's action is secondary.

## Consequences

- The accent now marks selection, focus, links and the one primary action. Amber still marks only an Ask or a Handoff.
- `tests/unit/renderer/design-tokens-contrast.spec.ts` holds `--tm-on-accent` on `--tm-accent` and on `--tm-accent-hover` to WCAG AA in both themes.
- Ink stays a token. It still draws the active tab underline and the first-run step ring.
- Every screen with a button changes, so the screenshot baselines change.
