import { describe, it, expect, vi, beforeEach } from 'vitest'
import { DEFAULT_GLOBAL_SETTINGS } from '../../../../core-shared/src/schemas/settings.schema'

type Handler = (event: unknown, payload?: unknown) => unknown
const handlers = vi.hoisted(() => new Map<string, Handler>())

function fakeFocusableWindow({ minimized = false, destroyed = false } = {}) {
  return {
    isDestroyed: () => destroyed,
    isMinimized: () => minimized,
    restore: vi.fn(),
    show: vi.fn(),
    focus: vi.fn(),
    webContents: { isDestroyed: () => destroyed, send: vi.fn() },
  }
}
const windows = vi.hoisted(() => [] as Array<ReturnType<typeof fakeFocusableWindow>>)

vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) },
  Notification: { isSupported: () => false },
  app: { dock: null },
  BrowserWindow: { getAllWindows: () => windows },
}))
vi.mock('electron-store', async () =>
  (await import('../../../../test-support/src/stores')).inMemoryElectronStore()
)

function invoke<T = unknown>(channel: string, payload?: unknown): Promise<T> {
  return Promise.resolve(handlers.get(channel)!({}, payload)) as Promise<T>
}

async function invokeCreate(payload: Record<string, unknown>): Promise<string> {
  const { id } = await invoke<{ id: string }>('notifications:create', {
    type: 'info',
    title: 'Build finished',
    key: 'buildFinished',
    ...payload,
  })
  return id
}

// The real notification manager and settings store; only Electron is faked.
beforeEach(async () => {
  vi.resetModules()
  handlers.clear()
  windows.length = 0
  const { registerNotificationHandlers } = await import('../../../src/ipc/notification.ipc')
  registerNotificationHandlers()
})

describe('notifications:create', () => {
  it('lists the notification, delivered where the settings say rather than where the caller asks', async () => {
    const id = await invokeCreate({ source: 'terminator.task-vault', targets: ['system'] })

    expect(await invoke('notifications:list')).toEqual([
      expect.objectContaining({
        id,
        type: 'info',
        title: 'Build finished',
        source: 'terminator.task-vault',
        clickable: true,
        targets: DEFAULT_GLOBAL_SETTINGS.notifications.defaultTargets,
      }),
    ])
  })
})

describe('notifications:create — refusals', () => {
  it('refuses a notification with neither a destination nor a source, which would lead nowhere', async () => {
    expect(
      await invoke('notifications:create', { type: 'info', title: 'Lost', key: 'lost' })
    ).toMatchObject({ error: 'VALIDATION_ERROR' })
    expect(await invoke('notifications:list')).toEqual([])
  })
})

describe('notifications:trigger-action', () => {
  it('opening a notification raises every live window, sends it the destination and keeps the row', async () => {
    const minimized = fakeFocusableWindow({ minimized: true })
    const destroyed = fakeFocusableWindow({ destroyed: true })
    windows.push(minimized, destroyed)
    const id = await invokeCreate({ destination: { kind: 'session', sessionId: 'ses-1' } })

    expect(
      await invoke('notifications:trigger-action', { notifId: id, actionId: '__open__' })
    ).toEqual({ ok: true })

    expect(minimized.restore).toHaveBeenCalled()
    expect(minimized.show).toHaveBeenCalled()
    expect(minimized.focus).toHaveBeenCalled()
    expect(minimized.webContents.send).toHaveBeenCalledWith('notifications:open-destination', {
      kind: 'session',
      sessionId: 'ses-1',
    })
    expect(destroyed.show).not.toHaveBeenCalled()
    expect(await invoke('notifications:list')).toEqual([expect.objectContaining({ id })])
  })
})

describe('notifications:trigger-action — an extension view', () => {
  it('opens the extension when its notification names no destination', async () => {
    const window = fakeFocusableWindow()
    windows.push(window)
    const id = await invokeCreate({ source: 'terminator.task-vault' })

    await invoke('notifications:trigger-action', { notifId: id, actionId: '__open__' })

    expect(window.webContents.send).toHaveBeenCalledWith('notifications:open-destination', {
      kind: 'extension',
      extensionId: 'terminator.task-vault',
    })
  })
})
