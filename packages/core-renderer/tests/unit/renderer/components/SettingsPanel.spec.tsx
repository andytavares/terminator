import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, act, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useWorkspaceStore } from '../../../../src/stores/workspace.store'
import { SettingsPanel } from '../../../../src/components/settings/SettingsPanel'
import { extensionOf, seedStore } from '../../../../../test-support/src/renderer-stores'
import { installElectronApi } from '../../../../../test-support/src/electron-api'
import type { ElectronAPI } from '../../../../../core-shared/src/electron-api/api-type'

const { mockDispatchNotification } = vi.hoisted(() => ({ mockDispatchNotification: vi.fn() }))
vi.mock('../../../../src/lib/notifications', () => ({
  dispatchNotification: mockDispatchNotification,
}))
vi.mock('../../../../src/components/settings/GlobalSettings', () => ({
  GlobalSettings: ({ page }: { page: string }) => (
    <div data-testid="global-settings">GlobalSettings {page}</div>
  ),
}))
vi.mock('../../../../src/components/settings/WorkspaceSettings', () => ({
  WorkspaceSettings: ({ workspaceId }: { workspaceId: string }) => (
    <div data-testid="workspace-settings">WorkspaceSettings {workspaceId}</div>
  ),
}))

type ExtensionApi = ElectronAPI['extension']

/** The main process as the Settings panel reaches it. */
function fakeApi() {
  return {
    extension: {
      list: vi.fn<ExtensionApi['list']>(async () => ({ extensions: [] })),
      install: vi.fn<ExtensionApi['install']>(),
      toggle: vi.fn<ExtensionApi['toggle']>(),
      uninstall: vi.fn<ExtensionApi['uninstall']>(async () => ({ ok: true })),
      reload: vi.fn<ExtensionApi['reload']>(async (id) => ({ extension: extensionOf({ id }) })),
      getSettingsSchemas: vi.fn<ExtensionApi['getSettingsSchemas']>(async () => ({ schemas: [] })),
      getSettingsValues: vi.fn<ExtensionApi['getSettingsValues']>(async () => ({ values: {} })),
      updateSetting: vi.fn<ExtensionApi['updateSetting']>(async () => ({ ok: true })),
      onListChanged: vi.fn<ExtensionApi['onListChanged']>(() => () => {}),
    },
    dialog: { openDirectory: vi.fn<ElectronAPI['dialog']['openDirectory']>() },
    extensionBridge: {
      invoke: vi.fn<ElectronAPI['extensionBridge']['invoke']>(async () => ({ data: { ok: true } })),
    },
  }
}

let api: ReturnType<typeof fakeApi>

beforeEach(() => {
  vi.clearAllMocks()
  seedStore(useWorkspaceStore, { activeWorkspaceId: null })
  api = fakeApi()
  installElectronApi(api)
})

const recordUse = vi.hoisted(() => vi.fn())
vi.mock('../../../../src/usage/record', () => ({ recordUse }))

