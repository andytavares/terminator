# ADR 167: An environment is a VM per worktree; the agent stays on the Mac

**Status**: Accepted

**Date**: 2026-12-11

## Context

Our agents write code they can't run. Checks run on the bare Mac, so parallel lanes share its ports, its database and its secrets. Nothing starts a project's services or reads their logs, so a model works from source text and exit codes. The design is in `docs/research/dev-environments.html`.

Firecracker was the first idea. But it needs Linux and KVM. On a Mac it runs only inside a nested Linux VM, on M3 or newer chips, and it can't share a folder with the host.

## Decision

- **One Linux VM per worktree, run by Apple's `container`.** The VM mounts the worktree, so the agent's edits show up at once. A repository opts in with `.devcontainer/devcontainer.json`. Other backends, such as Docker Compose or a remote pool, can come later behind the same `EnvRuntime` interface.
- **The agent stays on the Mac.** Its hooks, the MCP socket and its transcripts stay where the app already reads them. The agent reaches the VM through the `env_*` MCP tools, which act on the caller's own project folder.
- **All egress goes through one iron-proxy per environment.** Each one binds to the host's address on the VM network, with its own allowlist and audit stream. An nftables rule in the VM drops everything else. Real secrets stay on the Mac: the VM sees a proxy token, and the gateway swaps in the real value.
- **A VM never outlives the app.** Gateways stop when the app quits, so at the next start the app stops any VM that survived.

## Alternatives considered

- **Firecracker on the Mac.** It needs a nested VM and a kernel and rootfs pipeline of our own, and it has no folder sharing. It stays a candidate for a remote Linux runner pool.
- **The agent inside the VM**, as Docker Sandboxes does. The app would lose its hooks, its MCP socket and its transcripts.
- **Proxy settings only, with no firewall.** A program that ignores `HTTPS_PROXY` would get straight out. We keep that mode only as a warned fallback, for an image with no `nft`.

## Consequences

Environments need macOS 26 on Apple silicon. On any other Mac they're turned off, and the app says why. A VM doesn't give freed memory back to the Mac until it stops, so `maxRunning` caps how many run at once. The app now bundles the iron-proxy binary in Resources, next to termctl. This limits blast radius, but it's not a jail against a hostile agent.
