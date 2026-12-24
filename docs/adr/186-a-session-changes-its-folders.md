# ADR 186: A session changes its folders

**Status**: Accepted

**Date**: 2026-12-24

**Amends**: [ADR 164](164-a-chat-works-in-several-folders.md) (attaching a folder after the first message)

## Context

ADR 164 let a chat attach workspaces and folders only until its first message. After that, an agent that needed a second workspace had to be started again, and its conversation was lost. The maintainer asked to add workspaces and folders to an agent session at any point.

ACP has no call that adds a folder to a live session. An agent takes a new list on `session/load` or `session/resume`, and that list replaces the old one ([RFD](https://github.com/agentclientprotocol/agent-client-protocol/blob/main/docs/rfds/additional-directories.mdx)).

Claude Code also leaves out the `CLAUDE.md` of an added folder unless `CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1` is set ([memory docs](https://code.claude.com/docs/en/memory)). That setting covers every added folder.

## Decision

- `agents:set-folders` takes the whole list of folders beside `cwd`. Adding, removing and cancelling a waiting change are the same call.
- The change waits for the turn to end and never stops one. A message sent meanwhile waits behind it.
- The service starts a second agent process and loads the same conversation there with the new list. The first process stays alive until that load succeeds. Then the service swaps the connection inside the same session and ends the first process. The id, tab, queue and listeners stay. A failed load leaves the session as it was, with the agent's reason shown.
- Model, effort and permission mode are set again when the loaded session holds another value.
- The new list is saved on the session record, so Resume sends it.
- An added workspace's `CLAUDE.md` loads and a plain folder's does not. The service turns the setting on and lists the plain folders in `claudeMdExcludes`. This holds for a new chat and for Resume too.
- An added workspace on a worktree branch joins the session's task as a lane. A current checkout does not.

## Alternatives

- **Close the session and resume it.** This is less code. But the tab closes and opens again, the queue and unsent text go, and a failed load leaves no agent at all.
- **Claude's `/add-dir` command.** It works in Claude Code only, and nothing would tell the app which folders the agent has.
- **Load every added folder's `CLAUDE.md`.** A plain folder can come from anywhere, and its file would become instructions.

## Consequences

- A command the agent left running in the background ends with the first process. The app does not know about such commands, so it cannot warn first. The user guide says so.
- For a few seconds two processes hold the same conversation. The first one is idle then.
- A session with no message yet cannot be loaded, so the operator is told to send a message first. A new chat still attaches folders as in ADR 164.