describe('SettingsPanel', () => {
  // A page on the stage, not a dialog over it (ADR 175).
  it('renders as a page region named Settings, not a dialog', () => {
    render(<SettingsPanel onClose={vi.fn()} />)
    expect(screen.getByRole('region', { name: 'Settings' })).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  // It takes focus from the terminal, so keys typed next land in Settings: tests/e2e/settings.spec.ts.
  it('takes focus onto its open page in the nav', () => {
    render(<SettingsPanel onClose={vi.fn()} />)
    // eslint-disable-next-line testing-library/no-node-access -- focus is the behaviour under test
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Appearance' }))
  })

  it('opens on the Appearance page by default', () => {
    render(<SettingsPanel onClose={vi.fn()} />)
    expect(screen.getByTestId('global-settings').textContent).toBe('GlobalSettings appearance')
  })
})

describe('SettingsPanel — the pages', () => {
  it('offers Appearance, Terminal and Interface as their own pages', () => {
    seedStore(useWorkspaceStore, { activeWorkspaceId: 'ws-1' })
    render(<SettingsPanel onClose={vi.fn()} />)
    const nav = within(screen.getByRole('navigation'))
    expect(nav.getAllByRole('button').map((item) => item.textContent)).toEqual([
      'Appearance',
      'Terminal',
      'Interface',
      'This workspace',
      'Integrations',
      'Extensions',
    ])
  })

  it.each([
    ['Terminal', 'terminal'],
    ['Interface', 'interface'],
  ])('shows the %s page when its nav item is clicked', async (label, page) => {
    const user = userEvent.setup({ delay: null })
    render(<SettingsPanel onClose={vi.fn()} />)
    await user.click(within(screen.getByRole('navigation')).getByRole('button', { name: label }))
    expect(screen.getByTestId('global-settings').textContent).toBe(`GlobalSettings ${page}`)
  })
})

describe('SettingsPanel — opening on a global page', () => {
  it('opens on the Terminal page when asked to', () => {
    render(<SettingsPanel onClose={vi.fn()} initialSection="terminal" />)
    expect(screen.getByTestId('global-settings').textContent).toBe('GlobalSettings terminal')
  })

  it('hides This workspace nav when no active workspace', () => {
    render(<SettingsPanel onClose={vi.fn()} />)
    expect(screen.queryByText('This workspace')).toBeNull()
  })
})

describe('SettingsPanel — the workspace section and closing', () => {
  it('switches to workspace section when This workspace is clicked', async () => {
    const user = userEvent.setup({ delay: null })
    seedStore(useWorkspaceStore, {
      activeWorkspaceId: 'ws-1',
    })
    render(<SettingsPanel onClose={vi.fn()} />)
    await user.click(screen.getByText('This workspace'))
    expect(screen.getByTestId('workspace-settings')).toBeTruthy()
  })

  it('calls onClose when close button is clicked', async () => {
    const user = userEvent.setup({ delay: null })
    const onClose = vi.fn()
    render(<SettingsPanel onClose={onClose} />)
    await user.click(screen.getByRole('button', { name: 'Close settings' }))
    expect(onClose).toHaveBeenCalled()
  })
})

describe('SettingsPanel — opening on a section', () => {
  it('opens on This workspace when asked to and a workspace is active', () => {
    seedStore(useWorkspaceStore, { activeWorkspaceId: 'ws-1' })
    render(<SettingsPanel onClose={vi.fn()} initialSection="workspace" />)
    expect(screen.getByTestId('workspace-settings').textContent).toContain('ws-1')
  })

  it('opens on Appearance when This workspace is asked for with no workspace', () => {
    render(<SettingsPanel onClose={vi.fn()} initialSection="workspace" />)
    expect(screen.getByTestId('global-settings')).toBeTruthy()
  })

  it('shows the workspace it is given, not the active one', () => {
    seedStore(useWorkspaceStore, { activeWorkspaceId: 'ws-1' })
    render(<SettingsPanel onClose={vi.fn()} initialSection="workspace" workspaceId="ws-2" />)
    expect(screen.getByTestId('workspace-settings').textContent).toContain('ws-2')
  })
})

describe('SettingsPanel — calls onClose on Escape key', () => {
  it('calls onClose on Escape key', async () => {
    const user = userEvent.setup({ delay: null })
    const onClose = vi.fn()
    render(<SettingsPanel onClose={onClose} />)
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalled()
  })
})

/** The hooks every "ExtensionsSection" describe registers. */
function setUpExtensionsSection(): void {
  beforeEach(() => {
    api.extension.list.mockResolvedValue({ extensions: [] })
  })
  afterEach(() => void vi.useRealTimers())
}

describe('ExtensionsSection', () => {
  setUpExtensionsSection()

  it('shows empty message when no extensions', async () => {
    const user = userEvent.setup({ delay: null })
    render(<SettingsPanel onClose={vi.fn()} />)
    await user.click(screen.getByText('Extensions'))
    await screen.findByText('No extensions installed.')
  })

  it('renders installed extensions list', async () => {
    const user = userEvent.setup({ delay: null })
    const ext = extensionOf({
      id: 'com.test',
      name: 'Test Extension',
      version: '1.0.0',
      status: 'enabled',
    })
    api.extension.list.mockResolvedValue({ extensions: [ext] })
    render(<SettingsPanel onClose={vi.fn()} />)
    await user.click(screen.getByText('Extensions'))
    await screen.findByText('Test Extension')
    expect(screen.getByText('1.0.0')).toBeTruthy()
    expect(
      screen.getByRole('switch', { name: 'Enable Test Extension' }).getAttribute('aria-checked')
    ).toBe('true')
  })
})

describe('ExtensionsSection — shows a failed extension as error, with why on its status', () => {
  setUpExtensionsSection()

  it('shows a failed extension as error, with why on its status', async () => {
    const user = userEvent.setup({ delay: null })
    const ext = extensionOf({
      id: 'com.lost',
      name: 'Lost Ext',
      version: '1.0.0',
      status: 'error',
      errorMessage: 'Extension host exited with code 134',
    })
    api.extension.list.mockResolvedValue({ extensions: [ext] })
    render(<SettingsPanel onClose={vi.fn()} />)
    await user.click(screen.getByText('Extensions'))
    const status = await screen.findByText('Error')
    expect(status.getAttribute('title')).toBe('Extension host exited with code 134')
    expect(
      screen.getByRole('switch', { name: 'Enable Lost Ext' }).getAttribute('aria-checked')
    ).toBe('false')
  })
})

describe('ExtensionsSection — reads the list again when main says it changed', () => {
  setUpExtensionsSection()

  // The host can fail, or a backend come back, while this panel is open.
  it('reads the list again when main says it changed', async () => {
    const user = userEvent.setup({ delay: null })
    const extension = api.extension
    const running = extensionOf({
      id: 'com.lost',
      name: 'Lost Ext',
      version: '1.0.0',
      status: 'enabled',
    })
    extension.list.mockResolvedValue({ extensions: [running] })
    render(<SettingsPanel onClose={vi.fn()} />)
    await user.click(screen.getByText('Extensions'))
    await screen.findByRole('switch', { name: 'Enable Lost Ext' })

    const failed = extensionOf({
      ...running,
      status: 'error',
      errorMessage: 'Extension host exited',
    })
    extension.list.mockResolvedValue({ extensions: [failed] })
    const announce = extension.onListChanged.mock.calls[0][0] as () => void
    act(() => announce())

    const status = await screen.findByText('Error')
    expect(status.getAttribute('title')).toBe('Extension host exited')
  })
})

describe('ExtensionsSection — stops listening for list changes when it closes', () => {
  setUpExtensionsSection()

  it('stops listening for list changes when it closes', async () => {
    const user = userEvent.setup({ delay: null })
    const unsubscribe = vi.fn()
    const extension = api.extension
    extension.onListChanged.mockReturnValue(unsubscribe)
    const { unmount } = render(<SettingsPanel onClose={vi.fn()} />)
    await user.click(screen.getByText('Extensions'))
    await screen.findByText('No extensions installed.')

    unmount()

    expect(unsubscribe).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['enabled', 'true'],
    ['disabled', 'false'],
  ] as const)('shows an %s extension with its switch checked: %s', async (status, checked) => {
    const ext = extensionOf({ id: 'com.test', name: 'Test Ext', version: '1.0.0', status })
    api.extension.list.mockResolvedValue({ extensions: [ext] })
    const user = userEvent.setup({ delay: null })
    render(<SettingsPanel onClose={vi.fn()} />)
    await user.click(screen.getByText('Extensions'))
    const toggle = await screen.findByRole('switch', { name: 'Enable Test Ext' })
    expect(toggle.getAttribute('aria-checked')).toBe(checked)
  })
})

describe('ExtensionsSection — installs extension and shows it in list', () => {
  setUpExtensionsSection()

  it('installs extension and shows it in list', async () => {
    const user = userEvent.setup({ delay: null })
    const newExt = extensionOf({
      id: 'com.new',
      name: 'New Ext',
      version: '2.0.0',
      status: 'enabled',
    })
    api.dialog.openDirectory.mockResolvedValue({
      filePath: '/path/to/ext',
    })
    api.extension.install.mockResolvedValue({ extension: newExt })
    render(<SettingsPanel onClose={vi.fn()} />)
    await user.click(screen.getByText('Extensions'))
    await user.click(await screen.findByText('Install from a folder'))
    await screen.findByText('New Ext')
  })
})

describe('ExtensionsSection — lists an installed extension once when the list was re-read first', () => {
  setUpExtensionsSection()

  // Main announces the changed list while the install is answering, so the
  // re-read can already hold the new extension: it must be listed once.
  it('lists an installed extension once when the list was re-read first', async () => {
    const user = userEvent.setup({ delay: null })
    const newExt = extensionOf({ id: 'com.new', name: 'New Ext', version: '2.0.0' })
    api.dialog.openDirectory.mockResolvedValue({ filePath: '/path/to/ext' })
    api.extension.install.mockImplementation(async () => {
      api.extension.list.mockResolvedValue({ extensions: [newExt] })
      const readsBefore = api.extension.list.mock.calls.length
      const announce = api.extension.onListChanged.mock.calls[0][0] as () => void
      announce()
      await waitFor(() => expect(api.extension.list.mock.calls.length).toBeGreaterThan(readsBefore))
      return { extension: newExt }
    })
    render(<SettingsPanel onClose={vi.fn()} />)
    await user.click(screen.getByText('Extensions'))
    await user.click(await screen.findByText('Install from a folder'))
    await waitFor(() => expect(mockDispatchNotification).toHaveBeenCalled())
    expect(screen.getAllByText('New Ext')).toHaveLength(1)
  })
})

describe('ExtensionsSection — shows toast on install error', () => {
  setUpExtensionsSection()

  it('shows toast on install error', async () => {
    const user = userEvent.setup({ delay: null })
    api.dialog.openDirectory.mockResolvedValue({ filePath: '/path' })
    api.extension.install.mockResolvedValue({
      error: 'INVALID_MANIFEST',
    })
    render(<SettingsPanel onClose={vi.fn()} />)
    await user.click(screen.getByText('Extensions'))
    await user.click(await screen.findByText('Install from a folder'))
    await waitFor(() =>
      expect(mockDispatchNotification).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'error' })
      )
    )
  })
})

