import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { InboxList, useInboxRepos } from '../../../../../src/components/sidebar/InboxSidebar'
import { InboxWorkspaces } from '../../../../../src/components/sidebar/InboxWorkspaces'
import { useInboxFilter } from '../../../../../src/components/sidebar/inbox'
import { useExtensionRegistry } from '../../../../../src/extensions/registry'
import { useSettingsPanel } from '../../../../../src/stores/settings-panel.store'
import { useWorkspaceStore } from '../../../../../src/stores/workspace.store'
import { useWorkMarks } from '../../../../../src/home/work-marks'
import { workspaceFixture } from '../../../../../../test-support/src/renderer-stores'
import { installElectronApi } from '../../../../../../test-support/src/electron-api'
import type { WorkThread } from '../../../../../src/home/work-threads'
import type { TaskState } from '../../../../../src/home/task-state'

vi.mock('../../../../../src/usage/record', () => ({ recordUse: vi.fn() }))

const FOLD_KEY = 'terminator.sidebar.inbox-workspaces-open'
const NOW = 1_000 * 60 * 60 * 1000

const workspaces = [
  workspaceFixture({ id: 'ws-api', name: 'api', folderPath: '/repos/api', color: '#111111' }),
  workspaceFixture({ id: 'ws-web', name: 'web', folderPath: '/repos/web', color: '#222222' }),
]
const repos = workspaces.map((w) => ({
  id: w.id,
  root: w.folderPath,
  name: w.name,
  color: w.color,
}))

function laneIn(repoName: string, state: TaskState) {
  return {
    repoRoot: `/repos/${repoName}`,
    repoName,
    branch: 'fix-login',
    repoColor: null,
    state,
    sessionIds: [],
  }
}

function threadIn(key: string, root: string, state: TaskState = 'running'): WorkThread {
  const lane = { ...laneIn(root.split('/').pop() ?? root, state), repoRoot: root, branch: key }
  return {
    key,
    title: `Work ${key}`,
    state,
    inboxState: state,
    inferred: false,
    lastActivity: NOW,
    startedAt: 0,
    focus: false,
    archived: false,
    nowLine: '',
    lanes: [{ ...lane, sessionIds: [] }],
    sessions: [],
    opensIn: null,
    links: [],
    facets: [],
  } as unknown as WorkThread
}

const openDialog = vi.fn()
const onSelectWorkspaceTab = vi.fn()
const reorderWorkspaces = vi.fn(async () => {})
const setActiveWorkspace = vi.fn()

const renderSection = (threads: WorkThread[] = []) =>
  render(
    <InboxWorkspaces
      repos={repos}
      threads={threads}
      openDialog={openDialog}
      onSelectWorkspaceTab={onSelectWorkspaceTab}
    />
  )

const toggle = () => screen.getByRole('button', { name: /^Workspaces/ })
const rowOf = (name: string) => screen.getByRole('listitem', { name })
const rowNames = () =>
  within(screen.getByRole('list', { name: 'Workspaces' }))
    .getAllByRole('listitem')
    .map((row) => row.getAttribute('aria-label'))

async function showSection(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(toggle())
}

async function openMenuOf(user: ReturnType<typeof userEvent.setup>, name: string) {
  renderSection()
  await showSection(user)
  await user.click(screen.getByRole('button', { name: `Actions for ${name}` }))
  return screen.getByRole('menu')
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  installElectronApi({
    editor: { detect: vi.fn(async () => ({ editor: { id: 'cursor', name: 'Cursor' } })) },
  })
  useExtensionRegistry.setState({
    workspaceTabs: new Map([
      ['terminator.foundry', { id: 'terminator.foundry', label: 'Foundry', component: () => null }],
    ]),
  })
  useWorkspaceStore.setState({
    workspaces,
    workspacesLoaded: true,
    reorderWorkspaces,
    setActiveWorkspace,
  })
  useSettingsPanel.setState({ section: null, workspaceId: null })
  useInboxFilter.setState({ filter: { text: '', repoRoot: null } })
  useWorkMarks.setState({ settled: {}, pinned: {}, snoozed: {}, restored: {} })
})

