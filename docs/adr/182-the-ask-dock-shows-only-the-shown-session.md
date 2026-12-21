# ADR 182: The ask dock shows only the ask of the session on screen

**Status**: Superseded by [ADR 183](183-no-ask-dock.md)

**Date**: 2026-12-18

## Context

The ask dock sits at the foot of the main area. It showed the oldest open ask with numbered answers from any session, and moved to the foot of Settings while Settings covered the stage. So a terminal on screen could carry a question from a tab the operator wasn't looking at. In the reported case the "OnCall Bot" tab showed the "Tickets" tab's "should it go to?" ask. The number keys then answered a question about other work, and the bar read as if the visible terminal was asking.

## Decision

- The dock shows an ask only when its `sessionId` is the session the main area draws (`useShownInMain`). Among that session's asks it shows the oldest, and counts the others as "+N more".
- An agent tab shows no host dock, because it docks its own asks above its composer.
- No session on screen means no dock: Home, a repo or extension tab, and an extension tab in place of a branch's terminal.
- The dock no longer shows over Settings.
- Asks from other sessions stay in Home's **Needs you**, the Inbox and Alerts. `Cmd+Shift+A` with no dock still jumps to the next waiting session.

## Alternatives considered

- **Keep the global dock.** One place answers every ask. But the bar sits under a terminal it doesn't belong to, and a number key can answer the wrong work.
- **The shown session's ask first, else the oldest from anywhere.** Fewer asks go unseen. But it brings back the same mismatch whenever the shown session has none.
- **Only the shown session's ask (chosen).** What the bar says always matches the terminal above it. The cost is that an ask from elsewhere waits until the operator looks at Needs you, the Inbox, Alerts, or presses `Cmd+Shift+A`. The maintainer chose this on 2026-12-18.

## Consequences

- An ask is answered from the dock only while its terminal is on screen.
- Settings no longer renders a dock, and `AskDockHost` has no `overSettings` mode.
