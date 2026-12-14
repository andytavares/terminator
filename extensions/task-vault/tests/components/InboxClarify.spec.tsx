import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { installVaultBridge, eventually, task } from './helpers/bridge'
import { InboxProcessor } from '../../src/components/InboxProcessor'

let bridge: ReturnType<typeof installVaultBridge>

beforeEach(() => {
  bridge = installVaultBridge()
  bridge.responses['task-vault:vault:get-inbox'] = { tasks: [] }
})

afterEach(() => cleanup())

const items = () => [task('i1', 'Look into flaky e2e'), task('i2', 'Book dentist')]

describe('InboxProcessor clarify screen', () => {
  it('shows where it is, the question and three options with their keys', () => {
    render(<InboxProcessor items={items()} onDone={vi.fn()} />)
    expect(screen.getByText('Clarifying 1 of 2')).toBeTruthy()
    expect(
      screen.getByRole('progressbar', { name: 'Clarify progress' }).getAttribute('aria-valuenow')
    ).toBe('1')
    expect(screen.getByText('Is this something to do?')).toBeTruthy()
    expect(screen.getByRole('button', { name: /^Yes, it’s a task.*Y$/ })).toBeTruthy()
    expect(
      screen.getByRole('button', { name: /^Someday\s*Keep it in the backlog for later\s*S$/ })
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: /^Trash it.*T$/ })).toBeTruthy()
  })
})

describe('InboxProcessor clarify actions', () => {
  it('goes back to the list from Back to list', async () => {
    const user = userEvent.setup()
    const onDone = vi.fn()
    render(<InboxProcessor items={items()} onDone={onDone} />)
    await user.click(screen.getByRole('button', { name: /^Back to list/ }))
    expect(onDone).toHaveBeenCalledOnce()
  })

  it('asks the two-minute question after Y', async () => {
    const user = userEvent.setup()
    render(<InboxProcessor items={items()} onDone={vi.fn()} />)
    await user.keyboard('y')
    expect(screen.getByText('Can it be done in <2 minutes?')).toBeTruthy()
  })

  it.each([
    ['s', 'someday'],
    ['t', 'trash'],
  ])('decides the item on %s', async (key, action) => {
    const user = userEvent.setup()
    render(<InboxProcessor items={items()} onDone={vi.fn()} />)
    await user.keyboard(key)
    await eventually(() =>
      expect(bridge.calls('task-vault:vault:process-inbox-item')).toEqual([
        { taskId: 'i1', action, destination: undefined, newProjectName: undefined },
      ])
    )
  })
})