describe('ExtensionsSection — toggles extension enable/disable', () => {
  setUpExtensionsSection()

  it('toggles extension enable/disable', async () => {
    const user = userEvent.setup({ delay: null })
    const ext = extensionOf({
      id: 'com.test',
      name: 'Test Ext',
      version: '1.0.0',
      status: 'enabled',
    })
    api.extension.list.mockResolvedValue({ extensions: [ext] })
    api.extension.toggle.mockResolvedValue({
      extension: { ...ext, status: 'disabled' },
    })
    render(<SettingsPanel onClose={vi.fn()} />)
    await user.click(screen.getByText('Extensions'))
    await user.click(await screen.findByRole('switch', { name: 'Enable Test Ext' }))
    await waitFor(() => expect(api.extension.toggle).toHaveBeenCalledWith('com.test', false))
  })
})

describe('ExtensionsSection — reloads extension and shows toast', () => {
  setUpExtensionsSection()

  it('reloads extension and shows toast', async () => {
    const user = userEvent.setup({ delay: null })
    const ext = extensionOf({
      id: 'com.test',
      name: 'Test Ext',
      version: '1.0.0',
      status: 'enabled',
    })
    api.extension.list.mockResolvedValue({ extensions: [ext] })
    api.extension.reload.mockResolvedValue({ extension: { ...ext, version: '1.0.1' } })
    render(<SettingsPanel onClose={vi.fn()} />)
    await user.click(screen.getByText('Extensions'))
    await chooseFromMenu(user, 'Test Ext', 'Reload')
    await waitFor(() =>
      expect(mockDispatchNotification).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'info' })
      )
    )
  })
})

describe('ExtensionsSection — shows toast when reload fails', () => {
  setUpExtensionsSection()

  it('shows toast when reload fails', async () => {
    const user = userEvent.setup({ delay: null })
    const ext = extensionOf({
      id: 'com.test',
      name: 'Test Ext',
      version: '1.0.0',
      status: 'enabled',
    })
    api.extension.list.mockResolvedValue({ extensions: [ext] })
    api.extension.reload.mockResolvedValue({ error: 'RELOAD_FAILED' })
    render(<SettingsPanel onClose={vi.fn()} />)
    await user.click(screen.getByText('Extensions'))
    await chooseFromMenu(user, 'Test Ext', 'Reload')
    await waitFor(() =>
      expect(mockDispatchNotification).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'error' })
      )
    )
  })
})

