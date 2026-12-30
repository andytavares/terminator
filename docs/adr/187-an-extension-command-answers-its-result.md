# ADR 187: An extension command answers its result

**Status**: Accepted

**Date**: 2026-12-30

**Amends**: [ADR 083](083-extension-commands-take-arguments.md) (what a command returns), [ADR 145](145-claude-code-reaches-terminator-over-a-local-mcp-relay.md) (where the extension command tools run)

## Context

An agent could not add, list or complete a Vault task. [ADR 020](020-mcp-sidecar-removal.md) removed the Vault's own MCP server and pointed agents to the remote-control bridge, which does not speak MCP. The Terminator MCP server and `termctl` run extension commands, but `run_extension_command` answered `{ ran }` before the command finished. So a list had no way back, and a failed command read as a success.

## Decision

- What a command handler returns goes back to its caller. `executeExtensionCommand` answers `{ ok: true, result }`. The result crosses the extension host's port, so it must be plain data.
- `run_extension_command` and `run_destructive_extension_command` run in main, not in the renderer. They wait for the command and answer `{ ran, result }`, or fail with its reason. Main's registry also knows the `destructive` mark of a command that takes args, which the renderer's list leaves out.
- The Vault registers three commands: `task-vault:add-task`, `task-vault:list-tasks` and `task-vault:complete-task`. `add-task` stores the text as given and reads no tags from it, because tag parsing drops `@` names and `#` references.
- Tag parsing leaves web addresses alone, in every task the Vault captures or edits. A worklog matches its items to Vault tasks by their link, so an edit in the app must keep it.

## Alternatives

- **Vault tools in the MCP server.** The core would name an extension's features, against Principle II.
- **Bring back the Vault's own MCP server.** ADR 020 removed it for its second build and its copy of the vault logic.

## Consequences

- `termctl extension-command run` gets the same commands, as it is an MCP client.
- A call now lasts as long as its command.
- A command that takes args is still in no list, so the user guide names the Vault's three.
