import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HandoffReader } from '../../../../../src/components/handoffs/HandoffReader'
import { buildSessionFacts, type SessionFacts } from '../../../../../src/sidebar/session-facts'
import { useSettingsStore } from '../../../../../src/stores/settings.store'
import { useWorkspaceStore } from '../../../../../src/stores/workspace.store'
import {
  resetStore,
  sessionRecordOf,
  terminalSessionOf,
} from '../../../../../../test-support/src/renderer-stores'
import { installElectronApi } from '../../../../../../test-support/src/electron-api'
import type { Handoff } from '../../../../../../core-shared/src/schemas/handoff.schema'

const revealSession = vi.hoisted(() => vi.fn())
vi.mock('../../../../../src/terminal/navigate-to-session', () => ({ revealSession }))
const resumeSession = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../../../../../src/terminal/start-session', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  resumeSession,
}))
const createTerminalSession = vi.hoisted(() => vi.fn(async () => 'new-terminal'))
vi.mock('../../../../../src/terminal/session-controller', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createTerminalSession,
}))

const PROJECT_DIR = '/repos/terminator'
const complete = vi.fn()
const reopen = vi.fn()
const tick = vi.fn()
const openExternal = vi.fn()

const installProxy = (overrides: Partial<Handoff> = {}): Handoff => ({
  id: 'ho-1',
  title: 'Install iron-proxy so environments can start',
  why: 'env_up fails until the binary is on this path.',
  steps: [
    {
      action: 'Fetch iron-proxy',
      where: { kind: 'mac-terminal', folder: PROJECT_DIR },
      command: 'node scripts/fetch-iron-proxy.mjs',
      expect: 'the last line reads "iron-proxy" and a version',
      ifNot: 'paste the output into Terminal 2',
    },
  ],
  doneWhen: 'termctl env status prints "state": "up".',
  claudeSessionId: 'conv-1',
  terminalId: 's1',
  projectDir: PROJECT_DIR,
  workspaceName: 'terminator',
  branch: 'feat/env-tracking',
  createdAt: '2026-12-12T09:00:00.000Z',
  status: 'open',
  doneAt: null,
  doneBy: null,
  ticked: [],
  ...overrides,
})

const facts = (parts: Partial<Parameters<typeof buildSessionFacts>[0]>): SessionFacts[] =>
  buildSessionFacts({
    sessions: [],
    records: [],
    projects: [],
    workspaces: [],
    projectLinks: new Map(),
    ...parts,
  })

const closedClaudeSession = (resumable: boolean): SessionFacts =>
  facts({
    records: [
      sessionRecordOf(
        {
          sessionId: 's1',
          projectId: 'p1',
          workspaceName: 'terminator',
          projectName: 'p1',
          branch: 'feat/env-tracking',
          tabTitle: 'Terminal 2',
          shell: null,
          startedAt: '2026-12-12T08:00:00.000Z',
        },
        {
          closedAt: '2026-12-12T09:30:00.000Z',
          resumable,
          agent: {
            agentId: 'claude',
            transport: 'tui',
            sessionId: 'conv-1',
            transcriptPath: null,
            cwd: PROJECT_DIR,
            branch: 'feat/env-tracking',
            capturedAt: '2026-12-12T09:30:00.000Z',
          },
        }
      ),
    ],
  })[0]

const openWorkingSession = (): SessionFacts =>
  facts({
    sessions: [
      terminalSessionOf({ id: 's1', projectId: 'p1', tabTitle: 'Terminal 2', busy: true }),
    ],
  })[0]

beforeEach(() => {
  vi.clearAllMocks()
  complete.mockResolvedValue({ data: installProxy({ status: 'done' }) })
  installElectronApi({ handoffs: { complete, reopen, tick }, shell: { openExternal } })
  resetStore(useSettingsStore)
  resetStore(useWorkspaceStore)
})

const reader = (
  handoff: Handoff,
  overrides: Partial<React.ComponentProps<typeof HandoffReader>> = {}
) => (
  <HandoffReader
    handoff={handoff}
    session={null}
    waitsOn={[]}
    nextTitle={null}
    onMarkDone={() => void complete({ id: handoff.id })}
    {...overrides}
  />
)

describe('HandoffReader, steps', () => {
  it('shows each step with its place, command, what you should see and what to do if not', () => {
    render(reader(installProxy()))
    const step = screen.getByRole('listitem')
    expect(within(step).getByText('Fetch iron-proxy')).toBeTruthy()
    expect(within(step).getByText('In a Mac terminal, in /repos/terminator')).toBeTruthy()
    expect(within(step).getByText('node scripts/fetch-iron-proxy.mjs')).toBeTruthy()
    expect(within(step).getByText('the last line reads "iron-proxy" and a version')).toBeTruthy()
    expect(within(step).getByText('paste the output into Terminal 2')).toBeTruthy()
    expect(screen.getByText(/Done when termctl env status/)).toBeTruthy()
  })

  it('ticks a step through its numbered checkbox', async () => {
    render(reader(installProxy()))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Step 1 done' }))
    expect(tick).toHaveBeenCalledWith({ id: 'ho-1', step: 0, ticked: true })
  })

  it('counts the ticked steps', () => {
    const twoSteps = installProxy()
    render(reader({ ...twoSteps, steps: [...twoSteps.steps, ...twoSteps.steps], ticked: [0] }))
    expect(screen.getByText('1 of 2 steps')).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: 'Step 1 done' })).toHaveProperty('checked', true)
  })
})

