import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CommandMenu } from '../../src/CommandMenu'

// The parent owns the text, the keys and focus; this asserts what the list shows and reports.

const options = [
  { id: 'cmd-research', name: 'at:research', description: 'Turn a brief into a One Pager' },
  { id: 'cmd-review', name: 'at:review', description: 'Review the branch diff' },
]

function renderCommandMenu(highlight = 0, onPick = vi.fn()) {
  render(
    <CommandMenu
      id="composer-commands"
      label="Skills and commands"
      options={options}
      match="at:re"
      highlight={highlight}
      onPick={onPick}
    />
  )
  return { onPick }
}

describe('CommandMenu', () => {
  it('is a listbox named by its label, with one option per entry', () => {
    renderCommandMenu()
    const listbox = screen.getByRole('listbox', { name: 'Skills and commands' })
    expect(listbox.id).toBe('composer-commands')
    const texts = screen.getAllByRole('option').map((option) => [option.id, option.textContent])
    expect(texts).toEqual([
      ['cmd-research', '/at:researchTurn a brief into a One Pager'],
      ['cmd-review', '/at:reviewReview the branch diff'],
    ])
  })

  it('marks only the highlighted option as selected', () => {
    renderCommandMenu(1)
    const selected = screen
      .getAllByRole('option')
      .map((option) => option.getAttribute('aria-selected'))
    expect(selected).toEqual(['false', 'true'])
  })
})

describe('CommandMenu — match and pick', () => {
  it('marks the typed prefix of each name', () => {
    renderCommandMenu()
    const marked = screen.getAllByRole('mark').map((mark) => mark.textContent)
    expect(marked).toEqual(['at:re', 'at:re'])
  })

  it('marks the prefix in the name’s own case when the typed case differs', () => {
    render(
      <CommandMenu
        id="menu"
        label="Commands"
        options={options}
        match="AT:RE"
        highlight={0}
        onPick={vi.fn()}
      />
    )
    const marked = screen.getAllByRole('mark').map((mark) => mark.textContent)
    expect(marked).toEqual(['at:re', 'at:re'])
  })

  it('picks an option on mouse down, by its index', async () => {
    const { onPick } = renderCommandMenu()
    await userEvent
      .setup()
      .pointer({ keys: '[MouseLeft>]', target: screen.getAllByRole('option')[1] })
    expect(onPick.mock.calls).toEqual([[1]])
  })
})

describe('CommandMenu — empty', () => {
  it('renders nothing when there are no options', () => {
    const { container } = render(
      <CommandMenu
        id="composer-commands"
        label="Skills and commands"
        options={[]}
        match=""
        highlight={0}
        onPick={vi.fn()}
      />
    )
    expect(container.innerHTML).toBe('')
  })
})
