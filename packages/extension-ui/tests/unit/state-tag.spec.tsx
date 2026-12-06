import React from 'react'
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { CircleX } from 'lucide-react'
import { StateTag } from '../../src/StateTag'

describe('StateTag', () => {
  it.each(['blocking', 'attention', 'ready', 'neutral'] as const)(
    'names its %s state in words and carries it for the stylesheet',
    (state) => {
      render(<StateTag state={state} label="2 checks failing" />)
      const tag = screen.getByText('2 checks failing')
      expect(tag.getAttribute('data-state')).toBe(state)
    }
  )

  it('leads with a dot when it has no icon', () => {
    render(<StateTag state="blocking" label="Must fix" />)
    const mark = leadingMark(screen.getByText('Must fix'))
    expect(mark?.className).toBe('tmui-state-tag__dot')
    expect(mark?.getAttribute('aria-hidden')).toBe('true')
  })

  it('leads with the icon in place of the dot, hidden from assistive technology', () => {
    render(<StateTag state="blocking" label="1 failing" icon={CircleX} />)
    const mark = leadingMark(screen.getByText('1 failing'))
    expect(mark?.tagName.toLowerCase()).toBe('svg')
    expect(mark?.getAttribute('aria-hidden')).toBe('true')
  })
})

/** The dot or icon before the word. */
function leadingMark(tag: HTMLElement): Element | null {
  // eslint-disable-next-line testing-library/no-node-access -- the mark is aria-hidden: no role, name or text
  return tag.firstElementChild
}
