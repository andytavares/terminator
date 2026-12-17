import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import React from 'react'

describe('MobileControlToolbar', () => {
  it.each([
    ['Ctrl+C', '\x03'],
    ['Ctrl+D', '\x04'],
    ['Tab', '\t'],
    ['Esc', '\x1b'],
    ['Up', '\x1b[A'],
    ['Down', '\x1b[B'],
  ])('sends the %s key sequence when its key is pressed', async (label, sequence) => {
    const user = userEvent.setup()
    const onKey = vi.fn()
    const { MobileControlToolbar } = await import('../../../../src/components/MobileControlToolbar')
    render(<MobileControlToolbar onKey={onKey} />)
    await user.pointer({ keys: '[MouseLeft>]', target: screen.getByLabelText(label) })
    expect(onKey).toHaveBeenCalledWith(sequence)
  })
})

describe('MobileControlToolbar, the command field', () => {
  it('sends the typed command with Return, then empties the field', async () => {
    const user = userEvent.setup()
    const onKey = vi.fn()
    const { MobileControlToolbar } = await import('../../../../src/components/MobileControlToolbar')
    render(<MobileControlToolbar onKey={onKey} />)
    const field = screen.getByRole('textbox', { name: 'Type a command' })
    await user.type(field, 'npm test')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(onKey).toHaveBeenCalledWith('npm test\r')
    expect((field as HTMLInputElement).value).toBe('')
  })

  it('sends a bare Return from an empty field, to answer a prompt', async () => {
    const user = userEvent.setup()
    const onKey = vi.fn()
    const { MobileControlToolbar } = await import('../../../../src/components/MobileControlToolbar')
    render(<MobileControlToolbar onKey={onKey} />)
    await user.type(screen.getByRole('textbox', { name: 'Type a command' }), '{Enter}')
    expect(onKey).toHaveBeenCalledWith('\r')
  })
})
