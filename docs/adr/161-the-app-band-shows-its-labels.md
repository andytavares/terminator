# ADR 161: The app band shows its labels

**Status**: Superseded by [ADR 175](175-the-deck-replaces-the-band-and-tree.md)

**Date**: 2026-12-06

**Amends**: [ADR 033](033-one-app-band.md) and the feature-034 density change (FR-036)

## Context

ADR 033 put the app-level surfaces in one band, and FR-036 then dropped the 8px label under each icon. The label became the accessible name and the tooltip. That worked while the band held a few entries.

The band now reaches eight entries: Home, Overview, Usage, the extensions' tabs, Quick actions and Notifications. An icon alone can't be named without hovering it, so an operator has to hover each one to find the surface they want ([NN/g, Icon Usability](https://www.nngroup.com/articles/icon-usability/)). Core's tabs and the extensions' tabs also sat in one run with nothing to tell them apart.

## Decision

- Every entry writes its label under its icon, at `--tm-font-size-xs` (11px). A long label ends in an ellipsis. The accessible name and the tooltip still carry the full name.
- Quick actions reads **Actions** and Notifications reads **Alerts**. Their accessible names stay "Quick actions (⌘P)" and "Notifications".
- The band has two groups: core's tabs first, then a thin separator, then the extensions' tabs. The registry gives core's tabs sortOrder 0 and an extension's 1, and the band splits on that. So the band names no extension (Principle II).
- The current entry has the `--tm-bg-card` background and a 3px `--tm-accent-text` bar on its left edge, not an accent fill.
- Some views have their own navigation column, like Task Vault. Their manifest sets `ownNavigation: true` on the global tab. The branch tree then hides while the view shows, as it does on Home. ⌘B shows it for that visit.

## Consequences

- The rail is 64px wide, 24px wider than the icon-only band.
- An operator can read every destination at a glance.
- The global tab contribution gains one optional field, `ownNavigation`. Other tabs keep the tree, so a click on a branch still closes them.
- The band writes a contribution's `label`, so a long label is cut short.
