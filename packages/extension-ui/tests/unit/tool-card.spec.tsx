import React from 'react'
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Terminal } from 'lucide-react'
import { ToolCard } from '../../src/ToolCard'

const nineLines = Array.from({ length: 9 }, (_, index) => `line ${index + 1}`).join('\n')

describe('ToolCard preview', () => {
  it('shows only the first 3 lines of a long preview, with a button to show all of them', () => {
    render(<ToolCard icon={<Terminal />} title="Ran" status="completed" preview={nineLines} />)
    expect(screen.getByText(/line 3/)).toBeTruthy()
    expect(screen.queryByText(/line 4/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Show all 9 lines' })).toBeTruthy()
  })

  it('expands a long preview to every line, and collapses it again', async () => {
    const user = userEvent.setup()
    render(<ToolCard icon={<Terminal />} title="Ran" status="completed" preview={nineLines} />)
    await user.click(screen.getByRole('button', { name: 'Show all 9 lines' }))
    expect(screen.getByText(/line 9/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Show less' }))
    expect(screen.queryByText(/line 9/)).toBeNull()
  })
})

describe('ToolCard preview length', () => {
  it('does not count the newline that ends the output as a line', () => {
    render(<ToolCard title="Ran" status="completed" preview={'one\ntwo\nthree\n'} />)
    expect(screen.queryByRole('button', { name: /Show all/ })).toBeNull()
  })

  it("shows a failed call's whole output without a click", () => {
    render(<ToolCard title="Ran" status="failed" preview={nineLines} />)
    expect(screen.getByText(/line 9/)).toBeTruthy()
  })

  it('shows a preview of 3 lines in full, with no button', () => {
    render(
      <ToolCard icon={<Terminal />} title="Ran" status="completed" preview={'a\nb\nthird line'} />
    )
    expect(screen.getByText(/third line/)).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('ToolCard header', () => {
  it.each([
    ['pending', 'Waiting'],
    ['in_progress', 'Running'],
    ['completed', 'Done'],
    ['failed', 'Failed'],
    ['cancelled', 'Cancelled'],
  ] as const)('states a %s tool call as "%s"', (status, text) => {
    render(<ToolCard icon={<Terminal />} title="Ran" status={status} />)
    expect(screen.getByText(text)).toBeTruthy()
  })

  it('names the group by its title and detail', () => {
    render(<ToolCard icon={<Terminal />} title="Ran" detail="npm test" status="completed" />)
    expect(screen.getByRole('group', { name: 'Ran npm test' })).toBeTruthy()
  })
})

describe('ToolCard folded', () => {
  it('shows only its header until the header is pressed, then its output', async () => {
    const user = userEvent.setup()
    render(<ToolCard title="Ran" detail="npm test" status="completed" preview="ok" folded />)
    const header = screen.getByRole('button', { name: /Ran npm test/ })
    expect(header.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText('ok')).toBeNull()
    await user.click(header)
    expect(header.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('ok')).toBeTruthy()
  })

  it('hides its children until unfolded', async () => {
    const user = userEvent.setup()
    render(
      <ToolCard title="ToolSearch" status="completed" folded>
        <span>Read</span>
      </ToolCard>
    )
    expect(screen.queryByText('Read')).toBeNull()
    await user.click(screen.getByRole('button', { name: /ToolSearch/ }))
    expect(screen.getByText('Read')).toBeTruthy()
  })
})

describe('ToolCard folded, when the call fails', () => {
  it('starts unfolded when the call failed, and folds on a press', async () => {
    const user = userEvent.setup()
    render(<ToolCard title="Ran" status="failed" preview="Error: boom" folded />)
    expect(screen.getByText('Error: boom')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /Ran/ }))
    expect(screen.queryByText('Error: boom')).toBeNull()
  })

  it('unfolds when a running call fails', () => {
    const { rerender } = render(
      <ToolCard title="Ran" status="in_progress" preview="Error: boom" folded />
    )
    expect(screen.queryByText('Error: boom')).toBeNull()
    rerender(<ToolCard title="Ran" status="failed" preview="Error: boom" folded />)
    expect(screen.getByText('Error: boom')).toBeTruthy()
  })
})

function classNamesOf(root: Element): string[] {
  return [root, ...root.querySelectorAll('*')].map((element) => element.getAttribute('class') ?? '')
}

describe('ToolCard card density', () => {
  it('keeps the card markup when no density is given', () => {
    render(<ToolCard icon={<Terminal />} title="Ran" detail="npm test" status="completed" />)
    expect(classNamesOf(screen.getByRole('group', { name: 'Ran npm test' }))).toEqual([
      'tmui-tool-card',
      'tmui-tool-card__header',
      'lucide lucide-terminal',
      '',
      '',
      'tmui-tool-card__title',
      'tmui-tool-card__detail',
      'tmui-chip tmui-chip--neutral',
      'lucide lucide-check',
      '',
    ])
  })
})

describe('ToolCard row density', () => {
  it('marks a done step with a check named Done, and no status chip', () => {
    render(<ToolCard density="row" title="Read" detail="src/server.ts" status="completed" />)
    expect(screen.getByRole('img', { name: 'Done' })).toBeTruthy()
    expect(screen.queryByText('Done')).toBeNull()
  })

  it.each([
    ['in_progress', 'now'],
    ['pending', 'waiting for you'],
    ['failed', 'failed'],
    ['cancelled', 'cancelled'],
  ] as const)('marks a %s step with the words "%s"', (status, text) => {
    render(<ToolCard density="row" title="Ran" detail="npm run build" status={status} />)
    expect(screen.getByText(text)).toBeTruthy()
  })
})

describe('ToolCard row density, its result', () => {
  it('says the result of a done step in words beside its check', () => {
    render(
      <ToolCard density="row" title="Ran" detail="npm test" status="completed" result="2 passed" />
    )
    expect(screen.getByText('2 passed')).toBeTruthy()
  })

  it('keeps the words of a step that has not finished', () => {
    render(
      <ToolCard density="row" title="Ran" detail="npm test" status="failed" result="2 passed" />
    )
    expect(screen.queryByText('2 passed')).toBeNull()
    expect(screen.getByText('failed')).toBeTruthy()
  })
})

describe('ToolCard row density, its line and output', () => {
  it('shows its verb and detail in a group named by both', () => {
    render(<ToolCard density="row" title="Edited" detail="src/server.ts" status="completed" />)
    const row = screen.getByRole('group', { name: 'Edited src/server.ts' })
    expect(row.className).toBe('tmui-tool-card tmui-tool-card--row')
    expect(row.textContent).toBe('Editedsrc/server.ts')
  })

  it('opens its output below the row when a folded row is pressed', async () => {
    const user = userEvent.setup()
    render(
      <ToolCard
        density="row"
        title="Ran"
        detail="npm test"
        status="completed"
        preview="2 passed"
        folded
      />
    )
    expect(screen.queryByText('2 passed')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Ran npm test, Done' }))
    expect(screen.getByText('2 passed')).toBeTruthy()
  })
})
