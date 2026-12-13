import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { within } from 'storybook/test'
import '../src/settings-fields.css'
import { expectSameTop } from './geometry'

const meta = {
  title: 'Components/Settings fields',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const FieldsInOneRow: Story = {
  render: () => (
    <div className="settings-section__row">
      <div className="settings-section__field">
        <label className="settings-section__label" htmlFor="port">
          Port
        </label>
        <input id="port" className="settings-section__input" defaultValue="8080" />
        <span className="settings-section__hint">
          The phone connects to this port on your network.
        </span>
      </div>
      <div className="settings-section__field">
        <label className="settings-section__label" htmlFor="host">
          Host
        </label>
        <input id="host" className="settings-section__input" defaultValue="0.0.0.0" />
      </div>
      <div className="settings-section__field">
        <label className="settings-section__label" htmlFor="name">
          Device name
        </label>
        <input id="name" className="settings-section__input" defaultValue="Desk" />
      </div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // The hint under Port must not push the other inputs down or up.
    await expectSameTop([
      canvas.getByRole('textbox', { name: 'Port' }),
      canvas.getByRole('textbox', { name: 'Host' }),
      canvas.getByRole('textbox', { name: 'Device name' }),
    ])
  },
}
