import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ReviewInspector } from '../../src/components/pr-review/ReviewInspector'

describe('ReviewInspector', () => {
  it('shows the notes under a Notes heading', () => {
    render(<ReviewInspector onClose={vi.fn()} notes={<div data-testid="notes-body">notes</div>} />)
    expect(screen.getByRole('heading').textContent).toBe('Notes')
    expect(screen.getByTestId('notes-body').textContent).toBe('notes')
    expect(screen.queryByRole('tab')).toBeNull()
  })

  it('calls onClose when the close button is clicked', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<ReviewInspector onClose={onClose} notes={<div />} />)
    await user.click(screen.getByRole('button', { name: 'Close inspector' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

function DrawerHarness() {
  const [open, setOpen] = React.useState(true)
  if (!open) return null
  return <ReviewInspector onClose={() => setOpen(false)} notes={<div />} />
}

describe('ReviewInspector — closes on Escape', () => {
  it('leaves the DOM when Escape is pressed', async () => {
    const user = userEvent.setup()
    render(<DrawerHarness />)
    expect(screen.getByRole('heading', { name: 'Notes' })).toBeTruthy()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('heading', { name: 'Notes' })).toBeNull()
  })
})
