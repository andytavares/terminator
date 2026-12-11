import { describe, expect, it } from 'vitest'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readEnvSpec } from '../../../src/environments/spec'
import { makeTempDir } from '../../../../test-support/src/temp-dir'

function worktreeWith(devcontainerJson?: string): string {
  const worktree = makeTempDir('env-spec-')
  if (devcontainerJson === undefined) return worktree
  mkdirSync(join(worktree, '.devcontainer'))
  writeFileSync(join(worktree, '.devcontainer', 'devcontainer.json'), devcontainerJson)
  return worktree
}

describe('readEnvSpec: no usable file', () => {
  it('returns null when the worktree has no devcontainer.json', async () => {
    expect(await readEnvSpec(worktreeWith())).toBeNull()
  })
})

const IMAGE_SPEC = `{
  // the base image
  "image": "node:22", /* block comment */
  "forwardPorts": [3000, "db:5432", 8080,],
  "postCreateCommand": "npm ci",
  "containerEnv": { "NODE_ENV": "development", },
}`

describe('readEnvSpec: an image', () => {
  it('reads an image spec with comments and trailing commas', async () => {
    const worktree = worktreeWith(IMAGE_SPEC)
    expect(await readEnvSpec(worktree)).toEqual({
      source: '.devcontainer/devcontainer.json',
      image: 'node:22',
      build: null,
      forwardPorts: [3000, 8080],
      postCreateCommand: 'npm ci',
      containerEnv: { NODE_ENV: 'development' },
      workspaceFolder: '/workspace',
      volumes: [],
    })
  })
})

describe('readEnvSpec: a build', () => {
  it('makes the build paths relative to the worktree and the args strings', async () => {
    const worktree = worktreeWith(
      '{ "build": { "dockerfile": "Dockerfile", "context": "..", "args": { "NODE": 22 } } }'
    )
    expect(await readEnvSpec(worktree)).toMatchObject({
      image: null,
      build: { dockerfile: '.devcontainer/Dockerfile', context: '.', args: { NODE: '22' } },
    })
  })

  it('takes the build context from the .devcontainer folder by default', async () => {
    const worktree = worktreeWith('{ "build": { "dockerfile": "Dockerfile" } }')
    expect(await readEnvSpec(worktree)).toMatchObject({
      build: { dockerfile: '.devcontainer/Dockerfile', context: '.devcontainer', args: {} },
    })
  })
})

describe('readEnvSpec: commands and folders', () => {
  it('joins a postCreateCommand array with spaces', async () => {
    const worktree = worktreeWith('{ "image": "node:22", "postCreateCommand": ["npm", "ci"] }')
    expect(await readEnvSpec(worktree)).toMatchObject({ postCreateCommand: 'npm ci' })
  })

  it('keeps the workspaceFolder the file sets', async () => {
    const worktree = worktreeWith('{ "image": "node:22", "workspaceFolder": "/app" }')
    expect(await readEnvSpec(worktree)).toMatchObject({ workspaceFolder: '/app' })
  })
})

describe('readEnvSpec: a file it refuses', () => {
  it('throws a clear error when the file is not valid JSON', async () => {
    await expect(readEnvSpec(worktreeWith('{ "image": '))).rejects.toThrow(
      /\.devcontainer\/devcontainer\.json is not valid/
    )
  })

  it('throws when the file names neither an image nor a build', async () => {
    await expect(readEnvSpec(worktreeWith('{ "forwardPorts": [3000] }'))).rejects.toThrow(
      /needs an "image" or a "build"/
    )
  })

  it('throws with the field name when a value has the wrong type', async () => {
    await expect(readEnvSpec(worktreeWith('{ "image": 5 }'))).rejects.toThrow(/image/)
  })
})

describe('readEnvSpec: volume mounts', () => {
  it('reads volume mounts written as strings or objects', async () => {
    const worktree = worktreeWith(`{
      "image": "node:22",
      "mounts": [
        "source=node-modules,target=/workspace/node_modules,type=volume",
        { "source": "cache", "target": "/root/.cache", "type": "volume" },
      ],
    }`)
    expect((await readEnvSpec(worktree))?.volumes).toEqual([
      { name: 'node-modules', target: '/workspace/node_modules' },
      { name: 'cache', target: '/root/.cache' },
    ])
  })

  it('refuses a bind mount, because only the worktree and the CA reach the VM from the Mac', async () => {
    const worktree = worktreeWith(
      `{ "image": "node:22", "mounts": ["source=/etc,target=/host,type=bind"] }`
    )
    await expect(readEnvSpec(worktree)).rejects.toThrow(/only volume mounts/)
  })
})

describe('readEnvSpec: paths that leave the VM', () => {
  it('refuses a build context outside the worktree', async () => {
    const worktree = worktreeWith(
      `{ "build": { "dockerfile": "Dockerfile", "context": "../../.." } }`
    )
    await expect(readEnvSpec(worktree)).rejects.toThrow(/build\.context: must stay inside/)
  })

  it('refuses a Dockerfile outside the worktree', async () => {
    const worktree = worktreeWith(`{ "build": { "dockerfile": "../../Dockerfile" } }`)
    await expect(readEnvSpec(worktree)).rejects.toThrow(/build\.dockerfile: must stay inside/)
  })

  it('refuses a volume target with a comma, which would add options to the mount', async () => {
    const worktree = worktreeWith(`{
      "image": "node:22",
      "mounts": [{ "source": "cache", "target": "/x,type=bind,source=/Users", "type": "volume" }],
    }`)
    await expect(readEnvSpec(worktree)).rejects.toThrow(/volumes\.0\.target: must be an absolute/)
  })
})
