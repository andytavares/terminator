import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import React from 'react'
import { SettingsView } from '../../src/components/SettingsView.js'

// Everything Foundry can be configured with is registered through the
// application's own settings API, except the sensors panel — one row per
// sensor, where the operator turns it on, points it at a repository, and
// sees what it last did.

let invoke: ReturnType<typeof vi.fn>

function sensorRow(over: Record<string, unknown> = {}) {
  return {
    def: { id: 'ci-flake', description: 'CI flake watch' },
    rung: 'data-root',
    state: {
      enabled: false,
      repoPath: null,
      lastRunAt: null,
      lastProblem: null,
      ...(over.state as object satisfies object | undefined),
    },
    nextDueAt: null,
    ...over,
  }
}

type SensorRow = { def: { id: string }; state: { enabled: boolean; repoPath: string | null } }

/** Sets a sensor the way the channel does: no enabling without a repository. */
function setSensor(sensors: unknown[], payload: unknown) {
  const { id, enabled, repoPath } = payload as {
    id: string
    enabled?: boolean
    repoPath?: string | null
  }
  const row = (sensors as SensorRow[]).find((s) => s.def.id === id)
  if (row === undefined) return { error: `No sensor ${id}.` }
  const nextRepoPath = repoPath === undefined ? row.state.repoPath : repoPath
  const nextEnabled = enabled ?? row.state.enabled
  if (nextEnabled && nextRepoPath === null) {
    return { error: 'A sensor needs a repository before it can be enabled.' }
  }
  row.state.enabled = nextEnabled
  row.state.repoPath = nextRepoPath
  return { state: row.state }
}

function settingsReplies(
  over: Record<string, unknown>
): Record<string, (payload: unknown) => unknown> {
  const sensors = [...(((over.sensors as unknown[] | undefined) ?? [sensorRow()]) as unknown[])]
  return {
    'foundry:models-list': () => ({ models: [], selected: '' }),
    'foundry:ask-model': () => ({ selected: over.askModel ?? 'sonnet' }),
    'foundry:ask-model-set': (payload) => ({
      ok: true,
      selected: (payload as { model: string }).model,
    }),
    'foundry:sensors.list': () => ({ sensors }),
    'foundry:sensors.set': (payload) => setSensor(sensors, payload),
    'foundry:sensors.run-now': () => over.runNow ?? { recorded: 2, problem: null },
  }
}

function mount(over: Record<string, unknown> = {}) {
  const replies = settingsReplies(over)
  invoke = vi.fn(async (channel: string, payload?: unknown) =>
    channel in replies ? replies[channel](payload) : { ok: true }
  )
  Object.assign(window, {
    electronAPI: {
      usage: { record: vi.fn() },
      extensionBridge: { invoke, on: vi.fn(() => vi.fn()) },
    },
  })
  render(<SettingsView />)
}

beforeEach(() => vi.clearAllMocks())

describe('the settings page', () => {
  it('names the page in one headline, with a titled section per setting', async () => {
    mount()
    expect(await screen.findByRole('heading', { level: 1, name: 'Foundry settings' })).toBeTruthy()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('heading', { level: 2, name: 'Model for every agent' })).toBeTruthy()
  })

  it('sets out the models, the asks and the sensors and checks as three columns', async () => {
    mount()
    await screen.findByRole('heading', { level: 1, name: 'Foundry settings' })
    const titles = screen.getAllByRole('group').map((column) =>
      within(column)
        .getAllByRole('heading', { level: 2 })
        .map((heading) => heading.textContent)
    )
    expect(titles).toEqual([
      ['Model for every agent'],
      ['Model for answering asks', 'Everything else'],
      ['Sensors', 'Repository checks'],
    ])
  })
})

describe('the sensors panel', () => {
  describe('enabling', settingsViewEnablingTests)
  describe('enabling with a repository', enablingWithARepositoryTests)
  describe('the last run', theLastRunTests)
  describe('running now', runningNowTests)
})

function settingsViewEnablingTests() {
  it('shows one row per sensor, with its description and rung', async () => {
    mount()
    await screen.findByText('CI flake watch')
    expect(screen.getByText('your Foundry data folder')).toBeTruthy()
  })

  it('refuses to enable a sensor with no repository, and shows why', async () => {
    const user = userEvent.setup()
    mount()
    await screen.findByText('CI flake watch')
    await user.click(await screen.findByRole('checkbox', { name: /Enable CI flake watch/i }))
    expect(
      await screen.findByText('A sensor needs a repository before it can be enabled.')
    ).toBeTruthy()
  })
}

function enablingWithARepositoryTests() {
  it('enables once a repository is given', async () => {
    const user = userEvent.setup()
    mount()
    await screen.findByText('CI flake watch')
    await user.type(
      await screen.findByRole('textbox', { name: /Repository for CI flake watch/i }),
      '/repos/app'
    )
    await user.click(screen.getByRole('checkbox', { name: /Enable CI flake watch/i }))
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('foundry:sensors.set', {
        id: 'ci-flake',
        enabled: true,
        repoPath: '/repos/app',
      })
    )
    await waitFor(() =>
      expect(
        (screen.getByRole('checkbox', { name: /Enable CI flake watch/i }) as HTMLInputElement)
          .checked
      ).toBe(true)
    )
  })
}

function theLastRunTests() {
  it('shows the last run, next due and last problem', async () => {
    mount({
      sensors: [
        sensorRow({
          state: {
            enabled: true,
            repoPath: '/repos/app',
            lastRunAt: '2026-09-20T10:00:00.000Z',
            lastProblem: 'the toolchain was unavailable',
          },
          nextDueAt: '2026-09-20T12:00:00.000Z',
        }),
      ],
    })
    await screen.findByText('CI flake watch')
    expect(screen.getByText(/2026-09-20T10:00:00.000Z/)).toBeTruthy()
    expect(screen.getByText(/2026-09-20T12:00:00.000Z/)).toBeTruthy()
    expect(screen.getByText(/the toolchain was unavailable/)).toBeTruthy()
  })
}

function runningNowTests() {
  it('runs a sensor now and shows what it recorded', async () => {
    const user = userEvent.setup()
    mount({ runNow: { recorded: 3, problem: null } })
    await screen.findByText('CI flake watch')
    await user.click(await screen.findByRole('button', { name: 'Run now' }))
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('foundry:sensors.run-now', { id: 'ci-flake' })
    )
    expect(await screen.findByText('Recorded 3.')).toBeTruthy()
  })

  it('runs a sensor now and shows the problem it hit', async () => {
    const user = userEvent.setup()
    mount({ runNow: { recorded: 0, problem: 'could not reach the repository' } })
    await screen.findByText('CI flake watch')
    await user.click(await screen.findByRole('button', { name: 'Run now' }))
    expect(await screen.findByText(/could not reach the repository/)).toBeTruthy()
  })
}

describe('the model that answers asks', () => {
  it('shows Sonnet chosen by default', async () => {
    mount()
    const sonnet = await screen.findByRole('button', { name: /Sonnet/ })
    expect(sonnet.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: /Opus/ }).getAttribute('aria-pressed')).toBe('false')
  })

  it('switches asks to Opus and saves the choice', async () => {
    const user = userEvent.setup()
    mount()
    await user.click(await screen.findByRole('button', { name: /Opus/ }))
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('foundry:ask-model-set', { model: 'opus' })
    )
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Opus/ }).getAttribute('aria-pressed')).toBe('true')
    )
  })

  it('shows Opus chosen when that is what was saved', async () => {
    mount({ askModel: 'opus' })
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Opus/ }).getAttribute('aria-pressed')).toBe('true')
    )
  })
})
