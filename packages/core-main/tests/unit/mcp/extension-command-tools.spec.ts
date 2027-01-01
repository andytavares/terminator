import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../src/logger', () => ({ logger: { warn: vi.fn() } }))

import { logger } from '../../../src/logger'
import type { AgentToolCommand } from '../../../src/extensions/api'
import { toolMarks, type ToolProvider } from '../../../src/mcp/tool-types'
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

const core: ToolProvider = {
  tools: () => [
    {
      name: 'list_tasks',
      description: 'Lists the tasks',
      inputSchema: { type: 'object' },
      ...toolMarks({ destructive: false, readOnly: true }),
      call: async () => [],
    },
  ],
}

const providerOf = (...declared: AgentToolCommand[]) =>
  extensionCommandTools({
    find: (key) => registered[key] ?? null,
    declared: () => declared,
    onDeclaredChange: () => () => {},
    execute,
    core: [core],
  })

const toolNamed = (name: string, ...declared: AgentToolCommand[]) =>
  providerOf(...declared)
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

const crates: AgentToolCommand = {
  key: 'dock.command.crates',
  label: 'List crates',
  agentTool: { name: 'list_crates', description: 'Lists the crates.', readOnly: true },
  inputSchema: { type: 'object', properties: { dock: { type: 'string' } } },
}

describe('a command declared as an agent tool', () => {
  it('is listed under its own name with its input and marks', () => {
    expect(toolNamed('list_crates', crates)).toMatchObject({
      description: 'Lists the crates.',
      inputSchema: crates.inputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false },
    })
  })

  it('asks the person first when it closes or deletes something', () => {
    const agentTool = { name: 'delete_crate', description: 'Deletes a crate.' }
    const tool = toolNamed('delete_crate', { ...crates, agentTool, destructive: true })
    expect(tool.annotations).toEqual({ destructiveHint: true })
    expect(tool._meta).toEqual({ 'anthropic/requiresUserInteraction': true })
  })

  it('runs with the arguments of the call and answers what the command returned', async () => {
    execute.mockResolvedValue({ ok: true, result: { crates: ['tea'] } })
    const answer = await toolNamed('list_crates', crates).call({ dock: 'north' }, caller)
    expect(answer).toEqual({ crates: ['tea'] })
    expect(execute).toHaveBeenCalledWith(crates.key, noFocus, { args: { dock: 'north' } })
  })

  it('fails with the reason when the command did not run', async () => {
    execute.mockResolvedValue({ ok: false, reason: 'failed: Error: no dock' })
    await expect(toolNamed('list_crates', crates).call({}, caller)).rejects.toThrow(
      'List crates did not run: failed: Error: no dock'
    )
  })
})

describe('an agent tool whose name is taken', () => {
  it.each(['list_tasks', 'run_extension_command'])(
    "is left out when the name is core's %s, and logged once",
    (name) => {
      const provider = providerOf({ ...crates, agentTool: { ...crates.agentTool, name } })
      provider.tools()
      expect(provider.tools().map((tool) => tool.name)).toEqual([
        'run_extension_command',
        'run_destructive_extension_command',
      ])
      expect(vi.mocked(logger.warn).mock.calls).toEqual([
        ['MCP tool name is taken', { command: crates.key, tool: name }],
      ])
    }
  )

  it('is left out when an earlier command has the name', async () => {
    const later = { ...crates, key: 'yard.command.crates', label: 'Yard crates' }
    const named = providerOf(crates, later)
      .tools()
      .filter((tool) => tool.name === 'list_crates')
    expect(named).toHaveLength(1)
    await named[0].call({}, caller)
    expect(execute).toHaveBeenCalledWith(crates.key, noFocus, { args: {} })
    expect(logger.warn).toHaveBeenCalledWith('MCP tool name is taken', {
      command: later.key,
      tool: 'list_crates',
    })
  })
})
