import { describe, it, expect } from 'vitest'
import { buildProxyConfig } from '../../../src/environments/egress/config'
import type { EgressMcpRoute } from '../../../../core-shared/src/schemas/environment.schema'
import type { GatewayPolicy } from '../../../src/environments/egress/types'

// The proxy reads this file, so each spec parses what is written and checks the shapes iron-proxy
// accepts. iron-proxy reads YAML, and JSON is YAML, so the file is JSON.

const ports = { dns: 5301, http: 5302, https: 5303, tunnel: 5304, metrics: 5305 }
const files = {
  caCert: '/state/ca/ca.crt',
  caKey: '/state/ca/ca.key',
  secretFiles: { GITHUB_TOKEN: '/state/env/secrets/GITHUB_TOKEN' },
  tokens: { GITHUB_TOKEN: 'proxy-token-1' },
}

function policy(overrides: Partial<GatewayPolicy> = {}): GatewayPolicy {
  return {
    envName: 'env-a',
    workspaceId: 'ws-1',
    allowlist: ['registry.npmjs.org', '*.githubusercontent.com'],
    secrets: [{ name: 'GITHUB_TOKEN', hosts: ['api.github.com'] }],
    mcp: [],
    gatewayIp: '192.168.64.1',
    ...overrides,
  }
}

interface Section {
  name: string
  config: { domains?: string[]; secrets?: unknown[] }
}

interface ParsedConfig {
  dns: unknown
  metrics: unknown
  proxy: unknown
  tls: unknown
  transforms: Section[]
  mcp?: { servers: unknown[] }
  mcp_gateway?: { routes: { credentials?: unknown[] }[] }
}

function configOf(input: GatewayPolicy): ParsedConfig {
  return JSON.parse(buildProxyConfig(input, ports, files)) as ParsedConfig
}

function transform(config: ParsedConfig, name: string): Section | undefined {
  return config.transforms.find((section) => section.name === name)
}

const githubRoute: EgressMcpRoute = {
  name: 'github',
  host: 'github.mcp.local',
  upstream: 'https://api.githubcopilot.com/mcp',
  tools: ['search_repositories'],
  secret: 'GITHUB_TOKEN',
}
const docsRoute: EgressMcpRoute = {
  name: 'docs',
  host: 'docs.mcp.local',
  upstream: 'https://docs.example.test/mcp',
  tools: ['search'],
  secret: null,
}
const githubRules = [{ host: 'github.mcp.local', paths: ['/mcp', '/mcp/*'] }]

describe('buildProxyConfig listeners and allowlist', () => {
  it('listens only on the gateway address, on the given ports', () => {
    const config = configOf(policy())
    expect(config.proxy).toEqual({
      http_listen: '192.168.64.1:5302',
      https_listen: '192.168.64.1:5303',
      tunnel_listen: '192.168.64.1:5304',
    })
    expect(config.dns).toEqual({ listen: '192.168.64.1:5301', proxy_ip: '192.168.64.1' })
    expect(config.metrics).toEqual({ listen: '192.168.64.1:5305' })
    expect(config.tls).toEqual({ ca_cert: files.caCert, ca_key: files.caKey })
  })

  it('allows only the listed domains', () => {
    expect(transform(configOf(policy()), 'allowlist')?.config.domains).toEqual([
      'registry.npmjs.org',
      '*.githubusercontent.com',
    ])
  })
})

describe('buildProxyConfig secrets', () => {
  it('swaps a secret from its file, for its hosts, over TLS only', () => {
    expect(transform(configOf(policy()), 'secrets')?.config.secrets).toEqual([
      {
        source: { type: 'file', path: '/state/env/secrets/GITHUB_TOKEN' },
        replace: { proxy_value: 'proxy-token-1', match_headers: ['Authorization'] },
        rules: [{ host: 'api.github.com', require_tls: true }],
      },
    ])
  })

  it('has no secrets transform when there are no secrets', () => {
    const config = configOf(policy({ secrets: [] }))
    expect(config.transforms.map((section) => section.name)).toEqual(['allowlist'])
  })

  it('holds only paths and proxy tokens, never a real value', () => {
    const text = buildProxyConfig(policy(), ports, files)
    expect(text).toContain('proxy-token-1')
    expect(text).not.toContain('real-value')
  })
})

const githubGatewayRoute = {
  name: 'github',
  rules: githubRules,
  upstream: 'https://api.githubcopilot.com/mcp',
  credentials: [
    {
      source: { type: 'file', path: '/state/env/secrets/GITHUB_TOKEN' },
      inject: { header: 'Authorization', formatter: 'Bearer {{ .Value }}' },
    },
  ],
}

describe('buildProxyConfig MCP routes', () => {
  it('writes a route as a tool allowlist and a gateway route with its credential', () => {
    const config = configOf(policy({ mcp: [githubRoute] }))
    expect(config.mcp?.servers).toEqual([
      { name: 'github', rules: githubRules, tools: [{ name: 'search_repositories' }] },
    ])
    expect(config.mcp_gateway?.routes).toEqual([githubGatewayRoute])
  })

  it('lets the VM reach a route host, and sends no credential without a secret', () => {
    const config = configOf(policy({ allowlist: [], mcp: [docsRoute] }))
    expect(transform(config, 'allowlist')?.config.domains).toEqual(['docs.mcp.local'])
    expect(config.mcp_gateway?.routes[0].credentials).toBeUndefined()
  })

  it('has no mcp sections without MCP routes', () => {
    const config = configOf(policy())
    expect(config.mcp).toBeUndefined()
    expect(config.mcp_gateway).toBeUndefined()
  })
})
