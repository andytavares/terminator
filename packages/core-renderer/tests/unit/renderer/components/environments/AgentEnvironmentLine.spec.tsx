import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AgentEnvironmentLine } from '../../../../../src/components/environments/AgentEnvironmentLine'
import { useEnvironmentsStore } from '../../../../../src/stores/environments.store'
import { useSettingsPanel } from '../../../../../src/stores/settings-panel.store'
import { useExtensionRegistry } from '../../../../../src/extensions/registry'
import { useSessionStore } from '../../../../../src/stores/session.store'
import { resetStore, terminalSessionOf } from '../../../../../../test-support/src/renderer-stores'
import { installElectronApi } from '../../../../../../test-support/src/electron-api'
import type {
  Environment,
  EnvironmentReadiness,
} from '../../../../../../core-shared/src/schemas/environment.schema'

const WORKTREE = '/wt/coupon'

const readiness = vi.fn()
const up = vi.fn()
const openExternal = vi.fn()

const environment = (overrides: Partial<Environment>): Environment => ({
  id: 'env-1',
  worktree: WORKTREE,
  backend: 'apple-container',
  state: 'up',
  ip: '192.168.64.7',
  url: 'http://localhost:8000',
  ports: [8000],
  egress: 'firewall',
  blocked: 0,
  reason: null,
  startedAt: null,
  ...overrides,
})

const answerReadiness = (answer: EnvironmentReadiness) =>
  readiness.mockResolvedValue({ data: answer })

beforeEach(() => {
  vi.clearAllMocks()
  installElectronApi({ environments: { readiness, up }, shell: { openExternal } })
  resetStore(useEnvironmentsStore)
  resetStore(useSettingsPanel)
  useExtensionRegistry.setState({ activeGlobalTabId: null })
})

const renderLine = (onSetUp = vi.fn()) =>
  render(<AgentEnvironmentLine worktree={WORKTREE} onSetUp={onSetUp} />)

describe('AgentEnvironmentLine with no worktree', () => {
  it('renders nothing and asks nothing', () => {
    const { container } = render(<AgentEnvironmentLine worktree={null} onSetUp={vi.fn()} />)
    expect(container.innerHTML).toBe('')
    expect(readiness).not.toHaveBeenCalled()
  })
})

describe('AgentEnvironmentLine with a running environment', () => {
  it('says the environment is starting, and Show log opens its panel', async () => {
    resetStore(useEnvironmentsStore, { environments: [environment({ state: 'starting' })] })
    renderLine()
    expect(screen.getByText('Environment starting')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Show log' }))
    expect(useEnvironmentsStore.getState().panelWorktree).toBe(WORKTREE)
  })

  it('shows the url, the blocked count and the proxy-only warning when up, and Open panel opens it', async () => {
    resetStore(useEnvironmentsStore, {
      environments: [environment({ blocked: 2, egress: 'proxy-only' })],
    })
    renderLine()
    expect(screen.getByText('Environment up')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'http://localhost:8000' })).toBeTruthy()
    expect(screen.getByText('2 blocked')).toBeTruthy()
    expect(screen.getByText('Egress is proxy-only')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Open panel' }))
    expect(useEnvironmentsStore.getState().panelWorktree).toBe(WORKTREE)
  })
})

describe('AgentEnvironmentLine with an up environment', () => {
  it('leaves out the blocked count and the warning when nothing was blocked behind a firewall', () => {
    resetStore(useEnvironmentsStore, { environments: [environment({})] })
    renderLine()
    expect(screen.queryByText(/blocked/)).toBeNull()
    expect(screen.queryByText('Egress is proxy-only')).toBeNull()
  })

  it('opens the url outside the app', async () => {
    resetStore(useEnvironmentsStore, { environments: [environment({})] })
    renderLine()
    await userEvent.click(screen.getByRole('link', { name: 'http://localhost:8000' }))
    expect(openExternal).toHaveBeenCalledWith('http://localhost:8000')
  })
})

