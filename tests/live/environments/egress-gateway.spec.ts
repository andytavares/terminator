import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import { execFile } from 'node:child_process'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { promisify } from 'node:util'
import { makeTempDir } from '../../../packages/test-support/src/temp-dir'
import { requiredLiveEnv } from '../../../packages/test-support/src/live-env'
import { createEgressGateway } from '../../../packages/core-main/src/environments/egress/gateway'
import type { EgressGateway } from '../../../packages/core-main/src/environments/egress/types'

// The real iron-proxy on 127.0.0.1, with a local server as the only upstream. It needs the
// binary, so it is a live spec (`npm run test:live`): the default run, on Ubuntu, has none.
//   IRON_PROXY_PATH=~/.local/bin/iron-proxy npm run test:live
// The proxy refuses loopback upstreams by default, so each test lifts that for its own process.

const run = promisify(execFile)

let gateway: EgressGateway
let upstream: Server
let savedDenyList: string | undefined

function useProxyEnvironment(): void {
  beforeEach(() => {
    savedDenyList = process.env.IRON_PROXY_UPSTREAM_DENY_CIDRS
    process.env.IRON_PROXY_UPSTREAM_DENY_CIDRS = '169.254.169.254/32'
  })
  afterEach(async () => {
    await gateway.stop()
    await new Promise((resolve) => upstream.close(resolve))
    if (savedDenyList === undefined) delete process.env.IRON_PROXY_UPSTREAM_DENY_CIDRS
    else process.env.IRON_PROXY_UPSTREAM_DENY_CIDRS = savedDenyList
  })
}

async function listenUpstream(): Promise<number> {
  upstream = createServer((_request, response) => response.end('upstream answered'))
  await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve))
  return (upstream.address() as AddressInfo).port
}

async function attachAllowing(domains: string[]): Promise<number> {
  gateway = createEgressGateway({
    binaryPath: requiredLiveEnv('IRON_PROXY_PATH', 'the path of the iron-proxy binary'),
    stateDir: makeTempDir('egress-state-'),
    resolveSecret: async () => null,
  })
  const policy = {
    envName: 'env-a',
    workspaceId: null,
    allowlist: domains,
    secrets: [],
    mcp: [],
    gatewayIp: '127.0.0.1',
  }
  return (await gateway.attach(policy)).proxyPort
}

/** The body and the status of what the proxy answered. */
async function throughProxy(
  proxyPort: number,
  url: string
): Promise<{ status: string; body: string }> {
  const proxy = `http://127.0.0.1:${proxyPort}`
  const { stdout } = await run('curl', ['-s', '-m', '10', '-x', proxy, '-w', '\n%{http_code}', url])
  const [body, status] = stdout.split('\n')
  return { status, body }
}

describe('egress gateway, an allowlisted host', () => {
  useProxyEnvironment()

  it('lets the request through, and keeps its decision', async () => {
    const upstreamPort = await listenUpstream()
    const proxyPort = await attachAllowing(['localhost'])
    const answer = await throughProxy(proxyPort, `http://localhost:${upstreamPort}/`)
    expect(answer).toEqual({ status: '200', body: 'upstream answered' })
    await expect
      .poll(() => gateway.events('env-a', { blockedOnly: false, limit: 10 }).map((e) => e.action))
      .toContain('allow')
  })
})

describe('egress gateway, a host that is not allowlisted', () => {
  useProxyEnvironment()

  it('answers 403, and keeps a block event', async () => {
    const upstreamPort = await listenUpstream()
    const proxyPort = await attachAllowing(['localhost'])
    const answer = await throughProxy(proxyPort, `http://127.0.0.1:${upstreamPort}/`)
    expect(answer.status).toBe('403')
    await expect
      .poll(() => gateway.events('env-a', { blockedOnly: true, limit: 10 }))
      .toMatchObject([
        {
          host: `127.0.0.1:${upstreamPort}`,
          action: 'block',
          status: 403,
          rejectedBy: 'allowlist',
        },
      ])
  })
})
