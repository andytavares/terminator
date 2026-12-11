import { describe, it, expect, afterEach } from 'vitest'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { makeTempDir } from '../../../../test-support/src/temp-dir'
import { createEgressGateway } from '../../../src/environments/egress/gateway'
import type { EgressGateway, GatewayPolicy } from '../../../src/environments/egress/types'

// The gateway with a fake process, a fake port probe and a fake CA, so no socket opens and no
// binary runs. The real binary is in tests/live/environments/egress-gateway.spec.ts.

class FakeProxy extends EventEmitter {
  stderr = new PassThrough()
  killed = false
  config = ''
  kill(): boolean {
    this.killed = true
    this.emit('exit', null, 'SIGTERM')
    return true
  }
}

const policy: GatewayPolicy = {
  envName: 'env-a',
  workspaceId: 'ws-1',
  allowlist: ['example.com'],
  secrets: [
    { name: 'GITHUB_TOKEN', hosts: ['api.github.com'] },
    { name: 'NPM_TOKEN', hosts: ['registry.npmjs.org'] },
  ],
  mcp: [],
  gatewayIp: '192.168.64.1',
}

interface Rig {
  gateway: EgressGateway
  stateDir: string
  started: FakeProxy[]
}

function rig(values: Record<string, string | null>): Rig {
  const stateDir = makeTempDir('egress-gateway-')
  const started: FakeProxy[] = []
  let nextPort = 6000
  const gateway = createEgressGateway({
    binaryPath: '/bin/iron-proxy',
    stateDir,
    resolveSecret: async (workspaceId, name) =>
      workspaceId === 'ws-1' ? (values[name] ?? null) : null,
    spawn: (_binary, args) => {
      const proxy = new FakeProxy()
      proxy.config = readFileSync(args[1], 'utf8')
      started.push(proxy)
      return proxy as never
    },
    freePort: async () => nextPort++,
    waitForPort: async () => {},
    ensureCa: async () => join(stateDir, 'ca', 'ca.crt'),
  })
  return { gateway, stateDir, started }
}

const gateways: EgressGateway[] = []
afterEach(async () => {
  await Promise.all(gateways.splice(0).map((gateway) => gateway.stop()))
})

function start(values: Record<string, string | null>): Rig {
  const made = rig(values)
  gateways.push(made.gateway)
  return made
}

const bothSecrets = { GITHUB_TOKEN: 'real-github', NPM_TOKEN: 'real-npm' }
const requestLine =
  '{"time":"t","level":"WARN","msg":"request","audit":{"host":"example.org:443","method":"CONNECT","path":"","action":"reject","status_code":403},"rejected_by":"allowlist"}\n'

describe('createEgressGateway secrets', () => {
  it('returns the port and the proxy tokens, and no real value', async () => {
    const { gateway } = start(bothSecrets)
    const binding = await gateway.attach(policy)
    expect(binding.gatewayIp).toBe('192.168.64.1')
    expect(binding.proxyPort).toBeGreaterThan(0)
    expect(Object.keys(binding.env).sort()).toEqual(['GITHUB_TOKEN', 'NPM_TOKEN'])
    expect(Object.values(binding.env)).not.toContain('real-github')
    expect(new Set(Object.values(binding.env)).size).toBe(2)
  })

  it('keeps the real value in a file only its owner can read, and only there', async () => {
    const { gateway, stateDir, started } = start(bothSecrets)
    await gateway.attach(policy)
    const file = join(stateDir, 'env-a', 'secrets', 'GITHUB_TOKEN')
    expect(readFileSync(file, 'utf8')).toBe('real-github')
    expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(started[0].config).not.toContain('real-github')
  })

  it('skips a secret with no value and reports it as an event', async () => {
    const { gateway, stateDir } = start({ GITHUB_TOKEN: 'real-github', NPM_TOKEN: null })
    const binding = await gateway.attach(policy)
    expect(Object.keys(binding.env)).toEqual(['GITHUB_TOKEN'])
    expect(existsSync(join(stateDir, 'env-a', 'secrets', 'NPM_TOKEN'))).toBe(false)
    expect(gateway.events('env-a', { blockedOnly: true, limit: 10 })).toMatchObject([
      { path: 'NPM_TOKEN', action: 'block', rejectedBy: 'secret-missing' },
    ])
  })
})

