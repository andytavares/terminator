import React from 'react'
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ArchivedTasks } from '../../../../../src/components/home/ArchivedTasks'
import { useParkedThreads } from '../../../../../src/components/home/parked-threads'
import { useTaskStore } from '../../../../../src/stores/task.store'
import { useToastStore } from '../../../../../src/stores/toast.store'
import { useWorkspaceStore } from '../../../../../src/stores/workspace.store'
import { installElectronApi } from '../../../../../../test-support/src/electron-api'
import { task } from '../../home/fixtures'
import { fact } from '../../sidebar/fixtures/facts'
import type { WorkThread } from '../../../../../src/home/work-threads'
import type { Project, Workspace } from '../../../../../../core-shared/src/types/index'

const REPO_ROOT = '/repos/terminator'
const TASK_ID = '11111111-1111-4111-8111-111111111111'

const shown = vi.hoisted(() => ({ threads: [] as unknown[] }))
vi.mock('../../../../../src/components/home/useWorkThreads', () => ({
  useWorkThreads: () => ({ threads: shown.threads }),
}))

function archivedThread(patch: Partial<WorkThread> = {}): WorkThread {
  return {
    key: 'task:rate-limits',
    title: 'Rate limits',
    taskId: TASK_ID,
    archived: true,
    state: 'done',
    lanes: [{ repoRoot: REPO_ROOT, branch: 'tav-31' }],
    sessions: [
      fact({ sessionId: 's-1', isClosed: true }),
      fact({ sessionId: 's-2', isClosed: true }),
    ],
    ...patch,
  } as unknown as WorkThread
}

function seedWorktreeProject(): void {
  const workspace = { id: 'ws-1', name: 'Personal', folderPath: REPO_ROOT } as Workspace
  const project = {
    id: 'p-wt',
    workspaceId: 'ws-1',
    gitBranch: 'tav-31',
    worktreePath: '/worktrees/tav-31',
    isWorktree: true,
  } as Project
  useWorkspaceStore.setState({
    workspaces: [workspace],
    projectsByWorkspaceId: new Map([['ws-1', [project]]]),
  })
}

let api: {
  tasks: { delete: Mock }
  sessionRecords: { forget: Mock }
  project: { delete: Mock }
  git: { deleteBranch: Mock }
}

async function openRow(): Promise<ReturnType<typeof userEvent.setup>> {
  const user = userEvent.setup()
  render(<ArchivedTasks />)
  await user.click(screen.getByRole('button', { name: /Archived tasks/ }))
  return user
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  api = {
    tasks: { delete: vi.fn().mockResolvedValue({ data: task({ id: TASK_ID }) }) },
    sessionRecords: { forget: vi.fn().mockResolvedValue({ data: true }) },
    project: { delete: vi.fn().mockResolvedValue({ success: true }) },
    git: { deleteBranch: vi.fn().mockResolvedValue({ success: true }) },
  }
  installElectronApi(api as never)
  shown.threads = [archivedThread()]
  useTaskStore.setState({ tasks: [task({ id: TASK_ID })] })
  useToastStore.setState({ toasts: [] })
  useParkedThreads.setState({ keys: [], parkedAt: {} })
  useWorkspaceStore.setState({ workspaces: [], projectsByWorkspaceId: new Map() })
  seedWorktreeProject()
})

