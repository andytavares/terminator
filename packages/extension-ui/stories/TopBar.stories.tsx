import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { Plus } from 'lucide-react'
import { TopBar } from '../src/TopBar'
import { Button } from '../src/Button'
import { Tab, TabList, TabsRoot } from '../src/Tabs'
import { inLight } from './in-light'

const meta = {
  title: 'Components/TopBar',
  component: TopBar,
  args: {
    title: 'Home',
    onBack: fn(),
    onForward: fn(),
    canGoForward: false,
    onOpenCommand: fn(),
  },
  decorators: [
    (Story) => (
      <div style={{ width: 1100 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof TopBar>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}
export const DefaultLight = inLight(Default)

export const WithTabsAndActions: Story = {
  args: {
    tabs: (
      <TabsRoot selectedId="today" onSelect={fn()}>
        <TabList label="Home">
          <Tab id="today">Today</Tab>
          <Tab id="insights">Insights</Tab>
          <Tab id="scheduled">Scheduled</Tab>
        </TabList>
      </TabsRoot>
    ),
    actions: (
      <Button variant="primary" size="sm" icon={Plus} shortcut="⌘N">
        Start work
      </Button>
    ),
  },
  play: async ({ canvasElement, args }) => {
    const bar = within(canvasElement)
    await expect(within(bar.getByRole('banner')).getByText('Home')).toBeVisible()
    await expect(bar.getByRole('tab', { name: 'Insights' })).toBeVisible()
    await expect(bar.getByRole('button', { name: /Start work/ })).toBeVisible()
    await expect(bar.getByRole('button', { name: 'Forward' })).toBeDisabled()
    await userEvent.click(
      bar.getByRole('button', { name: /Search tasks, start work, or ask an agent/ })
    )
    await expect(args.onOpenCommand).toHaveBeenCalledOnce()
  },
}
export const WithTabsAndActionsLight = inLight(WithTabsAndActions)
