import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const recordUse = vi.hoisted(() => vi.fn())
vi.mock('../../../../../src/usage/record', () => ({ recordUse }))
vi.mock('../../../../../src/components/home/PulseLine', () => ({
  PulseLine: () => <div>Pulse line</div>,
}))
vi.mock('../../../../../src/components/home/NeedsYou', () => ({ NeedsYou: () => null }))
vi.mock('../../../../../src/components/handoffs/HomeHandoffs', () => ({
  HomeHandoffs: () => null,
}))
vi.mock('../../../../../src/components/home/TaskList', () => ({
  TaskList: () => <section aria-label="Tasks">Task rows</section>,
}))
vi.mock('../../../../../src/components/home/HomeFooter', () => ({
  HomeFooter: () => <footer>Home footer</footer>,
}))
vi.mock('../../../../../src/components/sidebar/CreateWorkspaceDialog', () => ({
  CreateWorkspaceDialog: (props: { onClose: () => void }) => (
    <div role="dialog" aria-label="Create Workspace">
      <button onClick={props.onClose}>Close dialog</button>
    </div>
  ),
}))

import { TasksBody } from '../../../../../src/components/home/TasksBody'
import { useStartWorkStore } from '../../../../../src/components/home/start-work'
import { useWorkspaceStore } from '../../../../../src/stores/workspace.store'
import { workspaceFixture } from '../../../../../../test-support/src/renderer-stores'

const desk = { asks: [], allThreads: [], searching: false, now: 0 }
const controller = { cursor: 0, handlers: {} } as never

function renderBody(world: Partial<typeof desk> = {}): void {
  render(<TasksBody desk={{ ...desk, ...world } as never} controller={controller} search={null} />)
}

beforeEach(() => {
  useWorkspaceStore.setState({ workspaces: [], workspacesLoaded: true })
  useStartWorkStore.setState({ open: false })
})

describe('Home first run content', () => {
  it('shows the sentence and the three steps when there are no workspaces', () => {
    renderBody()
    expect(
      screen.getByText(
        'Home shows what your agents are doing, and stops you only when one needs you.'
      )
    ).toBeTruthy()
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      expect.stringContaining('Add a workspace'),
      expect.stringContaining('Start work'),
      expect.stringContaining('Answer here'),
    ])
    expect(
      screen.getByText('Insights and Scheduled fill in once your agents have done some work.')
    ).toBeTruthy()
  })

  it('marks step 1 as the current step and says when step 3 can start', () => {
    renderBody()
    expect(screen.getByRole('listitem', { current: 'step' }).textContent).toContain(
      'Add a workspace'
    )
    expect(screen.getByText('After step 2')).toBeTruthy()
  })
})

describe('Home first run actions', () => {
  it('opens the Create workspace dialog from Add workspace and closes it again', async () => {
    renderBody()
    await userEvent.click(screen.getByRole('button', { name: 'Add workspace' }))
    expect(screen.getByRole('dialog', { name: 'Create Workspace' })).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Close dialog' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opens the launcher from Start work', async () => {
    renderBody()
    await userEvent.click(screen.getByRole('button', { name: /Start work/ }))
    expect(useStartWorkStore.getState().open).toBe(true)
  })
})

const usesOfFirstTask = () =>
  recordUse.mock.calls.filter(([id]) => id === 'core.home.first-run.first-task')

describe('Home first run, the first task', () => {
  it('records a use when the first task appears after first run, and only once', () => {
    recordUse.mockClear()
    const view = render(<TasksBody desk={desk as never} controller={controller} search={null} />)
    expect(usesOfFirstTask()).toHaveLength(0)
    const withTask = { ...desk, allThreads: [{ key: 'scratch:s-1' }] }
    view.rerender(<TasksBody desk={withTask as never} controller={controller} search={null} />)
    view.rerender(
      <TasksBody desk={{ ...withTask } as never} controller={controller} search={null} />
    )
    expect(usesOfFirstTask()).toHaveLength(1)
  })
})

describe('Home first run, the first task — never shown', () => {
  it('records nothing for a profile that never saw first run', () => {
    recordUse.mockClear()
    useWorkspaceStore.setState({ workspaces: [workspaceFixture({ id: 'ws-api' })] })
    renderBody({ allThreads: [{ key: 'scratch:s-1' }] as never })
    expect(usesOfFirstTask()).toHaveLength(0)
  })
})

describe('Home first run visibility', () => {
  it('hides the status line, the tasks and the footer', () => {
    renderBody()
    expect(screen.queryByText('Pulse line')).toBeNull()
    expect(screen.queryByRole('region', { name: 'Tasks' })).toBeNull()
    expect(screen.queryByText('Home footer')).toBeNull()
  })

  it('shows the normal Home, not first run, once a workspace exists', () => {
    useWorkspaceStore.setState({ workspaces: [workspaceFixture({ id: 'ws-api' })] })
    renderBody()
    expect(screen.getByText('Pulse line')).toBeTruthy()
    expect(screen.getByText('Task rows')).toBeTruthy()
    expect(screen.queryByText('Add a workspace')).toBeNull()
  })
})

describe('Home first run visibility — something already on Home', () => {
  it('shows the normal Home when a scratch terminal or a run with no workspace asks', () => {
    renderBody({ asks: [{ id: 'ask-scratch' }] as never })
    expect(screen.getByText('Pulse line')).toBeTruthy()
    expect(screen.queryByText('Add a workspace')).toBeNull()
  })

  it('shows the normal Home when a task exists without a workspace', () => {
    renderBody({ allThreads: [{ key: 'scratch:s-1' }] as never })
    expect(screen.getByText('Task rows')).toBeTruthy()
    expect(screen.queryByText('Add a workspace')).toBeNull()
  })

  it('shows the normal Home until the workspaces have loaded', () => {
    useWorkspaceStore.setState({ workspaces: [], workspacesLoaded: false })
    renderBody()
    expect(screen.getByText('Pulse line')).toBeTruthy()
    expect(screen.queryByText('Add a workspace')).toBeNull()
  })
})
