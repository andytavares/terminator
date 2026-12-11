import type { Availability } from './types.js'
import { runHostCommand, type RunCommand } from './support.js'

const MIN_MACOS_MAJOR = 26

function unavailable(reason: string): Availability {
  return { ok: false, reason }
}

async function macosVersion(run: RunCommand): Promise<string> {
  return (
    await run({ command: 'sw_vers', args: ['-productVersion'], timeoutMs: 5000 })
  ).stdout.trim()
}

async function serviceAvailability(run: RunCommand): Promise<Availability> {
  const status = await run({ command: 'container', args: ['system', 'status'], timeoutMs: 10_000 })
  if (status.didNotRun) {
    return unavailable(
      'The container tool is not installed. Get it from github.com/apple/container.'
    )
  }
  if (status.exitCode !== 0 || !/status\s+running/.test(status.stdout)) {
    return unavailable(
      'The container service is not running. Start it with `container system start`.'
    )
  }
  return { ok: true }
}

/** Environments run on Apple's `container`: macOS 26 or later, Apple silicon, service running. */
export async function checkAppleContainerAvailability(
  run: RunCommand = runHostCommand,
  platform: string = process.platform,
  arch: string = process.arch
): Promise<Availability> {
  if (platform !== 'darwin') return unavailable('Environments need macOS 26 or later.')
  if (arch !== 'arm64') return unavailable('Environments need a Mac with Apple silicon.')
  const version = await macosVersion(run)
  if (Number.parseInt(version, 10) < MIN_MACOS_MAJOR) {
    return unavailable(`Environments need macOS 26 or later. This Mac runs macOS ${version}.`)
  }
  return serviceAvailability(run)
}
