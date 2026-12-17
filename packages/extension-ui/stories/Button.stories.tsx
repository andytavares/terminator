import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { Check, Play, Trash2 } from 'lucide-react'
import { Button, type ButtonSize, type ButtonVariant } from '../src/Button'
import { expectCentredOnSameLine, expectInside } from './geometry'
import { inLight } from './in-light'

const meta = {
  title: 'Components/Button',
  component: Button,
  args: { children: 'Save brief', onClick: fn() },
} satisfies Meta<typeof Button>

export default meta
type Story = StoryObj<typeof meta>

const VARIANTS: ButtonVariant[] = ['primary', 'secondary', 'ghost', 'danger']

/** Paints `var(name)` on a probe and reads the colour back, as the browser resolves it. */
function resolvedColour(canvasElement: HTMLElement, name: string): string {
  const probe = document.createElement('div')
  probe.style.color = `var(${name})`
  canvasElement.append(probe)
  const colour = getComputedStyle(probe).color
  probe.remove()
  return colour
}

// The twilight accent fills the primary button (ADR 177).
export const Primary: Story = {
  args: { variant: 'primary' },
  play: async ({ canvasElement }) => {
    const style = getComputedStyle(
      within(canvasElement).getByRole('button', { name: 'Save brief' })
    )
    await expect(style.backgroundColor).toBe(resolvedColour(canvasElement, '--tm-accent'))
    await expect(style.color).toBe(resolvedColour(canvasElement, '--tm-on-accent'))
  },
}
// A secondary button sits on the raised card fill, so it reads as a button and not as loose text.
export const Secondary: Story = {
  args: { variant: 'secondary' },
  play: async ({ canvasElement }) => {
    const style = getComputedStyle(
      within(canvasElement).getByRole('button', { name: 'Save brief' })
    )
    await expect(style.backgroundColor).toBe(resolvedColour(canvasElement, '--tm-bg-card'))
  },
}
export const Ghost: Story = {
  args: { variant: 'ghost' },
  play: async ({ canvasElement }) => {
    const style = getComputedStyle(
      within(canvasElement).getByRole('button', { name: 'Save brief' })
    )
    await expect(style.backgroundColor).toBe('rgba(0, 0, 0, 0)')
  },
}
export const Danger: Story = { args: { variant: 'danger', children: 'Delete note' } }
export const Small: Story = { args: { variant: 'secondary', size: 'sm' } }
export const WithIcon: Story = { args: { variant: 'primary', icon: Check, children: 'Done' } }
export const DangerWithIcon: Story = {
  args: { variant: 'danger', icon: Trash2, children: 'Delete note' },
}

export const Disabled: Story = {
  args: { variant: 'primary', disabled: true },
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button', { name: 'Save brief' })
    // A disabled primary reads as an inert card, not a live accent button.
    const probe = document.createElement('div')
    probe.style.background = 'var(--tm-bg-card)'
    canvasElement.append(probe)
    const style = getComputedStyle(button)
    await expect(style.backgroundColor).toBe(getComputedStyle(probe).backgroundColor)
    await expect(style.opacity).toBe('1')
    probe.remove()
  },
}

export const Pressed: Story = {
  args: { variant: 'primary' },
  play: async ({ canvasElement, args }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Save brief' }))
    await expect(args.onClick).toHaveBeenCalledTimes(1)
  },
}

function shortcutRow(size: ButtonSize): Story['render'] {
  return () => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--tm-space-2)', width: 300 }}>
      <span>
        Run every check on this branch before the pull request goes up for review by the team
      </span>
      <Button variant="primary" size={size} icon={Play} shortcut="⌘↵">
        Run checks
      </Button>
    </div>
  )
}

const shortcutStaysInside: Story['play'] = async ({ canvasElement }) => {
  const button = within(canvasElement).getByRole('button', { name: /Run checks/ })
  const keyCap = button.querySelector('kbd')
  await expect(keyCap).not.toBeNull()
  const label = document.createRange()
  label.selectNodeContents(
    [...button.childNodes].find((node) => node.textContent === 'Run checks')!
  )
  await expectInside(keyCap!, button)
  await expectInside(button.querySelector('svg')!, button)
  await expectCentredOnSameLine(label, keyCap!)
  await expect(button.offsetWidth).toBeGreaterThanOrEqual(button.scrollWidth)
}

// A narrow row beside long wrapping text: the row squeezes the button, which must keep its content.
export const WithShortcut: Story = { render: shortcutRow('md'), play: shortcutStaysInside }
export const WithShortcutSmall: Story = { render: shortcutRow('sm'), play: shortcutStaysInside }

export const EveryVariantAndSize: Story = {
  render: () => (
    <div style={{ display: 'grid', gap: 'var(--tm-space-3)' }}>
      {(['md', 'sm'] as const).map((size) => (
        <div key={size} style={{ display: 'flex', gap: 'var(--tm-space-3)' }}>
          {VARIANTS.map((variant) => (
            <React.Fragment key={variant}>
              <Button variant={variant} size={size}>
                {variant}
              </Button>
              <Button variant={variant} size={size} disabled>
                {variant}
              </Button>
            </React.Fragment>
          ))}
        </div>
      ))}
    </div>
  ),
}

// Keeps its play: the accent is a theme token, so the light run checks a different fill.
export const PrimaryLight: Story = { ...Primary, globals: { theme: 'light' } }
export const SecondaryLight = inLight(Secondary)
export const GhostLight = inLight(Ghost)
export const DangerLight = inLight(Danger)
export const SmallLight = inLight(Small)
export const WithIconLight = inLight(WithIcon)
// Keeps its play: the disabled background is a theme token, so the light run checks a different colour.
export const DisabledLight: Story = { ...Disabled, globals: { theme: 'light' } }
export const EveryVariantAndSizeLight = inLight(EveryVariantAndSize)
