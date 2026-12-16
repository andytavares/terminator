import React from 'react'
import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { NeedsYou } from '../../../../../src/components/home/NeedsYou'
import { useHandoffsStore } from '../../../../../src/stores/handoffs.store'
import { resetStore } from '../../../../../../test-support/src/renderer-stores'
import type { Handoff } from '../../../../../../core-shared/src/schemas/handoff.schema'
import type { NeedsYouProps } from '../../../../../src/components/home/NeedsYou'

const handoff = (id: string, status: Handoff['status'] = 'open'): Handoff => ({
  id,
  title: `Merge PR #${id}`,
  why: 'The agent cannot merge.',
  steps: [
    {
      action: 'Merge the PR',
      where: { kind: 'browser', url: 'https://example.test/pr' },
      expect: 'It says Merged',
      ifNot: 'Tell the agent',
    },
  ],
  doneWhen: 'The PR is merged.',
  claudeSessionId: null,
  terminalId: null,
  projectDir: '/repos/api-gateway',
  workspaceName: 'api-gateway',
  branch: 'rate-limits',
  createdAt: '2026-12-12T09:00:00.000Z',
  status,
  doneAt: null,
  doneBy: null,
  ticked: [],
})

const counts = { yourMove: 0, agentsWorking: 0, waitingOnOthers: 0, failingChecks: 0 }
const quietDesk = { asks: [], now: Date.now(), counts, threads: [] } as NeedsYouProps['desk']
const cursor = { selectedId: null, expandedId: null, snoozingId: null, replying: false }

beforeEach(() => {
  resetStore(useHandoffsStore)
})

describe('Home quiet line', () => {
  it('says no session waits and counts the open handoffs when four are open', () => {
    resetStore(useHandoffsStore, {
      handoffs: [handoff('1'), handoff('2'), handoff('3'), handoff('4'), handoff('5', 'done')],
    })
    render(<NeedsYou desk={quietDesk} cursor={cursor} handlers={{} as NeedsYouProps['handlers']} />)
    expect(screen.getByText('No session needs you.')).toBeTruthy()
    expect(screen.getByText('4 handoffs to do.')).toBeTruthy()
    expect(screen.queryByText('Nothing needs you.')).toBeNull()
  })

  it('counts one open handoff in the singular in the Needs you band', () => {
    resetStore(useHandoffsStore, { handoffs: [handoff('1')] })
    render(<NeedsYou desk={quietDesk} cursor={cursor} handlers={{} as NeedsYouProps['handlers']} />)
    expect(screen.getByText('No session needs you.')).toBeTruthy()
    expect(screen.getByText('1 handoff to do.')).toBeTruthy()
  })

  it('says nothing needs you when no handoff is open', () => {
    render(<NeedsYou desk={quietDesk} cursor={cursor} handlers={{} as NeedsYouProps['handlers']} />)
    expect(screen.getByText('Nothing needs you.')).toBeTruthy()
  })
})
