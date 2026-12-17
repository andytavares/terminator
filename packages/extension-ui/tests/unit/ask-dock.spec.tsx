import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AskDock, type AskDockProps } from '../../src/AskDock'

function dockProps(overrides: Partial<AskDockProps> = {}): AskDockProps {
  return {
    question: 'Create BoardScreen.tsx?',
    from: 'Rate limits · api-gateway/rate-limits',
    answers: [
      { number: 1, label: 'Yes' },
      { number: 2, label: 'Yes, allow edits' },
      { number: 3, label: 'No' },
    ],
    onAnswer: vi.fn(),
    onOpen: vi.fn(),
    onSnooze: vi.fn(),
    ...overrides,
  }
}

describe('AskDock', () => {
  it('is a region named by the question, with where it comes from and each numbered answer', () => {
    render(<AskDock {...dockProps()} />)
    const dock = screen.getByRole('region', { name: 'Create BoardScreen.tsx?' })
    expect(dock.textContent).toContain('Rate limits · api-gateway/rate-limits')
    expect(screen.getByRole('button', { name: '2 Yes, allow edits' })).toBeTruthy()
    expect(screen.queryByText(/more/)).toBeNull()
  })

  it('counts the other open asks as "+2 more"', () => {
    render(<AskDock {...dockProps({ moreCount: 2 })} />)
    expect(screen.getByText('+2 more')).toBeTruthy()
  })
})

describe('AskDock — keys while it has focus', () => {
  it('answers option 2 when 2 is pressed while the dock has focus', async () => {
    const props = dockProps()
    render(<AskDock {...props} />)
    const dock = screen.getByRole('region', { name: 'Create BoardScreen.tsx?' })
    dock.focus()
    expect(dock.matches(':focus')).toBe(true)
    await userEvent.keyboard('2')
    expect(props.onAnswer).toHaveBeenCalledWith(2)
  })

  it('ignores a number it offers no answer for', async () => {
    const props = dockProps()
    render(<AskDock {...props} />)
    screen.getByRole('region', { name: 'Create BoardScreen.tsx?' }).focus()
    await userEvent.keyboard('7')
    expect(props.onAnswer).not.toHaveBeenCalled()
  })
})

describe('AskDock — Esc', () => {
  it('gives focus back to where it was when Esc is pressed', async () => {
    render(
      <>
        <textarea aria-label="Terminal input" />
        <AskDock {...dockProps()} />
      </>
    )
    const terminal = screen.getByRole('textbox', { name: 'Terminal input' })
    terminal.focus()
    screen.getByRole('region', { name: 'Create BoardScreen.tsx?' }).focus()
    await userEvent.keyboard('{Escape}')
    expect(terminal.matches(':focus')).toBe(true)
  })
})

describe('AskDock — its buttons', () => {
  it('runs Open and Snooze from their buttons', async () => {
    const props = dockProps()
    render(<AskDock {...props} />)
    await userEvent.click(screen.getByRole('button', { name: 'Open' }))
    await userEvent.click(screen.getByRole('button', { name: 'Snooze' }))
    expect(props.onOpen).toHaveBeenCalledTimes(1)
    expect(props.onSnooze).toHaveBeenCalledTimes(1)
  })
})