describe('HandoffReader, step by step', () => {
  const threeSteps = () => {
    const handoff = installProxy()
    const [step] = handoff.steps
    return { ...handoff, steps: [step, step, step], ticked: [0] }
  }

  it('numbers each step against the whole', () => {
    render(reader(threeSteps()))
    const counters = screen.getAllByRole('listitem').map((step) => within(step).getByText(/of 3$/))
    expect(counters.map((counter) => counter.textContent)).toEqual(['1 of 3', '2 of 3', '3 of 3'])
  })

  it('marks the first step not yet ticked done from the footer', async () => {
    render(reader(threeSteps()))
    await userEvent.click(screen.getByRole('button', { name: 'Mark step 2 done' }))
    expect(tick).toHaveBeenCalledWith({ id: 'ho-1', step: 1, ticked: true })
  })

  it('offers no step button once every step is ticked', () => {
    render(reader({ ...threeSteps(), ticked: [0, 1, 2] }))
    expect(screen.queryByRole('button', { name: /^Mark step/ })).toBeNull()
  })
})

describe('HandoffReader, step places', () => {
  it('opens a browser step at its address', async () => {
    const browserStep = {
      action: 'Merge the PR',
      where: { kind: 'browser' as const, url: 'https://github.com/acme/api/pull/491' },
      expect: 'It says Merged',
      ifNot: 'Tell the agent',
    }
    render(reader(installProxy({ steps: [browserStep] })))
    await userEvent.click(screen.getByRole('button', { name: 'Open github.com/acme/api/pull/491' }))
    expect(openExternal).toHaveBeenCalledWith('https://github.com/acme/api/pull/491')
  })

  it('opens a terminal in the step folder without running its command', async () => {
    render(reader(installProxy()))
    await userEvent.click(screen.getByRole('button', { name: 'Open terminal here' }))
    expect(createTerminalSession).toHaveBeenCalledWith(
      expect.objectContaining({ cwd: PROJECT_DIR, initialCommand: undefined })
    )
  })
})

describe('HandoffReader, waits on another', () => {
  it('names the handoff it waits on and offers no Mark done', () => {
    render(reader(installProxy(), { waitsOn: ['Merge PR #488'] }))
    expect(screen.getByText('Waits on: Merge PR #488')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Mark done/ })).toBeNull()
  })

  it('names the next handoff when it waits on none', () => {
    render(reader(installProxy(), { nextTitle: 'Merge PR #488' }))
    expect(screen.getByText('Next: Merge PR #488')).toBeTruthy()
  })
})

describe('HandoffReader, session', () => {
  it('shows the open session with its state, and opens it', async () => {
    render(reader(installProxy(), { session: openWorkingSession() }))
    expect(
      screen.getByText(/terminator · feat\/env-tracking · .*Terminal 2 · working/)
    ).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: /^Open session/ }))
    expect(revealSession).toHaveBeenCalledWith('s1')
  })

  it('resumes a closed, resumable session through its own record', async () => {
    const session = closedClaudeSession(true)
    render(reader(installProxy(), { session }))
    expect(screen.getByText(/closed, resumable/)).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: /^Resume session/ }))
    expect(resumeSession).toHaveBeenCalledWith(session)
    expect(createTerminalSession).not.toHaveBeenCalled()
  })
})

describe('HandoffReader, without a session record', () => {
  it('resumes in a new terminal in the project folder when the session record is gone', async () => {
    render(reader(installProxy()))
    await userEvent.click(screen.getByRole('button', { name: /^Resume session/ }))
    expect(resumeSession).not.toHaveBeenCalled()
    expect(createTerminalSession).toHaveBeenCalledWith(
      expect.objectContaining({ cwd: PROJECT_DIR, initialCommand: 'claude --resume conv-1' })
    )
  })

  it('offers no session for a handoff filed from a shell, and says so', () => {
    render(reader(installProxy({ claudeSessionId: null, terminalId: null })))
    expect(screen.getByText('filed from a shell, no session to open')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /session/ })).toBeNull()
  })
})

describe('HandoffReader, done', () => {
  it('marks the handoff done', async () => {
    render(reader(installProxy()))
    await userEvent.click(screen.getByRole('button', { name: /^Mark done/ }))
    expect(complete).toHaveBeenCalledWith({ id: 'ho-1' })
  })

  it('says the agent checked a done handoff, and reopens it', async () => {
    const done = installProxy({
      status: 'done',
      doneBy: 'agent',
      doneAt: '2026-12-12T10:00:00.000Z',
    })
    render(reader(done))
    expect(screen.getByText('Checked by the agent')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Mark done/ })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /^Reopen/ }))
    expect(reopen).toHaveBeenCalledWith({ id: 'ho-1' })
  })
})