describe('ExtensionsSection — uninstalls extension when confirm is accepted', () => {
  setUpExtensionsSection()

  it('uninstalls extension when confirm is accepted', async () => {
    const user = userEvent.setup({ delay: null })
    const ext = extensionOf({
      id: 'com.test',
      name: 'Test Ext',
      version: '1.0.0',
      status: 'enabled',
    })
    api.extension.list.mockResolvedValue({ extensions: [ext] })
    vi.stubGlobal('confirm', vi.fn().mockReturnValue(true))
    render(<SettingsPanel onClose={vi.fn()} />)
    await user.click(screen.getByText('Extensions'))
    await chooseFromMenu(user, 'Test Ext', 'Uninstall')
    await waitFor(() => expect(api.extension.uninstall).toHaveBeenCalledWith('com.test'))
    vi.unstubAllGlobals()
  })
})

describe('ExtensionsSection — does not uninstall when confirm is declined', () => {
  setUpExtensionsSection()

  it('does not uninstall when confirm is declined', async () => {
    const user = userEvent.setup({ delay: null })
    const ext = extensionOf({
      id: 'com.test',
      name: 'Test Ext',
      version: '1.0.0',
      status: 'enabled',
    })
    api.extension.list.mockResolvedValue({ extensions: [ext] })
    const declined = vi.fn().mockReturnValue(false)
    vi.stubGlobal('confirm', declined)
    render(<SettingsPanel onClose={vi.fn()} />)
    await user.click(screen.getByText('Extensions'))
    await chooseFromMenu(user, 'Test Ext', 'Uninstall')
    // The handler asks before its first await, so the refusal has already been acted on.
    expect(declined).toHaveBeenCalledTimes(1)
    expect(api.extension.uninstall).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})

describe('ExtensionsSection — upgrades extension via Browse + install', () => {
  setUpExtensionsSection()

  it('upgrades extension via Browse + install', async () => {
    const user = userEvent.setup({ delay: null })
    const ext = extensionOf({
      id: 'com.test',
      name: 'Test Ext',
      version: '1.0.0',
      status: 'enabled',
    })
    const upgraded = { ...ext, version: '2.0.0' }
    api.extension.list.mockResolvedValue({ extensions: [ext] })
    api.dialog.openDirectory.mockResolvedValue({ filePath: '/path/to/upgrade' })
    api.extension.uninstall.mockResolvedValue({ ok: true })
    api.extension.install.mockResolvedValue({ extension: upgraded })
    render(<SettingsPanel onClose={vi.fn()} />)
    await user.click(screen.getByText('Extensions'))
    await chooseFromMenu(user, 'Test Ext', 'Upgrade')
    await waitFor(() =>
      expect(mockDispatchNotification).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'info' })
      )
    )
  })
})

describe('ExtensionsSection — shows error toast when an upgrade step fails', () => {
  setUpExtensionsSection()

  it.each([
    ['install', { ok: true } as const, { error: 'INVALID_MANIFEST' }],
    ['uninstall', { error: 'UNINSTALL_FAILED' }, { error: 'INVALID_MANIFEST' }],
  ])('shows error toast when the upgrade %s step fails', async (_step, uninstalled, installed) => {
    const ext = extensionOf({
      id: 'com.test',
      name: 'Test Ext',
      version: '1.0.0',
      status: 'enabled',
    })
    api.extension.list.mockResolvedValue({ extensions: [ext] })
    api.dialog.openDirectory.mockResolvedValue({ filePath: '/path/to/upgrade' })
    api.extension.uninstall.mockResolvedValue(uninstalled)
    api.extension.install.mockResolvedValue(installed)
    const user = userEvent.setup({ delay: null })
    render(<SettingsPanel onClose={vi.fn()} />)
    await user.click(screen.getByText('Extensions'))
    await chooseFromMenu(user, 'Test Ext', 'Upgrade')
    await waitFor(() =>
      expect(mockDispatchNotification).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'error' })
      )
    )
  })
})

describe('ExtensionsSection — skips upgrade when directory dialog is cancelled', () => {
  setUpExtensionsSection()

  it('skips upgrade when directory dialog is cancelled', async () => {
    const user = userEvent.setup({ delay: null })
    const ext = extensionOf({
      id: 'com.test',
      name: 'Test Ext',
      version: '1.0.0',
      status: 'enabled',
    })
    api.extension.list.mockResolvedValue({ extensions: [ext] })
    api.dialog.openDirectory.mockResolvedValue({ cancelled: true })
    render(<SettingsPanel onClose={vi.fn()} />)
    await user.click(screen.getByText('Extensions'))
    await chooseFromMenu(user, 'Test Ext', 'Upgrade')
    await waitFor(() => expect(api.dialog.openDirectory).toHaveBeenCalledTimes(1))
    await act(async () => {
      await api.dialog.openDirectory.mock.results[0].value
    })
    expect(api.extension.uninstall).not.toHaveBeenCalled()
  })
})

