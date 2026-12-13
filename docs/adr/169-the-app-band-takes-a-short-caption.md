# ADR 169: The app band takes a short caption

**Status**: Accepted

**Date**: 2026-12-12

**Amends**: [ADR 161](161-the-app-band-shows-its-labels.md)

## Context

ADR 161 writes each entry's label under its icon on one line, and a long label ends in an ellipsis. The band is 64px wide, so a label gets 52px of room. At 11px IBM Plex Sans, Environments measures 68.2px and Remote Control 77.4px, so both are cut short. Task Vault (50.4px), Overview (45.9px) and Handoffs (44.9px) fit.

The 3px active bar also sits on the entry's left edge, and the entry had only 2px of side padding. So on the current entry the bar could cover the first letter.

## Decision

- A global tab may carry an optional `caption`: the short name written under its icon. Its `label` stays the accessible name, the tooltip and the name everywhere else, like the Start Work menu.
- An extension sets it in its manifest as `contributes.globalTab.caption`, a non-empty string. Core's tabs set it at registration.
- Core's Environments tab reads **Envs**. Its label stays "Environments".
- A caption wraps at spaces to two lines, centered, and only then ends in an ellipsis. It no longer ends in an ellipsis after one line.
- The entry has 4px of side padding, so the 3px bar clears the text. The band keeps 2px of side padding and stays 64px wide.

## Consequences

- Remote Control and other two-word labels read in full on two lines without a caption.
- The global tab contribution gains a second optional field, `caption`. A manifest without it renders as before, apart from the wrap.
- A single long word still ends in an ellipsis, so an extension with one should set a caption.
