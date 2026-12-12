import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { CodeBlock } from '../src/CodeBlock'
import { inLight } from './in-light'

const TYPESCRIPT = `export function total(prices: number[]): number {
  // Sum in cents to avoid float drift.
  return prices.reduce((sum, price) => sum + price, 0)
}`

const meta = {
  title: 'Components/CodeBlock',
  component: CodeBlock,
  args: { code: TYPESCRIPT, language: 'ts' },
  decorators: [
    (Story) => (
      <div className="tmui-markdown">
        <pre>
          <Story />
        </pre>
      </div>
    ),
  ],
} satisfies Meta<typeof CodeBlock>

export default meta
type Story = StoryObj<typeof meta>

export const Highlighted: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('button', { name: 'Copy code' })).toBeInTheDocument()
    await expect(canvas.getByRole('code')).toHaveTextContent('return prices.reduce')
    // The highlighter loads after the first paint; a keyword in its own span means it has run.
    await expect(await canvas.findByText('function')).toHaveClass('hljs-keyword')
  },
}

export const NoLanguage: Story = { args: { code: 'npm ci\nnpm test', language: '' } }

export const HighlightedLight = inLight(Highlighted)
export const NoLanguageLight = inLight(NoLanguage)
