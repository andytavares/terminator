import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ScratchSection } from '../../../../src/components/sidebar/ScratchSection'
import { terminalSessionOf } from '../../../../../test-support/src/renderer-stores'
import type { TerminalSession } from '../../../../../core-shared/src/types/index'

const renderScratch = (session: TerminalSession) =>
  render(
    <ScratchSection
      scratch={[session]}
      sessions={new Map([[session.id, session]])}
      workItems={new Map()}
      now={0}
      onNewScratch={vi.fn()}
      activeScratchSessionId={null}
      onSelectScratchSession={vi.fn()}
    />
  )

describe('ScratchSection — an agent chat says its state in words', () => {
  it.each([
    ['working', 'Running'],
    ['idle', 'Idle'],
    ['awaiting-input', 'Needs you'],
    ['exited', 'Exited'],
  ] as const)('shows %s as the word %s beside its icon', (agentState, word) => {
    renderScratch(
      terminalSessionOf({ id: 'ses-1', projectId: 'p-1', surface: 'agent', agentState })
    )
    const chip = screen.getByRole('img', { name: word })
    expect(chip.textContent).toBe(word)
    // eslint-disable-next-line testing-library/no-node-access -- the glyph is an aria-hidden SVG with no role, name or test id
    expect(chip.querySelector(`svg[data-state="${agentState}"]`)).not.toBeNull()
  })

  it('keeps a scratch shell to the compact chip, with no word', () => {
    renderScratch(
      terminalSessionOf({
        id: 'ses-1',
        projectId: 'p-1',
        surface: 'terminal',
        agentState: 'working',
      })
    )
    expect(screen.getByRole('img', { name: 'Running' }).textContent).toBe('')
  })
})
