import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useHandoffsStore } from '../../../../src/stores/handoffs.store'
import { useExtensionRegistry } from '../../../../src/extensions/registry'
import { resetStore } from '../../../../../test-support/src/renderer-stores'
import { electronApiOf, pushedEvent } from '../../../../../test-support/src/electron-api'

const opened = pushedEvent<[string]>()

beforeEach(() => {
  resetStore(useHandoffsStore)
  useExtensionRegistry.setState({ activeGlobalTabId: null })
  vi.stubGlobal('window', {
    electronAPI: electronApiOf({
      handoffs: { onChanged: () => () => {}, onOpen: opened.addListener },
    }),
  })
})

describe('useHandoffsStore', () => {
  it('shows the Handoffs screen focused on the handoff main asks to open', () => {
    const unsubscribe = useHandoffsStore.getState().subscribe()
    opened.deliver('ho-7')
    expect(useHandoffsStore.getState().focusedId).toBe('ho-7')
    expect(useExtensionRegistry.getState().activeGlobalTabId).toBe('core.handoffs')
    unsubscribe()
  })
})
