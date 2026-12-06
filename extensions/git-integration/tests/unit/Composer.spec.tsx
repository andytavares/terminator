import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Composer, type ComposerProps } from '../../src/components/pr-review/Composer'

vi.mock('../../src/components/pr-review/RichContent', () => ({
  RichContent: ({ children }: { children: string }) => (
    <div data-testid="rich-content">{children}</div>
  ),
}))

/** A composer holding `value`, with its own state so typing shows. */
function ComposerHarness(props: Partial<ComposerProps> & { initial?: string }) {
  const [value, setValue] = React.useState(props.initial ?? '')
  return (
    <Composer
      value={value}
      onChange={setValue}
      onSubmit={props.onSubmit ?? vi.fn()}
      submitLabel="Comment"
      hint="Posted to the conversation"
      {...props}
    />
  )
}

describe('Composer', () => {
  it('previews nothing for an empty body', async () => {
    const user = userEvent.setup()
    render(<ComposerHarness />)
    await user.click(screen.getByRole('tab', { name: 'Preview' }))
    expect(screen.getByText('Nothing to preview.')).toBeTruthy()
  })

  it('previews the body as rich content', async () => {
    const user = userEvent.setup()
    render(<ComposerHarness />)
    await user.type(screen.getByRole('textbox'), 'Hello')
    await user.click(screen.getByRole('tab', { name: 'Preview' }))
    expect(screen.getByTestId('rich-content').textContent).toBe('Hello')
  })

  it('submits on Cmd+Enter in the text box', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<ComposerHarness initial="LGTM" onSubmit={onSubmit} />)
    await user.click(screen.getByRole('textbox'))
    await user.keyboard('{Meta>}{Enter}{/Meta}')
    expect(onSubmit).toHaveBeenCalledOnce()
  })
})

describe('Composer footer', () => {
  it('shows its footer hint', () => {
    render(<ComposerHarness />)
    expect(screen.getByText('Posted to the conversation')).toBeTruthy()
  })

  it('disables the primary button while the body is blank', () => {
    render(<ComposerHarness initial="  " />)
    expect(screen.getByRole('button', { name: 'Comment' })).toHaveProperty('disabled', true)
  })

  it('offers no Cancel where nothing can be cancelled', () => {
    render(<ComposerHarness />)
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
  })

  it('cancels from Cancel', async () => {
    const onCancel = vi.fn()
    render(<ComposerHarness onCancel={onCancel} />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledOnce()
  })

  it('shows what went wrong', () => {
    render(<ComposerHarness error="FORBIDDEN" />)
    expect(screen.getByText('FORBIDDEN')).toBeTruthy()
  })
})
