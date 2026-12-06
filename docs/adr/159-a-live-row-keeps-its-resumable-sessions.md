# ADR 159: A live row keeps its resumable sessions

**Status**: Accepted

**Date**: 2026-12-01

**Amends**: [ADR 146](146-a-closed-session-leaves-home.md)

## Context

ADR 146 built Home's rows from open sessions only, so a closed session left Home at once. A work item whose agent had ended then held no session at all. Its Inbox card and its Home drawer could not offer **Resume**, and a click on the card opened Home with no way back to the conversation. The operator asked that a terminal never become unreachable from its work.

## Decision

- `buildWorkThreads` joins open sessions and the closed sessions that `planResume` accepts. A row still shows only for a stored task, an open session, or a facet that is still open. A closed session alone never brings a row back.
- A closed session that cannot be resumed stays off Home, as ADR 146 says.
- An Inbox card and the Home drawer offer **Resume** when the work has no open terminal but has a resumable one. With neither, the drawer offers **New terminal** on the work's first lane.

## Consequences

- An ended conversation can be resumed from the work it belongs to, as well as from its Overview tile and **Resume a conversation…**.
- A closed session never changes a row's state. It is never asking or working, so a row's state still comes from its open sessions and facets.
- A resumable session stays on its row until **Delete closed sessions after** purges its record, as before.