describe('Delete on an archived task', () => {
  it('asks first, naming the task and warning that its worktree and branch go too', async () => {
    const user = await openRow()
    await user.click(screen.getByRole('button', { name: 'Delete Rate limits' }))
    expect(screen.getByText(/Delete for good\? Rate limits/)).toBeTruthy()
    expect(
      screen.getByText(
        /worktrees and their branches are deleted too, with uncommitted changes and unpushed commits/
      )
    ).toBeTruthy()
    expect(api.tasks.delete).not.toHaveBeenCalled()
  })

  it('deletes the task, its closed session records, its worktree and its branch once confirmed', async () => {
    const user = await openRow()
    await user.click(screen.getByRole('button', { name: 'Delete Rate limits' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(api.git.deleteBranch).toHaveBeenCalledWith(REPO_ROOT, 'tav-31'))
    expect(api.project.delete).toHaveBeenCalledWith('p-wt')
    expect(api.sessionRecords.forget).toHaveBeenCalledWith({ sessionId: 's-1' })
    expect(api.sessionRecords.forget).toHaveBeenCalledWith({ sessionId: 's-2' })
    expect(api.tasks.delete).toHaveBeenCalledWith({ id: TASK_ID })
    expect(useToastStore.getState().toasts).toEqual([])
  })
})

describe('Cancel on the delete question', () => {
  it('deletes nothing and shows the row again when cancelled', async () => {
    const user = await openRow()
    await user.click(screen.getByRole('button', { name: 'Delete Rate limits' }))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('button', { name: 'Restore Rate limits' })).toBeTruthy()
    expect(api.tasks.delete).not.toHaveBeenCalled()
    expect(api.sessionRecords.forget).not.toHaveBeenCalled()
    expect(api.project.delete).not.toHaveBeenCalled()
    expect(api.git.deleteBranch).not.toHaveBeenCalled()
  })
})

describe('Delete on an archived row that cannot be deleted whole', () => {
  it('cannot be deleted while a terminal of the task is open', async () => {
    shown.threads = [archivedThread({ sessions: [fact({ sessionId: 's-open', isClosed: false })] })]
    await openRow()
    const button = screen.getByRole('button', { name: 'Delete Rate limits' })
    expect((button as HTMLButtonElement).disabled).toBe(true)
    expect(button.getAttribute('title')).toBe('Close its terminal first')
  })

  it('unparks an archived row that has no stored task, and deletes no task', async () => {
    shown.threads = [archivedThread({ key: 'branch:tav-9', taskId: null, lanes: [], sessions: [] })]
    useParkedThreads.setState({ keys: ['branch:tav-9'], parkedAt: { 'branch:tav-9': 1 } })
    const user = await openRow()
    await user.click(screen.getByRole('button', { name: 'Delete Rate limits' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(useParkedThreads.getState().keys).toEqual([]))
    expect(api.tasks.delete).not.toHaveBeenCalled()
  })
})

describe('Delete that cannot finish', () => {
  it('names what was kept in one toast when the branch cannot be deleted, and still deletes the rest', async () => {
    api.git.deleteBranch.mockResolvedValue({ error: 'Error: cannot delete checked-out branch' })
    const user = await openRow()
    await user.click(screen.getByRole('button', { name: 'Delete Rate limits' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1))
    expect(useToastStore.getState().toasts[0]).toMatchObject({ type: 'error' })
    expect(useToastStore.getState().toasts[0].message).toContain('tav-31')
    expect(api.tasks.delete).toHaveBeenCalledWith({ id: TASK_ID })
  })
})

describe('Delete on a lane the app made no worktree for', () => {
  it('warns only that the task goes, since its branch stays', async () => {
    shown.threads = [archivedThread({ lanes: [{ repoRoot: REPO_ROOT, branch: 'main' }] } as never)]
    const user = await openRow()
    await user.click(screen.getByRole('button', { name: 'Delete Rate limits' }))
    expect(screen.getByText(/Its branches stay\./)).toBeTruthy()
    expect(screen.queryByText(/worktrees/)).toBeNull()
  })

  it('keeps the branch, such as main, and still deletes the task', async () => {
    shown.threads = [archivedThread({ lanes: [{ repoRoot: REPO_ROOT, branch: 'main' }] } as never)]
    const user = await openRow()
    await user.click(screen.getByRole('button', { name: 'Delete Rate limits' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(api.tasks.delete).toHaveBeenCalledWith({ id: TASK_ID }))
    expect(api.git.deleteBranch).not.toHaveBeenCalled()
    expect(api.project.delete).not.toHaveBeenCalled()
  })
})