describe('InboxWorkspaces — the fold', () => {
  it('counts the workspaces in its header and starts folded', () => {
    renderSection()
    expect(toggle().textContent).toBe('Workspaces 2')
    expect(toggle().getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('list', { name: 'Workspaces' })).toBeNull()
  })

  it('lists the workspaces in their stored order when opened', async () => {
    renderSection()
    await showSection(userEvent.setup())
    expect(rowNames()).toEqual(['api', 'web'])
  })

  it('stays open after the sidebar is drawn again', async () => {
    const { unmount } = renderSection()
    await showSection(userEvent.setup())
    unmount()
    renderSection()
    expect(toggle().getAttribute('aria-expanded')).toBe('true')
  })

  it('starts folded when storage refuses to read', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementationOnce(() => {
      throw new Error('blocked')
    })
    renderSection()
    expect(toggle().getAttribute('aria-expanded')).toBe('false')
  })
})

describe('InboxWorkspaces — the + button', () => {
  it('opens the create-workspace dialog and leaves the fold as it was', async () => {
    renderSection()
    await userEvent.setup().click(screen.getByRole('button', { name: 'New workspace' }))
    expect(openDialog).toHaveBeenCalledWith({ kind: 'create-workspace' })
    expect(localStorage.getItem(FOLD_KEY)).toBeNull()
  })
})

describe('InboxWorkspaces — a row', () => {
  it('shows the unsettled work in each workspace', async () => {
    renderSection([
      threadIn('a1', '/repos/api'),
      threadIn('a2', '/repos/api'),
      threadIn('w1', '/repos/web'),
    ])
    await showSection(userEvent.setup())
    expect(rowOf('api').textContent).toBe('apirunning2')
    expect(rowOf('web').textContent).toBe('webrunning1')
  })

  it('shows neither a state nor a count on a workspace with no work', async () => {
    renderSection([threadIn('a1', '/repos/api')])
    await showSection(userEvent.setup())
    expect(rowOf('web').textContent).toBe('web')
  })

  it('marks only the workspace that has work needing you', async () => {
    renderSection([threadIn('a1', '/repos/api', 'needs-you'), threadIn('w1', '/repos/web')])
    await showSection(userEvent.setup())
    const marker = { name: 'A branch here needs you' }
    expect(within(rowOf('api')).getByRole('img', marker)).toBeTruthy()
    expect(within(rowOf('web')).queryByRole('img', marker)).toBeNull()
  })
})

/** A lane of a task on the fix-login branch, in the named repo. */
describe('InboxWorkspaces — the needs-you marker in a task across workspaces', () => {
  it('marks only the workspace whose lane asks, in a task across three workspaces', async () => {
    const docs = { id: 'ws-docs', root: '/repos/docs', name: 'docs', color: '#333333' }
    const task = {
      ...threadIn('t1', '/repos/api', 'needs-you'),
      lanes: [laneIn('api', 'running'), laneIn('web', 'needs-you'), laneIn('docs', 'running')],
    } as WorkThread
    render(
      <InboxWorkspaces
        repos={[...repos, docs]}
        threads={[task]}
        openDialog={openDialog}
        onSelectWorkspaceTab={onSelectWorkspaceTab}
      />
    )
    await showSection(userEvent.setup())
    const marker = { name: 'A branch here needs you' }
    expect(within(rowOf('api')).queryByRole('img', marker)).toBeNull()
    expect(within(rowOf('docs')).queryByRole('img', marker)).toBeNull()
    const asking = within(rowOf('web')).getByRole('img', marker)
    expect(within(asking).getByRole('img', { name: 'Needs you' })).toBeTruthy()
  })
})

