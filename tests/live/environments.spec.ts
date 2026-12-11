import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createAppleContainerRuntime } from '../../packages/core-main/src/environments/runtime/apple-container'
import type { EnvHandle } from '../../packages/core-main/src/environments/runtime/types'
import { readEnvSpec } from '../../packages/core-main/src/environments/spec'
import { makeTempDir } from '../../packages/test-support/src/temp-dir'

// A real VM of Apple's `container`: the firewall that secureEgress sets must stop a direct request.
// It needs macOS 26 or later, the container service running, and a network to pull alpine.
// A machine without them fails here with the reason. Run with `npm run test:live`.

const runtime = createAppleContainerRuntime()
const NAME = `terminator-live-${process.pid}`
const PROXY_PORT = 3128

/** A worktree whose devcontainer builds an alpine image with nft, and a CA folder beside it. */
async function makeWorktree(): Promise<{ worktree: string; caCertPath: string }> {
  const worktree = makeTempDir('env-live-')
  mkdirSync(join(worktree, '.devcontainer'))
  mkdirSync(join(worktree, 'ca'))
  const dockerfile = 'FROM alpine:3.22\nRUN apk add --no-cache nftables\n'
  writeFileSync(join(worktree, '.devcontainer', 'Dockerfile'), dockerfile)
  writeFileSync(
    join(worktree, '.devcontainer', 'devcontainer.json'),
    '{ "build": { "dockerfile": "Dockerfile" } }'
  )
  const caCertPath = join(worktree, 'ca', 'ca.crt')
  writeFileSync(caCertPath, 'not a real certificate\n')
  return { worktree, caCertPath }
}

async function startEnvironment(): Promise<EnvHandle> {
  const availability = await runtime.available()
  if (!availability.ok) throw new Error(`Apple container is unavailable: ${availability.reason}`)
  const { worktree, caCertPath } = await makeWorktree()
  const spec = await readEnvSpec(worktree)
  return runtime.up({ name: NAME, worktree, spec: spec!, caCertPath, cpus: 1, memoryGb: 1 })
}

describe('an environment on Apple container', () => {
  let handle: EnvHandle

  beforeAll(async () => {
    handle = await startEnvironment()
  })

  afterAll(async () => {
    await runtime.down(NAME)
  })

  it('blocks a direct request once egress is secured', async () => {
    const binding = { gatewayIp: handle.gatewayIp!, proxyPort: PROXY_PORT, env: {} }
    const mode = await runtime.secureEgress(handle, binding)
    const direct = await runtime.exec(handle, 'wget -T3 -q -O /dev/null http://1.1.1.1', {
      timeoutMs: 30_000,
    })
    expect(mode).toBe('firewall')
    expect(direct.exitCode).not.toBe(0)
  })

  it('runs commands in the workspace folder', async () => {
    const where = await runtime.exec(handle, 'pwd', { timeoutMs: 30_000 })
    expect(where.stdout.trim()).toBe('/workspace')
  })

  it('finds the VM while it runs and not after down', async () => {
    expect(await runtime.inspect(NAME)).toMatchObject({ name: NAME, ip: expect.any(String) })
    await runtime.down(NAME)
    expect(await runtime.inspect(NAME)).toBeNull()
  })
})
