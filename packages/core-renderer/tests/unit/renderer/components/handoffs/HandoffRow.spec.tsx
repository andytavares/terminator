import React from 'react'
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { HandoffRow } from '../../../../../src/components/handoffs/HandoffRow'
import type { Handoff } from '../../../../../../core-shared/src/schemas/handoff.schema'

const HOUR_MS = 3_600_000
const hoursAgo = (hours: number) => new Date(Date.now() - hours * HOUR_MS).toISOString()

const seedScript = (overrides: Partial<Handoff>): Handoff => ({
  id: 'seed',
  title: 'Run the seed script',
  why: 'The agent cannot reach the database.',
  steps: [],
  doneWhen: 'The data is seeded.',
  claudeSessionId: null,
  terminalId: null,
  projectDir: '/repos/api-gateway',
  workspaceName: 'api-gateway',
  branch: 'rate-limits',
  createdAt: hoursAgo(30),
  status: 'open',
  doneAt: null,
  doneBy: null,
  ticked: [],
  ...overrides,
})

const showRow = (handoff: Handoff) =>
  render(
    <HandoffRow
      handoff={handoff}
      number={1}
      blockerNumber={null}
      showPlace={true}
      selected={false}
      onSelect={() => {}}
    />
  )

describe('HandoffRow', () => {
  it('shows how long an open handoff has waited since it was filed', () => {
    showRow(seedScript({}))
    expect(screen.getByText('1 d')).toBeTruthy()
  })

  it('shows when a done handoff was done, and by whom', () => {
    showRow(seedScript({ status: 'done', doneAt: hoursAgo(3), doneBy: 'operator' }))
    expect(screen.getByText('3 h')).toBeTruthy()
    expect(screen.getByText('api-gateway · rate-limits · done by you')).toBeTruthy()
  })
})
