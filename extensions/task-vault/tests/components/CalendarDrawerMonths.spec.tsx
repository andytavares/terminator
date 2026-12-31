import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { installVaultBridge, eventually } from './helpers/bridge'

import { CalendarDrawer, statusDotClass } from '../../src/components/CalendarDrawer'
import { useVaultDataStore } from '../../src/stores/vault-data.store'
import { useVaultNavStore } from '../../src/stores/vault-nav.store'

let bridge: ReturnType<typeof installVaultBridge>

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 0, 15, 12))
  useVaultDataStore.setState({ todayLog: null })
  useVaultNavStore.setState({ viewingDate: null })
  bridge = installVaultBridge()
  bridge.responses['task-vault:vault:get-calendar-month'] = (payload: unknown) => {
    const { month } = payload as { month: number }
    if (month !== 1) return { days: [] }
    return {
      days: [
        { date: '2026-01-10', status: 'open', count: 2 },
        { date: '2026-01-10', status: 'done', count: 1 },
        { date: '2026-01-13', status: 'done', count: 3 },
        { date: '2026-01-15', status: 'open', count: 7 },
        { date: '2026-01-20', status: 'done', count: 1 },
      ],
    }
  }
  bridge.responses['task-vault:vault:get-daily'] = (payload: unknown) => {
    const { date } = payload as { date: string }
    if (date === '2026-01-10')
      return { tasks: [{ id: 'x', text: 'Late', status: 'open', dueDate: '2026-01-09' }] }
    if (date === '2026-01-11') throw new Error('offline')
    return { tasks: [] }
  }
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('CalendarDrawer months', monthTests)
describe('CalendarDrawer day marks', dayMarkTests)
describe('CalendarDrawer days', dayTests)
describe('CalendarDrawer empty days', emptyDayTests)

function monthTests() {
  it('wraps the year going back from January', async () => {
    const user = userEvent.setup()
    render(<CalendarDrawer />)
    expect(screen.getByText('January 2026')).toBeDefined()
    await user.click(screen.getByRole('button', { name: 'Previous month' }))
    expect(screen.getByText('December 2025')).toBeDefined()
    await eventually(() =>
      expect(bridge.calls('task-vault:vault:get-calendar-month')).toContainEqual({
        year: 2025,
        month: 12,
      })
    )
  })

  it('wraps the year going forward from December', async () => {
    const user = userEvent.setup()
    render(<CalendarDrawer />)
    await user.click(screen.getByRole('button', { name: 'Previous month' }))
    await user.click(screen.getByRole('button', { name: 'Next month' }))
    await user.click(screen.getByRole('button', { name: 'Next month' }))
    expect(screen.getByText('February 2026')).toBeDefined()
  })
}

function dayMarkTests() {
  it('marks overdue days and colours dots by status', async () => {
    render(<CalendarDrawer />)
    const late = await screen.findByRole('button', { name: '2026-01-10 · 2 of 3 still open' })
    expect(late.className).toContain('cal-drawer__cell--overdue')
    const done = screen.getByRole('button', { name: '2026-01-20 · 1 done' })
    expect(within(done).getByTestId('cal-dot').className).toBe('cal-dot cal-dot--done')
    expect(statusDotClass('blocked')).toBe('cal-dot cal-dot--blocked')
    expect(statusDotClass('odd')).toBe('cal-dot cal-dot--open')
  })
}

function dayTests() {
  it('loads another day into the vault and lists its tasks with due dates', async () => {
    const user = userEvent.setup()
    render(<CalendarDrawer />)
    await user.click(await screen.findByRole('button', { name: '2026-01-10 · 2 of 3 still open' }))
    await eventually(() => expect(useVaultNavStore.getState().viewingDate).toBe('2026-01-10'))
    expect(useVaultDataStore.getState().todayLog?.tasks.map((t) => t.text)).toEqual(['Late'])
    expect(await screen.findByText('Late')).toBeTruthy()
    expect(screen.getByText('2026-01-09')).toBeTruthy()
    expect(screen.getByText('Saturday 10 January')).toBeTruthy()
  })

  it('opens the chosen day in Vault', async () => {
    const user = userEvent.setup()
    render(<CalendarDrawer />)
    await user.click(await screen.findByRole('button', { name: '2026-01-10 · 2 of 3 still open' }))
    await user.click(await screen.findByRole('button', { name: 'Open in Vault' }))
    await eventually(() =>
      expect(bridge.calls('task-vault:open-panel')).toEqual([
        { date: '2026-01-10', taskId: undefined },
      ])
    )
  })
}

function emptyDayTests() {
  it('shows the week on today, counting the tasks of each day', async () => {
    render(<CalendarDrawer />)
    expect(await screen.findByText('7 open')).toBeTruthy()
    expect(screen.getAllByRole('listitem').map((row) => row.textContent)).toEqual([
      'Sun 11Nothing due',
      'Mon 12Nothing due',
      'Tue 133 done',
      'Wed 14Nothing due',
      'Thu 157 open',
      'Fri 16Nothing due',
      'Sat 17Nothing due',
    ])
  })

  it('says a day has no tasks when loading it fails', async () => {
    const user = userEvent.setup()
    render(<CalendarDrawer />)
    await user.click(await screen.findByRole('button', { name: '2026-01-11 · nothing' }))
    expect(await screen.findByText('Sunday 11 January')).toBeTruthy()
    expect(screen.getByText('No tasks')).toBeTruthy()
  })
}
