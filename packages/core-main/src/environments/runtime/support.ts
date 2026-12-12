import { runTextCommand } from '../../shell/command-runner.js'
import type { ShellExecInput, TextCommandResult } from '../../shell/command-runner.js'
import type { EgressBinding } from './types.js'

/** A command on the Mac. Unit tests give the runtimes a fake `RunCommand`, so none start a process. */
export type HostCommand = Omit<ShellExecInput, 'cwd' | 'encoding'> & { cwd?: string }
export type RunCommand = (command: HostCommand) => Promise<TextCommandResult>

export const runHostCommand: RunCommand = (command) =>
  runTextCommand({ cwd: process.cwd(), ...command }, process.env)

/** The failure text of a command, for an error a person reads. */
export function whyItFailed(result: TextCommandResult): string {
  return (result.stderr || result.stdout).trim() || `exit code ${result.exitCode}`
}

/** The last `bytes` of `text`. */
export function tailOf(text: string, bytes: number): string {
  return Buffer.from(text).subarray(-bytes).toString()
}

/** The variables that send a command's traffic to the gateway. */
export function proxyEnvironment(binding: EgressBinding): Record<string, string> {
  const proxyUrl = `http://${binding.gatewayIp}:${binding.proxyPort}`
  return {
    HTTP_PROXY: proxyUrl,
    HTTPS_PROXY: proxyUrl,
    http_proxy: proxyUrl,
    https_proxy: proxyUrl,
    NO_PROXY: 'localhost,127.0.0.1',
    // Some tools read only the lowercase name, such as Temporal's test server client.
    no_proxy: 'localhost,127.0.0.1',
    // Node's built-in fetch ignores the proxy variables without this.
    NODE_USE_ENV_PROXY: '1',
    ...binding.env,
  }
}

/** `-e K=V` for each variable. */
export function envArguments(env: Record<string, string>): string[] {
  return Object.entries(env).flatMap(([key, value]) => ['-e', `${key}=${value}`])
}
