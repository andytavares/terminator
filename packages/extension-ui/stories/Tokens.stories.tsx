import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'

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

const MONO_SAMPLE = 'MMMMMMMMMM'
// Latin-ext and Cyrillic letters alone, in the narrow face with a proportional fallback: a letter the face
// lacks falls to serif and comes out wider, which in a terminal overflows its cell.
const EXTENDED_SAMPLE = 'ĀāŌōŠšЖжҚқ'

/** Martian Mono at width 75 advances 0.60em a character; at its default width it is 0.70em. */
export const MonoWidth: Story = {
  render: () => (
    <>
      <span style={{ fontFamily: 'var(--tm-font-mono)', fontSize: 100, whiteSpace: 'pre' }}>
        {MONO_SAMPLE}
      </span>
      <br />
      <span
        style={{ fontFamily: "'Martian Mono Narrow', serif", fontSize: 100, whiteSpace: 'pre' }}
      >
        {EXTENDED_SAMPLE}
      </span>
    </>
  ),
  play: async ({ canvasElement }) => {
    await document.fonts.load(`100px ${tokenValue('--tm-font-mono')}`, MONO_SAMPLE)
    const sample = within(canvasElement).getByText(MONO_SAMPLE)
    const advance = sample.getBoundingClientRect().width / MONO_SAMPLE.length
    await expect(advance).toBeGreaterThanOrEqual(59)
    await expect(advance).toBeLessThanOrEqual(61)
    await document.fonts.load("100px 'Martian Mono Narrow'", EXTENDED_SAMPLE)
    const extended = within(canvasElement).getByText(EXTENDED_SAMPLE)
    const extendedAdvance = extended.getBoundingClientRect().width / EXTENDED_SAMPLE.length
    await expect(extendedAdvance).toBeGreaterThanOrEqual(59)
    await expect(extendedAdvance).toBeLessThanOrEqual(61)
  },
}
