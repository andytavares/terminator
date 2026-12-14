import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, act, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { installVaultBridge, eventually, indexedProject, task } from './helpers/bridge'
import { ArchiveView } from '../../src/components/ArchiveView'

let bridge: ReturnType<typeof installVaultBridge>

const ARCHIVE = {
  tasks: [
    task('d1', 'filed taxes', { status: 'done', project: 'Home', area: 'Life' }),
    task('c1', 'old idea', { status: 'cancelled', filePath: 'daily/2026-01-04.md' }),
    task('m1', 'moved on', { status: 'migrated' }),
  ],
  projects: [indexedProject('Old launch', { status: 'archived', area: 'Work' })],
  areas: [{ id: 'a1', name: 'Hobbies', updatedAt: '2026-01-01T00:00:00Z' }],
}

beforeEach(() => {
  bridge = installVaultBridge()
  bridge.responses['task-vault:vault:list-archive'] = ARCHIVE
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

async function openArchiveTab(name: RegExp) {
  const user = userEvent.setup()
  render(<ArchiveView />)
  await user.click(await screen.findByRole('tab', { name }))
  return user
}

describe('ArchiveView usage', () => {
  it('counts one view of the archive as it opens', async () => {
    await openArchiveTab(/projects/i)
    expect(bridge.recordUsage.mock.calls).toEqual([['view-archive']])
  })
})

describe('ArchiveView tasks', archiveTasksTests)
describe('ArchiveView projects and areas', archiveProjectsAndAreasTests)
describe('ArchiveView loading', archiveLoadingTests)

function archiveTasksTests() {
  describe('grouping', archiveTasksGroupingTests)
  describe('restoring and deleting', archiveTasksRestoringAndDeletingTests)
}

function archiveTasksGroupingTests() {
  it('groups tasks under the day they were on, newest day first, with their tags', async () => {
    render(<ArchiveView />)
    const monday = await screen.findByRole('region', { name: 'Monday 5 January' })
    expect(within(monday).getByText('filed taxes')).toBeTruthy()
    expect(within(monday).getByText('moved on')).toBeTruthy()
    expect(within(monday).getByText('Home')).toBeTruthy()
    const sunday = screen.getByRole('region', { name: 'Sunday 4 January' })
    expect(within(sunday).getByText('old idea')).toBeTruthy()
    expect(screen.getAllByRole('region').map((day) => day.getAttribute('aria-label'))).toEqual([
      'Monday 5 January',
      'Sunday 4 January',
    ])
  })
}

function archiveTasksRestoringAndDeletingTests() {
  it('restores a task', async () => {
    const user = userEvent.setup()
    render(<ArchiveView />)
    await screen.findByRole('region', { name: 'Monday 5 January' })
    await user.click(screen.getAllByRole('button', { name: 'Reopen on today' })[0])
    await eventually(() =>
      expect(bridge.calls('task-vault:vault:restore-task')).toEqual([{ taskId: 'd1' }])
    )
  })

  it('deletes a task after confirming', async () => {
    const user = userEvent.setup()
    render(<ArchiveView />)
    const sunday = await screen.findByRole('region', { name: 'Sunday 4 January' })
    await user.click(within(sunday).getByRole('button', { name: 'Delete permanently' }))
    await eventually(() =>
      expect(bridge.calls('task-vault:vault:delete-task')).toEqual([{ taskId: 'c1' }])
    )
    expect(window.confirm).toHaveBeenCalledWith('Delete task: "old idea"?')
  })

  it('keeps a task when the delete is not confirmed', async () => {
    vi.mocked(window.confirm).mockReturnValue(false)
    const user = userEvent.setup()
    render(<ArchiveView />)
    await screen.findByRole('region', { name: 'Monday 5 January' })
    await user.click(screen.getAllByRole('button', { name: 'Delete permanently' })[0])
    expect(bridge.calls('task-vault:vault:delete-task')).toEqual([])
  })
}

function archiveProjectsAndAreasTests() {
  describe('projects', archiveProjectsAndAreasProjectsTests)
  describe('areas', archiveProjectsAndAreasAreasTests)
}

function archiveProjectsAndAreasProjectsTests() {
  it('restores an archived project to active', async () => {
    const user = await openArchiveTab(/Archived projects/)
    expect(screen.getByText('#Work')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Restore to active' }))
    await eventually(() =>
      expect(bridge.calls('task-vault:vault:update-project-status')).toEqual([
        { projectFilePath: 'Old launch', status: 'active' },
      ])
    )
  })

  it('deletes an archived project', async () => {
    const user = await openArchiveTab(/Archived projects/)
    await user.click(screen.getByRole('button', { name: 'Delete permanently' }))
    await eventually(() =>
      expect(bridge.calls('task-vault:projects:delete')).toEqual([
        { projectFilePath: 'Old launch' },
      ])
    )
  })
}

function archiveProjectsAndAreasAreasTests() {
  it('restores an archived area', async () => {
    const user = await openArchiveTab(/Archived areas/)
    await user.click(screen.getByRole('button', { name: 'Restore to active' }))
    await eventually(() =>
      expect(bridge.calls('task-vault:vault:restore-area')).toEqual([{ areaName: 'Hobbies' }])
    )
  })

  it('deletes an archived area', async () => {
    const user = await openArchiveTab(/Archived areas/)
    await user.click(screen.getByRole('button', { name: 'Delete permanently' }))
    await eventually(() =>
      expect(bridge.calls('task-vault:vault:delete-area')).toEqual([{ areaFilePath: 'Hobbies' }])
    )
  })

  it('says there are no completed tasks when the archive is empty', async () => {
    bridge.responses['task-vault:vault:list-archive'] = {}
    render(<ArchiveView />)
    expect(await screen.findByText('No completed tasks in the last 30 days.')).toBeTruthy()
  })

  it.each([
    { tab: /Archived projects/, message: 'No archived projects.' },
    { tab: /Archived areas/, message: 'No archived areas.' },
  ])('says "$message" on the $tab tab when the archive is empty', async ({ tab, message }) => {
    bridge.responses['task-vault:vault:list-archive'] = {}
    await openArchiveTab(tab)
    expect(screen.getByText(message)).toBeTruthy()
  })
}

function archiveLoadingTests() {
  it('shows the error the archive answered with', async () => {
    bridge.responses['task-vault:vault:list-archive'] = { error: 'db locked' }
    render(<ArchiveView />)
    expect(await screen.findByText('db locked')).toBeTruthy()
  })

  it('shows a thrown failure as text', async () => {
    bridge.responses['task-vault:vault:list-archive'] = () => {
      throw new Error('gone')
    }
    render(<ArchiveView />)
    expect(await screen.findByText('Error: gone')).toBeTruthy()
  })

  it('reloads when the index changes', async () => {
    render(<ArchiveView />)
    await screen.findByRole('region', { name: 'Monday 5 January' })
    await act(async () => bridge.push('task-vault:push:index-updated', {}))
    await eventually(() => expect(bridge.calls('task-vault:vault:list-archive').length).toBe(2))
    expect(bridge.calls('task-vault:vault:list-archive')[1]).toEqual({ days: 30 })
  })
}
