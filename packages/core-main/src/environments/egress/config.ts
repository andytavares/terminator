import type {
  EgressMcpRoute,
  EgressSecret,
} from '../../../../core-shared/src/schemas/environment.schema.js'
import type { GatewayPolicy } from './types.js'

export interface ProxyPorts {
  dns: number
  http: number
  https: number
  tunnel: number
  metrics: number
}

export interface ProxyFiles {
  caCert: string
  caKey: string
  /** The 0600 file holding each secret's real value, by secret name. */
  secretFiles: Record<string, string>
  /** What the VM sends in place of each secret, by secret name. */
  tokens: Record<string, string>
}

const MCP_PATHS = ['/mcp', '/mcp/*']

function secretTransform(secret: EgressSecret, files: ProxyFiles): object {
  return {
    source: { type: 'file', path: files.secretFiles[secret.name] },
    replace: { proxy_value: files.tokens[secret.name], match_headers: ['Authorization'] },
    rules: secret.hosts.map((host) => ({ host, require_tls: true })),
  }
}

function mcpRules(route: EgressMcpRoute): object[] {
  return [{ host: route.host, paths: MCP_PATHS }]
}

function gatewayRoute(route: EgressMcpRoute, files: ProxyFiles): object {
  const secretPath = route.secret === null ? undefined : files.secretFiles[route.secret]
  const credentials = secretPath
    ? [
        {
          source: { type: 'file', path: secretPath },
          inject: { header: 'Authorization', formatter: 'Bearer {{ .Value }}' },
        },
      ]
    : undefined
  return { name: route.name, rules: mcpRules(route), upstream: route.upstream, credentials }
}

function transformsOf(policy: GatewayPolicy, files: ProxyFiles): object[] {
  const domains = [...new Set([...policy.allowlist, ...policy.mcp.map((route) => route.host)])]
  const transforms: object[] = [{ name: 'allowlist', config: { domains } }]
  if (policy.secrets.length === 0) return transforms
  const secrets = policy.secrets.map((secret) => secretTransform(secret, files))
  return [...transforms, { name: 'secrets', config: { secrets } }]
}

function mcpSections(policy: GatewayPolicy, files: ProxyFiles): object {
  if (policy.mcp.length === 0) return {}
  return {
    mcp: {
      servers: policy.mcp.map((route) => ({
        name: route.name,
        rules: mcpRules(route),
        tools: route.tools.map((name) => ({ name })),
      })),
    },
    mcp_gateway: { routes: policy.mcp.map((route) => gatewayRoute(route, files)) },
  }
}

/**
 * The iron-proxy config for one environment. iron-proxy reads YAML and JSON is YAML, so the text
 * is JSON: no YAML writer is needed. Real secret values are never in it, only file paths.
 */
export function buildProxyConfig(
  policy: GatewayPolicy,
  ports: ProxyPorts,
  files: ProxyFiles
): string {
  const at = (port: number): string => `${policy.gatewayIp}:${port}`
  return JSON.stringify(
    {
      dns: { listen: at(ports.dns), proxy_ip: policy.gatewayIp },
      metrics: { listen: at(ports.metrics) },
      proxy: {
        http_listen: at(ports.http),
        https_listen: at(ports.https),
        tunnel_listen: at(ports.tunnel),
      },
      tls: { ca_cert: files.caCert, ca_key: files.caKey },
      transforms: transformsOf(policy, files),
      ...mcpSections(policy, files),
    },
    null,
    2
  )
}