describe('createEgressGateway secrets of another workspace', () => {
  it('swaps in no value when the worktree is in no workspace', async () => {
    const { gateway } = start(bothSecrets)
    const binding = await gateway.attach({ ...policy, workspaceId: null })
    expect(binding.env).toEqual({})
    expect(gateway.events('env-a', { blockedOnly: true, limit: 10 })).toHaveLength(2)
  })
})

describe('createEgressGateway lifetime', () => {
  it('removes the secret files and stops the process on detach', async () => {
    const { gateway, stateDir, started } = start(bothSecrets)
    await gateway.attach(policy)
    await gateway.detach('env-a')
    expect(started[0].killed).toBe(true)
    expect(existsSync(join(stateDir, 'env-a'))).toBe(false)
  })

  it('stops every environment on stop', async () => {
    const { gateway, started } = start({})
    await gateway.attach({ ...policy, secrets: [] })
    await gateway.attach({ ...policy, envName: 'env-b', secrets: [] })
    await gateway.stop()
    expect(started.map((proxy) => proxy.killed)).toEqual([true, true])
  })
})

function gatewayWhoseProxyDies(stateDir: string, die: (proxy: FakeProxy) => void): EgressGateway {
  let nextPort = 7000
  return createEgressGateway({
    binaryPath: '/bin/iron-proxy',
    stateDir,
    resolveSecret: async () => null,
    spawn: () => {
      const proxy = new FakeProxy()
      queueMicrotask(() => die(proxy))
      return proxy as never
    },
    freePort: async () => nextPort++,
    waitForPort: () => new Promise(() => {}),
    ensureCa: async () => join(stateDir, 'ca', 'ca.crt'),
  })
}

describe('createEgressGateway when the proxy dies', () => {
  it('fails the attach, and leaves no files, when the proxy exits before it listens', async () => {
    const stateDir = makeTempDir('egress-gateway-')
    const gateway = gatewayWhoseProxyDies(stateDir, (proxy) => proxy.emit('exit', 1, null))
    await expect(gateway.attach({ ...policy, secrets: [] })).rejects.toThrow(/exited/)
    expect(existsSync(join(stateDir, 'env-a'))).toBe(false)
  })

  it('fails the attach with the reason when the binary cannot be started', async () => {
    const stateDir = makeTempDir('egress-gateway-')
    const missing = Object.assign(new Error('spawn /bin/iron-proxy ENOENT'), { code: 'ENOENT' })
    const gateway = gatewayWhoseProxyDies(stateDir, (proxy) => proxy.emit('error', missing))
    await expect(gateway.attach({ ...policy, secrets: [] })).rejects.toThrow(
      'iron-proxy could not start: spawn /bin/iron-proxy ENOENT'
    )
  })
})

describe('createEgressGateway audit', () => {
  it('keeps each audit line from the proxy, per environment, and tells listeners', async () => {
    const { gateway, started } = start({})
    const heard: string[] = []
    gateway.onEvent((envName, event) => heard.push(`${envName} ${event.host} ${event.action}`))
    await gateway.attach({ ...policy, secrets: [] })
    started[0].stderr.write(requestLine)
    await expect
      .poll(() => gateway.events('env-a', { blockedOnly: false, limit: 10 }))
      .toHaveLength(1)
    expect(heard).toEqual(['env-a example.org block'])
  })

  it('has no events for an environment that is not attached', () => {
    const { gateway } = start({})
    expect(gateway.events('env-z', { blockedOnly: false, limit: 10 })).toEqual([])
  })
})

describe('createEgressGateway re-attach', () => {
  it('keeps the port, the tokens and the history, so programs in the VM keep working', async () => {
    const { gateway, started } = start(bothSecrets)
    const first = await gateway.attach(policy)
    started[0].stderr.write(requestLine)
    await expect
      .poll(() => gateway.events('env-a', { blockedOnly: true, limit: 10 }))
      .toHaveLength(1)
    const second = await gateway.attach({ ...policy, allowlist: ['example.com', 'example.org'] })
    expect(started[0].killed).toBe(true)
    expect(second).toEqual(first)
    expect(started[1].config).toContain('example.org')
    expect(gateway.events('env-a', { blockedOnly: true, limit: 10 })).toHaveLength(1)
  })
})