describe('InboxWorkspaces — a task where two workspaces ask', () => {
  it('marks every workspace with a lane that asks, and says running on the rest', async () => {
    const docs = { id: 'ws-docs', root: '/repos/docs', name: 'docs', color: '#333333' }
    const task = {
      ...threadIn('t1', '/repos/api', 'needs-you'),
      lanes: [laneIn('api', 'needs-you'), laneIn('web', 'needs-you'), laneIn('docs', 'running')],
    } as WorkThread
    const quiet = threadIn('t2', '/repos/docs', 'quiet')
    render(
      <InboxWorkspaces
        repos={[...repos, docs]}
        threads={[task, quiet]}
        openDialog={openDialog}
        onSelectWorkspaceTab={onSelectWorkspaceTab}
      />
    )
    await showSection(userEvent.setup())
    const marker = { name: 'A branch here needs you' }
    expect(within(rowOf('api')).getByRole('img', marker)).toBeTruthy()
    expect(within(rowOf('web')).getByRole('img', marker)).toBeTruthy()
    expect(within(rowOf('docs')).getByText('running')).toBeTruthy()
  })
})

describe('InboxWorkspaces — clicking and dragging a row', () => {
  const rowButton = (name: string) =>
    within(rowOf(name)).getByRole('button', { name: new RegExp(`^${name}`) })

  it('filters the Inbox to the workspace on a click, and clears it on a second click', async () => {
    const user = userEvent.setup()
    renderSection()
    await showSection(user)
    await user.click(rowButton('web'))
    expect(useInboxFilter.getState().filter.repoRoot).toBe('/repos/web')
    expect(rowButton('web').getAttribute('aria-current')).toBe('true')
    expect(rowButton('api').hasAttribute('aria-current')).toBe(false)
    await user.click(rowButton('web'))
    expect(useInboxFilter.getState().filter.repoRoot).toBeNull()
  })

  it('moves the dragged workspace to where it is dropped', async () => {
    renderSection()
    await showSection(userEvent.setup())
    fireEvent.dragStart(rowOf('api'))
    fireEvent.dragOver(rowOf('web'))
    fireEvent.drop(rowOf('web'))
    expect(reorderWorkspaces).toHaveBeenCalledWith(['ws-web', 'ws-api'])
  })
})

describe('InboxWorkspaces — opening the row menu', () => {
  it('lists the actions in order, with the extension tabs before the settings group', async () => {
    const menu = await openMenuOf(userEvent.setup(), 'api')
    const labels = within(menu)
      .getAllByRole('menuitem')
      .map((item) => item.textContent)
    expect(labels).toEqual([
      'Filter to api',
      'New branch',
      'Open in Cursor',
      'Foundry',
      'Workspace settings',
      'Edit workspace',
      'Remove workspace',
    ])
  })

  it('opens from a right-click on the row too', async () => {
    const user = userEvent.setup()
    renderSection()
    await showSection(user)
    await user.pointer({ keys: '[MouseRight]', target: rowOf('api') })
    expect(screen.getByRole('menu')).toBeTruthy()
  })
})

describe('InboxWorkspaces — the row menu dialogs and tabs', () => {
  it.each([
    ['New branch', { kind: 'create-branch', workspaceId: 'ws-api' }],
    ['Edit workspace', { kind: 'edit-workspace', workspace: workspaces[0] }],
    ['Remove workspace', { kind: 'remove-workspace', workspace: workspaces[0] }],
  ])('opens the %s dialog for that workspace', async (label, dialog) => {
    const user = userEvent.setup()
    await openMenuOf(user, 'api')
    await user.click(screen.getByRole('menuitem', { name: label }))
    expect(openDialog).toHaveBeenCalledWith(dialog)
  })

  it('opens the extension tab for that workspace', async () => {
    const user = userEvent.setup()
    await openMenuOf(user, 'web')
    await user.click(screen.getByRole('menuitem', { name: 'Foundry' }))
    expect(onSelectWorkspaceTab).toHaveBeenCalledWith('ws-web', 'terminator.foundry')
  })

  it('opens Settings on that workspace and leaves the open branch selected', async () => {
    const user = userEvent.setup()
    await openMenuOf(user, 'web')
    await user.click(screen.getByRole('menuitem', { name: 'Workspace settings' }))
    expect(useSettingsPanel.getState()).toMatchObject({
      section: 'workspace',
      workspaceId: 'ws-web',
    })
    expect(setActiveWorkspace).not.toHaveBeenCalled()
  })
})

