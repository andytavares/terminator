import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HandoffCard } from '../../../../../src/components/handoffs/HandoffCard'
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
  installElectronApi({ handoffs: { complete, reopen } })
  resetStore(useSettingsStore)
  resetStore(useWorkspaceStore)
})

describe('HandoffCard — steps', () => {
  it('shows each step with its folder, command, what to expect and what to do if not', () => {
    render(<HandoffCard handoff={installProxy()} session={null} waitsOn={[]} initiallyOpen />)
    const step = screen.getByRole('listitem')
    expect(within(step).getByText(/Fetch iron-proxy/)).toBeTruthy()
    expect(within(step).getByText(/In a Mac terminal, in \/repos\/terminator/)).toBeTruthy()
    expect(within(step).getByText('node scripts/fetch-iron-proxy.mjs')).toBeTruthy()
    expect(within(step).getByRole('button', { name: 'Copy code' })).toBeTruthy()
    expect(within(step).getByText(/Expect: the last line reads "iron-proxy"/)).toBeTruthy()
    expect(within(step).getByText(/If not: paste the output into Terminal 2/)).toBeTruthy()
    expect(screen.getByText(/Done when: termctl env status/)).toBeTruthy()
  })

  it('hides the steps until the collapsed card is clicked', async () => {
    render(
      <HandoffCard handoff={installProxy()} session={null} waitsOn={[]} initiallyOpen={false} />
    )
    expect(screen.queryByRole('listitem')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /Install iron-proxy/ }))
    expect(screen.getByRole('listitem')).toBeTruthy()
  })
})

describe('HandoffCard — after', () => {
  it('names each unfinished handoff it comes after', () => {
    render(
      <HandoffCard
        handoff={installProxy()}
        session={null}
        waitsOn={['Merge PR #488']}
        initiallyOpen={false}
      />
    )
    expect(screen.getByText('After: Merge PR #488')).toBeTruthy()
  })
})

describe('HandoffCard — session', () => {
  it('shows the open session with its state, and opens it', async () => {
    render(
      <HandoffCard
        handoff={installProxy()}
        session={openWorkingSession()}
        waitsOn={[]}
        initiallyOpen={false}
      />
    )
    expect(
      screen.getByText(/terminator · feat\/env-tracking · .*Terminal 2 · working/)
    ).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Open session' }))
    expect(revealSession).toHaveBeenCalledWith('s1')
  })

  it('resumes a closed, resumable session through its own record', async () => {
    const session = closedClaudeSession(true)
    render(
      <HandoffCard handoff={installProxy()} session={session} waitsOn={[]} initiallyOpen={false} />
    )
    expect(screen.getByText(/closed, resumable/)).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Resume session' }))
    expect(resumeSession).toHaveBeenCalledWith(session)
    expect(createTerminalSession).not.toHaveBeenCalled()
  })
})

describe('HandoffCard — resume without a record', () => {
  it('resumes in a new terminal in the project folder when the session record is gone', async () => {
    render(
      <HandoffCard handoff={installProxy()} session={null} waitsOn={[]} initiallyOpen={false} />
    )
    await userEvent.click(screen.getByRole('button', { name: 'Resume session' }))
    expect(resumeSession).not.toHaveBeenCalled()
    expect(createTerminalSession).toHaveBeenCalledWith(
      expect.objectContaining({ cwd: PROJECT_DIR, initialCommand: 'claude --resume conv-1' })
    )
  })

  it('offers no resume for a handoff filed from a shell, and says it has no session', () => {
    render(
      <HandoffCard
        handoff={installProxy({ claudeSessionId: null, terminalId: null })}
        session={null}
        waitsOn={[]}
        initiallyOpen={false}
      />
    )
    expect(screen.getByText(/No session/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /session/ })).toBeNull()
  })
})

describe('HandoffCard — done', () => {
  it('marks the handoff done by its id', async () => {
    render(
      <HandoffCard handoff={installProxy()} session={null} waitsOn={[]} initiallyOpen={false} />
    )
    await userEvent.click(screen.getByRole('button', { name: 'Mark done' }))
    expect(complete).toHaveBeenCalledWith({ id: 'ho-1' })
  })

  it('says the agent checked a done handoff, and reopens it', async () => {
    const done = installProxy({
      status: 'done',
      doneBy: 'agent',
      doneAt: '2026-12-12T10:00:00.000Z',
    })
    render(<HandoffCard handoff={done} session={null} waitsOn={[]} initiallyOpen={false} />)
    expect(screen.getByText('Done, checked by the agent')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Mark done' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Reopen' }))
    expect(reopen).toHaveBeenCalledWith({ id: 'ho-1' })
  })
})
