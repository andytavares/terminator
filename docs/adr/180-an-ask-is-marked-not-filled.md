# ADR 180: An ask is marked, not filled

**Status**: Accepted

**Date**: 2026-12-17

**Amends**: [ADR 174](174-night-and-day-colours-and-type.md), [ADR 179](179-a-quiet-night.md)

**Amended by**: [ADR 193](193-an-ask-is-cyan.md) (an ask is cyan, and the agent prompt is marked too)

## Context

ADR 174 filled each ask card with amber. With eight asks open, Needs you became a wall of amber slabs, and operators said it glared and was hard to look at for a working day. The ⌘⇧A dock and the phone's ask sheet were filled the same way. The maintainer asked for a calmer card on 2026-12-17.

## Decision

- Amber still marks an Ask or a Handoff and nothing else. It now marks the ask rather than painting it.
- An ask card sits on `--tm-bg-card`. A small amber dot and the waiting age in `--tm-ask-text` lead its source line.
- The open ask adds a thin amber frame and the `--tm-ask-dim` wash. The others draw as one-line rows.
- The ⌘⇧A dock and the phone's ask sheet take the same frame on their own surface.
- An ask's buttons are secondary buttons. Its text is the page's text colour, not `--tm-on-ask`.

## Consequences

- Every AskSheet and AskDock screenshot baseline changes.
- `--tm-on-ask` on `--tm-ask` stays in the contrast test while any part still fills with amber.
- `tests/unit/renderer/design-tokens-contrast.spec.ts` holds `--tm-ask-text` on `--tm-bg-card` to AA, because the age sits there.
