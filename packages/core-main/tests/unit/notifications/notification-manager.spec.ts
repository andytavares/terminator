import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockNotificationShow, mockNotificationOn, MockNotification, mockDockBounce, mockSend } =
  vi.hoisted(() => {
    const mockNotificationShow = vi.fn()
    const mockNotificationOn = vi.fn()
    const MockNotification = Object.assign(vi.fn(), { isSupported: vi.fn() })
    const mockDockBounce = vi.fn()
    const mockSend = vi.fn()
    return { mockNotificationShow, mockNotificationOn, MockNotification, mockDockBounce, mockSend }
  })

const mockWin = { isDestroyed: () => false, webContents: { send: mockSend } }
const mockDestroyedWin = { isDestroyed: () => true, webContents: { send: mockSend } }

const getAllWindows = vi.hoisted(() => vi.fn())

vi.mock('electron', () => ({
  BrowserWindow: { getAllWindows },
  Notification: MockNotification,
  app: { dock: { bounce: mockDockBounce } },
}))

vi.mock('crypto', () => ({
  randomUUID: () => 'test-uuid',
}))

vi.mock('electron-store', async () =>
  (await import('../../../../test-support/src/stores')).inMemoryElectronStore()
)

type Manager = typeof import('../../../src/notifications/notification-manager')

let notificationManager: Manager['notificationManager']
let setExtensionNotificationSettingReader: Manager['setExtensionNotificationSettingReader']
let updateGlobalSettings: typeof import('../../../src/storage/settings-store').updateGlobalSettings

function withDefaultTargets(...defaultTargets: Array<'system' | 'center' | 'toast'>): void {
  updateGlobalSettings({ notifications: { defaultTargets } })
}

function withCoreOverride(
  key: string,
  overrideTargets: Array<'system' | 'center' | 'toast'>,
  defaultTargets: Array<'system' | 'center' | 'toast'> = ['toast']
): void {
  updateGlobalSettings({ notifications: { defaultTargets, overrides: { [key]: overrideTargets } } })
}

type CreateOptions = Parameters<Manager['notificationManager']['create']>[0]

/** A notification whose click these tests do not look at, unless they pass their own. */
function create(opts: Omit<CreateOptions, 'onClick'> & Partial<CreateOptions>): string {
  return notificationManager.create({ onClick: () => {}, ...opts })
}

/** Clicks the last system notification, as the operating system reports it. */
function clickSystemNotification(): void {
  mockNotificationOn.mock.calls.find(([event]) => event === 'click')![1]()
}

// Fresh modules each test, so the settings store starts from its defaults.
beforeEach(async () => {
  vi.clearAllMocks()
  vi.resetModules()
  ;({ updateGlobalSettings } = await import('../../../src/storage/settings-store'))
  ;({ notificationManager, setExtensionNotificationSettingReader } =
    await import('../../../src/notifications/notification-manager'))
  getAllWindows.mockReturnValue([mockWin])
  MockNotification.mockImplementation(function () {
    return { show: mockNotificationShow, on: mockNotificationOn }
  })
  MockNotification.isSupported.mockReturnValue(true)
  withDefaultTargets('system', 'center', 'toast')
  // Reset the injected extension reader to its no-registration default between tests.
  setExtensionNotificationSettingReader(() => null)
})

describe('NotificationManager.create — settings-driven target resolution', () => {
  it('resolves the global default targets when the caller has no source', () => {
    withDefaultTargets('toast')
    create({ type: 'info', title: 'Hello', key: 'testKey' })
    expect(MockNotification).not.toHaveBeenCalled()
    expect(mockSend).toHaveBeenCalledWith(
      'notifications:push',
      expect.objectContaining({ targets: ['toast'] })
    )
  })

  it('prefers a per-key core override over the global default', () => {
    withCoreOverride('terminalBell', ['system'])
    create({ type: 'info', title: 'Bell rang', key: 'terminalBell' })
    expect(MockNotification).toHaveBeenCalled()
    expect(mockSend).not.toHaveBeenCalled()
  })

  it('falls back to the global default for a core key with no override', () => {
    withCoreOverride('terminalBell', ['system'], ['toast'])
    create({ type: 'info', title: 'Other event', key: 'otherEvent' })
    expect(MockNotification).not.toHaveBeenCalled()
    expect(mockSend).toHaveBeenCalledWith(
      'notifications:push',
      expect.objectContaining({ targets: ['toast'] })
    )
  })
})

