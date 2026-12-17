import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HandoffsScreen } from '../../../../../src/components/handoffs/HandoffsScreen'
import { ToastContainer } from '../../../../../src/components/ToastContainer'
import { useHandoffsStore } from '../../../../../src/stores/handoffs.store'
import { useToastStore } from '../../../../../src/stores/toast.store'
import { useSessionStore } from '../../../../../src/stores/session.store'
import { useSessionRecordsStore } from '../../../../../src/stores/session-records.store'
import { resetStore } from '../../../../../../test-support/src/renderer-stores'
import { installElectronApi } from '../../../../../../test-support/src/electron-api'
import type { Handoff } from '../../../../../../core-shared/src/schemas/handoff.schema'

const listRecords = vi.fn()
const complete = vi.fn()
const reopen = vi.fn()

const handoff = (id: string, title: string, overrides: Partial<Handoff> = {}): Handoff => ({
  id,
  title,
  why: 'The agent cannot do it from its terminal.',
  steps: [
    {
      action: 'Open the PR',
      where: { kind: 'browser', url: 'https://example.test/pr/488' },
      expect: 'It opens',
      ifNot: 'Tell the agent',
    },
  ],
  doneWhen: 'The PR is merged.',
  claudeSessionId: null,
  terminalId: null,
  projectDir: '/repos/api-gateway',
  workspaceName: 'api-gateway',
  branch: 'rate-limits',
  createdAt: '2026-12-12T09:00:00.000Z',
  status: 'open',
  doneAt: null,
  doneBy: null,
  ticked: [],
  ...overrides,
})

const queueTitles = () =>
  within(screen.getByRole('region', { name: 'Queue' }))
    .getAllByRole('button')
    .map((row) => row.getAttribute('aria-label'))

const selectedRow = () =>
  within(screen.getByRole('region', { name: 'Queue' }))
    .getAllByRole('button')
    .find((row) => row.getAttribute('aria-current') === 'true')
    ?.getAttribute('aria-label')

const threeInOrder = () => [
  handoff('install', 'Install iron-proxy', { createdAt: '2026-12-12T07:00:00.000Z' }),
  handoff('seed', 'Run the seed script', { createdAt: '2026-12-12T08:00:00.000Z' }),
  handoff('merge', 'Merge PR #488', { createdAt: '2026-12-12T09:00:00.000Z' }),
]

beforeEach(() => {
  vi.clearAllMocks()
  listRecords.mockResolvedValue({ data: [] })
  installElectronApi({ sessionRecords: { list: listRecords }, handoffs: { complete, reopen } })
  resetStore(useHandoffsStore)
  resetStore(useToastStore)
  resetStore(useSessionStore)
  resetStore(useSessionRecordsStore)
})

describe('HandoffsScreen, the headline', () => {
  it('heads the page with the one open handoff, leaving out the done ones', () => {
    resetStore(useHandoffsStore, {
      handoffs: [
        handoff('install', 'Install iron-proxy'),
        handoff('old', 'Approve the token', { status: 'done', doneAt: '2026-12-12T07:00:00.000Z' }),
      ],
    })
    render(<HandoffsScreen />)
    expect(screen.getByRole('heading', { level: 1, name: '1 handoff waits on you.' })).toBeTruthy()
  })
})

describe('HandoffsScreen, the queue', () => {
  it('lists open handoffs in the order to do them, and counts the ones that wait on another', () => {
    resetStore(useHandoffsStore, {
      handoffs: [
        handoff('merge', 'Merge PR #488', {
          createdAt: '2026-12-12T08:00:00.000Z',
          after: ['install'],
        }),
        handoff('install', 'Install iron-proxy', { createdAt: '2026-12-12T09:00:00.000Z' }),
        handoff('old', 'Approve the token', { status: 'done', doneAt: '2026-12-12T07:00:00.000Z' }),
      ],
    })
    render(<HandoffsScreen />)
    expect(screen.getByRole('heading', { level: 1, name: '2 handoffs wait on you.' })).toBeTruthy()
    expect(screen.getByText('1 waits on another')).toBeTruthy()
    expect(queueTitles()).toEqual(['Install iron-proxy', 'Merge PR #488'])
    expect(screen.getByText('After 1')).toBeTruthy()
  })

  it('narrows the queue to the titles that contain the filter, in any case', async () => {
    resetStore(useHandoffsStore, { handoffs: threeInOrder() })
    render(<HandoffsScreen />)
    await userEvent.type(screen.getByRole('searchbox', { name: 'Filter handoffs' }), 'SEED')
    expect(queueTitles()).toEqual(['Run the seed script'])
  })
})

