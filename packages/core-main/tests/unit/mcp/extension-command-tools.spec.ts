import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  extensionCommandTools,
  type ExtensionCommandDeps,
} from '../../../src/mcp/extension-command-tools'

const caller = { sessionId: null, claudePid: 1, projectDir: '/repo', terminalId: null }
const noFocus = { projectId: null, sessionId: null, repoRoot: null }
const LIST = 'vault.command.list'
const DISCARD = 'git.command.discard'

const execute = vi.fn<ExtensionCommandDeps['execute']>()
const registered: Record<string, { label: string; destructive?: boolean }> = {
  [LIST]: { label: 'List' },
  [DISCARD]: { label: 'Discard', destructive: true },
}

beforeEach(() => {
  execute.mockReset().mockResolvedValue({ ok: true })
})

const toolNamed = (name: string) =>
  extensionCommandTools({ find: (key) => registered[key] ?? null, execute })
    .tools()
    .find((tool) => tool.name === name)!

const run = (name: string, args: Record<string, unknown>) => toolNamed(name).call(args, caller)

describe('run_extension_command', () => {
  it('runs the command with its args and answers what it returned', async () => {
    execute.mockResolvedValue({ ok: true, result: { tasks: ['a'] } })
    const args = { closedSince: '2026-12-29' }
    await expect(run('run_extension_command', { command: LIST, args })).resolves.toEqual({
      ran: LIST,
      result: { tasks: ['a'] },
    })
    expect(execute).toHaveBeenCalledWith(LIST, noFocus, { args })
  })

  it('fails with the reason when the command did not run', async () => {
    execute.mockResolvedValue({ ok: false, reason: 'invalid-args: text' })
    await expect(run('run_extension_command', { command: LIST })).rejects.toThrow(
      'List did not run: invalid-args: text'
    )
  })

  it('refuses a command that no running extension registered', async () => {
    await expect(run('run_extension_command', { command: 'git.command.nope' })).rejects.toThrow(
      'No running extension has the command git.command.nope. list_extension_commands lists them.'
    )
  })

  it('refuses a call that names no command', async () => {
    await expect(run('run_extension_command', {})).rejects.toThrow('command')
    expect(execute).not.toHaveBeenCalled()
  })
})

describe('extension commands that close or delete something', () => {
  it('are refused on the plain tool', async () => {
    await expect(run('run_extension_command', { command: DISCARD })).rejects.toThrow(
      'Discard closes or deletes something. Run it with run_destructive_extension_command.'
    )
    expect(execute).not.toHaveBeenCalled()
  })

  it('run on the destructive tool, which asks the person first', async () => {
    await run('run_destructive_extension_command', { command: DISCARD })
    expect(execute).toHaveBeenCalledWith(DISCARD, noFocus, { args: undefined })
    expect(toolNamed('run_destructive_extension_command').annotations.destructiveHint).toBe(true)
  })

  it('leave a plain command refused on the destructive tool', async () => {
    await expect(run('run_destructive_extension_command', { command: LIST })).rejects.toThrow(
      'List does not close or delete anything. Run it with run_extension_command.'
    )
    expect(execute).not.toHaveBeenCalled()
  })
})
