import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { dispatchNotification } from '../../../../src/lib/notifications'
import type { ElectronAPI } from '../../../../../core-shared/src/electron-api/api-type'
import { electronApiOf } from '../../../../../test-support/src/electron-api'

const mockCreate = vi.fn<ElectronAPI['notifications']['create']>()

beforeEach(() => {
  mockCreate.mockReset()
  vi.stubGlobal('window', { electronAPI: electronApiOf({ notifications: { create: mockCreate } }) })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('dispatchNotification', () => {
  it('forwards the notification, its key and where it leads to window.electronAPI.notifications.create', () => {
    dispatchNotification({
      type: 'info',
      title: 'Hello',
      message: 'World',
      key: 'helloKey',
      destination: { kind: 'home' },
    })
    expect(mockCreate).toHaveBeenCalledWith({
      type: 'info',
      title: 'Hello',
      message: 'World',
      key: 'helloKey',
      destination: { kind: 'home' },
    })
  })
})
