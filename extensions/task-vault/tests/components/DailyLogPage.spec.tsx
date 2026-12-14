import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { screen, cleanup, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { installVaultBridge, task } from './helpers/bridge'
import { buttonNamed, renderDailyLog } from './helpers/daily-log'

vi.mock('../../src/utils/notify', () => ({ notify: vi.fn() }))
vi.mock('../../src/components/SmartTaskInput', () => import('./helpers/input-stubs'))
vi.mock('../../src/components/DateTimePicker', () => import('./helpers/input-stubs'))

beforeEach(() => {
  installVaultBridge()
})

afterEach(() => {
  cleanup()
})

const dayOf = (...tasks: ReturnType<typeof task>[]) => ({
  date: '2026-12-14',
  filePath: 'daily/2026-12-14.md',
  tasks,
  exists: true,
})

describe('DailyLog page: header', () => {
  it('writes the day on one line, with the tools it is given beside it', () => {
    renderDailyLog(task('t1', 'Write'), {
      log: dayOf(task('t1', 'Write')),
      isToday: true,
      tools: <button>Data tools</button>,
    })
    const header = screen.getByRole('banner')
    expect(within(header).getByRole('heading', { level: 1 }).textContent).toBe('Monday 14 December')
    expect(within(header).getByText('Today')).toBeTruthy()
    expect(within(header).getByRole('button', { name: 'Data tools' })).toBeTruthy()
  })
})

describe('DailyLog page: day meter', () => {
  it('gives the meter one segment per task in its state and counts what is done', () => {
    renderDailyLog(task('t1', 'Write'), {
      log: dayOf(
        task('t1', 'A', { status: 'done' }),
        task('t2', 'B', { status: 'blocked' }),
        task('t3', 'C'),
        task('t4', 'D'),
        task('t5', 'E')
      ),
    })
    const meter = screen.getByRole('meter', { name: '1 of 5 done' })
    const states = within(meter)
      .getAllByRole('img')
      .map((segment) => segment.getAttribute('aria-label'))
    expect(states).toEqual(['Done', 'Blocked', 'Open', 'Open', 'Open'])
    expect(screen.getByText('1 of 5 done')).toBeTruthy()
  })
})

describe('DailyLog page: composer', () => {
  it('opens the composer at the top of the list on N', async () => {
    const user = userEvent.setup()
    renderDailyLog(task('t1', 'Write'))
    expect(buttonNamed('Add to Monday 5 January')).toBeTruthy()
    await user.keyboard('n')
    expect(screen.getByLabelText('Task text')).toBeTruthy()
  })

  it('leaves N alone while a text field has focus', async () => {
    const user = userEvent.setup()
    renderDailyLog(task('t1', 'Write'))
    await user.dblClick(screen.getByText('Write'))
    await user.type(screen.getByLabelText('Task text'), 'n')
    expect(screen.getByRole('button', { name: 'Add to Monday 5 January' })).toBeTruthy()
  })
})

describe('DailyLog page: groups', () => {
  it('puts done tasks in a Done group that collapses', async () => {
    const user = userEvent.setup()
    renderDailyLog(task('t1', 'Write'), {
      log: dayOf(task('t1', 'Open one'), task('t2', 'Finished one', { status: 'done' })),
    })
    const group = buttonNamed('Done (1)')
    expect(group.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('Finished one')).toBeTruthy()
    await user.click(group)
    expect(screen.queryByText('Finished one')).toBeNull()
    expect(screen.getByText('Open one')).toBeTruthy()
  })
})

describe('DailyLog page: names the day it adds to', () => {
  it('says today on today', () => {
    renderDailyLog(task('t1', 'Write'), { log: { ...dayOf(), tasks: [] }, isToday: true })
    expect(screen.getByRole('button', { name: 'Add to today' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: "Today's page is empty" })).toBeTruthy()
  })
})

describe('DailyLog page: empty day', () => {
  it('says the page is empty and offers Add task with its key and Open inbox', () => {
    renderDailyLog(task('t1', 'Write'), { log: { ...dayOf(), tasks: [] } })
    expect(screen.getByRole('heading', { name: 'Monday 14 December is empty' })).toBeTruthy()
    expect(
      screen.getByText('Write what you plan to work on, or pull something across from the inbox.')
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: /^Add task/ }).textContent).toContain('N')
    expect(buttonNamed('Open inbox')).toBeTruthy()
  })
})
