import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AskAgentForm } from '../../src/components/pr-review/AskAgentForm'
import { useReviewUiStore } from '../../src/stores/review-ui.store'
import { PrReviewDetailSchema } from '../../src/schemas/pr-review.schema'
import type { AgentScope } from '../../src/schemas/review-agent.schema'

const mockStart = vi.fn()
const mockSettings = vi.fn()

vi.mock('../../src/api/review-agent', () => ({
  reviewAgentAPI: {
    start: (...args: unknown[]) => mockStart(...args),
    settings: (...args: unknown[]) => mockSettings(...args),
  },
}))

const pr = PrReviewDetailSchema.parse({
  number: 42,
  title: 'Add subtract and multiply',
  body: '',
  author: 'octo-author',
  authorAvatarUrl: '',
  openedAt: '2026-10-01T00:00:00Z',
  headRefName: 'feat/subtract',
  baseRefName: 'main',
  headSHA: 'abc123',
  ciStatus: 'passing',
  lintStatus: 'pass',
  chapters: [],
})

const prScope: AgentScope = {
  kind: 'pr',
  path: null,
  startLine: null,
  endLine: null,
  side: null,
  chapter: null,
}

const linesScope: AgentScope = {
  kind: 'lines',
  path: 'src/math.ts',
  startLine: 5,
  endLine: 6,
  side: 'RIGHT',
  chapter: null,
}

const CURRENT_FILE = 'src/math.ts'

function setStoreState(overrides: Partial<ReturnType<typeof useReviewUiStore.getState>>) {
  useReviewUiStore.setState(useReviewUiStore.getInitialState(), true)
  useReviewUiStore.setState(overrides)
}

function renderForm(currentFilePath: string | null, onStarted = vi.fn()) {
  render(
    <AskAgentForm
      repoRoot="/repo"
      pr={pr}
      currentFilePath={currentFilePath}
      onStarted={onStarted}
    />
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  mockSettings.mockResolvedValue({ model: 'sonnet' })
})

describe('AskAgentForm', () => {
  it('names the scope it asks about', () => {
    setStoreState({ agentPanelScope: linesScope })
    renderForm(null)
    expect(screen.getByText('Ask about lines 5–6')).toBeTruthy()
  })
})

describe('AskAgentForm — Run', () => {
  it('runs the chosen request on the chosen model, then reports the run started', async () => {
    const user = userEvent.setup()
    const onStarted = vi.fn()
    const run = { id: 'run-1', scope: prScope, status: 'running' }
    mockStart.mockResolvedValue({ run })
    setStoreState({ agentPanelScope: prScope })
    renderForm(null, onStarted)

    await user.click(screen.getByRole('radio', { name: 'Explain' }))
    await user.click(screen.getByRole('radio', { name: 'Opus' }))
    await user.click(screen.getByRole('button', { name: 'Run' }))

    expect(mockStart).toHaveBeenCalledWith(
      expect.objectContaining({ request: 'explain', model: 'opus', scope: prScope, prNumber: 42 })
    )
    await waitFor(() => expect(onStarted).toHaveBeenCalledTimes(1))
    expect(useReviewUiStore.getState().agentRuns).toEqual([run])
  })

  it('stays open when the agent starts no run', async () => {
    const user = userEvent.setup()
    const onStarted = vi.fn()
    mockStart.mockResolvedValue({})
    setStoreState({ agentPanelScope: prScope })
    renderForm(null, onStarted)

    await user.click(screen.getByRole('button', { name: 'Run' }))

    await waitFor(() => expect(mockStart).toHaveBeenCalledTimes(1))
    expect(onStarted).not.toHaveBeenCalled()
  })
})

describe('AskAgentForm — choosing between the current file and the whole PR', () => {
  it('points the ask at the current file, keeping the request', async () => {
    const user = userEvent.setup()
    setStoreState({ agentPanelScope: prScope, agentPanelRequest: 'explain' })
    renderForm(CURRENT_FILE)

    await user.click(screen.getByRole('radio', { name: 'This file' }))

    expect(useReviewUiStore.getState()).toMatchObject({
      agentPanelScope: { ...prScope, kind: 'file', path: CURRENT_FILE },
      agentPanelRequest: 'explain',
    })
  })

  it('points a file-scoped ask back at the whole PR', async () => {
    const user = userEvent.setup()
    setStoreState({ agentPanelScope: { ...prScope, kind: 'file', path: CURRENT_FILE } })
    renderForm(CURRENT_FILE)

    await user.click(screen.getByRole('radio', { name: 'Whole PR' }))

    expect(useReviewUiStore.getState()).toMatchObject({
      agentPanelScope: prScope,
      agentPanelRequest: 'review',
    })
  })
})

describe('AskAgentForm — no scope choice', () => {
  it('offers no choice for a selection of lines', () => {
    setStoreState({ agentPanelScope: linesScope })
    renderForm(CURRENT_FILE)
    expect(screen.queryByRole('radio', { name: 'This file' })).toBeNull()
  })

  it('offers no file choice when no file is open', () => {
    setStoreState({ agentPanelScope: prScope })
    renderForm(null)
    expect(screen.queryByRole('radio', { name: 'This file' })).toBeNull()
  })
})
