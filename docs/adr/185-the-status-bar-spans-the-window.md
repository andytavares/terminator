# ADR 185: The status bar spans the window

**Status**: Accepted

**Date**: 2026-12-23

**Amends**: the system meter of [ADR 178](178-the-band-returns-for-places.md)

## Context

ADR 178 kept the system meter at the deck's foot. The stage sits beside the deck and runs to 8px above the window's bottom, so its border and rounded corner ran down past the meter's top line. The maintainer reported it on 2026-12-23 as the terminal sitting on top of the status bar, and asked for the bar to cover the whole bottom of the window.

## Decision

- While the metrics setting is on, the status bar is a row across the window's full width, under the band, the deck and the stage.
- The band, the deck and the stage all end above it. The stage keeps its 8px inset and its radius.
- Hiding the deck leaves the status bar where it is.

## Consequences

- With the setting on, every column is one bar's height shorter, and a terminal gets a row or two fewer.
- The deck no longer holds the meter, so it has no footer at all.
