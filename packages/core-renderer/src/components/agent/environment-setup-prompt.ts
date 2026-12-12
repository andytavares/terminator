/** What "Set up an environment" asks the agent: write a devcontainer.json the app can read, with a
 *  firewall in the image, then start it to prove the file works. The fields are the ones
 *  core-main's spec.ts reads; it ignores any other. */
export function environmentSetupPrompt(): string {
  return [
    'Set up an environment for this worktree: a Linux VM with its own egress gateway.',
    '',
    'Write `.devcontainer/devcontainer.json` from this project. The app reads only these fields: `image` or `build`, `forwardPorts`, `containerEnv`, `workspaceFolder`, `postCreateCommand` and `mounts`. It ignores the rest, such as `features`.',
    '- Only volume mounts work, like `"source=<name>-node-modules,target=/workspace/node_modules,type=volume"`. Put node_modules and other build output on a named volume, because the worktree is shared with the Mac.',
    '- Install `nftables` in the image, so the gateway holds egress as a firewall and not proxy-only.',
    '',
    "A worked example, from Terminator's own repository:",
    '```json',
    '{',
    '  "build": { "dockerfile": "Dockerfile", "context": ".." },',
    '  "workspaceFolder": "/workspace",',
    '  "mounts": ["source=terminator-e2e-node-modules,target=/workspace/node_modules,type=volume"],',
    '  "postCreateCommand": "npm ci"',
    '}',
    '```',
    '',
    'Then run `env_up` to prove the file works, and fix it until the environment starts.',
  ].join('\n')
}
