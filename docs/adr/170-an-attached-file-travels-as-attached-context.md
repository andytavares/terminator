# ADR 170: An attached file travels as attached context

**Status**: Accepted

**Date**: 2026-12-16

## Context

An operator in an agent tab can drag, paste or pick any file, not only an image. An image of a known type up to 5 MB still goes as a picture. Every other file, a larger image and a folder need another route. Prompt, steer and the queue carry text only, as ADR 147 found.

## Decision

Files join the ADR 147 envelope, in a `<files>` block after the typed prompt (`promptWithContext` in `attached-context.ts`).

- **Text.** A file that is valid UTF-8, has no NUL byte and holds at most 60,000 characters is embedded whole.
- **Path.** Any other file, and a folder, becomes its path from `getFilePath`. The agent reads it with its own tools. A device with no path (the remote client) says the file can't be sent from there.
- **Images.** An image of a type in `IMAGE_TYPES` up to 5 MB is not a file here. It stays an image tile.
- **Display.** `splitAttachedContext` reads the block back, so the transcript shows a file chip and not the block.

## Alternatives

- **B. An ACP `resource` or `resource_link` block.** It is the protocol's own way to carry a file. But the Claude adapter flattens both to text and drops binary blobs (`node_modules/@agentclientprotocol/claude-agent-acp/dist/acp-agent.js:8388`). Steer and the queue carry text only.
- **C. Copy the file into the worktree.** The agent could read it anywhere. It leaves stray files in the user's repo, spends disk on large files and needs a clean-up rule.

## Consequences

- No IPC, schema or Extension SDK change. Every ACP agent gets the file, because every agent takes text.
- A path is only as good as the agent's read access. An agent that can't read the path sees a name and nothing else.
- Embedded text spends context tokens at send time.
