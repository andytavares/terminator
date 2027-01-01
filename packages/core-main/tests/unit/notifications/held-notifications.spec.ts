import { queryObjects } from 'node:v8'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** Electron's Notification, which stops reporting clicks once it is garbage collected. */
const FakeNotification = vi.hoisted(
  () =>
    class FakeNotification {
      static listeners = new Map<string, () => void>()
      static isSupported(): boolean {
        return true
      }
      show(): void {}
      on(event: string, listener: () => void): void {
        FakeNotification.listeners.set(event, listener)
      }
    }
)

vi.mock('electron', () => ({
  BrowserWindow: { getAllWindows: () => [] },
  Notification: FakeNotification,
  app: { dock: null },
}))
vi.mock('electron-store', async () =>
  (await import('../../../../test-support/src/stores')).inMemoryElectronStore()
)

/** Fires an event the system notification listens for. Its own function, so no test frame keeps the
 * listener, and with it the notification, in memory. */
function fire(event: string): void {
  FakeNotification.listeners.get(event)!()
}

/** The notifications still in memory after a full garbage collection, which the count runs. */
function notificationsInMemory(): number {
  FakeNotification.listeners.clear()
  return queryObjects(FakeNotification, { format: 'count' })
}

async function showNotification(): Promise<void> {
  const { notificationManager } = await import('../../../src/notifications/notification-manager')
  notificationManager.create({ type: 'info', title: 'Bell', key: 'bell', onClick: () => {} })
}

beforeEach(() => {
  vi.resetModules()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  return () => vi.restoreAllMocks()
})

describe('a system notification that was shown', () => {
  it('stays in memory while it can still be clicked', async () => {
    await showNotification()
    expect(notificationsInMemory()).toBe(1)
  })

  it.each(['click', 'close', 'failed'])('is let go after its %s event', async (event) => {
    await showNotification()
    fire(event)
    expect(notificationsInMemory()).toBe(0)
  })
})
