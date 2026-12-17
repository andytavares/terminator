# ADR 180: Terminal colours keep their hue

**Status**: Accepted

**Date**: 2026-12-17

**Amends**: [ADR 179](179-a-quiet-night.md)

## Context

ADR 179 calmed the 16 terminal colours with the rest of Night. Its chroma cap of 0.10 left them at 0.05 to 0.085. But the app doesn't choose what a terminal shows: programs like Claude Code, git and ls colour their output with these slots. At that chroma, blue, cyan and magenta read as near-white beside the grey foreground. So a Claude Code session in a terminal looked like one flat white, and the maintainer reported it on 2026-12-17.

## Decision

- The 12 hued terminal colours keep the hue angles ADR 179 gave them, at OKLCH chroma 0.09 or more.
- The six normal colours sit at OKLCH lightness 0.73 and chroma 0.13. The six bright ones sit at lightness 0.81 and chroma 0.11. Yellow is 0.06 lighter in both, as yellow reads dark at the same lightness. Blue's bright slot stops at 0.094, the most sRGB holds at that lightness.
- The terminal's background, foreground, greys, cursor and selection don't change.
- ADR 179's chroma cap still holds every other Night token.

## Consequences

- Coloured output in every terminal is clearly coloured, in both themes, because terminals use one dark palette.
- Every hued colour still reads at 7.7:1 or more on `--tm-term-bg`.
- `tests/unit/renderer/design-tokens-contrast.spec.ts` holds the hued terminal colours to chroma 0.09 or more and to AA on the terminal background. It leaves them out of ADR 179's cap.
- The Foundry hall's sign tooltip uses `--tm-term-cyan` as its fill, so it is a brighter cyan.
