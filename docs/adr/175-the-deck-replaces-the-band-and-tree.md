# ADR 175: The deck replaces the band and the tree

**Status**: Superseded by [ADR 178](178-the-band-returns-for-places.md)

**Date**: 2026-12-16

**Supersedes**: [ADR 161](161-the-app-band-shows-its-labels.md)

## Context

Navigation took two columns: a 64px app band and a 300px branch tree. Content started at 364px, and the band and the tree both listed places. ADR 161 gave each band entry a label so an operator could read every destination at a glance. The "Night and day" research artifact proposed one column. The maintainer approved it on 2026-12-16.

## Decision

- One column, the deck, is 252px wide. It can be dragged from 220px to 480px.
- The deck lists places first: Home, Wall, Usage, Envs, Handoffs, then each extension's places. Work comes next.
- A footer closes the deck. It holds Quick actions, notifications and Settings. When the metrics setting is on, it also shows CPU and memory.
- Work is grouped by State, by Repo or by Task. State is the Inbox's list: Needs you, Working, Quiet. Repo shows every workspace and branch the tree showed, with its search and menus. Task shows the tree's task grouping.
- The Tree or Inbox setting picks the default grouping. Tree picks Repo, and Inbox picks State.
- Every place shows its label, as ADR 161 wanted.
- The stage holds the page. It sits 8px in from the window edge, with a 10px radius.
- A 52px top bar sits at the top of the stage. It is `TopBar` in extension-ui. It holds back and forward, the place's title, the place's tabs, the command field and the page's actions.
- A page fills the bar's two slots with `TopBarTabs` and `TopBarActions`.
- The command field shows ⌘P and opens Quick Actions. ⌘K is unchanged.
- ⌘B hides the deck, as it hid the tree. While it is hidden, the top bar shows a button that brings it back.
- Overview is renamed Wall. Its id stays `core.overview`, so stored state and ⌘⇧E keep working.

## Consequences

- Content starts at 252px at every window width.
- The band and the tree are removed in one step, with no setting to bring them back.
- No place hides the deck, because the deck holds the way to every other place. So `ownNavigation` and the `ui.hideSidebarOnHome` setting no longer hide anything.
