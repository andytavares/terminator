import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'

const GROUPS: Record<string, string[]> = {
  Surfaces: ['bg-base', 'bg-surface', 'bg-elevated', 'bg-card', 'bg-card-hover', 'bg-input'],
  Text: ['text-primary', 'text-secondary', 'text-muted', 'accent-text'],
  Accent: ['accent', 'accent-hover', 'accent-dim', 'accent-glow', 'on-accent'],
  Meaning: ['danger', 'success', 'warning', 'agent'],
  Ask: ['ask', 'on-ask', 'ask-text', 'ask-dim'],
  Ink: ['ink', 'on-ink'],
  Lines: ['border', 'border-strong', 'overlay-subtle', 'overlay-soft', 'overlay', 'overlay-strong'],
  Heatmap: ['heat-0', 'heat-1', 'heat-2', 'heat-3', 'heat-4'],
  Terminal: [
    'term-bg',
    'term-fg',
    'term-cursor',
    'term-selection',
    ...['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'].flatMap((colour) => [
      `term-${colour}`,
      `term-bright-${colour}`,
    ]),
  ],
}

function Swatch({ name }: { name: string }): React.JSX.Element {
  return (
    <div style={{ display: 'grid', gap: 4, justifyItems: 'start' }}>
      <div
        style={{
          width: 72,
          height: 36,
          background: `var(--tm-${name})`,
          border: '1px solid var(--tm-border-strong)',
          borderRadius: 'var(--tm-radius-sm)',
        }}
      />
      <code style={{ fontFamily: 'var(--tm-font-mono)', fontSize: 11 }}>--tm-{name}</code>
    </div>
  )
}

function Tokens(): React.JSX.Element {
  return (
    <div style={{ display: 'grid', gap: 'var(--tm-space-5)' }}>
      {Object.entries(GROUPS).map(([group, names]) => (
        <section key={group}>
          <h3 style={{ margin: '0 0 var(--tm-space-2)', fontSize: 13 }}>{group}</h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--tm-space-4)' }}>
            {names.map((name) => (
              <Swatch key={name} name={name} />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

const meta = { title: 'Foundations/Tokens', component: Tokens } satisfies Meta<typeof Tokens>

export default meta
type Story = StoryObj<typeof meta>

const tokenValue = (name: string): string =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim()

/** Every heatmap level is a colour, no two adjacent levels alike. */
const expectDistinctHeatLevels = async (): Promise<void> => {
  const values = [0, 1, 2, 3, 4].map((level) => tokenValue(`--tm-heat-${level}`))
  for (const value of values) await expect(value).not.toBe('')
  for (let i = 1; i < values.length; i++) await expect(values[i]).not.toBe(values[i - 1])
}

export const Dark: Story = {
  play: async () => {
    await expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
    await expectDistinctHeatLevels()
  },
}

export const Light: Story = {
  globals: { theme: 'light' },
  play: async () => {
    await expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    await expectDistinctHeatLevels()
  },
}
