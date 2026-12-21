# ADR 183: No ask dock under the terminal

**Status**: Accepted

**Date**: 2026-12-21

Supersedes [ADR 182](182-the-ask-dock-shows-only-the-shown-session.md).

## Context

ADR 182 kept the ask dock at the foot of the main area, under the terminal that is asking. But that terminal already shows the question and its numbered answers. The same question is also in the tab's state chip, Home's **Needs you**, the Inbox and Alerts, and an agent tab docks its own asks above its composer. So the dock repeats what is on screen and takes a row from the terminal.

That row also feeds back into the ask itself. A session can be marked as asking from a numbered choice on its screen (`choicePrompt`). The dock takes its own room, so the terminal refits whenever the dock comes or goes. The agent then redraws, the choice can leave the screen for a moment, and the dock goes away. The terminal grows back, the choice returns, and the dock comes back. Operators saw the screen flick between the ask and the normal state.

## Decision

- The main area renders no ask dock, and `AskDockHost` and the design system's `AskDock` are removed.
- `Cmd+Shift+A` jumps to the next waiting session.
- An ask is answered in its terminal, in its agent tab, or from Needs you, the Inbox and Alerts.

## Alternatives considered

- **Keep the dock for the shown session (ADR 182).** Number keys answer from outside the terminal. But the terminal already takes those keys, and the dock's resize makes the screen-read ask flicker.
- **Overlay the dock so the terminal never refits.** That stops the flicker. But it covers the terminal's last lines, which is where the agent draws the question.
- **Remove the dock (chosen).** The maintainer chose this on 2026-12-21.

## Consequences

- The terminal keeps its full height while an agent asks.
- There's no keyboard path that answers a terminal's ask without focusing the terminal. `Cmd+Shift+A` takes you to it.
