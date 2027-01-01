# ADR 190: Every alert opens what it is about

**Status**: Accepted

**Date**: 2027-01-01

## Context

A click on most alerts did nothing. Toasts dropped the click target, many callers never set one, and a system notification without one ran its first button. A due task in the Vault's inbox opened an empty day.

## Decision

- `onClick` is required for every notification core raises, so an alert without a target does not compile.
- Core names its targets with `AlertDestination`: a session, a Settings page, an environment, Home or an extension. Main raises the window and sends the destination, and the window opens it.
- An extension's alert carries its own handler. Without one, a click opens that extension.
- A toast that leads somewhere is a button with an arrow. Dismiss stays a button of its own.
- A click on a system notification only opens. It never runs one of its buttons.
- Main keeps each system notification object, because Electron stops its events once it is freed.
- One terminal raises at most one bell alert per interval, 30 seconds by default. The first bell alerts at once, and the tab still counts each one.

## Alternatives

- **A named View button on each toast.** It was the rule before. The person clicks the alert itself.
- **Alert after the last bell of a burst.** A real bell would arrive late.
- **Make `onClick` required in the SDK.** It would break every extension for a default that core can give.

## Consequences

- Pure feedback, such as "Copied", is not an alert and leads nowhere.
