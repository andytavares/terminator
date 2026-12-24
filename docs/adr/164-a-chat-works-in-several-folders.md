# ADR 164: A chat works in several folders

**Status**: Accepted

**Date**: 2026-12-07

**Amended by**: [ADR 186](186-a-session-changes-its-folders.md) (folders can change at any time)

**Extends**: [ADR 135](135-a-failed-agent-start-carries-its-reason.md), [ADR 143](143-a-global-scheduled-run-starts-in-scratch.md)

## Context

An agent tab could only start from Start work, which needs a prompt and one workspace. The operator wants to open a chat first and decide later where it works. A chat may belong to no repo at all. It may also span several repos with one agent, such as `terminator` and `api-gateway` for one change. **Across workspaces** already spans repos, but it starts one agent per repo, so no agent sees the whole change.

ACP gives a session one `cwd`. Its `additionalDirectories` proposal adds more roots to `session/new` and `session/load`. An agent advertises it as `sessionCapabilities.additionalDirectories`. A client must then resend the full list on every load ([RFD](https://github.com/agentclientprotocol/agent-client-protocol/blob/main/docs/rfds/additional-directories.mdx)). The bundled Claude adapter advertises it.

## Decision

- **New chat** starts an agent tab at once. It runs in a new empty folder made for that chat (`<system temp>/terminator-chats/<id>`, from `agents:chat-folder`), and the tab sits under Scratch. So the skills list and the agent picker work before anything is attached.
- Workspaces and folders are attached before the first message (`chat-context.store.ts`). On that message the chat places each root. Then it starts a new session there and closes the empty one.
- A workspace in **New worktree** mode gets a worktree at `.worktrees/<branch>`. The branch is one name for every repo, which the agent picks from the message. A workspace in **Current checkout** mode uses its own folder. A plain folder is used as it is.
- The first root is the session's `cwd`, and the rest go in `additionalDirectories`. Core sends the list only when the agent advertises the capability. Otherwise the start fails with a reason the operator can read (ADR 135). The chat shows that reason, so `agents:start` now answers `{ error: 'START_FAILED', message }` when the agent gave one. ADR 135 left renderer callers with no reason.
- The list is kept on the conversation's session record, and Resume sends it again.
- A chat placed in two or more repos with worktrees is one task, with a lane per repo (ADR 127).
- The field is core-only. The extension SDK's `StartAgentInput` doesn't change.

## Alternatives

- **One agent per repo**, as Across workspaces does. No agent sees the whole change, and a reply about one repo can't use what another found.
- **The chat folder as `cwd` for every chat, with every repo as an extra root.** The session would never restart. But Claude Code reads a repo's `CLAUDE.md` and runs git from `cwd`, so repo rules and git would miss every repo.
- **Folder paths in the prompt text.** The agent would see the paths but have no permission to edit there. Nothing would check what the agent supports, either.

## Consequences

- The empty first session is thrown away when folders are attached. Nothing is lost, because it has no messages yet.
- Attaching a folder after the first message isn't supported yet. The RFD allows it on `session/load`, so a later change can add it.
- The chat never deletes its folder or its worktrees. The system empties its temp folder on its own schedule, and Resume makes a missing chat folder again. The existing worktree tools remove worktrees.
