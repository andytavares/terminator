# ADR 191: An extension command can be an agent tool

**Status**: Accepted

**Date**: 2027-01-01

**Amends**: [ADR 155](155-termctl-is-an-mcp-client-shipped-in-the-app.md) (where `termctl` commands come from), [ADR 187](187-an-extension-command-answers-its-result.md) (how agents reach Vault tasks)

## Context

An agent reached Vault tasks only through `run_extension_command`, with a long command id and a JSON string. A command that takes args is in no list, so an agent could not find it. Three commands did not cover reading, editing, moving or deleting a task.

## Decision

- `CommandContribution.agentTool` gives a command with `args` a tool name and a description. The MCP server lists it as a tool of its own, so `termctl` has a command for it.
- The extension host sends the args as JSON Schema, because a zod schema cannot cross its port. The host still checks the args when the command runs.
- The tool answers the command's result itself. The `destructive` mark makes the agent ask first.
- A name that core or an earlier command has is refused and logged.
- The Vault declares nine tools, from `list_vault_tasks` to `delete_vault_task`. An edit changes only the fields it is given, and listing today moves nothing.

## Alternatives

- **Vault tools in core.** Core would name an extension's features, against Principle II.
- **More commands behind `run_extension_command`.** Agents still could not find them.

## Consequences

- Any extension can add a tool without a change to core.
- The three older command ids keep working, so a skill that uses them does not break.