describe('ExtensionsSection — ExtensionSettingRow calls updateSetting after debounce', () => {
  setUpExtensionsSection()

  it('ExtensionSettingRow calls updateSetting after debounce', async () => {
    const user = userEvent.setup({ delay: null })
    await openSettingsOf({
      'com.test.myKey': {
        type: 'string',
        label: 'My Setting',
        default: 'hello',
      },
    })
    const field = await screen.findByDisplayValue('hello')
    await user.clear(field)
    await user.type(field, 'world')
    await expectSettingSaved('com.test.myKey', 'world')
  })
})

describe('ExtensionsSection — groups per-notification-kind boolean settings into a 4-column table instead of individual switches', () => {
  setUpExtensionsSection()

  it('groups per-notification-kind boolean settings into a 4-column table instead of individual switches', async () => {
    const user = userEvent.setup({ delay: null })
    const booleanSetting = (label: string) => ({ type: 'boolean', label, default: true })
    await openSettingsOf({
      'com.test.notify.taskCompleted.system': booleanSetting(
        'Task completed → System notification'
      ),
      'com.test.notify.taskCompleted.center': booleanSetting(
        'Task completed → In-app notification center'
      ),
      'com.test.notify.taskCompleted.toast': booleanSetting('Task completed → Toast'),
    })

    // One row for the notification kind, not three separate switch rows: the one switch left
    // turns the extension itself on and off.
    await screen.findByText('Task completed')
    expect(
      screen.getAllByRole('switch').map((toggle) => toggle.getAttribute('aria-label'))
    ).toEqual(['Enable Test Ext'])

    const checkboxes = screen.getAllByRole('checkbox')
    expect(checkboxes).toHaveLength(3)
    await user.click(checkboxes[0])
    await expectSettingSaved('com.test.notify.taskCompleted.system', false)
  })
})

describe('ExtensionsSection — toggleSettingsExpand collapses panel when clicked again', () => {
  setUpExtensionsSection()

  it('toggleSettingsExpand collapses panel when clicked again', async () => {
    const user = userEvent.setup({ delay: null })
    await openSettingsOf({ 'com.test.key': { type: 'string', label: 'Key', default: 'val' } })
    await screen.findByText('Key')
    await chooseFromMenu(user, 'Test Ext', 'Hide settings')
    await waitFor(() => expect(screen.queryByText('Key')).toBeNull())
  })
})

describe('ExtensionsSection — switches to the Appearance page when Appearance is clicked', () => {
  setUpExtensionsSection()

  it('switches to the Appearance page when Appearance is clicked', async () => {
    const user = userEvent.setup({ delay: null })
    seedStore(useWorkspaceStore, {
      activeWorkspaceId: 'ws-1',
    })
    render(<SettingsPanel onClose={vi.fn()} />)
    await user.click(screen.getByText('Extensions'))
    await user.click(screen.getByText('Appearance'))
    expect(screen.getByTestId('global-settings')).toBeTruthy()
  })
})

/** The hooks every "ExtensionsSection — ActionSettingRow" describe registers. */
function setUpExtensionsSectionActionSettingRow(): void {
  setUpExtensionsSection()

  beforeEach(() => {
    api.extensionBridge.invoke.mockResolvedValue({ data: { ok: true } })
  })
}

describe('ExtensionsSection — ActionSettingRow', () => {
  setUpExtensionsSectionActionSettingRow()

  it('renders action button with label and description', async () => {
    await openActionSettings()
    expect(screen.getByText('Do Thing')).toBeTruthy()
    expect(screen.getByText('Does the thing')).toBeTruthy()
  })

  it('shows success toast when action resolves without error', async () => {
    const user = userEvent.setup({ delay: null })
    await openActionSettings()
    await user.click(screen.getByText('Do Thing'))
    await waitFor(() =>
      expect(mockDispatchNotification).toHaveBeenCalledWith({
        type: 'success',
        title: 'Do Thing',
        message: 'Done',
        key: 'extensionSettingAction',
        destination: { kind: 'settings', section: 'extensions' },
      })
    )
  })
})

describe('ExtensionsSection — ActionSettingRow — shows error toast when result contains { error }', () => {
  setUpExtensionsSectionActionSettingRow()

  it('shows error toast when result contains { error }', async () => {
    api.extensionBridge.invoke.mockResolvedValue({ error: 'DB locked' })
    await openActionSettings()
    await userEvent.setup({ delay: null }).click(screen.getByText('Do Thing'))
    await waitFor(() =>
      expect(mockDispatchNotification).toHaveBeenCalledWith({
        type: 'error',
        title: 'Do Thing',
        message: 'DB locked',
        key: 'extensionSettingAction',
        destination: { kind: 'settings', section: 'extensions' },
      })
    )
  })
})

describe('ExtensionsSection — ActionSettingRow — an action that throws', () => {
  setUpExtensionsSectionActionSettingRow()

  it('shows error toast when invoke rejects', async () => {
    api.extensionBridge.invoke.mockRejectedValue(new Error('IPC failed'))
    await openActionSettings()
    await userEvent.setup({ delay: null }).click(screen.getByText('Do Thing'))
    await waitFor(() =>
      expect(mockDispatchNotification).toHaveBeenCalledWith({
        type: 'error',
        title: 'Do Thing',
        message: 'IPC failed',
        key: 'extensionSettingAction',
        destination: { kind: 'settings', section: 'extensions' },
      })
    )
  })
})

