import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PushedToasts, type PushedNotice } from '../../src/PushedToasts'

/** Stands in for `notifications.onPush`: what the test delivers reaches whoever subscribed. */
function pushChannel() {
  const listeners = new Set<(n: PushedNotice) => void>()
  return {
    subscribe: (listener: (n: PushedNotice) => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    deliver: (n: PushedNotice) => act(() => listeners.forEach((listener) => listener(n))),
    listening: () => listeners.size,
  }
}

const foundryNotice = (over: Partial<PushedNotice> = {}): PushedNotice => ({
  id: 'n-1',
  clickable: true,
  type: 'warning',
  title: 'Waiting on you',
  message: 'Approve the plan',
  source: 'terminator.foundry',
  targets: ['toast'],
  ...over,
})

describe('PushedToasts', () => {
  it("draws this extension's pushed notifications that go to a toast", () => {
    const push = pushChannel()
    render(
      <PushedToasts
        source="terminator.foundry"
        subscribe={push.subscribe}
        triggerAction={vi.fn()}
      />
    )
    push.deliver(foundryNotice())
    expect(screen.getByRole('status').textContent).toContain('Waiting on you: Approve the plan')
  })

  it("ignores another extension's, and one the settings keep out of toasts", () => {
    const push = pushChannel()
    render(
      <PushedToasts
        source="terminator.foundry"
        subscribe={push.subscribe}
        triggerAction={vi.fn()}
      />
    )
    push.deliver(foundryNotice({ source: 'terminator.notepad' }))
    push.deliver(foundryNotice({ targets: ['center'] }))
    expect(screen.queryByRole('status')).toBeNull()
  })
})

describe('PushedToasts — leaving', () => {
  it('stops listening when it goes', () => {
    const push = pushChannel()
    const { unmount } = render(
      <PushedToasts
        source="terminator.foundry"
        subscribe={push.subscribe}
        triggerAction={vi.fn()}
      />
    )
    expect(push.listening()).toBe(1)
    unmount()
    expect(push.listening()).toBe(0)
  })
})

describe('PushedToasts — a click', () => {
  it('asks main to open what a clicked notification is about', async () => {
    const push = pushChannel()
    const triggerAction = vi.fn()
    render(
      <PushedToasts
        source="terminator.foundry"
        subscribe={push.subscribe}
        triggerAction={triggerAction}
      />
    )
    push.deliver(foundryNotice())
    await userEvent.click(screen.getByRole('button', { name: 'Waiting on you: Approve the plan' }))
    expect(triggerAction).toHaveBeenCalledWith('n-1', '__open__')
  })
})
