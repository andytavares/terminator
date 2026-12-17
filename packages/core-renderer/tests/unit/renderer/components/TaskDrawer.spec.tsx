import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ThreadDrawer } from '../../../../src/components/home/ThreadDrawer'
import { useDeskSelection } from '../../../../src/components/home/desk-selection'
import { useTaskStore } from '../../../../src/stores/task.store'
import { useParkedThreads } from '../../../../src/components/home/parked-threads'
import { useWorkMarks } from '../../../../src/home/work-marks'
import { installElectronApi } from '../../../../../test-support/src/electron-api'
import { FACTS, REPO_ROOT, seedDesk } from '../home/desk-world'
import { task } from '../home/fixtures'
import { fact } from '../sidebar/fixtures/facts'
import { useWorkspaceStore } from '../../../../src/stores/workspace.store'
import type { TaskUpdateInput } from '../../../../../core-shared/src/schemas/tasks.schema'

const spies = vi.hoisted(() => ({ open: vi.fn(), facts: [] as unknown[] }))
vi.mock('../../../../src/components/session/useSessionFacts', () => ({
  useSessionFacts: () => spies.facts,
}))
vi.mock('../../../../src/components/session/session-actions', () => ({
  SESSION_ACTIONS: { onOpen: spies.open, onResume: vi.fn(), onSaveDescription: vi.fn() },
}))
vi.mock('../../../../src/components/session/SessionLinkDialog', () => ({
  SessionLinkDialog: () => <div role="dialog" aria-label="Link a ticket" />,
}))

const TASK_ID = '11111111-1111-4111-8111-111111111111'
const TWO_LANES = [
  { repoRoot: REPO_ROOT, branch: 'tav-20' },
  { repoRoot: REPO_ROOT, branch: 'tav-31' },
]

function openTask(patch: Partial<ReturnType<typeof task>> = {}) {
  useTaskStore.setState({
    tasks: [task({ id: TASK_ID, title: 'Rate limits', lanes: TWO_LANES, ...patch })],
    update: vi.fn(async (input: TaskUpdateInput) => {
      useTaskStore.setState((s) => ({
        tasks: s.tasks.map((t) =>
          t.id === input.id
            ? { ...t, doneAt: input.done === undefined ? t.doneAt : input.done ? 'now' : null }
            : t
        ),
      }))
      return true
    }),
  })
  useDeskSelection.getState().openThread(`task:${TASK_ID}`)
  render(<ThreadDrawer />)
  return screen.getByRole('region', { name: 'Rate limits' })
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  spies.facts = FACTS
  seedDesk()
  useDeskSelection.setState({ selectedThreadKey: null, openThreadKey: null, groupBy: 'move' })
  useParkedThreads.setState({ keys: [] })
  useWorkMarks.setState({ settled: {} })
  installElectronApi({
    homeThreadSummary: {
      get: vi.fn().mockResolvedValue({ text: 'Two agents.', generatedAt: 'now' }),
    },
    agentUsage: { get: vi.fn().mockResolvedValue({ data: { sessions: [], totals: {} } }) },
    git: { changeStats: vi.fn().mockResolvedValue({ added: 5, removed: 1, files: 1 }) },
  })
})

const EXTRA_PROJECTS = [
  {
    id: 'p40',
    workspaceId: 'ws1',
    name: 'tav-40',
    gitBranch: 'tav-40',
    isWorktree: true,
    createdAt: '',
    updatedAt: '',
  },
]
const EXTRA_RUNNING = [
  fact({
    sessionId: 'extra',
    state: 'working',
    projectId: 'p40',
    branch: 'tav-40',
    workspaceName: 'terminator',
    lastActivityAt: Date.now(),
  }),
]

const laneRow = (drawer: HTMLElement, branch: string) =>
  within(within(drawer).getByRole('list', { name: 'Lanes' })).getByRole('listitem', {
    name: new RegExp(`${branch} lane`),
  })

describe('the task drawer — lanes', () => {
  it('lists one row per lane with its repo, branch and state', () => {
    const drawer = openTask()
    const asking = within(laneRow(drawer, 'tav-31'))
    expect(asking.getByText('terminator')).toBeTruthy()
    expect(asking.getByRole('img', { name: 'Needs you' })).toBeTruthy()
    expect(asking.getByText(/Run the migration against staging\?/)).toBeTruthy()
    expect(within(laneRow(drawer, 'tav-20')).getByRole('img', { name: 'Running' })).toBeTruthy()
  })

  it('shows a pull request line only for the lane that has one', () => {
    const drawer = openTask()
    expect(within(laneRow(drawer, 'tav-20')).getByText('#275 checks failing')).toBeTruthy()
    expect(within(laneRow(drawer, 'tav-31')).queryByText(/pull request|#\d+/i)).toBeNull()
  })

  it('answers the asking lane and opens the running one', async () => {
    const user = userEvent.setup()
    const drawer = openTask()
    await user.click(within(laneRow(drawer, 'tav-31')).getByRole('button', { name: 'Answer' }))
    expect(spies.open).toHaveBeenCalledWith('asking')
    await user.click(within(laneRow(drawer, 'tav-20')).getByRole('button', { name: 'Open' }))
    expect(spies.open).toHaveBeenCalledWith('building')
  })
})

describe('the task drawer — state sentence', () => {
  it('says the state, what the lanes are doing, and where the task lives, in one sentence', () => {
    const drawer = within(openTask())
    expect(
      drawer.getByText(
        /^Needs you\. 1 lane is asking, 1 is running\. 1 workspace, 2 branches, started \w+\.$/
      )
    ).toBeTruthy()
    expect(drawer.queryByText(/Building|In review|Shipped/)).toBeNull()
  })

  it('counts a lane asking and two lanes running', () => {
    useWorkspaceStore.setState((s) => ({
      projectsByWorkspaceId: new Map([
        ['ws1', [...(s.projectsByWorkspaceId.get('ws1') ?? []), ...EXTRA_PROJECTS]],
      ]),
    }))
    spies.facts = [...FACTS, ...EXTRA_RUNNING]
    const drawer = within(
      openTask({ lanes: [...TWO_LANES, { repoRoot: REPO_ROOT, branch: 'tav-40' }] })
    )
    expect(drawer.getByText(/^Needs you\. 1 lane is asking, 2 are running\./)).toBeTruthy()
  })
})

describe('the task drawer — task actions', () => {
  it.each(['Open all lanes', 'Link ticket…', 'Rename', 'Mark done', 'Archive'])(
    'offers the task action %s',
    (name) => {
      const drawer = within(openTask())
      expect(drawer.getByRole('button', { name })).toBeTruthy()
    }
  )

  it('opens every lane that has a terminal', async () => {
    const user = userEvent.setup()
    const drawer = within(openTask())
    await user.click(drawer.getByRole('button', { name: 'Open all lanes' }))
    expect(spies.open.mock.calls.map(([id]) => id).sort()).toEqual(['asking', 'building'])
  })

  it('swaps Mark done for Restore once the task is done', async () => {
    const user = userEvent.setup()
    const drawer = within(openTask())
    await user.click(drawer.getByRole('button', { name: 'Mark done' }))
    await drawer.findByRole('button', { name: 'Restore' })
    expect(drawer.queryByRole('button', { name: 'Mark done' })).toBeNull()
  })
})
