# ADR 174: Night and Day colours and type

**Status**: Accepted

**Date**: 2026-12-16

**Amends**: [ADR 140](140-each-background-token-has-one-role.md)

**Amended by**: [ADR 177](177-a-primary-button-is-twilight.md) (a primary button is filled with the twilight accent), [ADR 179](179-a-quiet-night.md) (quieter Night colours, narrow mono, weight tokens and size caps), [ADR 180](180-an-ask-is-marked-not-filled.md) (an ask is marked with amber, not filled), [ADR 193](193-an-ask-is-cyan.md) (an ask is cyan, not amber)

## Context

The app looked like many dark tools: grey on grey, one indigo accent and IBM Plex at 11px to 13px. Nothing drew the eye to the one thing an operator must act on, which is an agent waiting on them. The research artifact "Night and day: a full UI transformation for Terminator" proposed new values, two new faces and one colour kept for asks. The maintainer approved it on 2026-12-16.

## Decision

- ADR 140's roles stay. The values change. Night (dark) is a blue-black ladder: shell `#090b11`, stage `#11141d`, raised `#181c28`. Day (light) is `#e9ecf4`, `#ffffff` and `#f3f5fa`.
- The accent becomes twilight: `#93a4ff` in Night and `#3f55e0` in Day. It marks selection, focus and links.
- Amber (`--tm-ask`, `#ffbf2f`) marks an Ask or a Handoff and nothing else. It has the same value in both themes, and its text is `--tm-on-ask`.
- A primary button is filled with ink, the text colour. A screen has at most one.
- Instrument Sans carries the interface and Martian Mono carries code and terminals. Both ship with the app from `@fontsource-variable`. IBM Plex comes out. A page headline is at most 24px, with no display face.
- Terminals stay dark in Day. They take a 16-colour palette from the tokens.
- The old token names keep their roles, so every extension keeps working.

## Consequences

- Every screen changes colour and type, and every screenshot baseline changes.
- `tests/unit/renderer/design-tokens-contrast.spec.ts` holds the new values to WCAG AA.
- An extension outside this repository keeps working, because no token name is removed.
