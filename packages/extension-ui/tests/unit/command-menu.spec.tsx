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

function classNamesOf(root: Element): string[] {
  return [root, ...root.querySelectorAll('*')].map((element) => element.getAttribute('class') ?? '')
}

const hintedOptions = [
  {
    id: 'cmd-research',
    name: 'at:research',
    description: 'Turn a brief into a design document',
    hint: 'brief or path',
  },
  { id: 'cmd-compact', name: 'compact', description: 'Clear history but keep a summary' },
]

function renderHintedMenu(layout?: 'line') {
  return render(
    <CommandMenu
      id="composer-commands"
      label="Skills and commands"
      options={hintedOptions}
      match=""
      highlight={0}
      onPick={vi.fn()}
      layout={layout}
    />
  )
}

describe('CommandMenu — default layout', () => {
  it('keeps its stacked markup and leaves the input hint out', () => {
    const { container } = renderHintedMenu()
    expect(screen.queryByText('brief or path')).toBeNull()
    // eslint-disable-next-line testing-library/no-node-access -- the menu's root has no role; its markup is what this test pins
    expect(classNamesOf(container.firstElementChild!)).toEqual([
      'tmui-command-menu',
      'tmui-command-menu__caption',
      'tmui-command-menu__list',
      'tmui-command-menu__option',
      'tmui-command-menu__name',
      'tmui-command-menu__description',
      'tmui-command-menu__option',
      'tmui-command-menu__name',
      'tmui-command-menu__description',
      'tmui-command-menu__footer',
      '',
      'tmui-kbd',
      'tmui-kbd',
      '',
      'tmui-kbd',
      'tmui-kbd',
      '',
      'tmui-kbd',
    ])
  })
})

describe('CommandMenu — line layout', () => {
  it('puts the name, description and input hint on one line per command', () => {
    renderHintedMenu('line')
    const texts = screen.getAllByRole('option').map((option) => option.textContent)
    expect(texts).toEqual([
      '/at:researchTurn a brief into a design documentbrief or path',
      '/compactClear history but keep a summary',
    ])
  })

  it('shows the input hint in italics', () => {
    renderHintedMenu('line')
    expect(screen.getByText('brief or path').tagName).toBe('EM')
  })

  it('keeps the key hints in its footer', () => {
    const { container } = renderHintedMenu('line')
    // eslint-disable-next-line testing-library/no-node-access -- the footer is aria-hidden, so no role or label finds it
    expect(container.querySelector('.tmui-command-menu__footer')?.textContent).toBe(
      '↑ ↓ moveTab or ↵ pickEsc close'
    )
  })
})
