import { render, screen, waitFor, act, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import React from 'react'
import { EditorView } from '@codemirror/view'

const mockResolveConflict = vi.fn()
const mockPersistSession = vi.fn()
const mockUndoResolve = vi.fn()
const mockNotify = vi.fn()

vi.mock('../../src/api/merge-flow', () => ({
  mergeFlowAPI: {
    resolveConflict: (...a: unknown[]) => mockResolveConflict(...a),
    persistSession: (...a: unknown[]) => mockPersistSession(...a),
    undoResolve: (...a: unknown[]) => mockUndoResolve(...a),
  },
}))

vi.mock('../../src/api/notifications', () => ({
  notificationsAPI: { notify: (...a: unknown[]) => mockNotify(...a) },
}))

import { ConflictResolver } from '../../src/components/merge-flow/ConflictResolver'
import { useMergeFlowStore } from '../../src/stores/merge-flow.store'
import { ConflictPanel } from '../../src/components/merge-flow/ConflictPanel'

function conflictBlock(index: number, overrides: Record<string, unknown> = {}) {
  return {
    blockId: `src/foo.ts#${index}`,
    index,
    oursText: `const x = ${index}`,
    theirsText: `const x = ${index + 100}`,
    baseText: '',
    contextBefore: ['// before'],
    contextAfter: ['// after'],
    originalConflictText: `<<<<<<< HEAD\nconst x = ${index}\n=======\nconst x = ${index + 100}\n>>>>>>> branch`,
    isResolved: false,
    ...overrides,
  }
}

function sessionWithBlocks(blockCount: number) {
  return {
    repoRoot: '/repo',
    isRebase: false,
    totalConflicts: blockCount,
    totalResolved: 0,
    startedAt: '',
    files: [
      {
        filePath: 'src/foo.ts',
        conflictCount: blockCount,
        resolvedCount: 0,
        conflictDescription: 'both sides edited x',
        oursAuthor: { name: 'Alice', commitHash: 'abc', timestamp: '' },
        theirsAuthor: { name: 'Bob', commitHash: 'def', timestamp: '' },
        blocks: Array.from({ length: blockCount }, (_, i) => conflictBlock(i)),
      },
    ],
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  mockResolveConflict.mockResolvedValue({ success: true })
  mockPersistSession.mockResolvedValue({ success: true })
  mockUndoResolve.mockResolvedValue({ success: true })
  useMergeFlowStore.getState().clearSession()
})

function renderResolver(blockCount: number) {
  useMergeFlowStore.getState().startSession(sessionWithBlocks(blockCount) as never)
  const handlers = { onBack: vi.fn(), onComplete: vi.fn() }
  const view = render(<ConflictResolver repoRoot="/repo" {...handlers} />)
  return { ...view, ...handlers }
}

function activeBlock() {
  const { session, activeFileIndex, activeBlockIndex } = useMergeFlowStore.getState()
  return session!.files[activeFileIndex].blocks[activeBlockIndex]
}

describe('ConflictResolver', () => {
  it('shows the file description, progress and both sides of the active block', () => {
    const { container } = renderResolver(2)
    expect(screen.getByText('both sides edited x')).toBeTruthy()
    expect(screen.getByText(/Conflict 1 of 2/)).toBeTruthy()
    expect(container.textContent).toContain('const x = 0')
    expect(container.textContent).toContain('const x = 100')
  })

  it('asks for a side in the result before one is picked', () => {
    renderResolver(1)
    expect(screen.getByRole('group', { name: 'Result' }).textContent).toContain(
      'Pick a side above to see the merged lines'
    )
  })

  it('previews the chosen side, and sends nothing until confirmed', async () => {
    const user = userEvent.setup()
    renderResolver(2)
    expect(screen.queryByRole('button', { name: /Confirm/ })).toBeNull()
    await user.click(screen.getByRole('button', { name: /Keep incoming/ }))
    expect(screen.getByRole('group', { name: 'Result' }).textContent).toContain('const x = 100')
    expect(mockResolveConflict).not.toHaveBeenCalled()
  })
})

describe('ConflictResolver — a rebase', () => {
  // In a rebase, theirs holds your commits being replayed.
  it("keeps your commits' side on Keep yours", async () => {
    const user = userEvent.setup()
    useMergeFlowStore.getState().startSession({ ...sessionWithBlocks(1), isRebase: true } as never)
    render(<ConflictResolver repoRoot="/repo" onBack={vi.fn()} onComplete={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /Keep yours/ }))
    expect(screen.getByRole('group', { name: 'Result' }).textContent).toContain('const x = 100')
  })
})

