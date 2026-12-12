import React from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CodeBlock } from '../../src/CodeBlock'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('CodeBlock highlighting', () => {
  it('shows the code as text before the highlighter loads', () => {
    render(<CodeBlock code="const answer = 42" language="ts" />)
    expect(screen.getByRole('code').innerHTML).toBe('const answer = 42')
  })

  it('highlights a block in a language the highlighter knows', async () => {
    render(<CodeBlock code="const answer = 42" language="ts" />)
    const code = screen.getByRole('code')
    await waitFor(() => expect(within(code).getByText('const').className).toBe('hljs-keyword'))
    expect(code.textContent).toBe('const answer = 42')
  })

  it('re-highlights when the code changes', async () => {
    const { rerender } = render(<CodeBlock code="let a" language="ts" />)
    rerender(<CodeBlock code="return a" language="ts" />)
    const code = screen.getByRole('code')
    await waitFor(() => expect(within(code).getByText('return').className).toBe('hljs-keyword'))
  })

  it('leaves a block in an unknown language as plain text', async () => {
    render(<CodeBlock code="const answer = 42" language="nonesuch" />)
    // A known block rendered after this one highlights only once the shared loader has resolved.
    render(<CodeBlock code="let ready" language="ts" />)
    const [unknown, known] = screen.getAllByRole('code')
    await waitFor(() => expect(within(known).getByText('let').className).toBe('hljs-keyword'))
    expect(unknown.innerHTML).toBe('const answer = 42')
  })
})

describe('CodeBlock copying', () => {
  it('copies exactly the code, without fence lines', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    const user = userEvent.setup()
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    render(<CodeBlock code={'npm ci\nnpm test'} language="sh" />)
    await user.click(screen.getByRole('button', { name: 'Copy code' }))
    expect(writeText).toHaveBeenCalledWith('npm ci\nnpm test')
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy()
  })

  it('does not claim a copy the clipboard refused', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'))
    const user = userEvent.setup()
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    render(<CodeBlock code="npm ci" language="sh" />)
    await user.click(screen.getByRole('button', { name: 'Copy code' }))
    await waitFor(() => expect(writeText).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: 'Copied' })).toBeNull()
  })
})
