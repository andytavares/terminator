import React from 'react'
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { StateGlyph } from '../../../../src/components/home/StateGlyph'
import { STATE_LABELS, TASK_STATES } from '../../../../src/home/task-state'

describe('StateGlyph', () => {
  it.each(TASK_STATES)('names the %s state for assistive technology', (state) => {
    render(<StateGlyph state={state} />)
    expect(screen.getByRole('img', { name: STATE_LABELS[state] })).toBeTruthy()
  })

  it('says a guessed ask is inferred, and draws it with a dashed outline', () => {
    render(<StateGlyph state="needs-you" inferred />)
    const glyph = screen.getByRole('img', { name: 'Needs you, inferred' })
    expect(glyph.innerHTML).toContain('stroke-dasharray=')
  })

  it('shows the state and the reason as its tooltip', () => {
    render(<StateGlyph state="needs-you" reason="#99043 checks failing" />)
    expect(screen.getByRole('img').getAttribute('data-tooltip')).toBe(
      'Needs you: #99043 checks failing'
    )
  })

  it('shows only the state as its tooltip when there is no reason', () => {
    render(<StateGlyph state="needs-you" />)
    expect(screen.getByRole('img').getAttribute('data-tooltip')).toBe('Needs you')
  })

  it('draws every state with its own shape, so none depends on colour alone', () => {
    const shapes = TASK_STATES.map((state) => {
      const { unmount } = render(<StateGlyph state={state} />)
      const markup = screen.getByRole('img').innerHTML
      unmount()
      return markup
    })
    expect(new Set(shapes).size).toBe(TASK_STATES.length)
  })
})