describe('ExtensionsSection — ActionSettingRow — danger button has danger CSS class', () => {
  setUpExtensionsSectionActionSettingRow()

  it('danger button has danger CSS class', async () => {
    await openActionSettings({ danger: true })
    const btn = screen.getByText('Do Thing')
    expect(btn.className).toContain('ext-btn--danger')
  })

  it('shows warning toast when repair result has non-ok integrity', async () => {
    const user = userEvent.setup({ delay: null })
    api.extensionBridge.invoke.mockResolvedValue({ data: { integrity: 'corruption found' } })
    await openActionSettings()
    await user.click(screen.getByText('Do Thing'))
    await waitFor(() =>
      expect(mockDispatchNotification).toHaveBeenCalledWith({
        type: 'warning',
        title: 'Do Thing',
        message: 'Integrity issues — corruption found',
        key: 'extensionSettingAction',
        destination: { kind: 'settings', section: 'extensions' },
      })
    )
  })
})

describe('ExtensionsSection — ActionSettingRow — shows success toast when repair result integrity is ok', () => {
  setUpExtensionsSectionActionSettingRow()

  it('shows success toast when repair result integrity is ok', async () => {
    const user = userEvent.setup({ delay: null })
    api.extensionBridge.invoke.mockResolvedValue({ data: { integrity: 'ok' } })
    await openActionSettings()
    await user.click(screen.getByText('Do Thing'))
    await waitFor(() =>
      expect(mockDispatchNotification).toHaveBeenCalledWith({
        type: 'success',
        title: 'Do Thing',
        message: 'Done',
        key: 'extensionSettingAction',
        destination: { kind: 'settings', section: 'extensions' },
      })
    )
  })

  it('cancels action when confirm dialog is rejected', async () => {
    const user = userEvent.setup({ delay: null })
    const declined = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await openActionSettings({
      confirmMessage: 'Are you sure?',
      danger: true,
    })
    await user.click(screen.getByText('Do Thing'))
    // The handler asks before its first await, so the refusal has already been acted on.
    expect(declined).toHaveBeenCalledWith('Are you sure?')
    expect(api.extensionBridge.invoke).not.toHaveBeenCalled()
    vi.restoreAllMocks()
  })
})

describe('ExtensionsSection — ActionSettingRow — proceeds when confirm dialog is accepted', () => {
  setUpExtensionsSectionActionSettingRow()

  it('proceeds when confirm dialog is accepted', async () => {
    const user = userEvent.setup({ delay: null })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    await openActionSettings({
      confirmMessage: 'Are you sure?',
      danger: true,
    })
    await user.click(screen.getByText('Do Thing'))
    await waitFor(() => expect(api.extensionBridge.invoke).toHaveBeenCalled())
    vi.restoreAllMocks()
  })
})

describe('ExtensionsSection — shows schema description when present', () => {
  setUpExtensionsSection()

  it('shows schema description when present', async () => {
    await openSettingsOf(
      {
        'com.test.key': { type: 'string', label: 'Key', default: 'val' },
      },
      {},
      'This extension does stuff'
    )
    await screen.findByText('This extension does stuff')
  })
})

describe('ExtensionsSection — renders folder-type setting with Choose button and updates value when folder picked', () => {
  setUpExtensionsSection()

  it('renders folder-type setting with Choose button and updates value when folder picked', async () => {
    const user = userEvent.setup({ delay: null })
    api.dialog.openDirectory.mockResolvedValue({ filePath: '/my/path' })
    await openSettingsOf({
      'com.test.folder': { type: 'folder', label: 'Export Path', default: '' },
    })
    await user.click(await screen.findByText('Choose…'))
    expect(await screen.findByText('/my/path')).toBeTruthy()
    await expectSettingSaved('com.test.folder', '/my/path')
  })
})

describe('ExtensionsSection — renders number-type setting as number input', () => {
  setUpExtensionsSection()

  it('renders number-type setting as number input', async () => {
    await openSettingsOf({
      'com.test.num': { type: 'number', label: 'Count', default: 5, min: 1, max: 100 },
    })
    await screen.findByText('Count')
    const input = screen.getByDisplayValue('5') as HTMLInputElement
    expect(input.type).toBe('number')
  })
})

describe('ExtensionsSection — a refused toggle', () => {
  setUpExtensionsSection()

  it('keeps the extension enabled, and counts nothing, when the toggle is refused', async () => {
    const user = userEvent.setup({ delay: null })
    const ext = extensionOf({
      id: 'com.test',
      name: 'Test Ext',
      version: '1.0.0',
      status: 'enabled',
    })
    api.extension.list.mockResolvedValue({ extensions: [ext] })
    api.extension.toggle.mockResolvedValue({ error: 'TOGGLE_FAILED' })
    render(<SettingsPanel onClose={vi.fn()} />)
    await user.click(screen.getByText('Extensions'))
    await user.click(await screen.findByRole('switch', { name: 'Enable Test Ext' }))
    await waitFor(() => expect(api.extension.toggle).toHaveBeenCalledWith('com.test', false))
    expect(
      screen.getByRole('switch', { name: 'Enable Test Ext' }).getAttribute('aria-checked')
    ).toBe('true')
    expect(recordUse).not.toHaveBeenCalledWith('core.extensions.toggle')
  })
})

describe('ExtensionsSection — uninstall with error response shows error toast', () => {
  setUpExtensionsSection()

  it('uninstall with error response shows error toast', async () => {
    const user = userEvent.setup({ delay: null })
    const ext = extensionOf({
      id: 'com.test',
      name: 'Test Ext',
      version: '1.0.0',
      status: 'enabled',
    })
    api.extension.list.mockResolvedValue({ extensions: [ext] })
    api.extension.uninstall.mockResolvedValue({ error: 'PERM_DENIED' })
    vi.stubGlobal('confirm', vi.fn().mockReturnValue(true))
    render(<SettingsPanel onClose={vi.fn()} />)
    await user.click(screen.getByText('Extensions'))
    await chooseFromMenu(user, 'Test Ext', 'Uninstall')
    await waitFor(() =>
      expect(mockDispatchNotification).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'error' })
      )
    )
    vi.unstubAllGlobals()
  })
})

