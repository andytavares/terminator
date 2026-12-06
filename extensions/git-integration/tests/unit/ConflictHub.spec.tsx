import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import React from 'react'

let mockStoreState: Record<string, unknown> = {}

vi.mock('../../src/stores/merge-flow.store', () => ({
  useMergeFlowStore: (selector?: (s: unknown) => unknown) => {
    if (typeof selector === 'function') return selector(mockStoreState)
    return mockStoreState
  },
}))

import { ConflictHub } from '../../src/components/merge-flow/ConflictHub'

function makeFile(overrides = {}) {
  return {
    filePath: 'src/foo.ts',
    conflictCount: 2,
    resolvedCount: 0,
    conflictDescription: 'Alice added logging; Bob refactored',
    oursAuthor: { name: 'Alice', commitHash: 'abc', timestamp: '2026-01-01T00:00:00Z' },
    theirsAuthor: { name: 'Bob', commitHash: 'def', timestamp: '2026-01-01T00:00:00Z' },
    blocks: [],
    ...overrides,
  }
}

function makeSession(files = [makeFile()]) {
  return {
    repoRoot: '/repo',
    files,
    totalConflicts: files.reduce((s, f) => s + f.conflictCount, 0),
    totalResolved: files.reduce((s, f) => s + f.resolvedCount, 0),
    isRebase: false,
    startedAt: '',
  }
}

const mockSetActiveFile = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  mockStoreState = {
    session: makeSession(),
    setActiveFile: mockSetActiveFile,
  }
})

function twoFileSession() {
  const files = [
    makeFile({ filePath: 'src/alpha.ts', conflictCount: 2 }),
    makeFile({ filePath: 'src/beta.ts', conflictCount: 1 }),
  ]
  return { ...makeSession(files), oursBranch: 'main', theirsBranch: 'feature' }
}

function fileRow(name: string): HTMLElement {
  return screen.getAllByTestId('conflict-file-row').find((row) => row.textContent?.includes(name))!
}

describe('ConflictHub — decision bar', () => {
  it('states how many conflicts in how many files block the merge', () => {
    mockStoreState = { session: twoFileSession(), setActiveFile: mockSetActiveFile }
    render(<ConflictHub onSelectFile={vi.fn()} />)
    const bar = within(screen.getByRole('region', { name: 'Decision bar' }))
    expect(bar.getByRole('heading', { name: 'Resolve conflicts' })).toBeTruthy()
    expect(bar.getByText('3 conflicts in 2 files block the merge')).toBeTruthy()
    expect(bar.getByText('feature → main')).toBeTruthy()
  })

  it('starts with the first unresolved file', async () => {
    const user = userEvent.setup()
    const onSelectFile = vi.fn()
    const session = twoFileSession()
    session.files[0] = { ...session.files[0], resolvedCount: 2 }
    mockStoreState = { session, setActiveFile: mockSetActiveFile }
    render(<ConflictHub onSelectFile={onSelectFile} />)
    await user.click(screen.getByRole('button', { name: 'Start with beta.ts' }))
    expect(onSelectFile).toHaveBeenCalledWith(1)
  })
})

describe('ConflictHub — progress', () => {
  it('shows the resolved count and an estimate', () => {
    mockStoreState = { session: twoFileSession(), setActiveFile: mockSetActiveFile }
    render(<ConflictHub onSelectFile={vi.fn()} />)
    expect(screen.getByRole('group', { name: 'resolved' }).textContent).toBe('0 of 3resolved')
    expect(screen.getByRole('group', { name: 'estimated' }).textContent).toBe(
      'about 3 minestimated'
    )
  })

  it('drops the old hero, tip and section label', () => {
    render(<ConflictHub onSelectFile={vi.fn()} />)
    expect(screen.queryByText(/merge conflicts need resolving/i)).toBeNull()
    expect(screen.queryByText(/Start with the highlighted file/)).toBeNull()
    expect(screen.queryByText('Needs your attention')).toBeNull()
  })
})