describe('NotificationManager.create — extension targets', () => {
  it('resolves an extension notification via the injected reader, keyed by source+key', () => {
    const reader = vi.fn().mockReturnValue(['system'])
    setExtensionNotificationSettingReader(reader)
    create({
      type: 'info',
      title: 'From extension',
      source: 'terminator.task-vault',
      key: 'taskCompleted',
    })
    expect(reader).toHaveBeenCalledWith('terminator.task-vault', 'taskCompleted')
    expect(MockNotification).toHaveBeenCalled()
    expect(mockSend).not.toHaveBeenCalled()
  })

  it('falls back to the global default when the extension reader returns null (no settings registered)', () => {
    setExtensionNotificationSettingReader(() => null)
    withDefaultTargets('toast')
    create({
      type: 'info',
      title: 'From extension',
      source: 'terminator.task-vault',
      key: 'unregisteredKey',
    })
    expect(mockSend).toHaveBeenCalledWith(
      'notifications:push',
      expect.objectContaining({ targets: ['toast'] })
    )
  })
})

describe('NotificationManager.create — errors always toast', () => {
  it('force-includes toast for an extension error even when its settings omit it', () => {
    setExtensionNotificationSettingReader(() => ['system'])
    create({
      type: 'error',
      title: 'Ext error',
      source: 'terminator.task-vault',
      key: 'errKey',
    })
    expect(mockSend).toHaveBeenCalledWith(
      'notifications:push',
      expect.objectContaining({ targets: ['system', 'toast'] })
    )
  })
})

describe('NotificationManager.create — system notifications', () => {
  it('fires system notification when resolved targets include system', () => {
    withDefaultTargets('system')
    create({ type: 'info', title: 'Sys', key: 'sysKey' })
    expect(MockNotification).toHaveBeenCalledWith({ title: 'Sys', body: '' })
    expect(mockNotificationShow).toHaveBeenCalled()
  })

  it('does not fire system notification when resolved targets omit system', () => {
    withDefaultTargets('center', 'toast')
    create({ type: 'info', title: 'No sys', key: 'noSysKey' })
    expect(MockNotification).not.toHaveBeenCalled()
  })

  it('does not broadcast when resolved targets is only system', () => {
    withDefaultTargets('system')
    create({ type: 'info', title: 'Only sys', key: 'onlySysKey' })
    expect(mockSend).not.toHaveBeenCalled()
  })
})

describe('NotificationManager.create — persistent targets', () => {
  it('broadcasts when resolved targets includes center', () => {
    withDefaultTargets('center')
    create({ type: 'info', title: 'Center only', key: 'centerKey' })
    expect(mockSend).toHaveBeenCalledWith(
      'notifications:push',
      expect.objectContaining({ targets: ['center'] })
    )
  })
})

describe('NotificationManager.create — system support and dock', () => {
  it('skips system notification when not supported', () => {
    withDefaultTargets('system')
    MockNotification.isSupported.mockReturnValue(false)
    create({ type: 'info', title: 'No support', key: 'noSupportKey' })
    expect(mockNotificationShow).not.toHaveBeenCalled()
  })

  it('bounces dock critically on macOS when system notification fires', () => {
    withDefaultTargets('system')
    const originalPlatform = process.platform
    Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true })
    create({ type: 'info', title: 'Bounce', key: 'bounceKey' })
    expect(mockDockBounce).toHaveBeenCalledWith('critical')
    Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true })
  })
})

describe('NotificationManager.create — system notification failures and clicks', () => {
  it('logs a system notification the operating system failed to show', () => {
    withDefaultTargets('system')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    create({ type: 'info', title: 'Sys', key: 'sysFailKey' })
    const failed = mockNotificationOn.mock.calls.find((c) => c[0] === 'failed')![1]
    failed({}, 'denied by the user')
    expect(warn).toHaveBeenCalledWith(
      '[notifications] system notification failed:',
      'denied by the user'
    )
    warn.mockRestore()
  })
})

describe('NotificationManager.create — system notification clicks', () => {
  it('runs onClick and none of the actions', () => {
    withDefaultTargets('system')
    const onClick = vi.fn()
    const approve = vi.fn()
    create({
      type: 'info',
      title: 'Approve?',
      key: 'approveKey',
      actions: [{ id: 'approve', label: 'Approve', handler: approve }],
      onClick,
    })
    clickSystemNotification()
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(approve).not.toHaveBeenCalled()
  })
})

