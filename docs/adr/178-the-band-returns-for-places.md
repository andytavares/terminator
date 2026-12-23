# ADR 178: The band returns for places

**Status**: Accepted

**Date**: 2026-12-17

**Supersedes**: the place and footer layout of [ADR 175](175-the-deck-replaces-the-band-and-tree.md)

**Amended by**: [ADR 184](184-home-always-opens-today.md) (Home always opens Today), [ADR 185](185-the-status-bar-spans-the-window.md) (the status bar spans the window)

## Context

ADR 175 put nine places at the top of the deck, over the work. So the workspaces started halfway down the deck, and the footer with Quick actions, notifications and Settings sat at the very bottom. The maintainer found the deck busy and the footer hard to reach. On 2026-12-17 they asked for the labelled band back for places, and for the deck to hold only work.

## Decision

- `AppBand` is a 60px band at the window's left edge, full height. It sits outside the deck, so ⌘B hides the deck and leaves the band.
- The band lists the places in the order the deck used: core's first, then the extensions', unless a registration sets `sortOrder`. A hidden place is left out.
- Each place is a Lucide icon with its caption under it (`caption`, else `label`), as ADR 161 and ADR 169 had it. The current place is marked, and badges and their accessible names stay as they were.
- Choosing the place shown leaves it, and choosing any place leaves Settings.
- The band's foot holds Quick actions, the notifications with an unread dot, and Settings. They moved out of the deck's footer.
- The deck opens on Work: its heading, the State, Repo and Task switch, search, then the workspaces. The system meter stays at the deck's bottom while the metrics setting is on.
- The deck keeps its own width, 252px by default.

## Consequences

- Content starts at 312px with the deck showing, and at 60px with it hidden.
- The deck's places list and footer are removed. The rest of ADR 175 stands: the top bar, the stage and work grouping.
- A workspace row in the deck says "running" only while work runs there, and shows its count only when it has work.
