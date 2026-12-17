import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DataTable, type DataTableColumn } from '../../src/DataTable'
import { ShareBar } from '../../src/ShareBar'

interface Fruit {
  name: string
  count: number | null
}

const COLUMNS: DataTableColumn<Fruit>[] = [
  { id: 'name', header: 'Name', sortValue: (r) => r.name, render: (r) => r.name },
  {
    id: 'count',
    header: 'Count',
    align: 'end',
    sortValue: (r) => r.count,
    render: (r) => r.count ?? '—',
  },
  { id: 'note', header: 'Note', render: () => 'ok' },
]

const GROUPS = [
  {
    id: 'a',
    summary: 'Orchard · 2 of 3',
    rows: [
      { name: 'Fig', count: 3 },
      { name: 'Apple', count: 9 },
      { name: 'Plum', count: null },
    ],
  },
  { id: 'b', rows: [{ name: 'Lime', count: 1 }] },
]

const rowNames = (): string[] =>
  screen
    .getAllByRole('row')
    .slice(1)
    .filter((row) => !row.textContent?.includes('·'))
    .map((row) => within(row).getAllByRole('cell')[0].textContent ?? '')

describe('DataTable', () => {
  it('shows a heading row for a group with a summary and none for a group without', () => {
    render(<DataTable label="Fruit" columns={COLUMNS} groups={GROUPS} rowKey={(r) => r.name} />)
    expect(screen.getAllByRole('rowheader').map((cell) => cell.textContent)).toEqual([
      'Orchard · 2 of 3',
    ])
  })

  it('orders rows inside each group by the default sort, keeping empty values last', () => {
    render(
      <DataTable
        label="Fruit"
        columns={COLUMNS}
        groups={GROUPS}
        rowKey={(r) => r.name}
        defaultSort={{ columnId: 'count', direction: 'descending' }}
      />
    )
    expect(rowNames()).toEqual(['Apple', 'Fig', 'Plum', 'Lime'])
    expect(screen.getByRole('columnheader', { name: /Count/ }).getAttribute('aria-sort')).toBe(
      'descending'
    )
  })
})

describe('DataTable — sorting', () => {
  it('sorts by a pressed header, then flips; a column without a sort has no button', async () => {
    const user = userEvent.setup()
    render(<DataTable label="Fruit" columns={COLUMNS} groups={GROUPS} rowKey={(r) => r.name} />)
    await user.click(screen.getByRole('button', { name: /Name/ }))
    expect(rowNames()).toEqual(['Apple', 'Fig', 'Plum', 'Lime'])
    await user.click(screen.getByRole('button', { name: /Name/ }))
    expect(rowNames()).toEqual(['Plum', 'Fig', 'Apple', 'Lime'])
    expect(screen.getByRole('columnheader', { name: /Name/ }).getAttribute('aria-sort')).toBe(
      'descending'
    )
    expect(screen.getByRole('columnheader', { name: /Count/ }).getAttribute('aria-sort')).toBe(
      'none'
    )
    expect(screen.queryByRole('button', { name: 'Note' })).toBeNull()
  })
})

describe('DataTable — rows', () => {
  it('opens a row on click, Enter and Space, and the rows take focus', async () => {
    const user = userEvent.setup()
    const onRowClick = vi.fn()
    render(
      <DataTable
        label="Fruit"
        columns={COLUMNS}
        groups={GROUPS}
        rowKey={(r) => r.name}
        onRowClick={onRowClick}
        selectedKey="Fig"
      />
    )
    const fig = screen.getByRole('row', { name: /Fig/ })
    expect(fig.tabIndex).toBe(0)
    expect(fig.getAttribute('aria-selected')).toBe('true')
    await user.click(fig)
    expect(fig.matches(':focus')).toBe(true)
    await user.keyboard('{Enter} a')
    expect(onRowClick).toHaveBeenCalledTimes(3)
    expect(onRowClick).toHaveBeenCalledWith({ name: 'Fig', count: 3 })
  })

  it('leaves rows out of the tab order without a row handler', () => {
    render(<DataTable label="Fruit" columns={COLUMNS} groups={GROUPS} rowKey={(r) => r.name} />)
    expect(screen.getByRole('row', { name: /Fig/ }).hasAttribute('tabindex')).toBe(false)
  })
})

const foldable = (collapsed: boolean, onToggle: () => void) => [
  { ...GROUPS[0], collapsed, onToggle },
  GROUPS[1],
]

const renderFoldable = (collapsed: boolean, onToggle: () => void = () => {}) =>
  render(
    <DataTable
      label="Fruit"
      columns={COLUMNS}
      groups={foldable(collapsed, onToggle)}
      rowKey={(r) => r.name}
    />
  )

describe('DataTable — folding groups', () => {
  it('hides a collapsed group’s rows and keeps its heading and the other groups', () => {
    renderFoldable(true)
    expect(
      screen.getByRole('button', { name: 'Orchard · 2 of 3' }).getAttribute('aria-expanded')
    ).toBe('false')
    expect(screen.queryByRole('row', { name: /Fig/ })).toBeNull()
    expect(screen.getByRole('row', { name: /Lime/ })).toBeDefined()
  })

  it('calls the group’s toggle from its fold button, which says the group is open', async () => {
    const user = userEvent.setup()
    const onToggle = vi.fn()
    renderFoldable(false, onToggle)
    const fold = screen.getByRole('button', { name: 'Orchard · 2 of 3', expanded: true })
    await user.click(fold)
    expect(onToggle).toHaveBeenCalledOnce()
    expect(screen.getByRole('row', { name: /Fig/ })).toBeDefined()
  })

  it('has no fold button on a group without a toggle', () => {
    render(<DataTable label="Fruit" columns={COLUMNS} groups={GROUPS} rowKey={(r) => r.name} />)
    expect(screen.queryByRole('button', { name: 'Orchard · 2 of 3' })).toBeNull()
  })
})

describe('ShareBar', () => {
  it('names the bar and each share for assistive technology', () => {
    render(
      <ShareBar
        label="How Notes was reached"
        shares={[
          { label: 'Click', value: 64, tone: 'accent' },
          { label: 'Menu', value: 0, tone: 'warning' },
          { label: 'Palette', value: 24, tone: 'info' },
        ]}
      />
    )
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe(
      'How Notes was reached: Click 64, Palette 24'
    )
  })
})

describe('ShareBar — sizes', () => {
  it('sizes each part by its part of the total and leaves out zero parts', () => {
    render(
      <ShareBar
        label="x"
        shares={[
          { label: 'Click', value: 3, tone: 'accent' },
          { label: 'Menu', value: 0, tone: 'warning' },
          { label: 'Palette', value: 1, tone: 'info' },
        ]}
      />
    )
    expect(screen.getByTitle('Click 3').style.width).toBe('75%')
    expect(screen.getByTitle('Palette 1').style.width).toBe('25%')
    expect(screen.queryByTitle('Menu 0')).toBeNull()
  })

  it('draws nothing when nothing was counted', () => {
    const { container } = render(
      <ShareBar label="x" shares={[{ label: 'Click', value: 0, tone: 'accent' }]} />
    )
    expect(container.innerHTML).toBe('')
  })
})