describe('ConflictHub — file rows', () => {
  it('lists each conflicted file', () => {
    mockStoreState = { session: twoFileSession(), setActiveFile: mockSetActiveFile }
    const { container } = render(<ConflictHub onSelectFile={vi.fn()} />)
    expect(container.textContent).toContain('src/alpha.ts')
    expect(container.textContent).toContain('src/beta.ts')
  })

  it('names both sides of a file by branch', () => {
    mockStoreState = { session: twoFileSession(), setActiveFile: mockSetActiveFile }
    render(<ConflictHub onSelectFile={vi.fn()} />)
    const row = within(fileRow('alpha.ts'))
    expect(row.getByText('Yours: main')).toBeTruthy()
    expect(row.getByText('Incoming: feature')).toBeTruthy()
  })

  // In a rebase, ours is the branch being rebased onto, so it is the incoming side.
  it('names your branch Yours in a rebase, where git calls it theirs', () => {
    mockStoreState = {
      session: { ...twoFileSession(), isRebase: true },
      setActiveFile: mockSetActiveFile,
    }
    render(<ConflictHub onSelectFile={vi.fn()} />)
    const row = within(fileRow('alpha.ts'))
    expect(row.getByText('Yours: feature')).toBeTruthy()
    expect(row.getByText('Incoming: main')).toBeTruthy()
  })
})

describe('ConflictHub — file row state', () => {
  it('tags an unresolved file blocking with its remaining conflicts', () => {
    mockStoreState = { session: twoFileSession(), setActiveFile: mockSetActiveFile }
    render(<ConflictHub onSelectFile={vi.fn()} />)
    const tag = within(fileRow('beta.ts')).getByText('1 conflict')
    expect(tag.getAttribute('data-state')).toBe('blocking')
  })

  it('tags a resolved file ready', () => {
    const session = twoFileSession()
    session.files[0] = { ...session.files[0], resolvedCount: 2 }
    mockStoreState = { session, setActiveFile: mockSetActiveFile }
    render(<ConflictHub onSelectFile={vi.fn()} />)
    const tag = within(fileRow('alpha.ts')).getByText('Resolved')
    expect(tag.getAttribute('data-state')).toBe('ready')
  })

  it('shows conflict description for each file', () => {
    render(<ConflictHub onSelectFile={vi.fn()} />)
    expect(screen.getByText(/Alice added logging/i)).toBeTruthy()
  })

  it('opens a file from its Resolve action', async () => {
    const user = userEvent.setup()
    const onSelectFile = vi.fn()
    mockStoreState = { session: twoFileSession(), setActiveFile: mockSetActiveFile }
    render(<ConflictHub onSelectFile={onSelectFile} />)
    await user.click(within(fileRow('beta.ts')).getByRole('button', { name: 'Resolve' }))
    expect(onSelectFile).toHaveBeenCalledWith(1)
  })
})

describe('ConflictHub — top bar', () => {
  it('shows rebase indicator when session isRebase is true', () => {
    mockStoreState = {
      session: { ...makeSession(), isRebase: true },
      setActiveFile: mockSetActiveFile,
    }
    render(<ConflictHub onSelectFile={vi.fn()} />)
    expect(screen.getByText(/rebase/i)).toBeTruthy()
  })
})

describe('ConflictHub — renders null when session is null', () => {
  it('renders null when session is null', () => {
    mockStoreState = { session: null, setActiveFile: mockSetActiveFile }
    const { container } = render(<ConflictHub onSelectFile={vi.fn()} />)
    expect(container.innerHTML).toBe('')
  })

  it('calls onExit when exit button is clicked', async () => {
    const user = userEvent.setup()
    const onExit = vi.fn()
    render(<ConflictHub onSelectFile={vi.fn()} onExit={onExit} />)
    await user.click(screen.getByRole('button', { name: 'Exit merge flow' }))
    expect(onExit).toHaveBeenCalledOnce()
  })

  it('does not show exit button when onExit is not provided', () => {
    render(<ConflictHub onSelectFile={vi.fn()} />)
    expect(screen.queryByLabelText(/exit merge flow/i)).toBeNull()
  })
})

describe('ConflictHub — hardest first', () => {
  function easyThenHard() {
    const files = [
      makeFile({ filePath: 'src/easy.ts', conflictCount: 1 }),
      makeFile({ filePath: 'src/hard.ts', conflictCount: 3 }),
    ]
    return { ...makeSession(files), oursBranch: 'main', theirsBranch: 'feature' }
  }

  it('lists the file with the most conflicts left first, and starts with it', async () => {
    const onSelectFile = vi.fn()
    mockStoreState = { session: easyThenHard(), setActiveFile: mockSetActiveFile }
    render(<ConflictHub onSelectFile={onSelectFile} />)
    const rows = screen.getAllByTestId('conflict-file-row').map((row) => row.textContent)
    expect(rows[0]).toContain('hard.ts')
    expect(screen.getByText('hardest first')).toBeTruthy()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Start with hard.ts' }))
    expect(onSelectFile).toHaveBeenCalledWith(1)
  })
})