describe('NotificationManager.create — broadcast', () => {
  it('broadcasts notification to all windows on create', () => {
    create({ type: 'info', title: 'Hello', key: 'helloKey' })
    expect(mockSend).toHaveBeenCalledWith(
      'notifications:push',
      expect.objectContaining({ type: 'info', title: 'Hello' })
    )
  })

  it('skips destroyed windows during broadcast', () => {
    withDefaultTargets('center')
    getAllWindows.mockReturnValue([mockDestroyedWin])
    create({ type: 'info', title: 'Skip me', key: 'skipKey' })
    expect(mockSend).not.toHaveBeenCalled()
  })
})

describe('NotificationManager.create — serialized fields', () => {
  it('includes actions in serialized notification', () => {
    create({
      type: 'warning',
      title: 'With action',
      key: 'actionKey',
      actions: [{ id: 'go', label: 'Go', handler: vi.fn() }],
    })
    expect(mockSend).toHaveBeenCalledWith(
      'notifications:push',
      expect.objectContaining({ actions: [{ id: 'go', label: 'Go' }] })
    )
  })

  it('omits actions field when no actions provided', () => {
    create({ type: 'success', title: 'No actions', key: 'noActionsKey2' })
    const payload = mockSend.mock.calls[0][1] as { actions?: unknown }
    expect(payload.actions).toBeUndefined()
  })
})

describe('NotificationManager.create — optional fields', () => {
  it('includes optional message and source', () => {
    create({
      type: 'error',
      title: 'Err',
      message: 'Details',
      source: 'ext',
      key: 'errKey2',
    })
    expect(mockSend).toHaveBeenCalledWith(
      'notifications:push',
      expect.objectContaining({ message: 'Details', source: 'ext' })
    )
  })
})

describe('NotificationManager.list', () => {
  it('returns empty array when no notifications exist', () => {
    expect(notificationManager.list()).toEqual([])
  })

  it('returns created notifications', () => {
    create({ type: 'info', title: 'Listed', key: 'listedKey' })
    const list = notificationManager.list()
    expect(list.some((n) => n.title === 'Listed')).toBe(true)
  })

  it('does not store system-only notifications in the list', () => {
    withDefaultTargets('system')
    create({ type: 'info', title: 'Bell', key: 'bellKey' })
    const list = notificationManager.list()
    expect(list.some((n) => n.title === 'Bell')).toBe(false)
  })

  it('stores a center-only notification in the list', () => {
    withDefaultTargets('center')
    create({ type: 'info', title: 'Center', key: 'centerListKey' })
    expect(notificationManager.list().some((n) => n.title === 'Center')).toBe(true)
  })

  it('stores a toast-only notification in the list', () => {
    withDefaultTargets('toast')
    create({ type: 'info', title: 'Toast', key: 'toastListKey' })
    expect(notificationManager.list().some((n) => n.title === 'Toast')).toBe(true)
  })
})

describe('NotificationManager.dismiss', () => {
  it('removes the notification so it no longer appears in list', () => {
    const id = create({ type: 'info', title: 'To dismiss', key: 'dismissKey' })
    notificationManager.dismissNotification(id)
    expect(notificationManager.list().some((n) => n.id === id)).toBe(false)
  })
})

describe('NotificationManager.triggerAction', () => {
  it('returns UNKNOWN_NOTIFICATION for a missing id', () => {
    const result = notificationManager.triggerAction('no-such-id', 'action')
    expect(result).toEqual({ error: 'UNKNOWN_NOTIFICATION' })
  })

  it('returns UNKNOWN_ACTION when action id does not match', () => {
    const id = create({
      type: 'info',
      title: 'Has action',
      key: 'hasActionKey',
      actions: [{ id: 'real-action', label: 'Real', handler: vi.fn() }],
    })
    const result = notificationManager.triggerAction(id, 'wrong-action')
    expect(result).toEqual({ error: 'UNKNOWN_ACTION' })
  })

  it('calls the handler and returns ok:true', () => {
    const handler = vi.fn()
    const id = create({
      type: 'info',
      title: 'Actionable',
      key: 'actionableKey',
      actions: [{ id: 'do-it', label: 'Do it', handler }],
    })
    const result = notificationManager.triggerAction(id, 'do-it')
    expect(handler).toHaveBeenCalledTimes(1)
    expect(result).toEqual({ ok: true })
  })
})