describe('ConflictResolver — resolves with the chosen side and moves to the next conflict', () => {
  it('resolves with the chosen side and moves to the next conflict', async () => {
    const user = userEvent.setup()
    renderResolver(2)
    await user.click(screen.getByRole('button', { name: /Keep yours/ }))
    await user.click(screen.getByRole('button', { name: /Confirm/ }))
    await waitFor(() => expect(useMergeFlowStore.getState().activeBlockIndex).toBe(1))
    expect(mockResolveConflict).toHaveBeenCalledWith({
      repoRoot: '/repo',
      blockId: 'src/foo.ts#0',
      resolvedText: 'const x = 0',
      strategy: 'ours',
      originalConflictText: conflictBlock(0).originalConflictText,
    })
    expect(mockPersistSession).toHaveBeenCalledOnce()
    expect(useMergeFlowStore.getState().session!.files[0].blocks[0].isResolved).toBe(true)
  })

  it('calls onComplete when the last unresolved conflict is resolved', async () => {
    const user = userEvent.setup()
    const { onComplete } = renderResolver(1)
    await user.click(screen.getByRole('button', { name: /Keep incoming/ }))
    await user.click(screen.getByRole('button', { name: /Confirm/ }))
    await waitFor(() => expect(onComplete).toHaveBeenCalledOnce())
    expect(mockResolveConflict.mock.calls[0][0].resolvedText).toBe('const x = 100')
  })
})

describe('ConflictResolver — keeps the conflict unresolved and reports the error when resolving fails', () => {
  it('keeps the conflict unresolved and reports the error when resolving fails', async () => {
    const user = userEvent.setup()
    mockResolveConflict.mockResolvedValue({ error: 'git add failed' })
    const { onComplete } = renderResolver(1)
    await user.click(screen.getByRole('button', { name: /Keep yours/ }))
    await user.click(screen.getByRole('button', { name: /Confirm/ }))
    await waitFor(() => expect(mockNotify).toHaveBeenCalled())
    expect(mockNotify).toHaveBeenCalledWith({
      type: 'error',
      title: 'Could not resolve conflict',
      key: 'conflictResolveFailed',
      message: 'git add failed',
    })
    expect(activeBlock().isResolved).toBe(false)
    expect(onComplete).not.toHaveBeenCalled()
  })

  it('selects with M and T and confirms with Enter', async () => {
    const user = userEvent.setup()
    renderResolver(2)
    await user.keyboard('m')
    await user.keyboard('t')
    await user.keyboard('{Enter}')
    await waitFor(() => expect(mockResolveConflict).toHaveBeenCalledOnce())
    expect(mockResolveConflict.mock.calls[0][0]).toMatchObject({
      resolvedText: 'const x = 100',
      strategy: 'theirs',
    })
  })
})

