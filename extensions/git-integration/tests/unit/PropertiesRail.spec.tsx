import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PropertiesRail } from '../../src/components/pr-review/PropertiesRail'
import type { PrReviewDetail } from '../../src/schemas/pr-review.schema'
import { buildPr } from './overview-fixtures'

const rail = () => within(screen.getByRole('complementary', { name: 'Pull request details' }))

beforeEach(() => {
  Object.assign(window, {
    electronAPI: { shell: { openExternal: vi.fn().mockResolvedValue(undefined) } },
  })
})

/** The value a label carries in the About this change list. */
function valueOf(label: string): string {
  const term = rail().getByText(label, { selector: 'dt' })
  return term.nextElementSibling?.textContent ?? ''
}

describe('PropertiesRail — About this change', () => {
  it('lists the signals and the details as one label and value list', () => {
    render(
      <PropertiesRail
        pr={buildPr({ headSHA: 'abc1234def5678', openedAt: '2026-10-07T12:00:00Z' })}
      />
    )
    expect(rail().getByRole('heading').textContent).toBe('About this change')
    expect(valueOf('Complexity')).toBe('+23 branchesLargest: selectSpecs +9')
    expect(valueOf('Author')).toBe('alice')
    expect(valueOf('Branch')).toContain('feature/e2e-sharding')
    expect(valueOf('Into')).toBe('main')
    expect(valueOf('Opened')).toContain('Oct 7, 2026')
    expect(valueOf('Head')).toBe('abc1234')
    expect(valueOf('Linked issues')).toBe('No linked issues')
  })

  it('says the analysis is running while insights are missing', () => {
    render(<PropertiesRail pr={buildPr({ insights: null })} />)
    expect(rail().getByText('Analysing this PR…')).toBeTruthy()
    expect(rail().queryByText('Complexity')).toBeNull()
  })

  it('carries each signal source as its tooltip', () => {
    render(<PropertiesRail pr={buildPr()} />)
    expect(rail().getAllByTitle('reading-order graph').length).toBeGreaterThan(0)
  })
})

describe('PropertiesRail — linked issues', () => {
  it('opens a linked issue in the browser rather than inside the view', () => {
    const url = 'https://linear.app/t/issue/TER-12'
    const issueRefs: PrReviewDetail['issueRefs'] = [{ ref: 'TER-12', type: 'linear', url }]
    render(<PropertiesRail pr={buildPr({ issueRefs })} />)
    const link = rail().getByRole('link', { name: 'TER-12' })
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    link.dispatchEvent(click)
    expect(click.defaultPrevented).toBe(true)
    expect(window.electronAPI.shell.openExternal).toHaveBeenCalledWith(url)
  })

  it('renders a linked issue with its ref and title', () => {
    const issueRefs = [{ ref: 'TER-12', type: 'linear', title: 'Batch the ledger' }]
    render(<PropertiesRail pr={buildPr({ issueRefs: issueRefs as PrReviewDetail['issueRefs'] })} />)
    expect(rail().getByText('TER-12')).toBeTruthy()
    expect(rail().getByText('Batch the ledger')).toBeTruthy()
    expect(rail().queryByText('No linked issues')).toBeNull()
  })

  it('copies the branch name and says so', async () => {
    const user = userEvent.setup()
    const writeText = vi.spyOn(navigator.clipboard, 'writeText')
    render(<PropertiesRail pr={buildPr()} />)
    await user.click(rail().getByRole('button', { name: 'Copy branch name' }))
    await rail().findByText('Copied')
    expect(writeText).toHaveBeenCalledWith('feature/e2e-sharding')
  })
})