describe('taking you to the thing a notification is about', () => {
  it('marks the serialized notification as clickable', () => {
    // The renderer cannot see the handler — a function does not cross IPC — so
    // the serialized row has to say whether clicking it goes anywhere.
    create({
      type: 'info',
      title: 'Due today: pay rent',
      key: 'k',
      onClick: () => {},
    })
    expect(notificationManager.list()[0].clickable).toBe(true)
  })
})

describe('taking you to the thing — the destination action', () => {
  it('does not render the destination as a button beside the real answers', () => {
    // Otherwise "Open" sits next to "Approve" and "Deny" as if it were a third
    // way of answering the question.
    create({
      type: 'warning',
      title: 'Allow this?',
      key: 'k',
      actions: [{ id: 'allow', label: 'Allow', handler: () => {} }],
      onClick: () => {},
    })
    expect(notificationManager.list()[0].actions?.map((a) => a.id)).toEqual(['allow'])
  })

  it('runs the destination when the reserved action is triggered', () => {
    const open = vi.fn()
    create({ type: 'info', title: 'Go', key: 'k', onClick: open })
    const id = notificationManager.list()[0].id
    expect(notificationManager.triggerAction(id, '__open__')).toEqual({ ok: true })
    expect(open).toHaveBeenCalled()
  })

  it('keeps the row after opening it, because looking is not deciding', () => {
    create({ type: 'info', title: 'Go', key: 'k', onClick: () => {} })
    const id = notificationManager.list()[0].id
    notificationManager.triggerAction(id, '__open__')
    expect(notificationManager.list().map((n) => n.id)).toContain(id)
  })
})

describe('acting on a notification settles it', () => {
  it('drops the record once its action has fired', () => {
    // Approve a phase and the request to approve that phase should not still be
    // sitting there. One that survives the decision it asked for teaches you to
    // dismiss without reading.
    const approve = vi.fn()
    create({
      type: 'warning',
      title: 'Approve?',
      key: 'k',
      actions: [{ id: 'approve', label: 'Approve', handler: approve }],
    })
    const id = notificationManager.list()[0].id
    notificationManager.triggerAction(id, 'approve')
    expect(approve).toHaveBeenCalled()
    expect(notificationManager.list().map((n) => n.id)).not.toContain(id)
  })
})

describe('acting on a notification settles it — repeat and unknown answers', () => {
  it('refuses a second answer to a question already answered', () => {
    const approve = vi.fn()
    create({
      type: 'warning',
      title: 'Approve?',
      key: 'k',
      actions: [{ id: 'approve', label: 'Approve', handler: approve }],
    })
    const id = notificationManager.list()[0].id
    notificationManager.triggerAction(id, 'approve')
    expect(notificationManager.triggerAction(id, 'approve')).toEqual({
      error: 'UNKNOWN_NOTIFICATION',
    })
    expect(approve).toHaveBeenCalledTimes(1)
  })

  it('says so for an action the notification never offered', () => {
    create({ type: 'info', title: 'Report', key: 'k' })
    const id = notificationManager.list()[0].id
    expect(notificationManager.triggerAction(id, 'nope')).toEqual({ error: 'UNKNOWN_ACTION' })
  })
})

describe('NotificationManager.create — running in the background', () => {
  it('shows no OS notification and bounces no Dock icon, and still lists it', async () => {
    process.env.TERMINATOR_RUN_IN_BACKGROUND = '1'
    vi.resetModules()
    const { notificationManager: background } =
      await import('../../../src/notifications/notification-manager')
    delete process.env.TERMINATOR_RUN_IN_BACKGROUND
    withDefaultTargets('system', 'center')
    background.create({ type: 'info', title: 'Task done', key: 'k', onClick: () => {} })
    expect(MockNotification).not.toHaveBeenCalled()
    expect(mockDockBounce).not.toHaveBeenCalled()
    expect(background.list().map((n) => n.title)).toEqual(['Task done'])
  })
})

describe('NotificationManager.withdraw', () => {
  it('removes the notification and tells every window it is gone', () => {
    withDefaultTargets('center')
    const id = create({ type: 'info', title: 'PR ready', key: 'claudeAlert' })
    notificationManager.withdraw(id)
    expect(notificationManager.list().map((n) => n.id)).not.toContain(id)
    expect(mockSend).toHaveBeenCalledWith('notifications:removed', id)
  })
})
