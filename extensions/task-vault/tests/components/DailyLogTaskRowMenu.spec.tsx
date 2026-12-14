import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { screen, cleanup, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { installVaultBridge, eventually, task, dayFromToday } from './helpers/bridge'
import { buttonNamed, renderDailyLog } from './helpers/daily-log'

vi.mock('../../src/utils/notify', () => ({ notify: vi.fn() }))
vi.mock('../../src/components/SmartTaskInput', () => import('./helpers/input-stubs'))
vi.mock('../../src/components/DateTimePicker', () => import('./helpers/input-stubs'))

let bridge: ReturnType<typeof installVaultBridge>

beforeEach(() => {
  bridge = installVaultBridge()
})

afterEach(() => {
  cleanup()
})

describe('DailyLog task row: labelled actions and the More menu', () => {
  it('shows Done and Move, and lists the rest under More with their keys', async () => {
    const user = userEvent.setup()
    renderDailyLog(task('t1', 'Write'), { onSelectTask: vi.fn() })
    expect(buttonNamed('Done')).toBeTruthy()
    expect(buttonNamed('Move')).toBeTruthy()
    await user.click(buttonNamed('More actions'))
    const items = within(screen.getByRole('menu')).getAllByRole('menuitem')
    expect(items.map((item) => item.textContent)).toEqual([
      'Add subtaskS',
      'Link to terminalL',
      'Repeat…R',
      'Mark as blocked…B',
      'Send to backlog',
      'Archive⌫',
    ])
  })
})

describe('DailyLog task row: Done and the menu', () => {
  it('completes the task from Done', async () => {
    const user = userEvent.setup()
    const { props } = renderDailyLog(task('t1', 'Write'), { onSelectTask: vi.fn() })
    await user.click(buttonNamed('Done'))
    expect(props.onTaskComplete).toHaveBeenCalledWith('t1')
  })

  it('opens the block dialog from the menu', async () => {
    const user = userEvent.setup()
    renderDailyLog(task('t1', 'Write'), { onSelectTask: vi.fn() })
    await user.click(buttonNamed('More actions'))
    await user.click(screen.getByRole('menuitem', { name: /Mark as blocked/ }))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.getByRole('dialog')).toBeTruthy()
  })
})

describe('DailyLog task row: keys while focus is inside the row', () => {
  it('opens the subtask row on S', async () => {
    const user = userEvent.setup()
    renderDailyLog(task('t1', 'Write'), { onSelectTask: vi.fn() })
    buttonNamed('Done').focus()
    expect(buttonNamed('Done').matches(':focus')).toBe(true)
    await user.keyboard('s')
    expect(screen.getByLabelText('Subtask…')).toBeTruthy()
  })

  it.each([
    ['b', 'Mark as blocked'],
    ['r', 'Repeat'],
  ])('opens a dialog on %s', async (key) => {
    const user = userEvent.setup()
    renderDailyLog(task('t1', 'Write'), { onSelectTask: vi.fn() })
    buttonNamed('Done').focus()
    await user.keyboard(key)
    expect(screen.getByRole('dialog')).toBeTruthy()
  })
})

describe('DailyLog task row: more keys while focus is inside the row', () => {
  it('opens the terminal picker on L', async () => {
    bridge = installVaultBridge({ terminal: { listSessions: vi.fn(async () => []) } })
    const user = userEvent.setup()
    renderDailyLog(task('t1', 'Write'), { onSelectTask: vi.fn() })
    buttonNamed('Done').focus()
    await user.keyboard('l')
    expect(await screen.findByText('No active terminal sessions.')).toBeTruthy()
  })

  it('archives the task on Backspace', async () => {
    const user = userEvent.setup()
    const { props } = renderDailyLog(task('t1', 'Write'), { onSelectTask: vi.fn() })
    buttonNamed('Done').focus()
    await user.keyboard('{Backspace}')
    await eventually(() => expect(props.onRefresh).toHaveBeenCalled())
    expect(bridge.calls('task-vault:vault:cancel-task')).toEqual([{ taskId: 't1' }])
  })

  it('types the letter into the subtask field instead of acting on it', async () => {
    const user = userEvent.setup()
    renderDailyLog(task('t1', 'Write'), { onSelectTask: vi.fn() })
    buttonNamed('Done').focus()
    await user.keyboard('s')
    await user.type(screen.getByLabelText('Subtask…'), 'b')
    expect(screen.getByLabelText('Subtask…')).toHaveProperty('value', 'b')
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('DailyLog task row: meta at the row end', () => {
  it('shows the project, the context in its syntax and the due date in words', () => {
    renderDailyLog(
      task('t1', 'Write', { project: 'rate-limits', context: 'deep', dueDate: dayFromToday(1) }),
      {
        onSelectTask: vi.fn(),
      }
    )
    const row = screen.getByRole('group', { name: 'Write' })
    expect(within(row).getByRole('group', { name: 'Details' }).textContent).toBe(
      'rate-limits+deepTomorrow'
    )
  })

  it('shows a blocked reason without a glyph and its check-in as meta', () => {
    renderDailyLog(
      task('t1', 'Write', {
        status: 'blocked',
        blockedReason: 'waiting',
        blockedCheckInterval: '2-day',
      }),
      { onSelectTask: vi.fn() }
    )
    expect(screen.getByRole('note', { name: 'Blocked because' }).textContent).toBe('waiting')
    expect(screen.getByText('Check in 2 days')).toBeTruthy()
  })
})
