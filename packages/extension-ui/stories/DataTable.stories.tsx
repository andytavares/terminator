import React, { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { DataTable, type DataTableColumn } from '../src/DataTable'
import { inLight } from './in-light'

interface Feature {
  name: string
  uses: number
}

const COLUMNS: DataTableColumn<Feature>[] = [
  { id: 'name', header: 'Feature', sortValue: (row) => row.name, render: (row) => row.name },
  {
    id: 'uses',
    header: 'Uses',
    align: 'end',
    sortValue: (row) => row.uses,
    render: (row) => row.uses,
  },
]

const meta = {
  title: 'Components/DataTable',
  component: DataTable<Feature>,
  args: {
    label: 'Features',
    columns: COLUMNS,
    rowKey: (row: Feature) => row.name,
    defaultSort: { columnId: 'uses', direction: 'descending' },
    groups: [
      {
        id: 'core',
        summary: 'Core · 2 of 3 used',
        rows: [
          { name: 'Home', uses: 412 },
          { name: 'Overview', uses: 0 },
          { name: 'Start work', uses: 96 },
        ],
      },
      { id: 'notepad', summary: 'Notepad · 1 of 1 used', rows: [{ name: 'Notes', uses: 88 }] },
    ],
  },
  decorators: [
    (Story) => (
      <div style={{ width: 420 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof DataTable<Feature>>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const table = within(canvasElement)
    await userEvent.click(table.getByRole('button', { name: /Feature/ }))
    await expect(table.getByRole('columnheader', { name: /Feature/ })).toHaveAttribute(
      'aria-sort',
      'ascending'
    )
  },
}
// Keeps its play: the screenshot records the state the play leaves.
export const DefaultLight: Story = { ...Default, globals: { theme: 'light' } }

export const Clickable: Story = {
  args: { onRowClick: () => {}, selectedKey: 'Notes' },
}
export const ClickableLight = inLight(Clickable)

/** A group folds from the chevron on its heading; the caller keeps which groups are folded. */
function FoldableTable(args: React.ComponentProps<typeof DataTable<Feature>>): React.JSX.Element {
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set(['notepad']))
  const toggle = (id: string): void =>
    setFolded((current) => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const groups = args.groups.map((group) => ({
    ...group,
    collapsed: folded.has(group.id),
    onToggle: () => toggle(group.id),
  }))
  return <DataTable {...args} groups={groups} />
}

export const Foldable: Story = {
  render: (args) => <FoldableTable {...args} />,
  play: async ({ canvasElement }) => {
    const table = within(canvasElement)
    await expect(table.queryByRole('row', { name: /Notes/ })).toBeNull()
    await userEvent.click(table.getByRole('button', { name: 'Core · 2 of 3 used', expanded: true }))
    await expect(table.queryByRole('row', { name: /Home/ })).toBeNull()
    await expect(
      table.getByRole('button', { name: 'Core · 2 of 3 used', expanded: false })
    ).toBeVisible()
  },
}
export const FoldableLight = inLight(Foldable)
