# ADR 188: A running turn says so above the message box

**Status**: Accepted

**Date**: 2026-12-30

## Context

An agent tab said "Running" on the first line of the turn. The log stays at the latest message, so a long turn scrolled that line away and the tab looked frozen. After a quiet minute the spinner stopped too.

The tab could also read as idle while Claude worked. Main marked a turn only while a prompt was open. Claude Code starts a turn on its own when a background command finishes, and no prompt is open then.

## Decision

- A running bar sits between the transcript and the message box, outside the log, so no scroll position hides it. It shows a spinner, the current step, the step count and the time. It replaces the line at the top of the turn.
- The spinner always turns. A quiet minute adds "quiet for" beside it, because silence is not the end of a turn.
- An open ask takes the bar's place. The agent then waits on a person.
- Main asks the Claude adapter to forward Claude Code's `session_state_changed` message. A session is in a turn while a prompt is open or Claude Code says it works. **Stop** cancels both kinds.

## Alternatives

- **Keep the line in the log and make it stick to the top.** It covers the text being read, and sits far from where the reader looks.
- **Read a turn from the updates that arrive with no prompt open.** Nothing says when such a turn ends, so it needs a timeout. A long silent command would pass it and read as idle.

## Consequences

- The tab icon, the sidebar and Home use the same signal, so they show a turn Claude started on its own, and "Agent finished" comes again when it ends.
- `session_state_changed` comes through the adapter's raw message channel, which is not part of ACP. Other agents don't send it, and keep the turn of an open prompt.
- After a window reload, the bar counts a turn Claude started from the last message, as the start is known only to the window that saw it.
