import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useHandoffsStore } from '../../../../src/stores/handoffs.store'
import { useExtensionRegistry } from '../../../../src/extensions/registry'
import { resetStore } from '../../../../../test-support/src/renderer-stores'
import { electronApiOf, pushedEvent } from '../../../../../test-support/src/electron-api'

const opened = pushedEvent<[string]>()
const tick = vi.fn(async () => ({ data: undefined as never }))

beforeEach(() => {
  resetStore(useHandoffsStore)
  tick.mockClear()
  useExtensionRegistry.setState({ activeGlobalTabId: null })
  vi.stubGlobal('window', {
    electronAPI: electronApiOf({
      handoffs: { onChanged: () => () => {}, onOpen: opened.addListener, tick },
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

  it('asks main to save the tick of one step', async () => {
    await useHandoffsStore.getState().tick('ho-7', 2, false)
    expect(tick).toHaveBeenCalledWith({ id: 'ho-7', step: 2, ticked: false })
  })
})
