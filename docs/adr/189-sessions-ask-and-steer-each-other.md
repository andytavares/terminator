# ADR 189: Sessions ask and steer each other

**Status**: Accepted

**Date**: 2027-01-01

**Amends**: [ADR 145](145-claude-code-reaches-terminator-over-a-local-mcp-relay.md) (which agents get the MCP server)

## Context

One person runs many sessions and carries answers between them by hand. The MCP server had no tool that lists open sessions with their state, asks one a question, or writes to a terminal.

## Decision

- Three core tools: `list_sessions`, `ask_session` and `message_session`. They cover Claude terminals and agent tabs.
- `ask_session` forks the target's conversation over ACP and asks the copy. The target is not interrupted, and its transcript does not change. The copy has no tools, and Terminator deletes it after the answer.
- The question carries live facts: whether the target is in a turn, and its open ask. Without them, a copy made during a tool call reports that the call was interrupted.
- `message_session` goes to the live session: a steer or prompt for an agent tab, a paste and Enter for a terminal. The text says which session sent it, that it is work, and that it answers no permission or question.
- It refuses when the target has an open ask, has no agent running, is the caller, or already waits on the caller. Pasted text would otherwise answer a permission prompt or run in a shell.
- It does not ask the person before each send. Steering an agent does not ask today, and hands-free steering is the point.
- Terminator passes its MCP server to agents other than Claude when it starts them. Claude reads it from its own user settings.

## Alternatives

- **Claude Code's own session messaging.** It works today, for Claude only. It does not know Terminator's tabs, branches or asks, and a busy session must stop to report.
- **Summarise the transcript.** `get_thread_summary` does this from the first prompt and the last replies, which do not hold an ETA.
- **Resume the target's session in a second process.** Both processes would write to one transcript.
- **Claude Code channels.** They are a research preview and need a development flag.

## Consequences

- Each question costs one read of the whole conversation. `list_sessions` costs nothing and comes first.
- An agent that cannot fork answers with the listed facts only.
- Text in one session can reach another as a request. The target's own permission mode still decides what it may do.