describe('HandoffsScreen, keys', () => {
  it('moves the selection down with J and up with K', async () => {
    const user = userEvent.setup()
    resetStore(useHandoffsStore, { handoffs: threeInOrder() })
    render(<HandoffsScreen />)
    await user.click(screen.getByRole('button', { name: 'Install iron-proxy' }))
    await user.keyboard('jj')
    expect(selectedRow()).toBe('Merge PR #488')
    await user.keyboard('k')
    expect(selectedRow()).toBe('Run the seed script')
  })

  it('leaves the selection alone when the arrows move the Arrange switch', async () => {
    const user = userEvent.setup()
    resetStore(useHandoffsStore, { handoffs: threeInOrder() })
    render(<HandoffsScreen />)
    await user.click(screen.getByRole('button', { name: 'Run the seed script' }))
    await user.click(screen.getByRole('radio', { name: 'Order' }))
    await user.keyboard('{ArrowDown}')
    expect(selectedRow()).toBe('Run the seed script')
  })
})

describe('HandoffsScreen, Z', () => {
  it('reopens the handoff E just marked done', async () => {
    const user = userEvent.setup()
    resetStore(useHandoffsStore, { handoffs: threeInOrder() })
    render(<HandoffsScreen />)
    await user.click(screen.getByRole('button', { name: 'Run the seed script' }))
    await user.keyboard('ez')
    expect(reopen).toHaveBeenCalledWith({ id: 'seed' })
  })

  it('reopens nothing when E did nothing, as on a done handoff', async () => {
    const user = userEvent.setup()
    resetStore(useHandoffsStore, {
      handoffs: [
        handoff('old', 'Approve the token', { status: 'done', doneAt: '2026-12-11T09:00:00.000Z' }),
      ],
    })
    render(<HandoffsScreen />)
    await user.click(screen.getByRole('radio', { name: /^Done/ }))
    await user.click(screen.getByRole('button', { name: 'Approve the token' }))
    await user.keyboard('ez')
    expect(reopen).not.toHaveBeenCalled()
  })
})

describe('HandoffsScreen, E', () => {
  it('marks the selected handoff done with E and selects the next one', async () => {
    const user = userEvent.setup()
    complete.mockImplementation(async ({ id }: { id: string }) => {
      const handoffs = useHandoffsStore.getState().handoffs
      useHandoffsStore.setState({
        handoffs: handoffs.map((h) => (h.id === id ? { ...h, status: 'done' as const } : h)),
      })
    })
    resetStore(useHandoffsStore, { handoffs: threeInOrder() })
    render(<HandoffsScreen />)
    await user.click(screen.getByRole('button', { name: 'Run the seed script' }))
    await user.keyboard('e')
    expect(complete).toHaveBeenCalledWith({ id: 'seed' })
    expect(queueTitles()).toEqual(['Install iron-proxy', 'Merge PR #488'])
    expect(selectedRow()).toBe('Merge PR #488')
  })
})

describe('HandoffsScreen, the filter key', () => {
  it('focuses the filter with / and takes the letters typed there as the filter, not as keys', async () => {
    const user = userEvent.setup()
    resetStore(useHandoffsStore, { handoffs: threeInOrder() })
    render(<HandoffsScreen />)
    await user.click(screen.getByRole('button', { name: 'Install iron-proxy' }))
    await user.keyboard('/')
    expect(screen.getByRole('searchbox', { name: 'Filter handoffs' }).matches(':focus')).toBe(true)
    await user.keyboard('seed')
    expect(queueTitles()).toEqual(['Run the seed script'])
    expect(complete).not.toHaveBeenCalled()
  })
})

describe('HandoffsScreen, undo', () => {
  it('says which handoff was marked done, and Undo in the toast reopens it', async () => {
    const user = userEvent.setup()
    resetStore(useHandoffsStore, { handoffs: threeInOrder() })
    render(
      <>
        <HandoffsScreen />
        <ToastContainer />
      </>
    )
    await user.click(screen.getByRole('button', { name: /^Mark done/ }))
    expect(screen.getByText('Marked done: Install iron-proxy')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(reopen).toHaveBeenCalledWith({ id: 'install' })
  })
})

describe('HandoffsScreen, a handoff that waits on another', () => {
  it('shows what it waits on and offers no Mark done', async () => {
    const user = userEvent.setup()
    resetStore(useHandoffsStore, {
      handoffs: [
        handoff('install', 'Install iron-proxy', { createdAt: '2026-12-12T07:00:00.000Z' }),
        handoff('merge', 'Merge PR #488', { after: ['install'] }),
      ],
    })
    render(<HandoffsScreen />)
    await user.click(screen.getByRole('button', { name: 'Merge PR #488' }))
    expect(screen.getByText('Waits on: Install iron-proxy')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Mark done/ })).toBeNull()
  })
})

