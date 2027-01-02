# ADR 179: A quiet Night

**Status**: Accepted

**Date**: 2026-12-17

**Amends**: [ADR 174](174-night-and-day-colours-and-type.md)

**Amended by**: [ADR 180](180-an-ask-is-marked-not-filled.md) (an ask is marked with amber, not filled), [ADR 193](193-an-ask-is-cyan.md) (an ask is cyan, not amber)

## Context

Operators keep the app open for eight hours and more. They said the text looked giant and the colours glared. Two causes stood out. First, ADR 174's Martian Mono rendered at width 100, because no rule set its width axis. Each letter came out 17% wider than a typical code face. Second, Night's hued colours sat at OKLCH chroma 0.10 to 0.18, and primary text was near-white at 15.6:1 on the canvas. The research artifact "Quiet UI" proposed calmer values. The maintainer approved it on 2026-12-17.

## Decision

- Night keeps each hue's angle and role, but its saturation drops. No Night colour goes above OKLCH chroma 0.10. The Ask amber alone may reach 0.105, so it stays the loudest hue.
- Primary text drops to `#cdd1d9`, a soft grey at OKLCH lightness 0.86. Secondary is `#acb3c0` and muted is `#8991a1`.
- The accent is `#90a3d4`, danger `#d6867f`, success `#7dbb9a`, warning `#dd9878` and the Ask amber `#e1b66c`. The heat map, the syntax colours and the 16 terminal colours calm down the same way.
- Every text tier still reads at WCAG AA or better.
- Martian Mono is set at its narrowest width, 75, as the face "Martian Mono Narrow". Only code, terminals and keys use it.
- Three weight tokens name every weight: `--tm-font-weight-regular` (400), `--tm-font-weight-medium` (500) and `--tm-font-weight-strong` (600). A raw `font-weight` number is banned.
- Sizes are capped. A page headline is 18px at most, and the largest sizes drop to 15px, 16px and 18px.
- The task header has two rows.

## Consequences

- Every Night screen changes, and every screenshot baseline changes.
- Day keeps ADR 174's colours, including the Ask fill, and takes the type changes. Terminals use one dark palette in both themes, so Day terminals get the calmer colours too.
- `tests/unit/renderer/design-tokens-contrast.spec.ts` holds Night to the chroma cap and primary text to OKLCH lightness 0.87.
- A story play test holds the mono face to 0.60em a character.
