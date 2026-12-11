import type { TextCommandResult } from '../../../src/shell/command-runner'
import { describe, expect, it } from 'vitest'
import { checkAppleContainerAvailability } from '../../../src/environments/runtime/availability'
import { fakeRunner, lineOf } from './fake-command-runner'

const RUNNING = 'FIELD  VALUE\nstatus  running\n'

function macOs(version: string, status: Partial<TextCommandResult>) {
  return fakeRunner((command) => {
    if (lineOf(command) === 'sw_vers -productVersion') return { stdout: `${version}\n` }
    return status
  })
}

describe('checkAppleContainerAvailability: a Mac that can run environments', () => {
  it('is ok on macOS 26, Apple silicon, with the service running', async () => {
    const runner = macOs('26.1', { stdout: RUNNING })
    expect(await checkAppleContainerAvailability(runner.run, 'darwin', 'arm64')).toEqual({
      ok: true,
    })
  })

  it('is ok on a macOS newer than 26', async () => {
    const runner = macOs('27.2.1', { stdout: RUNNING })
    expect(await checkAppleContainerAvailability(runner.run, 'darwin', 'arm64')).toEqual({
      ok: true,
    })
  })
})

describe('checkAppleContainerAvailability: a Mac that cannot', () => {
  it('says why when the platform is not macOS, and starts no command', async () => {
    const runner = macOs('26.1', { stdout: RUNNING })
    const result = await checkAppleContainerAvailability(runner.run, 'linux', 'arm64')
    expect(result).toEqual({ ok: false, reason: 'Environments need macOS 26 or later.' })
    expect(runner.calls).toEqual([])
  })

  it('says why on an Intel Mac', async () => {
    const runner = macOs('26.1', { stdout: RUNNING })
    const result = await checkAppleContainerAvailability(runner.run, 'darwin', 'x64')
    expect(result).toEqual({ ok: false, reason: 'Environments need a Mac with Apple silicon.' })
  })

  it('says why on macOS 15', async () => {
    const runner = macOs('15.5', { stdout: RUNNING })
    const result = await checkAppleContainerAvailability(runner.run, 'darwin', 'arm64')
    expect(result).toEqual({
      ok: false,
      reason: 'Environments need macOS 26 or later. This Mac runs macOS 15.5.',
    })
  })
})

describe('checkAppleContainerAvailability: the container tool', () => {
  it('says to install the container tool when its command cannot start', async () => {
    const runner = macOs('26.1', { didNotRun: true, exitCode: 1 })
    const result = await checkAppleContainerAvailability(runner.run, 'darwin', 'arm64')
    expect(result).toMatchObject({ ok: false, reason: expect.stringContaining('not installed') })
  })

  it('says to start the service when the status command fails', async () => {
    const runner = macOs('26.1', { exitCode: 1, stderr: 'not running' })
    const result = await checkAppleContainerAvailability(runner.run, 'darwin', 'arm64')
    expect(result).toMatchObject({
      ok: false,
      reason: expect.stringContaining('container system start'),
    })
  })

  it('says to start the service when the status is not running', async () => {
    const runner = macOs('26.1', { stdout: 'status  stopped\n' })
    const result = await checkAppleContainerAvailability(runner.run, 'darwin', 'arm64')
    expect(result).toMatchObject({ ok: false, reason: expect.stringContaining('not running') })
  })
})
