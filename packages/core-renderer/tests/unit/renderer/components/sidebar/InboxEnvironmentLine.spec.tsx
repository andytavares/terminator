import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { InboxList } from '../../../../../src/components/sidebar/InboxSidebar'
import { useEnvironmentsStore } from '../../../../../src/stores/environments.store'
import { useWorkspaceStore } from '../../../../../src/stores/workspace.store'
import { useWorkMarks } from '../../../../../src/home/work-marks'
import { useHandoffsStore } from '../../../../../src/stores/handoffs.store'
import { useExtensionRegistry } from '../../../../../src/extensions/registry'
import { resetStore } from '../../../../../../test-support/src/renderer-stores'
import { installElectronApi } from '../../../../../../test-support/src/electron-api'
import type { WorkThread } from '../../../../../src/home/work-threads'
import type { Environment } from '../../../../../../core-shared/src/schemas/environment.schema'
import type { Project } from '../../../../../../core-shared/src/types/index'
import type { Handoff } from '../../../../../../core-shared/src/schemas/handoff.schema'

vi.mock('../../../../../src/usage/record', () => ({ recordUse: vi.fn() }))

const WORKTREE = '/wt/coupon'
const openExternal = vi.fn()

const thread = {
  key: 'coupon',
  title: 'Fix the coupon rounding',
  state: 'running',
  inboxState: 'running',
  inferred: false,
  lastActivity: 1,
  startedAt: 0,
  focus: false,
  archived: false,
  nowLine: '',
  lanes: [
    { repoRoot: '/repos/api', repoName: 'api', repoColor: null, branch: 'b', sessionIds: [] },
  ],
  sessions: [
    { sessionId: 's1', name: 'builder', projectId: 'p1', isClosed: false, lastActivityAt: 1 },
  ],
  opensIn: null,
  links: [],
  facets: [],
} as unknown as WorkThread

function environment(over: Partial<Environment> = {}): Environment {
  return {
    id: 'env-1',
    worktree: WORKTREE,
    backend: 'apple-container',
    state: 'up',
    ip: '192.168.64.7',
    url: 'http://192.168.64.7:30001',
    ports: [30001],
    egress: 'firewall',
    blocked: 0,
    reason: null,
    startedAt: null,
    ...over,
  }
}

function renderCard(env: Environment | null) {
  useEnvironmentsStore.setState({ environments: env ? [env] : [], panelWorktree: null })
  return render(
    <InboxList
      threads={[thread]}
      asks={[]}
      now={1}
      repos={[]}
      openDialog={vi.fn()}
      onSelectWorkspaceTab={vi.fn()}
    />
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  installElectronApi({ shell: { openExternal } })
  useWorkMarks.setState({ settled: {}, pinned: {}, snoozed: {}, restored: {} })
  resetStore(useHandoffsStore)
  resetStore(useExtensionRegistry)
  const project = { id: 'p1', worktreePath: WORKTREE } as unknown as Project
  useWorkspaceStore.setState({ projectsByWorkspaceId: new Map([['ws', [project]]]) })
})

describe('InboxList — the environment line', () => {
  it('shows the state, the URL and the blocked count of the card worktree environment', () => {
    renderCard(environment({ blocked: 2 }))
    expect(screen.getByText('Environment up')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'http://192.168.64.7:30001' })).toBeTruthy()
    expect(screen.getByText('2 blocked')).toBeTruthy()
  })

  it('leaves the blocked count out when nothing was refused', () => {
    renderCard(environment({ blocked: 0 }))
    expect(screen.queryByText(/blocked/)).toBeNull()
  })

  it('shows the failure reason', () => {
    renderCard(environment({ state: 'failed', url: null, reason: 'Image pull failed' }))
    expect(screen.getByText('Environment failed · Image pull failed')).toBeTruthy()
  })

  it('shows starting', () => {
    renderCard(environment({ state: 'starting', url: null }))
    expect(screen.getByText('Environment starting')).toBeTruthy()
  })

  it('warns that egress is proxy-only', () => {
    renderCard(environment({ egress: 'proxy-only' }))
    expect(screen.getByTitle('Egress is proxy-only')).toBeTruthy()
  })
})

describe('InboxList — the environment line, its links', () => {
  it('shows no line when the worktree has no environment', () => {
    renderCard(null)
    expect(screen.queryByText(/^Environment/)).toBeNull()
  })

  it('opens the URL outside the app', async () => {
    renderCard(environment())
    await userEvent.click(screen.getByRole('link', { name: 'http://192.168.64.7:30001' }))
    expect(openExternal).toHaveBeenCalledWith('http://192.168.64.7:30001')
  })

  it('opens the panel from the state words', async () => {
    renderCard(environment())
    await userEvent.click(screen.getByRole('button', { name: 'Environment up' }))
    expect(useEnvironmentsStore.getState().panelWorktree).toBe(WORKTREE)
  })
})

describe('InboxList — the environment line on the main checkout', () => {
  it('finds the environment of the workspace folder when the project has no worktree', () => {
    const project = { id: 'p1', workspaceId: 'ws', worktreePath: null } as unknown as Project
    useWorkspaceStore.setState({
      workspaces: [{ id: 'ws', folderPath: WORKTREE }] as never,
      projectsByWorkspaceId: new Map([['ws', [project]]]),
    })
    renderCard(environment())
    expect(screen.getByText('Environment up')).toBeTruthy()
  })
})

const handoff = (id: string, overrides: Partial<Handoff> = {}): Handoff => ({
  id,
  title: `Handoff ${id}`,
  why: 'The agent cannot do it from its terminal.',
  steps: [
    {
      action: 'Merge the PR',
      where: { kind: 'browser', url: 'https://example.test/pr/491' },
      expect: 'Merged',
      ifNot: 'Tell the agent',
    },
  ],
  doneWhen: 'The PR is merged.',
  claudeSessionId: null,
  terminalId: 's1',
  projectDir: WORKTREE,
  workspaceName: 'api',
  branch: 'b',
  createdAt: '2026-12-12T09:00:00.000Z',
  status: 'open',
  doneAt: null,
  doneBy: null,
  ticked: [],
  ...overrides,
})

describe('InboxList — the handoff line', () => {
  it('counts the open handoffs of the card sessions', () => {
    resetStore(useHandoffsStore, {
      handoffs: [
        handoff('seed'),
        handoff('merge'),
        handoff('approved', { status: 'done' }),
        handoff('elsewhere', { terminalId: 's9' }),
      ],
    })
    renderCard(null)
    expect(screen.getByRole('button', { name: '2 handoffs for you' })).toBeTruthy()
  })

  it('shows no line when the card sessions have no open handoff', () => {
    resetStore(useHandoffsStore, { handoffs: [handoff('approved', { status: 'done' })] })
    renderCard(null)
    expect(screen.queryByText(/for you/)).toBeNull()
  })
})

describe('InboxList — opening the handoff line', () => {
  it('opens the Handoffs tab on the first one in order', async () => {
    resetStore(useHandoffsStore, {
      handoffs: [
        handoff('merge', { after: ['seed'], createdAt: '2026-12-12T08:00:00.000Z' }),
        handoff('seed', { createdAt: '2026-12-12T09:00:00.000Z' }),
      ],
    })
    renderCard(null)
    await userEvent.click(screen.getByRole('button', { name: '2 handoffs for you' }))
    expect(useHandoffsStore.getState().focusedId).toBe('seed')
    expect(useExtensionRegistry.getState().activeGlobalTabId).toBe('core.handoffs')
  })
})
