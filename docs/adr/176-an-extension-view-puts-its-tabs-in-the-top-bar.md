# ADR 176: An extension view puts its tabs in the top bar

**Status**: Accepted

**Date**: 2026-12-17

## Context

ADR 175 gave each place a top bar with a slot for its tabs. Core pages fill it with `TopBarTabs`. But an extension view runs in a frame (ADR 114), so it can't reach that slot. Vault and Foundry drew a second row of tabs inside the page. The maintainer asked for those tabs in the top bar on 2026-12-17.

## Decision

- A view calls `useTopBarTabs({ label, tabs, current, onSelect })` from `@terminator/extension-sdk/renderer`.
- The frame posts `terminator:frame-tabs` to the app with the tabs and the current one. No tabs takes them away, and so does unmounting.
- `ExtensionPanelPortal` takes the message only from its own frame. It draws the tabs in the top bar as a segmented control, then answers `terminator:tabs-shown`.
- A pick in the top bar posts `terminator:select-tab` to the frame, at the frame's own origin.
- The view drops its own row only after `terminator:tabs-shown`. A view in a window of its own never gets it, so it keeps its row.
- The messages are window messages, not channels. So the same code works on the desktop and in Remote Control.

## Consequences

- No manifest field declares the tabs. The view sends them as it renders, so counts stay live.
- The frame's page states what the tabs say. The app only draws them, so a view can't add markup or styles to the top bar.
- The message names live in `frame-wire.ts` and, as plain strings, in the SDK, which can't import the core.
