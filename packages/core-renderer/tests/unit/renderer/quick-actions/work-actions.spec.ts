import { describe, it, expect, beforeEach } from 'vitest'
import { buildWorkActions } from '../../../../src/quick-actions/work-actions'
import { searchActions } from '../../../../src/quick-actions/search'
import { CORE_GROUPS } from '../../../../src/quick-actions/groups'
import { useDeskSelection } from '../../../../src/components/home/desk-selection'
import { useStartWorkStore } from '../../../../src/components/home/start-work'
import { useExtensionRegistry } from '../../../../src/extensions/registry'
import { resetStore } from '../../../../../test-support/src/renderer-stores'
import type { WorkThread } from '../../../../src/home/work-threads'
import type { IssueSummary } from '../../../../../core-shared/src/types/index'

const rateLimitTask = {
  key: 't1',
  title: 'Rate limit',
  ticketKey: 'TAV-31',
  lanes: [{ repoName: 'cli', branch: 'rl' }],
} as unknown as WorkThread

const ticket = (key: string, title: string) =>
  ({ key, title, tracker: 'linear' }) as unknown as IssueSummary

beforeEach(() => {
  resetStore(useExtensionRegistry)
  useDeskSelection.setState({ selectedThreadKey: null, openThreadKey: null })
  useStartWorkStore.setState({ open: false, prefill: '' })
})

describe('buildWorkActions — tasks', () => {
  it('finds a task by typed text, and picking it opens the task on Home', async () => {
    const actions = buildWorkActions({ threads: [rateLimitTask], tickets: [] })
    const [hit] = searchActions(actions, CORE_GROUPS, 'rate')
    expect(hit.label).toBe('Rate limit')
    await hit.run()
    expect(useDeskSelection.getState().openThreadKey).toBe('t1')
    expect(useExtensionRegistry.getState().activeGlobalTabId).toBe('core.home')
  })
})

describe('buildWorkActions — tickets', () => {
  it('finds a ticket no task covers, and picking it starts work on the ticket', async () => {
    const actions = buildWorkActions({
      threads: [rateLimitTask],
      tickets: [ticket('TAV-31', 'Rate limit ticket'), ticket('TAV-40', 'Rate card')],
    })
    const hits = searchActions(actions, CORE_GROUPS, 'rate')
    expect(hits.map((hit) => hit.label)).toEqual(['Rate limit', 'Rate card'])
    await hits[1].run()
    expect(useStartWorkStore.getState()).toMatchObject({ open: true, prefill: 'TAV-40' })
  })
})
