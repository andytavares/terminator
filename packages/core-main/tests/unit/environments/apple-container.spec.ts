import { describe, expect, it } from 'vitest'
import { createAppleContainerRuntime } from '../../../src/environments/runtime/apple-container'
import type { EgressBinding, EnvHandle, UpRequest } from '../../../src/environments/runtime/types'
import { fakeRunner, lineOf, type FakeRunner } from './fake-command-runner'

const INSPECT_RUNNING = JSON.stringify([
  {
    id: 'env-app',
    status: {
      state: 'running',
      networks: [{ ipv4Address: '192.168.64.7/24', ipv4Gateway: '192.168.64.1' }],
    },
  },
])
const HANDLE: EnvHandle = { name: 'env-app', ip: '192.168.64.7', gatewayIp: '192.168.64.1' }
const BINDING: EgressBinding = {
  gatewayIp: '192.168.64.1',
  proxyPort: 3128,
  env: { GITHUB_TOKEN: 'proxy-token-1' },
}

function request(overrides: Partial<UpRequest['spec']> = {}): UpRequest {
  return {
    name: 'env-app',
    worktree: '/work/app',
    caCertPath: '/state/ca.crt',
    cpus: 2,
    memoryGb: 4,
    spec: {
      source: '.devcontainer/devcontainer.json',
      image: 'node:22',
      build: null,
      forwardPorts: [3000],
      postCreateCommand: null,
      containerEnv: { NODE_ENV: 'development' },
      workspaceFolder: '/workspace',
      volumes: [],
      ...overrides,
    },
  }
}

function runnerWithVm(): FakeRunner {
  return fakeRunner((command) => (command.args[0] === 'inspect' ? { stdout: INSPECT_RUNNING } : {}))
}

const RUN_ARGUMENTS = [
  'run',
  '-d',
  '--name',
  'env-app',
  '--cpus',
  '2',
  '-m',
  '4G',
  '--cap-add',
  'CAP_NET_ADMIN',
  '-w',
  '/workspace',
  '-v',
  '/work/app:/workspace',
  '--mount',
  'type=bind,source=/state,target=/etc/terminator-egress,readonly',
  '-p',
  '3000:3000',
  '-e',
  'NODE_ENV=development',
  'node:22',
  'sleep',
  'infinity',
]

describe('up', () => {
  it('runs the image idle with the worktree, the CA, the ports and the env', async () => {
    const runner = runnerWithVm()
    const handle = await createAppleContainerRuntime(runner.run).up(request())
    expect(handle).toEqual(HANDLE)
    expect(runner.calls[0]).toMatchObject({ command: 'container', args: RUN_ARGUMENTS })
  })

  it('builds the image first when the spec has a build, and runs that image', async () => {
    const runner = runnerWithVm()
    const build = { dockerfile: '.devcontainer/Dockerfile', context: '.', args: { NODE: '22' } }
    await createAppleContainerRuntime(runner.run).up(request({ image: null, build }))
    expect(runner.calls[0]).toMatchObject({
      command: 'container',
      args: [
        'build',
        '-t',
        'env-app',
        '-f',
        '/work/app/.devcontainer/Dockerfile',
        '--build-arg',
        'NODE=22',
        '/work/app',
      ],
    })
    expect(lineOf(runner.calls[1]!)).toContain(' env-app sleep infinity')
  })
})

describe('up: output while it starts', () => {
  /** A runner whose build and run print one line each as they go. */
  function printingRunner(): FakeRunner {
    return fakeRunner((command) => {
      if (command.args[0] === 'inspect') return { stdout: INSPECT_RUNNING }
      command.onOutput?.(`${command.args[0]} is working\n`)
      return {}
    })
  }

  it('passes on the build and run output as it comes', async () => {
    const chunks: string[] = []
    const build = { dockerfile: '.devcontainer/Dockerfile', context: '.', args: {} }
    const onOutput = (chunk: string): void => void chunks.push(chunk)
    await createAppleContainerRuntime(printingRunner().run).up({
      ...request({ image: null, build }),
      onOutput,
    })
    expect(chunks).toEqual(['build is working\n', 'run is working\n'])
  })
})

describe('up: refusals', () => {
  it('refuses a CA file not named ca.crt, because its folder is what the VM mounts', async () => {
    const runner = runnerWithVm()
    const badRequest = { ...request(), caCertPath: '/state/gateway.pem' }
    await expect(createAppleContainerRuntime(runner.run).up(badRequest)).rejects.toThrow(/ca\.crt/)
    expect(runner.calls).toEqual([])
  })

  it('throws what the container tool said when the run fails', async () => {
    const runner = fakeRunner(() => ({ exitCode: 1, stderr: 'image not found' }))
    await expect(createAppleContainerRuntime(runner.run).up(request())).rejects.toThrow(
      /image not found/
    )
  })
})

