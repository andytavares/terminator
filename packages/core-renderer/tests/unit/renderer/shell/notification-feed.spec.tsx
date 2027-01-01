import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useBridgeEvents, useNotificationFeed } from '../../../../src/shell/main-events'
import { useToastStore } from '../../../../src/stores/toast.store'
import { useNotificationStore } from '../../../../src/stores/notification.store'
import { useShownExtensionViews } from '../../../../src/stores/shown-extension-views.store'
import { useSettingsPanel } from '../../../../src/stores/settings-panel.store'
import type { AlertDestination } from '../../../../../core-shared/src/schemas/alert-destination.schema'
import {
  bridgeEvents,
  installElectronApi,
  pushedEvent,
} from '../../../../../test-support/src/electron-api'

type Pushed = Parameters<Parameters<Window['electronAPI']['notifications']['onPush']>[0]>[0]

function pushedToast(source?: string): Pushed {
  return {
    id: 'n-1',
    type: 'info',
    title: 'Moved to backlog: test',
    timestamp: 0,
    source,
    clickable: false,
    targets: ['toast'],
  } as Pushed
}

let push: ReturnType<typeof pushedEvent<[Pushed]>>
let removed: ReturnType<typeof pushedEvent<[string]>>
let opened: ReturnType<typeof pushedEvent<[AlertDestination]>>
let bridge: ReturnType<typeof bridgeEvents>
const triggerAction = vi.fn<Window['electronAPI']['notifications']['triggerAction']>()
const create = vi.fn<Window['electronAPI']['notifications']['create']>()

beforeEach(() => {
  useToastStore.setState({ toasts: [] })
  useShownExtensionViews.setState({ shown: new Map() })
  useNotificationStore.setState({ notifications: [], unreadCount: 0 })
  push = pushedEvent<[Pushed]>()
  removed = pushedEvent<[string]>()
  opened = pushedEvent<[AlertDestination]>()
  bridge = bridgeEvents()
  useSettingsPanel.setState({ section: null })
  installElectronApi({
    extensionBridge: { on: bridge.on },
    notifications: {
      list: async () => [],
      onPush: push.addListener,
      onRemoved: removed.addListener,
      onOpenDestination: opened.addListener,
      triggerAction,
      create,
    },
  })
  renderHook(() => useNotificationFeed())
})

const toastTexts = () => useToastStore.getState().toasts.map((t) => t.message)

describe('useNotificationFeed — who draws an extension toast', () => {
  it('leaves the toast to the extension whose view is on screen', () => {
    useShownExtensionViews.getState().show('terminator.task-vault:main', 'terminator.task-vault')
    push.deliver(pushedToast('terminator.task-vault'))
    expect(toastTexts()).toEqual([])
  })

  it('draws it when that view is not on screen', () => {
    useShownExtensionViews.getState().show('terminator.task-vault:main', 'terminator.task-vault')
    useShownExtensionViews.getState().hide('terminator.task-vault:main')
    push.deliver(pushedToast('terminator.task-vault'))
    expect(toastTexts()).toEqual(['Moved to backlog: test'])
  })

  it("draws another extension's toast, and the core's own", () => {
    useShownExtensionViews.getState().show('terminator.task-vault:main', 'terminator.task-vault')
    push.deliver(pushedToast('terminator.foundry'))
    push.deliver(pushedToast(undefined))
    expect(toastTexts()).toHaveLength(2)
  })
})

describe('useNotificationFeed — a notification main takes back', () => {
  it('leaves the centre', () => {
    push.deliver({ ...pushedToast(undefined), targets: ['center'] })
    removed.deliver('n-1')
    expect(useNotificationStore.getState().notifications).toEqual([])
  })
})

describe('useNotificationFeed — opening what a notification is about', () => {
  it('asks main to open it when its toast is clicked', () => {
    // Dismissed since: main answers with an error, and there is nothing left to do.
    triggerAction.mockResolvedValue({ error: 'UNKNOWN_NOTIFICATION' })
    push.deliver({ ...pushedToast(undefined), clickable: true })
    useToastStore.getState().toasts[0].onClick?.()
    expect(triggerAction).toHaveBeenCalledWith('n-1', '__open__')
    expect(toastTexts()).toEqual(['Moved to backlog: test'])
  })

  it('opens the destination main names', () => {
    opened.deliver({ kind: 'settings', section: 'extensions' })
    expect(useSettingsPanel.getState().section).toBe('extensions')
  })
})

describe('useBridgeEvents — the remote tunnel drops', () => {
  it('raises an alert that leads to the extension settings', () => {
    renderHook(() => useBridgeEvents([], () => {}))
    bridge.emit('remote:tunnel-disconnected')
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        key: 'remoteTunnelDisconnected',
        destination: { kind: 'settings', section: 'extensions' },
      })
    )
  })
})
