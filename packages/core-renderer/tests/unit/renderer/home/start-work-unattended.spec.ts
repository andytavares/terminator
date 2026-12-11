// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { startWork } from '../../../../src/components/home/start-work'
import { useWorkspaceStore } from '../../../../src/stores/workspace.store'
import { installElectronApi } from '../../../../../test-support/src/electron-api'
import { projectFixture, workspaceFixture } from '../../../../../test-support/src/renderer-stores'

const launched = vi.hoisted(() => ({ inBranch: vi.fn(), agentInBranch: vi.fn() }))
vi.mock('../../../../src/terminal/start-session', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  startSessionInBranch: launched.inBranch,
  startAgentInBranch: launched.agentInBranch,
}))

const workspace = workspaceFixture({ id: 'ws-1', name: 'Terminator', folderPath: '/repo' })
const unattended = {
  settingsPath: '/data/settings.json',
  systemPromptPath: '/data/system-prompt.md',
  systemPrompt: 'Nobody is watching.',
}
const onBranch = {
  kind: 'branch',
  workspace,
  branch: 'feat/x',
  prompt: 'Triage',
  unattended,
} as const

beforeEach(() => {
  launched.inBranch.mockReset().mockResolvedValue('s-1')
  launched.agentInBranch.mockReset().mockResolvedValue('s-1')
  installElectronApi({})
  useWorkspaceStore.setState({
    ...useWorkspaceStore.getInitialState(),
    workspaces: [workspace],
    projectsByWorkspaceId: new Map([
      ['ws-1', [projectFixture({ id: 'p-1', workspaceId: 'ws-1', gitBranch: 'feat/x' })]],
    ]),
  })
})

describe('startWork for a scheduled run', () => {
  it('types the settings and system prompt flags for Claude in a terminal', async () => {
    expect(await startWork({ ...onBranch, runAs: 'claude-terminal' })).toBeNull()
    expect(launched.inBranch).toHaveBeenCalledWith(
      'p-1',
      "claude --settings '/data/settings.json' --append-system-prompt-file '/data/system-prompt.md' 'Triage'",
      true
    )
  })

  it('tells the caller which session the run opened', async () => {
    const onStarted = vi.fn()
    await startWork({ ...onBranch, runAs: 'agent', onStarted })
    expect(onStarted).toHaveBeenCalledWith('s-1')
  })

  it('hands the files to an agent tab', async () => {
    expect(await startWork({ ...onBranch, runAs: 'agent' })).toBeNull()
    expect(launched.agentInBranch).toHaveBeenCalledWith(expect.objectContaining({ unattended }))
  })
})

const inWorktree = () =>
  useWorkspaceStore.setState({
    projectsByWorkspaceId: new Map([
      [
        'ws-1',
        [
          projectFixture({
            id: 'p-1',
            workspaceId: 'ws-1',
            gitBranch: 'feat/x',
            worktreePath: '/repo/.worktrees/feat-x',
          }),
        ],
      ],
    ]),
  })

describe('startWork for a scheduled run, with environments', () => {
  const prepare = vi.fn()

  beforeEach(() => {
    prepare.mockReset().mockResolvedValue({ data: { problem: null } })
    installElectronApi({ environments: { prepare } } as never)
    inWorktree()
  })

  it('prepares the environment of the run folder before the agent starts', async () => {
    launched.agentInBranch.mockImplementation(async () => {
      expect(prepare).toHaveBeenCalledWith({ worktree: '/repo/.worktrees/feat-x' })
      return 's-1'
    })
    expect(await startWork({ ...onBranch, runAs: 'agent' })).toBeNull()
    expect(launched.agentInBranch).toHaveBeenCalled()
  })

  it('still starts the run when the environment does not come up', async () => {
    prepare.mockResolvedValue({ data: { problem: 'no space left' } })
    expect(await startWork({ ...onBranch, runAs: 'agent' })).toBeNull()
    expect(launched.agentInBranch).toHaveBeenCalled()
  })

  it('leaves a typed run alone', async () => {
    const { unattended: _, ...typed } = onBranch
    await startWork({ ...typed, runAs: 'agent' })
    expect(prepare).not.toHaveBeenCalled()
  })
})