describe('ConflictResolver — navigates between conflicts with the arrow keys', () => {
  it('navigates between conflicts with the arrow keys', async () => {
    const user = userEvent.setup()
    renderResolver(2)
    await user.keyboard('{ArrowRight}')
    expect(useMergeFlowStore.getState().activeBlockIndex).toBe(1)
    await user.keyboard('{ArrowLeft}')
    expect(useMergeFlowStore.getState().activeBlockIndex).toBe(0)
  })

  it('clears a pending choice when moving to another conflict', async () => {
    const user = userEvent.setup()
    renderResolver(2)
    await user.click(screen.getByRole('button', { name: /Keep yours/ }))
    expect(screen.getByRole('button', { name: /Confirm/ })).toBeTruthy()
    await user.keyboard('{ArrowRight}')
    expect(screen.queryByRole('button', { name: /Confirm/ })).toBeNull()
  })
})

describe('ConflictResolver — resolves with the edited text and strategy manual from the editor', () => {
  it('resolves with the edited text and strategy manual from the editor', async () => {
    const user = userEvent.setup()
    renderResolver(1)
    await user.click(screen.getByRole('button', { name: /Edit by hand/ }))
    const view = EditorView.findFromDOM(screen.getByRole('textbox'))!
    act(() => {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: 'const x = 42' } })
    })
    await user.click(screen.getByRole('button', { name: /Save/ }))
    await waitFor(() => expect(mockResolveConflict).toHaveBeenCalledOnce())
    expect(mockResolveConflict.mock.calls[0][0]).toMatchObject({
      resolvedText: 'const x = 42',
      strategy: 'manual',
    })
  })

  it('pushes the other side into the open editor on Keep incoming, without resolving', async () => {
    const user = userEvent.setup()
    renderResolver(1)
    await user.click(screen.getByRole('button', { name: /Edit by hand/ }))
    await user.click(screen.getByRole('button', { name: /Keep incoming/ }))
    const view = EditorView.findFromDOM(screen.getByRole('textbox'))!
    expect(view.state.doc.toString()).toBe('const x = 100')
    expect(mockResolveConflict).not.toHaveBeenCalled()
  })
})

describe('ConflictResolver — undoes the last decision and tells the main process', () => {
  it('undoes the last decision and tells the main process', async () => {
    const user = userEvent.setup()
    renderResolver(2)
    await user.click(screen.getByRole('button', { name: /Keep yours/ }))
    await user.click(screen.getByRole('button', { name: /Confirm/ }))
    await waitFor(() => expect(useMergeFlowStore.getState().activeBlockIndex).toBe(1))
    await user.click(screen.getByRole('button', { name: 'Undo last decision' }))
    await waitFor(() => expect(mockUndoResolve).toHaveBeenCalledOnce())
    expect(mockUndoResolve).toHaveBeenCalledWith({
      repoRoot: '/repo',
      blockId: 'src/foo.ts#0',
      resolvedText: 'const x = 0',
      originalConflictText: conflictBlock(0).originalConflictText,
    })
    expect(useMergeFlowStore.getState().session!.files[0].blocks[0].isResolved).toBe(false)
    expect(useMergeFlowStore.getState().activeBlockIndex).toBe(0)
  })

  it('resolves through Keep both in the order chosen in the modal', async () => {
    const user = userEvent.setup()
    renderResolver(2)
    await user.click(screen.getByRole('button', { name: /Keep both/ }))
    await user.click(screen.getByRole('button', { name: 'Use this order' }))
    await waitFor(() => expect(mockResolveConflict).toHaveBeenCalledOnce())
    expect(mockResolveConflict.mock.calls[0][0].strategy).toBe('both-ours-first')
    expect(mockResolveConflict.mock.calls[0][0].resolvedText).toContain('const x = 0')
    expect(mockResolveConflict.mock.calls[0][0].resolvedText).toContain('const x = 100')
  })
})

const panelBlock = conflictBlock(0, {
  baseText: 'const x = 0',
  oursText: 'const x = 1',
  theirsText: 'const x = 2',
})