describe('inspect', () => {
  it('reads the address and the gateway of a running VM', async () => {
    const runner = runnerWithVm()
    expect(await createAppleContainerRuntime(runner.run).inspect('env-app')).toEqual(HANDLE)
    expect(runner.calls[0]).toMatchObject({ command: 'container', args: ['inspect', 'env-app'] })
  })

  it('is null when the VM is gone', async () => {
    const runner = fakeRunner(() => ({ exitCode: 1, stderr: 'container not found: env-app' }))
    expect(await createAppleContainerRuntime(runner.run).inspect('env-app')).toBeNull()
  })

  it('has no address when the VM has no network yet', async () => {
    const runner = fakeRunner(() => ({ stdout: '[{"id":"env-app","status":{"networks":[]}}]' }))
    expect(await createAppleContainerRuntime(runner.run).inspect('env-app')).toEqual({
      name: 'env-app',
      ip: null,
      gatewayIp: null,
    })
  })
})

describe('secureEgress', () => {
  function runnerWithNft(hasNft: boolean): FakeRunner {
    return fakeRunner((command) =>
      lineOf(command).includes('command -v nft') ? { exitCode: hasNft ? 0 : 1 } : {}
    )
  }

  it('drops everything but the proxy port and answers firewall', async () => {
    const runner = runnerWithNft(true)
    const mode = await createAppleContainerRuntime(runner.run).secureEgress(HANDLE, BINDING)
    const rules = runner.calls
      .map(lineOf)
      .find((line) => line.includes('add table inet terminator'))
    expect(mode).toBe('firewall')
    expect(rules).toContain('policy drop')
    expect(rules).toContain('oif lo accept')
    expect(rules).toContain('ct state established,related accept')
    expect(rules).toContain('ip daddr 192.168.64.1 tcp dport 3128 accept')
  })

  it('answers proxy-only, and adds no rule, when the image has no nft', async () => {
    const runner = runnerWithNft(false)
    const mode = await createAppleContainerRuntime(runner.run).secureEgress(HANDLE, BINDING)
    expect(mode).toBe('proxy-only')
    expect(runner.calls.map(lineOf).join('\n')).not.toContain('add table')
  })
})

describe('secureEgress: rules that fail', () => {
  it('throws when nft is there but the rules fail', async () => {
    const runner = fakeRunner((command) =>
      lineOf(command).includes('add table')
        ? { exitCode: 1, stderr: 'Operation not permitted' }
        : {}
    )
    await expect(
      createAppleContainerRuntime(runner.run).secureEgress(HANDLE, BINDING)
    ).rejects.toThrow(/Operation not permitted/)
  })
})

const PROXY_AND_CA_ARGUMENTS = [
  'HTTP_PROXY=http://192.168.64.1:3128',
  'HTTPS_PROXY=http://192.168.64.1:3128',
  'http_proxy=http://192.168.64.1:3128',
  'https_proxy=http://192.168.64.1:3128',
  'NO_PROXY=localhost,127.0.0.1',
  'NODE_EXTRA_CA_CERTS=/etc/terminator-egress/ca.crt',
  'SSL_CERT_FILE=/etc/terminator-egress/ca.crt',
  'REQUESTS_CA_BUNDLE=/etc/terminator-egress/ca.crt',
  'GITHUB_TOKEN=proxy-token-1',
]

describe('exec: the proxy environment', () => {
  it('runs the command in a login shell with the proxy and CA variables of the last binding', async () => {
    const runner = fakeRunner(() => ({ stdout: 'ok\n' }))
    const runtime = createAppleContainerRuntime(runner.run)
    await runtime.secureEgress(HANDLE, BINDING)
    runner.calls.length = 0
    const result = await runtime.exec(HANDLE, 'npm test', {
      cwd: '/workspace/web',
      timeoutMs: 5000,
    })
    expect(result).toEqual({ exitCode: 0, stdout: 'ok\n', stderr: '', timedOut: false })
    const call = runner.calls[0]!
    expect(call.timeoutMs).toBe(5000)
    expect(call.args.slice(0, 3)).toEqual(['exec', '-w', '/workspace/web'])
    expect(call.args.slice(-4)).toEqual(['env-app', 'sh', '-lc', 'npm test'])
    expect(call.args).toEqual(expect.arrayContaining(PROXY_AND_CA_ARGUMENTS))
  })

  it('lets the caller env win over the binding env', async () => {
    const runner = fakeRunner(() => ({}))
    const runtime = createAppleContainerRuntime(runner.run)
    await runtime.secureEgress(HANDLE, BINDING)
    runner.calls.length = 0
    await runtime.exec(HANDLE, 'env', { env: { GITHUB_TOKEN: 'mine' }, timeoutMs: 1000 })
    const values = runner.calls[0]!.args.filter((arg) => arg.startsWith('GITHUB_TOKEN='))
    expect(values).toEqual(['GITHUB_TOKEN=mine'])
  })
})

