import { parse, type ParseError } from 'jsonc-parser'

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

/** The devcontainer.json fields core-main's spec.ts reads; it ignores any other. */
const READ_FIELDS = new Set([
  'image',
  'build',
  'forwardPorts',
  'containerEnv',
  'workspaceFolder',
  'postCreateCommand',
  'mounts',
])

/** A devcontainer.json's top-level fields, split by whether the app reads them; null when the
 *  text is not a JSON object. */
export function devcontainerFields(text: string): { read: string[]; ignored: string[] } | null {
  const errors: ParseError[] = []
  const file: unknown = parse(text, errors, { allowTrailingComma: true })
  if (errors.length > 0 || typeof file !== 'object' || file === null || Array.isArray(file)) {
    return null
  }
  const fields = Object.keys(file)
  return {
    read: fields.filter((field) => READ_FIELDS.has(field)),
    ignored: fields.filter((field) => !READ_FIELDS.has(field)),
  }
}
