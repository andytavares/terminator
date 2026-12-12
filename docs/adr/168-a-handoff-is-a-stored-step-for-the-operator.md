# ADR 168: A handoff is a stored step for the operator

**Status**: Accepted

**Date**: 2026-12-12

## Context

Agents often need the operator to do something outside the terminal: merge a pull request, run a command, install a tool. They wrote those steps in chat, or sent an `alert`. Chat scrolls away and ends with the session. Alerts live in memory and go when the app quits (`scheduled-alerts.ts`), and an alert's message was optional. So the operator got rows like "Run the shell command" with no command, and lost every step at a restart.

An ask is something else: a session waiting on a reply in its terminal. It ends when the operator answers, so it can't hold a step that happens elsewhere.

## Decision

- **A handoff is its own record**, stored in the app's SQLite database. It stays until the operator, or the agent that checked the result, marks it done. A done handoff is deleted 30 days later.
- **The tool refuses an incomplete step.** `create_handoff` needs a title, why, and steps. Each step needs where it happens, what the operator will see, and what to do if it differs. A step with a command needs the absolute folder it runs in.
- **A handoff carries its own way back.** It keeps the Claude session id, the terminal and the folder. Resume works after the session's record is purged, by running `claude --resume <id>` in that folder. A handoff filed from a plain shell keeps only the folder, and has no Resume.
- **The MCP server tells agents to use it.** Its `instructions` say to file every step for the operator with `create_handoff`, and to name the handoff in chat.
- **The operator sees handoffs everywhere they look.** A Handoffs tab in the app band, a bar above the session's terminal, a line on the Inbox card, and a section on Home. `termctl handoff …` comes from the same tools (ADR 155).

## Alternatives considered

- **Persist alerts and add steps to them.** An alert is also a notice ("the run finished"), with Dismiss. Mixing notices and to-dos would make Dismiss mean two things.
- **Reuse asks.** An ask belongs to a live terminal prompt and is cleared when the prompt goes.
- **A Task Vault task.** Task Vault is an extension. The core must not depend on it (Principle II).

## Consequences

Steps for the operator survive restarts and session purges, and arrive complete. Agents still choose whether to call the tool. The instructions ask them to, but nothing can force it. Handoffs are plain text in the database, so the tool tells agents never to put a secret in one.