describe('exec: variables for tools that skip the usual proxy names', () => {
  it('keeps local traffic off the gateway for tools that read only lowercase no_proxy', async () => {
    const runner = fakeRunner(() => ({}))
    const runtime = createAppleContainerRuntime(runner.run)
    await runtime.secureEgress(HANDLE, BINDING)
    runner.calls.length = 0
    await runtime.exec(HANDLE, 'npm test', { timeoutMs: 5000 })
    expect(runner.calls[0]!.args).toContain('no_proxy=localhost,127.0.0.1')
  })

  it("sends Node's built-in fetch through the gateway", async () => {
    const runner = fakeRunner(() => ({}))
    const runtime = createAppleContainerRuntime(runner.run)
    await runtime.secureEgress(HANDLE, BINDING)
    runner.calls.length = 0
    await runtime.exec(HANDLE, 'npm test', { timeoutMs: 5000 })
    expect(runner.calls[0]!.args).toContain('NODE_USE_ENV_PROXY=1')
  })
})

describe('exec: no binding, and time', () => {
  it('adds no proxy variables for a VM that was never secured', async () => {
    const runner = fakeRunner(() => ({}))
    await createAppleContainerRuntime(runner.run).exec(HANDLE, 'true', { timeoutMs: 1000 })
    expect(runner.calls[0]!.args.join(' ')).not.toContain('HTTP_PROXY')
  })

  it('reports a command that ran out of time', async () => {
    const runner = fakeRunner(() => ({ exitCode: 1, timedOut: true }))
    const result = await createAppleContainerRuntime(runner.run).exec(HANDLE, 'sleep 99', {
      timeoutMs: 10,
    })
    expect(result).toMatchObject({ timedOut: true })
  })
})

describe('purge', () => {
  it('deletes only the volumes named for this environment, then its image', async () => {
    const runner = fakeRunner((command) =>
      command.args.join(' ') === 'volume ls -q'
        ? { stdout: 'env-app-node-modules\nenv-app-cache\nenv-apple-cache\nother\n' }
        : {}
    )
    await createAppleContainerRuntime(runner.run).purge('env-app')
    expect(runner.calls.map(lineOf)).toEqual([
      'container volume ls -q',
      'container volume rm env-app-node-modules env-app-cache',
      'container image rm env-app',
    ])
  })

  it('deletes no volume when the environment has none', async () => {
    const runner = fakeRunner(() => ({ stdout: 'other\n' }))
    await createAppleContainerRuntime(runner.run).purge('env-app')
    expect(runner.calls.map(lineOf)).toEqual([
      'container volume ls -q',
      'container image rm env-app',
    ])
  })
})

describe('down', () => {
  it('stops then removes the VM', async () => {
    const runner = fakeRunner(() => ({}))
    await createAppleContainerRuntime(runner.run).down('env-app')
    expect(runner.calls.map(lineOf)).toEqual(['container stop env-app', 'container rm env-app'])
  })

  it('does nothing more when the VM is already gone', async () => {
    const runner = fakeRunner(() => ({ exitCode: 1, stderr: 'container not found: env-app' }))
    await expect(createAppleContainerRuntime(runner.run).down('env-app')).resolves.toBeUndefined()
  })

  it('throws when the removal fails for another reason', async () => {
    const runner = fakeRunner((command) =>
      command.args[0] === 'rm' ? { exitCode: 1, stderr: 'permission denied' } : {}
    )
    await expect(createAppleContainerRuntime(runner.run).down('env-app')).rejects.toThrow(
      /permission denied/
    )
  })
})

describe('up: volumes', () => {
  const volumes = [{ name: 'node-modules', target: '/workspace/node_modules' }]

  it('creates a missing volume per environment and mounts it', async () => {
    const runner = fakeRunner((command) => {
      if (command.args[0] === 'inspect') return { stdout: INSPECT_RUNNING }
      if (command.args[1] === 'inspect') return { exitCode: 1, stderr: 'not found' }
      return {}
    })
    await createAppleContainerRuntime(runner.run).up(request({ volumes }))
    const lines = runner.calls.map(lineOf)
    expect(lines).toContain('container volume create env-app-node-modules')
    expect(lines.find((line) => line.startsWith('container run'))).toContain(
      '--mount type=volume,source=env-app-node-modules,target=/workspace/node_modules'
    )
  })

  it('keeps a volume that already exists', async () => {
    const runner = runnerWithVm()
    await createAppleContainerRuntime(runner.run).up(request({ volumes }))
    expect(runner.calls.map(lineOf)).not.toContain('container volume create env-app-node-modules')
  })
})