describe('HandoffsScreen, Done', () => {
  it('counts the handoffs done in the last 30 days and lists them newest first', async () => {
    const now = Date.now()
    const daysAgo = (days: number) => new Date(now - days * 86_400_000).toISOString()
    resetStore(useHandoffsStore, {
      handoffs: [
        handoff('install', 'Install iron-proxy'),
        handoff('old', 'Approve the token', { status: 'done', doneAt: daysAgo(2) }),
        handoff('new', 'Merge PR 487', { status: 'done', doneAt: daysAgo(1) }),
        handoff('ancient', 'Rotate the key', { status: 'done', doneAt: daysAgo(40) }),
      ],
    })
    render(<HandoffsScreen />)
    await userEvent.click(screen.getByRole('radio', { name: 'Done 3' }))
    expect(screen.getByText('2 done in the last 30 days')).toBeTruthy()
    expect(queueTitles()).toEqual(['Merge PR 487', 'Approve the token', 'Rotate the key'])
  })
})

describe('HandoffsScreen, the focused handoff', () => {
  it('selects the first handoff when the focused one is done', () => {
    resetStore(useHandoffsStore, {
      focusedId: 'old',
      handoffs: [
        handoff('install', 'Install iron-proxy'),
        handoff('old', 'Approve the token', { status: 'done', doneAt: '2026-12-12T07:00:00.000Z' }),
      ],
    })
    render(<HandoffsScreen />)
    expect(selectedRow()).toBe('Install iron-proxy')
  })

  it('forgets the focused handoff when the screen closes, so the next focus opens it', () => {
    resetStore(useHandoffsStore, {
      focusedId: 'install',
      handoffs: [handoff('install', 'Install')],
    })
    const { unmount } = render(<HandoffsScreen />)
    unmount()
    expect(useHandoffsStore.getState().focusedId).toBeNull()
  })
})

describe('HandoffsScreen, empty', () => {
  it('says there is nothing to do and offers the done ones', async () => {
    resetStore(useHandoffsStore, {
      handoffs: [handoff('old', 'Approve the token', { status: 'done', doneAt: null })],
    })
    render(<HandoffsScreen />)
    expect(screen.getByRole('heading', { level: 1, name: 'Nothing waits on you.' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'No handoffs to do' })).toBeNull()
    expect(screen.getByText('Example')).toBeTruthy()
    expect(screen.queryByRole('radio', { name: 'Order' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Show done (1)' }))
    expect(queueTitles()).toEqual(['Approve the token'])
  })
})

describe('HandoffsScreen, By session', () => {
  it('heads each group with its session, named by workspace and branch or else the folder', async () => {
    resetStore(useHandoffsStore, {
      handoffs: [
        handoff('install', 'Install iron-proxy', { claudeSessionId: 'claude-1' }),
        handoff('seed', 'Run the seed script', {
          projectDir: '/repos/storefront',
          workspaceName: null,
          branch: null,
        }),
      ],
    })
    render(<HandoffsScreen />)
    await userEvent.click(screen.getByRole('radio', { name: 'By session' }))
    const queue = screen.getByRole('region', { name: 'Queue' })
    const headings = within(queue)
      .getAllByRole('heading', { level: 3 })
      .map((h) => h.textContent)
    expect(headings).toEqual(['api-gateway · rate-limits 1', '/repos/storefront 1'])
  })
})

describe('HandoffsScreen, C', () => {
  it('copies the command of the first step not yet ticked with C', async () => {
    const user = userEvent.setup()
    const seed = handoff('seed', 'Run the seed script', {
      steps: [
        {
          action: 'Build',
          where: { kind: 'mac-terminal' },
          command: 'npm run build',
          expect: 'Built',
          ifNot: 'Tell the agent',
        },
        {
          action: 'Seed',
          where: { kind: 'mac-terminal' },
          command: 'npm run seed -- --dry-run',
          expect: 'Seeded',
          ifNot: 'Tell the agent',
        },
      ],
      ticked: [0],
    })
    resetStore(useHandoffsStore, { handoffs: [seed] })
    render(<HandoffsScreen />)
    await user.click(screen.getByRole('button', { name: 'Run the seed script' }))
    await user.keyboard('c')
    expect(await navigator.clipboard.readText()).toBe('npm run seed -- --dry-run')
  })
})

describe('HandoffsScreen, R', () => {
  it('reopens the selected done handoff with R', async () => {
    const user = userEvent.setup()
    resetStore(useHandoffsStore, {
      handoffs: [
        handoff('old', 'Approve the token', { status: 'done', doneAt: '2026-12-11T09:00:00.000Z' }),
      ],
    })
    render(<HandoffsScreen />)
    await user.click(screen.getByRole('radio', { name: /^Done/ }))
    await user.click(screen.getByRole('button', { name: 'Approve the token' }))
    await user.keyboard('r')
    expect(reopen).toHaveBeenCalledWith({ id: 'old' })
  })
})