describe('InboxWorkspaces — the row menu filter and editor', () => {
  it('filters to the workspace, and offers Show all workspaces once it is the filter', async () => {
    const user = userEvent.setup()
    await openMenuOf(user, 'api')
    await user.click(screen.getByRole('menuitem', { name: 'Filter to api' }))
    expect(useInboxFilter.getState().filter.repoRoot).toBe('/repos/api')
    await user.click(screen.getByRole('button', { name: 'Actions for api' }))
    await user.click(screen.getByRole('menuitem', { name: 'Show all workspaces' }))
    expect(useInboxFilter.getState().filter.repoRoot).toBeNull()
  })

  it('opens the workspace folder in the editor', async () => {
    const open = vi.fn(async () => ({ ok: true as const, editor: 'cursor' }))
    installElectronApi({ editor: { detect: vi.fn(async () => ({ editor: null })), open } })
    const user = userEvent.setup()
    await openMenuOf(user, 'api')
    await user.click(screen.getByRole('menuitem', { name: 'Open in editor' }))
    expect(open).toHaveBeenCalledWith('/repos/api')
  })
})

const renderList = (threads: WorkThread[], now = NOW, repoList = repos) =>
  render(
    <InboxList
      threads={threads}
      asks={[]}
      now={now}
      repos={repoList}
      openDialog={openDialog}
      onSelectWorkspaceTab={onSelectWorkspaceTab}
    />
  )

describe('InboxList — the Workspaces section', () => {
  it('leaves settled work out of a workspace count', async () => {
    useWorkMarks.setState({ settled: { a2: 1 } })
    renderList([threadIn('a1', '/repos/api'), threadIn('a2', '/repos/api')])
    await showSection(userEvent.setup())
    expect(rowOf('api').textContent).toBe('apirunning1')
  })

  it('says how to add a workspace when there is none, and opens the dialog from its button', async () => {
    renderList([], NOW, [])
    expect(screen.getByText('No workspaces yet. Add a folder to start work in it.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Workspaces/ })).toBeNull()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Add workspace' }))
    expect(openDialog).toHaveBeenCalledWith({ kind: 'create-workspace' })
  })
})

describe('InboxList — before the workspace list loads', () => {
  it('says nothing about workspaces before the list has loaded', () => {
    useWorkspaceStore.setState({ workspacesLoaded: false })
    renderList([], NOW, [])
    expect(screen.queryByText('No workspaces yet. Add a folder to start work in it.')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add workspace' })).toBeNull()
  })
})

describe('useInboxRepos — a removed workspace', () => {
  it('clears the filter that pointed at it', () => {
    useInboxFilter.setState({ filter: { text: 'fix', repoRoot: '/repos/web' } })
    renderHook(() => useInboxRepos())
    act(() => useWorkspaceStore.setState({ workspaces: [workspaces[0]] }))
    expect(useInboxFilter.getState().filter).toEqual({ text: 'fix', repoRoot: null })
  })

  it('keeps the filter while its workspace is still there', () => {
    useInboxFilter.setState({ filter: { text: '', repoRoot: '/repos/web' } })
    renderHook(() => useInboxRepos())
    act(() => useWorkspaceStore.setState({ workspaces: [workspaces[1]] }))
    expect(useInboxFilter.getState().filter.repoRoot).toBe('/repos/web')
  })
})
