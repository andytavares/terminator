import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useWorkspaceStore } from '../../../../src/stores/workspace.store'
import { EditWorkspaceDialog } from '../../../../src/components/sidebar/EditWorkspaceDialog'
import type { ElectronAPI } from '../../../../../core-shared/src/electron-api/api-type'
import { UpdateWorkspaceInputSchema } from '../../../../../core-shared/src/schemas/workspace.schema'
import { workspaceFixture } from '../../../../../test-support/src/renderer-stores'
import { installElectronApi } from '../../../../../test-support/src/electron-api'
import { eventually } from '../../../../../test-support/src/eventually'

const mockOpenDirectory = vi.fn<ElectronAPI['dialog']['openDirectory']>()
/** The main process's answer to an update: the workspace as written. */
const mockUpdateWorkspace = vi.fn<ElectronAPI['workspace']['update']>(async (payload) => ({
  workspace: { ...ws, ...UpdateWorkspaceInputSchema.parse(payload) },
}))

const WS_ID = '00000000-0000-4000-8000-000000000001'
const ws = workspaceFixture({
  id: WS_ID,
  name: 'My Work',
  folderPath: '/home/work',
  tags: ['tag1'],
})

beforeEach(() => {
  vi.clearAllMocks()
  mockOpenDirectory.mockResolvedValue({ filePath: '/new/path' })
  installElectronApi({
    dialog: { openDirectory: mockOpenDirectory },
    workspace: { update: mockUpdateWorkspace },
  })
  useWorkspaceStore.setState({ ...useWorkspaceStore.getInitialState(), workspaces: [ws] })
})

const recordUse = vi.hoisted(() => vi.fn())
vi.mock('../../../../src/usage/record', () => ({ recordUse }))

describe('EditWorkspaceDialog', () => {
  it("pre-fills the workspace's values", () => {
    render(<EditWorkspaceDialog workspace={ws} onClose={vi.fn()} />)
    expect(screen.getByDisplayValue('My Work')).toBeTruthy()
    expect(screen.getByDisplayValue('/home/work')).toBeTruthy()
    expect(screen.getByDisplayValue('tag1')).toBeTruthy()
  })

  it('names each field, so the name is found apart from the folder above it', () => {
    render(<EditWorkspaceDialog workspace={ws} onClose={vi.fn()} />)
    expect(screen.getByRole('textbox', { name: 'Name *' })).toHaveProperty('value', 'My Work')
    expect(screen.getByRole('textbox', { name: 'Folder' })).toHaveProperty('value', '/home/work')
  })

  it('saves the new name to the workspace', async () => {
    const user = userEvent.setup()
    render(<EditWorkspaceDialog workspace={ws} onClose={vi.fn()} />)
    const nameField = screen.getByDisplayValue('My Work')
    await user.clear(nameField)
    await user.type(nameField, 'New Name')
    await user.click(screen.getByText('Save'))
    await eventually(() =>
      expect(useWorkspaceStore.getState().workspaces).toEqual([
        expect.objectContaining({ id: WS_ID, name: 'New Name', folderPath: '/home/work' }),
      ])
    )
  })
})

describe('EditWorkspaceDialog — duplicate name', () => {
  it('shows error when duplicate name on blur', async () => {
    const user = userEvent.setup()
    useWorkspaceStore.setState({
      workspaces: [ws, workspaceFixture({ id: 'ws-2', name: 'Other' })],
    })
    render(<EditWorkspaceDialog workspace={ws} onClose={vi.fn()} />)
    const nameInput = screen.getByDisplayValue('My Work')
    await user.clear(nameInput)
    await user.type(nameInput, 'Other')
    await user.tab()
    expect(screen.getByText('A workspace with this name already exists')).toBeTruthy()
  })
})

describe('EditWorkspaceDialog — closes after successful save', () => {
  it('closes after successful save', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<EditWorkspaceDialog workspace={ws} onClose={onClose} />)
    await user.click(screen.getByText('Save'))
    await eventually(() => expect(onClose).toHaveBeenCalled())
    expect(recordUse).toHaveBeenCalledWith('core.sidebar.workspace-edit')
  })

  it('does not call updateWorkspace when submitted with an empty name', async () => {
    const user = userEvent.setup()
    render(<EditWorkspaceDialog workspace={ws} onClose={vi.fn()} />)
    const nameField = screen.getByDisplayValue('My Work')
    await user.clear(nameField)
    await user.type(nameField, '   ')
    await user.click(screen.getByText('Save'))
    await screen.findByText('Name is required')
    expect(mockUpdateWorkspace).not.toHaveBeenCalled()
  })
})

describe('EditWorkspaceDialog — surfaces a generic error when updateWorkspace fails for another reason', () => {
  it('surfaces a generic error when updateWorkspace fails for another reason', async () => {
    const user = userEvent.setup()
    mockUpdateWorkspace.mockResolvedValueOnce({ error: 'BACKEND_DOWN' })
    render(<EditWorkspaceDialog workspace={ws} onClose={vi.fn()} />)
    const nameField = screen.getByDisplayValue('My Work')
    await user.clear(nameField)
    await user.type(nameField, 'Renamed')
    await user.click(screen.getByText('Save'))
    await screen.findByText('Failed to update workspace')
  })
})
