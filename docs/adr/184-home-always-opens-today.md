# ADR 184: Home always opens Today

**Status**: Accepted

**Date**: 2026-12-22

**Amends**: [ADR 178](178-the-band-returns-for-places.md) ("Choosing the place shown leaves it"), for Home only

## Context

ADR 178 made a second click on the shown place leave it. For Home that revealed the terminal, which is not where someone clicking Home expects to land. Choosing Home from another place also kept the task page and the view (Insights, Scheduled) that were open when Home was last left, so Home came back looking stale.

## Decision

- Every "go Home" shows Today with no task page open: the band's Home, ⌘⇧H and the Home quick actions all call `showHomeToday()`.
- Choosing Home while Home is shown stays on Home, on Today.
- Choosing Today in Home's own switch also closes an open task page.
- Every other place keeps ADR 178's toggle. Opening a task on Home on purpose (the inbox, the task switcher) is unchanged.

## Consequences

- The terminal is no longer one click away from Home through the band. Choosing another place, or closing it, still reaches it.
- Someone who left Home on Insights or a task page starts at Today the next time they choose Home.