describe('ExtensionsSection — folder-type setting shows Not set placeholder when value is empty', () => {
  setUpExtensionsSection()

  it('folder-type setting shows Not set placeholder when value is empty', async () => {
    api.extension.getSettingsValues.mockResolvedValue({ values: { 'com.test.folder': '' } })
    await openSettingsOf({
      'com.test.folder': { type: 'folder', label: 'Export Path', default: '' },
    })
    await screen.findByText('Not set')
  })
})

/** Opens an extension's one menu and picks `item` from it. */
async function chooseFromMenu(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
  item: string
) {
  await user.click(await screen.findByRole('button', { name: `Actions for ${name}` }))
  await user.click(screen.getByRole('menuitem', { name: item }))
}

type SettingDefs = Awaited<
  ReturnType<ExtensionApi['getSettingsSchemas']>
>['schemas'][number]['properties']

/** Opens Extensions with one extension whose settings are `properties`, and expands them. */
async function openSettingsOf(
  properties: SettingDefs,
  values: Record<string, unknown> = {},
  description?: string
) {
  api.extension.list.mockResolvedValue({
    extensions: [extensionOf({ id: 'com.test', name: 'Test Ext', status: 'enabled' })],
  })
  api.extension.getSettingsSchemas.mockResolvedValue({
    schemas: [{ extensionId: 'com.test', label: 'Test Extension', description, properties }],
  })
  api.extension.getSettingsValues.mockResolvedValue({ values })
  const user = userEvent.setup({ delay: null })
  const view = render(<SettingsPanel onClose={vi.fn()} />)
  await user.click(screen.getByText('Extensions'))
  await chooseFromMenu(user, 'Test Ext', 'Configure')
  // expectSettingSaved jumps the save pause.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  return view
}

/** Jumps the 400 ms pause before a setting is saved, then checks what was saved. */
async function expectSettingSaved(key: string, value: unknown): Promise<void> {
  await act(() => vi.advanceTimersByTimeAsync(400))
  expect(api.extension.updateSetting).toHaveBeenCalledWith(key, value)
}

describe('ExtensionsSection — editing each kind of setting', () => {
  setUpExtensionsSection()

  it('saves a switched boolean as a boolean', async () => {
    const user = userEvent.setup({ delay: null })
    await openSettingsOf({ 'com.test.on': { type: 'boolean', label: 'On', default: true } })
    await user.click(screen.getByRole('switch', { name: 'On' }))
    await expectSettingSaved('com.test.on', false)
  })

  it('saves the option picked from an enum', async () => {
    const user = userEvent.setup({ delay: null })
    await openSettingsOf({
      'com.test.mode': { type: 'enum', label: 'Mode', default: 'fast', options: ['fast', 'safe'] },
    })
    await user.click(screen.getByText('Safe'))
    await expectSettingSaved('com.test.mode', 'safe')
  })
})

const STORED_PAGE: SettingDefs = {
  'com.test.on': { type: 'boolean', label: 'On', default: true },
  'com.test.mode': {
    type: 'enum',
    label: 'Mode',
    default: 'fast',
    options: ['fast', 'safe'],
  },
  'com.test.tags': { type: 'string', label: 'Tags', default: '' },
  'com.test.limit': { type: 'number', label: 'Limit', default: 5 },
  'com.test.notify.taskCompleted.center': {
    type: 'boolean',
    label: 'Task completed → center',
    default: true,
  },
}

const STORED_VALUES = {
  'com.test.on': false,
  'com.test.mode': 'safe',
  'com.test.tags': 'e2e-tag',
  'com.test.limit': 13,
  'com.test.notify.taskCompleted.center': false,
}

// What main stored is what a person sees on the page when it opens again, after a restart too.
describe('ExtensionsSection — a page opened on stored values', () => {
  setUpExtensionsSection()

  it('shows each stored value, not the default', async () => {
    await openSettingsOf(STORED_PAGE, STORED_VALUES)
    expect(screen.getByRole('switch', { name: 'On' }).getAttribute('aria-checked')).toBe('false')
    // The choice marks the picked option only by its class.
    expect(screen.getByRole('button', { name: 'Safe' }).className).toContain('--active')
    expect(screen.getByDisplayValue('e2e-tag')).toBeTruthy()
    expect(screen.getByDisplayValue('13')).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: 'Task completed → center' })).toHaveProperty(
      'checked',
      false
    )
  })
})

describe('ExtensionsSection — editing each kind of setting — secrets and numbers', () => {
  setUpExtensionsSection()

  it('masks a secret setting', async () => {
    await openSettingsOf({
      'com.test.token': { type: 'string', label: 'Token', default: 'abc', secret: true },
    })
    expect(screen.getByDisplayValue('abc').getAttribute('type')).toBe('password')
  })

  it('saves a number as a number, and only the last of quick edits', async () => {
    const user = userEvent.setup({ delay: null })
    await openSettingsOf({ 'com.test.n': { type: 'number', label: 'N', default: 1 } })
    const field = screen.getByDisplayValue('1')
    await user.clear(field)
    await user.type(field, '3')
    await expectSettingSaved('com.test.n', 3)
    expect(api.extension.updateSetting).toHaveBeenCalledTimes(1)
  })
})

