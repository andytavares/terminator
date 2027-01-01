import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { notify, toastPushed, type PushedNotification } from '../../src/utils/notify'
import { useExtensionToastStore } from '../../src/stores/extension-toast.store'

const invoke = vi.fn()
const triggerAction = vi.fn()
const toasts = () => useExtensionToastStore.getState().toasts

beforeEach(() => {
  vi.useFakeTimers()
  useExtensionToastStore.setState({ toasts: [] })
  vi.stubGlobal('window', {
    electronAPI: { extensionBridge: { invoke }, notifications: { triggerAction } },
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** The push the dispatcher sends back for a task-vault notification that reaches a toast. */
function pushed(overrides: Partial<PushedNotification> = {}): PushedNotification {
  return {
    id: 'n1',
    title: 'Task done',
    type: 'info',
    source: 'terminator.task-vault',
    targets: ['toast'],
    ...overrides,
  }
}

describe('notify', () => {
  it('raises the alert through the backend, with its settings key and its task', () => {
    notify('success', 'Completed: Write', { key: 'taskCompleted', taskId: 't1' })
    expect(invoke).toHaveBeenCalledWith('task-vault:notify', {
      type: 'success',
      message: 'Completed: Write',
      key: 'taskCompleted',
      taskId: 't1',
    })
    expect(toasts()).toEqual([])
  })
})

describe('toastPushed', () => {
  it("opens the notification's own target when the toast is clicked", () => {
    toastPushed(pushed({ title: 'Check in: Write', message: 'waiting' }))
    expect(toasts()).toMatchObject([{ type: 'info', message: 'Check in: Write: waiting' }])
    toasts()[0].onClick!()
    expect(triggerAction).toHaveBeenCalledWith('n1', '__open__')
  })

  it("draws nothing for a push the user's settings keep out of toasts", () => {
    toastPushed(pushed({ targets: ['center'] }))
    expect(toasts()).toEqual([])
  })

  it("draws nothing for another extension's push", () => {
    toastPushed(pushed({ source: 'terminator.git-integration' }))
    expect(toasts()).toEqual([])
  })
})
