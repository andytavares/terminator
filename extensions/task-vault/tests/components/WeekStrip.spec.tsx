import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { installVaultBridge } from './helpers/bridge'

import { WeekStrip } from '../../src/components/WeekStrip'

// The day page opens on its week, so a heavy Thursday shows before you click into it.

let bridge: ReturnType<typeof installVaultBridge>

beforeEach(() => {
  bridge = installVaultBridge()
  bridge.responses['task-vault:vault:get-calendar-month'] = (payload: unknown) => {
    const { month } = payload as { month: number }
    if (month !== 12) return { days: [] }
    return {
      days: [
        { date: '2026-12-14', status: 'done', count: 3 },
        { date: '2026-12-17', status: 'open', count: 3 },
        { date: '2026-12-17', status: 'done', count: 1 },
      ],
    }
  }
})

afterEach(() => {
  cleanup()
})

describe('WeekStrip', () => {
  it("shows each day of the shown day's week with what it carries", async () => {
    render(<WeekStrip shownDate="2026-12-17" onPick={vi.fn()} />)
    const week = screen.getByRole('navigation', { name: 'This week' })
    expect(await screen.findByRole('button', { name: 'Thu 17 · 3 open' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Mon 14 · 3 done' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sun 13 · Nothing due' })).toBeTruthy()
    expect(within(week).getAllByRole('button')).toHaveLength(7)
  })

  it('marks the shown day as the current one', async () => {
    render(<WeekStrip shownDate="2026-12-17" onPick={vi.fn()} />)
    const thursday = await screen.findByRole('button', { name: 'Thu 17 · 3 open' })
    expect(thursday.getAttribute('aria-current')).toBe('date')
  })

  it('opens a day when it is picked', async () => {
    const user = userEvent.setup()
    const onPick = vi.fn()
    render(<WeekStrip shownDate="2026-12-17" onPick={onPick} />)
    await user.click(await screen.findByRole('button', { name: 'Mon 14 · 3 done' }))
    expect(onPick).toHaveBeenCalledWith('2026-12-14')
  })
})
