import { describe, it, expect, vi, beforeEach } from 'vitest'
import { closeInnermost } from '../../../../../src/components/home/use-desk-controller'
import type {
  AskHandlers,
  DeskCursor,
} from '../../../../../src/components/home/use-desk-controller'
import { useDeskSelection } from '../../../../../src/components/home/desk-selection'
import { partialFake } from '../../../../../../test-support/src/fakes'

const expanded: DeskCursor = {
  selectedId: 'a1',
  expandedId: 'a1',
  snoozingId: null,
  replying: false,
}

const handlers = () => partialFake<AskHandlers>({ collapse: vi.fn(), closeSnoozeMenu: vi.fn() })

beforeEach(() => {
  useDeskSelection.setState({ openThreadKey: null })
})

describe('Escape on Home', () => {
  it('leaves an open task page first, since Today and its opened ask are out of sight', () => {
    useDeskSelection.setState({ openThreadKey: 't1' })
    const shown = handlers()
    closeInnermost(expanded, shown)
    expect(useDeskSelection.getState().openThreadKey).toBeNull()
    expect(shown.collapse).not.toHaveBeenCalled()
  })

  it('closes the opened ask on Today, and leaves no task page to close', () => {
    const shown = handlers()
    closeInnermost(expanded, shown)
    expect(shown.collapse).toHaveBeenCalledTimes(1)
  })
})