describe('ExtensionsSection — a list setting', () => {
  setUpExtensionsSection()

  const LIST = { 'com.test.paths': { type: 'list', label: 'Paths', default: [] } }

  it('is edited in a multi-line box, one item per line', async () => {
    await openSettingsOf(LIST, { 'com.test.paths': ['src/auth/**', 'migrations/**'] })
    const box = screen.getByRole('textbox', { name: 'Paths' }) as HTMLTextAreaElement
    expect(box.tagName).toBe('TEXTAREA')
    expect(box.value).toBe('src/auth/**\nmigrations/**')
  })

  it('is saved as a list of the lines typed, blank ones dropped', async () => {
    const user = userEvent.setup({ delay: null })
    await openSettingsOf(LIST)
    await user.type(
      screen.getByRole('textbox', { name: 'Paths' }),
      'src/auth/**{Enter}{Enter}  docs/** '
    )
    await expectSettingSaved('com.test.paths', ['src/auth/**', 'docs/**'])
  })
})

describe('ExtensionsSection — settings at the edges', () => {
  setUpExtensionsSection()

  it('saves an edit still waiting when the panel closes', async () => {
    const user = userEvent.setup({ delay: null })
    const view = await openSettingsOf({
      'com.test.on': { type: 'boolean', label: 'On', default: false },
    })
    await user.click(screen.getByRole('switch', { name: 'On' }))
    view.unmount()
    expect(api.extension.updateSetting).toHaveBeenCalledWith('com.test.on', true)
  })

  it('shows an empty field for a setting with no value and no default', async () => {
    await openSettingsOf({ 'com.test.s': { type: 'string', label: 'S', default: undefined } })
    expect(screen.getByRole('textbox')).toHaveProperty('value', '')
  })

  it('keeps a folder when the picker is cancelled', async () => {
    const user = userEvent.setup({ delay: null })
    api.dialog.openDirectory.mockResolvedValue({ cancelled: true })
    await openSettingsOf(
      { 'com.test.dir': { type: 'folder', label: 'Dir', default: '/a' } },
      {
        'com.test.dir': '/a',
      }
    )
    await user.click(screen.getByText('Choose…'))
    await waitFor(() => expect(api.dialog.openDirectory).toHaveBeenCalled())
    expect(screen.getByText('/a')).toBeTruthy()
    expect(api.extension.updateSetting).not.toHaveBeenCalled()
  })
})

describe('ExtensionsSection — partial answers from main', () => {
  setUpExtensionsSection()

  it('still lists the extensions when their settings cannot be read', async () => {
    const user = userEvent.setup({ delay: null })
    api.extension.list.mockResolvedValue({
      extensions: [extensionOf({ id: 'com.test', name: 'Test Ext' })],
    })
    api.extension.getSettingsSchemas.mockRejectedValue(new Error('no'))
    api.extension.getSettingsValues.mockRejectedValue(new Error('no'))
    render(<SettingsPanel onClose={vi.fn()} />)
    await user.click(screen.getByText('Extensions'))
    expect(await screen.findByText('Test Ext')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Actions for Test Ext' }))
    expect(screen.queryByRole('menuitem', { name: 'Configure' })).toBeNull()
  })
})

describe('ExtensionsSection — partial answers from main — replaces only the extension reloaded or upgraded', () => {
  setUpExtensionsSection()

  it('replaces only the extension reloaded or upgraded', async () => {
    const user = userEvent.setup({ delay: null })
    api.extension.list.mockResolvedValue({
      extensions: [
        extensionOf({ id: 'a', name: 'Alpha', version: '1.0.0' }),
        extensionOf({ id: 'b', name: 'Beta', version: '1.0.0' }),
      ],
    })
    api.extension.reload.mockResolvedValue({
      extension: extensionOf({ id: 'a', name: 'Alpha', version: '1.1.0' }),
    })
    api.dialog.openDirectory.mockResolvedValue({ filePath: '/new' })
    api.extension.install.mockResolvedValue({
      extension: extensionOf({ id: 'b', name: 'Beta', version: '2.0.0' }),
    })
    render(<SettingsPanel onClose={vi.fn()} />)
    await user.click(screen.getByText('Extensions'))
    await screen.findByText('Alpha')
    await chooseFromMenu(user, 'Alpha', 'Reload')
    await screen.findByText('1.1.0')
    await chooseFromMenu(user, 'Beta', 'Upgrade')
    await screen.findByText('2.0.0')
    expect(screen.getAllByText(/^\d+\.\d+\.\d+$/).map((el) => el.textContent)).toEqual([
      '1.1.0',
      '2.0.0',
    ])
  })
})

describe('SettingsPanel — the Integrations section', () => {
  it('opens Integrations from its nav item', async () => {
    const user = userEvent.setup({ delay: null })
    render(<SettingsPanel onClose={vi.fn()} />)
    await user.click(screen.getByText('Integrations'))
    expect(screen.getByText('Integrations', { selector: 'h3' })).toBeTruthy()
  })
})

/** Opens the settings of an extension whose one setting is the "Do Thing" action. */
async function openActionSettings(opts: { danger?: boolean; confirmMessage?: string } = {}) {
  await openSettingsOf({
    'com.test.action': {
      type: 'action',
      label: 'Do Thing',
      description: 'Does the thing',
      channel: 'com.test:do-thing',
      default: null,
      ...opts,
    },
  })
  await screen.findByText('Do Thing')
}