function renderPanel(overrides: Partial<React.ComponentProps<typeof ConflictPanel>> = {}) {
  render(
    <ConflictPanel
      block={panelBlock}
      isRebase={false}
      pendingStrategy={null}
      oursAuthor={{ name: 'Alice', commitHash: '57f6c77aa', timestamp: '' }}
      theirsAuthor={{ name: 'Bob', commitHash: 'c2d0349bb', timestamp: '' }}
      oursBranch="main"
      theirsBranch="feature"
      onSelectMine={vi.fn()}
      onSelectTheirs={vi.fn()}
      {...overrides}
    />
  )
}

/** Each diff row as its sign and code, as a reader sees it. */
function diffRows(side: HTMLElement): string[] {
  return within(side)
    .getAllByRole('row')
    .map((row) => {
      const cells = within(row).getAllByRole('cell')
      return `${cells[3].textContent}${cells[4].textContent}`
    })
}

function addedRow(side: HTMLElement): HTMLElement {
  return within(side)
    .getAllByRole('row')
    .find((row) => within(row).getAllByRole('cell')[3].textContent === '+')!
}

describe('ConflictPanel — side headers', () => {
  it.each([
    { isRebase: false, headers: ['Yours', 'Incoming'] },
    { isRebase: true, headers: ['Incoming', 'Yours'] },
  ])('heads ours and theirs $headers when isRebase is $isRebase', ({ isRebase, headers }) => {
    renderPanel({ isRebase })
    const sideHeaders = screen.getAllByText(/^(Yours|Incoming)$/)
    expect(sideHeaders.map((header) => header.textContent)).toEqual(headers)
  })

  it('names the branch and short commit of each side', () => {
    renderPanel()
    expect(screen.getByRole('button', { name: /^Yours/ }).textContent).toContain('main · 57f6c77')
    expect(screen.getByRole('button', { name: /^Incoming/ }).textContent).toContain(
      'feature · c2d0349'
    )
  })
})

describe('ConflictPanel — each side is a diff against the common base', () => {
  it('draws the base line removed and the side line added, between the context lines', () => {
    renderPanel()
    expect(diffRows(screen.getByRole('button', { name: /^Yours/ }))).toEqual([
      ' // before',
      '-const x = 0',
      '+const x = 1',
      ' // after',
    ])
    expect(diffRows(screen.getByRole('button', { name: /^Incoming/ }))).toEqual([
      ' // before',
      '-const x = 0',
      '+const x = 2',
      ' // after',
    ])
  })
})

describe('ConflictPanel — lanes and word marks on changed lines', () => {
  it.each([
    { side: /^Yours/, edge: 'tmui-diff__edge--you' },
    { side: /^Incoming/, edge: 'tmui-diff__edge--people' },
  ])('edges the changed line of $side in its lane', ({ side, edge }) => {
    renderPanel()
    const cells = within(addedRow(screen.getByRole('button', { name: side }))).getAllByRole('cell')
    expect(cells[0].classList.contains(edge)).toBe(true)
  })

  it('marks only the changed word of a changed line', () => {
    renderPanel()
    const row = addedRow(screen.getByRole('button', { name: /^Incoming/ }))
    const code = within(row).getAllByRole('cell')[4].innerHTML
    expect(code.match(/tmui-diff__word--add/g)).toHaveLength(1)
    expect(code).toContain('<span class="tmui-diff__word--add">2</span>')
  })
})

describe('ConflictPanel — selecting a side', () => {
  it('marks ours side selected when pendingStrategy is ours', () => {
    renderPanel({ pendingStrategy: 'ours' })
    const pressed = (label: RegExp) =>
      screen.getByRole('button', { name: label }).getAttribute('aria-pressed')
    expect(pressed(/^Yours/)).toBe('true')
    expect(pressed(/^Incoming/)).toBe('false')
  })

  it('calls onSelectMine when ours side clicked', async () => {
    const user = userEvent.setup()
    const onSelectMine = vi.fn()
    renderPanel({ onSelectMine })
    await user.click(screen.getByText('Yours'))
    expect(onSelectMine).toHaveBeenCalledOnce()
  })
})
