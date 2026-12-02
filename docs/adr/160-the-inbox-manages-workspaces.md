# ADR 160: The Inbox manages workspaces

**Status**: Accepted

**Date**: 2026-12-02

**Amends**: [ADR 148](148-the-inbox-sidebar-reuses-home-threads.md)

## Context

ADR 148 made the Inbox a sidebar mode that replaces the workspace tree. It did not say how an operator manages workspaces there. Every workspace action lived on the tree: add, edit, remove, reorder, new branch and open in the editor. An operator in Inbox mode had to switch to the tree and back for each one. A new user who started in Inbox mode could not add a first workspace at all.

Removing the workspace that the Inbox filter named also left the Inbox stuck. The filter keeps a folder path. It kept hiding every other card. The chip that clears it is drawn only for a known workspace.

## Decision

- The Inbox ends with a **Workspaces** section, folded by default. The fold state is kept in `terminator.sidebar.inbox-workspaces-open`. Its header has a **+** that opens the create-workspace dialog.
- Each row shows the workspace colour, its name, and the count of its unsettled work. A Pause marker shows when any of that work needs you. A click filters the Inbox to the workspace. A second click clears the filter.
- A row's menu (hover button or right-click) has Filter, New branch, Open in the editor, the extensions' workspace tabs, Workspace settings, Edit workspace and Remove workspace. Rows drag to reorder.
- The tree and the Inbox build the Open in editor, Edit and Remove items in one function (`workspaceMenuItems`). Both open the same `SidebarDialog` kinds. No dialog, store or IPC channel changes.
- With no workspace, the Inbox says so and offers **Add workspace**. The Workspaces section is hidden then.
- The Inbox drops a filter whose workspace is gone (`withKnownRepo`). Removing a workspace never leaves an empty Inbox with no way out.
- The Filter menu keeps its list of workspaces.

## Consequences

- Inbox mode manages workspaces without a switch to the tree.
- The section holds no branch list. Branches stay on cards and in the tree.
- The Inbox has one more place that lists workspaces. It reads the workspace store, so it cannot drift from the tree.