describe('AgentEnvironmentLine with a failed environment', () => {
  it('says the environment failed with its reason, and Show log opens its panel', async () => {
    resetStore(useEnvironmentsStore, {
      environments: [
        environment({ state: 'failed', url: null, reason: 'postCreateCommand failed (exit 1)' }),
      ],
    })
    renderLine()
    expect(screen.getByText('Environment failed')).toBeTruthy()
    expect(screen.getByText('postCreateCommand failed (exit 1)')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Show log' }))
    expect(useEnvironmentsStore.getState().panelWorktree).toBe(WORKTREE)
  })
})

describe('AgentEnvironmentLine with no running environment, ready or full', () => {
  it('offers to start an environment when the spec is there, and shows it starting', async () => {
    answerReadiness({ state: 'ready', reason: null })
    up.mockReturnValue(new Promise(() => {}))
    renderLine()
    expect(await screen.findByText('No environment running')).toBeTruthy()
    expect(screen.getByText('.devcontainer/devcontainer.json found')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Start environment' }))
    expect(up).toHaveBeenCalledWith({ worktree: WORKTREE })
    expect(screen.getByText('Environment starting')).toBeTruthy()
  })

  it('asks again when a down environment is on record', async () => {
    resetStore(useEnvironmentsStore, { environments: [environment({ state: 'down' })] })
    answerReadiness({ state: 'ready', reason: null })
    renderLine()
    expect(await screen.findByText('No environment running')).toBeTruthy()
    expect(readiness).toHaveBeenCalledWith({ worktree: WORKTREE })
  })

  it('says why when every slot is taken, and Open Environments opens that tab', async () => {
    answerReadiness({ state: 'full', reason: '3 environments are running; stop one first' })
    renderLine()
    expect(await screen.findByText('3 environments are running; stop one first')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Open Environments' }))
    expect(useExtensionRegistry.getState().activeGlobalTabId).toBe('core.environments')
  })
})

describe('AgentEnvironmentLine when environments cannot start here', () => {
  it('says environments are off, and Open Settings opens the Terminal section', async () => {
    answerReadiness({ state: 'off', reason: null })
    renderLine()
    expect(await screen.findByText('Environments are off')).toBeTruthy()
    expect(screen.getByText('Turn them on in Settings, under Terminal')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Open Settings' }))
    expect(useSettingsPanel.getState().section).toBe('terminal')
  })

  it('says there is no spec, and Set up an environment hands off to the caller', async () => {
    answerReadiness({ state: 'no-spec', reason: null })
    const onSetUp = vi.fn()
    renderLine(onSetUp)
    expect(await screen.findByText('No environment for this worktree')).toBeTruthy()
    expect(screen.getByText('No .devcontainer/devcontainer.json')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Set up an environment' }))
    expect(onSetUp).toHaveBeenCalledOnce()
  })

  it('says why environments cannot run here, with no button', async () => {
    answerReadiness({ state: 'unavailable', reason: 'Apple container is not installed' })
    renderLine()
    expect(await screen.findByText('Apple container is not installed')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('AgentEnvironmentLine reads readiness again', () => {
  it('when another environment stops, freeing a slot', async () => {
    answerReadiness({ state: 'full', reason: '3 environments are running; stop one first' })
    renderLine()
    expect(await screen.findByText('3 environments are running; stop one first')).toBeTruthy()
    answerReadiness({ state: 'ready', reason: null })
    act(() => {
      resetStore(useEnvironmentsStore, {
        environments: [environment({ worktree: '/wt/other', state: 'down' })],
      })
    })
    expect(await screen.findByText('No environment running')).toBeTruthy()
  })

  it('when an agent turn ends, so a spec the agent just wrote shows', async () => {
    useSessionStore.setState({
      sessions: new Map([['agent-1', terminalSessionOf({ id: 'agent-1', projectId: 'p1' })]]),
    })
    useSessionStore.getState().setAgentTurn('agent-1', true)
    answerReadiness({ state: 'no-spec', reason: null })
    renderLine()
    expect(await screen.findByText('No environment for this worktree')).toBeTruthy()
    answerReadiness({ state: 'ready', reason: null })
    act(() => useSessionStore.getState().setAgentTurn('agent-1', false))
    expect(await screen.findByText('No environment running')).toBeTruthy()
  })
})
