import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ReviewFooter } from '../../src/components/pr-review/ReviewFooter'

describe('ReviewFooter', () => {
  it('says how many files are read', () => {
    render(<ReviewFooter readCount={1} totalFiles={15} onOpenShortcuts={vi.fn()} />)
    expect(screen.getByText('1 of 15 files read')).toBeTruthy()
  })

  it('says file in the singular for a one-file pull request', () => {
    render(<ReviewFooter readCount={0} totalFiles={1} onOpenShortcuts={vi.fn()} />)
    expect(screen.getByText('0 of 1 file read')).toBeTruthy()
  })

  it('draws the read share as a progress bar', () => {
    render(<ReviewFooter readCount={3} totalFiles={12} onOpenShortcuts={vi.fn()} />)
    const bar = screen.getByRole('progressbar', { name: 'Files read' })
    expect(bar.getAttribute('aria-valuemax')).toBe('12')
    expect(bar.getAttribute('aria-valuenow')).toBe('3')
  })

  it('holds the verdict on the same line', () => {
    render(
      <ReviewFooter readCount={0} totalFiles={1} onOpenShortcuts={vi.fn()}>
        <button type="button">Approve</button>
      </ReviewFooter>
    )
    expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy()
  })

  it('opens the keyboard sheet', async () => {
    const onOpenShortcuts = vi.fn()
    render(<ReviewFooter readCount={0} totalFiles={1} onOpenShortcuts={onOpenShortcuts} />)
    await userEvent.click(screen.getByRole('button', { name: 'Keyboard shortcuts' }))
    expect(onOpenShortcuts).toHaveBeenCalledTimes(1)
  })
})
