import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HomeHandoffs } from '../../../../../src/components/handoffs/HomeHandoffs'
import { useHandoffsStore } from '../../../../../src/stores/handoffs.store'
import { useExtensionRegistry } from '../../../../../src/extensions/registry'
import { resetStore } from '../../../../../../test-support/src/renderer-stores'
import { installElectronApi } from '../../../../../../test-support/src/electron-api'
import type { Handoff } from '../../../../../../core-shared/src/schemas/handoff.schema'

const handoff = (id: string, title: string, createdAt: string): Handoff => ({
  id,
  title,
  why: 'The agent cannot merge.',
  steps: [
    {
      action: 'Review and merge the pull request',
      where: { kind: 'browser', url: 'https://example.test/pr/491' },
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
  createdAt,
  status: 'open',
  doneAt: null,
  doneBy: null,
  ticked: [],
})

const complete = vi.fn()

beforeEach(() => {
  complete.mockReset()
  installElectronApi({ handoffs: { complete } })
  resetStore(useExtensionRegistry)
  resetStore(useHandoffsStore, {
    handoffs: [
      handoff('merge', 'Merge PR #491', '2026-12-12T08:00:00.000Z'),
      handoff('backfill', 'Run the backfill', '2026-12-12T09:00:00.000Z'),
    ],
  })
})

describe('HomeHandoffs', () => {
  it('shows the next step only under the first row', () => {
    render(<HomeHandoffs />)
    expect(screen.getAllByText('Next: Review and merge the pull request')).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: 'Mark done' })).toHaveLength(1)
  })

  it('opens the first handoff on the Handoffs screen', async () => {
    render(<HomeHandoffs />)
    await userEvent.click(screen.getByRole('button', { name: 'Open' }))
    expect(useHandoffsStore.getState().focusedId).toBe('merge')
    expect(useExtensionRegistry.getState().activeGlobalTabId).toBe('core.handoffs')
  })

  it('marks the first handoff done from Home', async () => {
    render(<HomeHandoffs />)
    await userEvent.click(screen.getByRole('button', { name: 'Mark done' }))
    expect(complete).toHaveBeenCalledWith({ id: 'merge' })
  })
})
