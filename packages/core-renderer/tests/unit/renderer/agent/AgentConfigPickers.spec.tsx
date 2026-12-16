import type { AgentConfigOption } from '@terminator/extension-sdk'
import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, act, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { AgentConfigPickers } from '../../../../src/components/agent/AgentConfigPickers'
import { installElectronApi, pushedEvent } from '../../../../../test-support/src/electron-api'

const recordUse = vi.hoisted(() => vi.fn())
vi.mock('../../../../src/usage/record', () => ({ recordUse }))

const agents = { configGet: vi.fn(), setConfig: vi.fn() }
const configs = pushedEvent<[{ sessionId: string; configOptions: AgentConfigOption[] }]>()

const choices = (...names: string[]) => names.map((name) => ({ value: name.toLowerCase(), name }))

const MODE: AgentConfigOption = {
  id: 'mode',
  name: 'Mode',
  currentValue: 'default',
  options: [{ value: 'default', name: 'Default' }],
}
const FAST: AgentConfigOption = {
  id: 'fast',
  name: 'Fast',
  currentValue: 'off',
  options: choices('Off', 'On'),
}
const AGENT: AgentConfigOption = {
  id: 'agent',
  name: 'Agent',
  currentValue: 'default',
  options: choices('Default', 'at:worker'),
}
const MODEL: AgentConfigOption = {
  id: 'model',
  name: 'Model',
  currentValue: 'default (recommended)',
  options: choices(
    'Default (recommended)',
    'Opus 5.5',
    'Sonnet 5.5',
    'Haiku 5.5',
    'Opus 5',
    'Sonnet 5',
    'Opus 4.5',
    'Sonnet 4.5',
    'Opus 4.1',
    'Opus 4',
    'Sonnet 4',
    'Sonnet 3.7'
  ),
}
const EFFORT: AgentConfigOption = {
  id: 'effort',
  name: 'Effort',
  currentValue: 'high',
  options: choices('Default', 'Low', 'Medium', 'High', 'Xhigh', 'Max'),
}

function offer(...options: AgentConfigOption[]): void {
  agents.configGet.mockResolvedValue({ data: options })
}

async function mountPickers(): Promise<void> {
  render(<AgentConfigPickers sessionId="agent-1" />)
  await act(async () => {})
}

beforeEach(() => {
  vi.clearAllMocks()
  agents.setConfig.mockResolvedValue({ data: true })
  installElectronApi({
    agents: { ...agents, onConfigChanged: configs.addListener },
  })
})

/** Mounts with Effort on High, opens its menu and picks Max. */
async function pickMaxEffort(): Promise<void> {
  const user = userEvent.setup()
  await mountPickers()
  await user.click(screen.getByRole('button', { name: 'Effort: High' }))
  await user.click(within(screen.getByRole('menu', { name: 'Effort' })).getByText('Max'))
}

describe('AgentConfigPickers: which pickers show', () => {
  it('shows Agent, Model and Effort with their current choice, and no picker for Mode or Fast', async () => {
    offer(MODE, MODEL, EFFORT, FAST, AGENT)
    await mountPickers()

    const names = screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'))
    expect(names).toEqual(['Agent: Default', 'Model: Default (recommended)', 'Effort: High'])
  })

  it('shows no picker when the session offers none of Agent, Model and Effort', async () => {
    offer(MODE, FAST)
    await mountPickers()

    expect(screen.queryAllByRole('button')).toEqual([])
  })
})

describe('AgentConfigPickers: picking a value', () => {
  it('asks the agent for the picked value and shows it once the agent pushes its answer', async () => {
    offer(EFFORT)
    await pickMaxEffort()

    expect(agents.setConfig).toHaveBeenCalledWith({
      sessionId: 'agent-1',
      configId: 'effort',
      value: 'max',
    })
    expect(screen.getByRole('button', { name: 'Effort: High' })).toBeTruthy()
    act(() =>
      configs.deliver({ sessionId: 'agent-1', configOptions: [{ ...EFFORT, currentValue: 'max' }] })
    )
    expect(screen.getByRole('button', { name: 'Effort: Max' })).toBeTruthy()
  })

  it.each([
    ['refuses the change', { data: false }],
    ['answers with an error', { error: 'agent-failed', message: 'The agent stopped.' }],
  ])('keeps the old choice and says so when the agent %s', async (_case, reply) => {
    offer(EFFORT)
    agents.setConfig.mockResolvedValue(reply)
    await pickMaxEffort()

    expect(screen.getByRole('button', { name: 'Effort: High' })).toBeTruthy()
    expect(await screen.findByText("Effort didn't change.")).toBeTruthy()
  })
})

describe('AgentConfigPickers: the session options', () => {
  it('keeps a push that lands while the first read is still out', async () => {
    let answer: (reply: { data: AgentConfigOption[] }) => void = () => undefined
    agents.configGet.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    render(<AgentConfigPickers sessionId="agent-1" />)
    act(() =>
      configs.deliver({ sessionId: 'agent-1', configOptions: [{ ...EFFORT, currentValue: 'max' }] })
    )
    await act(async () => answer({ data: [EFFORT] }))
    expect(screen.getByRole('button', { name: 'Effort: Max' })).toBeTruthy()
  })

  it('stops showing a refusal once a menu opens again', async () => {
    offer(EFFORT)
    agents.setConfig.mockResolvedValue({ data: false })
    await pickMaxEffort()
    await screen.findByText("Effort didn't change.")
    await userEvent.setup().click(screen.getByRole('button', { name: 'Effort: High' }))
    expect(screen.queryByText("Effort didn't change.")).toBeNull()
  })
})

describe('AgentConfigPickers: what the menu lists', () => {
  it("shows a choice's description under its name", async () => {
    const options = [
      { value: 'default', name: 'Default', description: 'Standard Claude Code agent' },
      { value: 'at:worker', name: 'at:worker' },
    ]
    offer({ ...AGENT, options })
    await mountPickers()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Agent: Default' }))
    const menu = screen.getByRole('menu', { name: 'Agent' })
    expect(within(menu).getByText('Standard Claude Code agent')).toBeTruthy()
  })

  it('says so when the filter matches nothing', async () => {
    offer(MODEL)
    const user = userEvent.setup()
    await mountPickers()
    await user.click(screen.getByRole('button', { name: 'Model: Default (recommended)' }))
    const menu = screen.getByRole('menu', { name: 'Model' })
    await user.type(within(menu).getByRole('textbox', { name: 'Filter Model' }), 'gpt')
    expect(within(menu).queryAllByRole('menuitem')).toEqual([])
    expect(within(menu).getByText('No matches')).toBeTruthy()
  })
})

describe('AgentConfigPickers: the menu', () => {
  it('ends the menu with a note that the change applies from the next turn', async () => {
    offer(EFFORT)
    const user = userEvent.setup()
    await mountPickers()

    await user.click(screen.getByRole('button', { name: 'Effort: High' }))

    const menu = screen.getByRole('menu', { name: 'Effort' })
    expect(within(menu).getByText('Applies from the next turn.')).toBeTruthy()
    expect(within(menu).queryByRole('textbox')).toBeNull()
  })

  it('filters a long menu by name, ignoring case', async () => {
    offer(MODEL)
    const user = userEvent.setup()
    await mountPickers()

    await user.click(screen.getByRole('button', { name: 'Model: Default (recommended)' }))
    const menu = screen.getByRole('menu', { name: 'Model' })
    await user.type(within(menu).getByRole('textbox', { name: 'Filter Model' }), 'HAI')

    const shown = within(menu).getAllByRole('menuitem')
    expect(shown.map((item) => item.textContent)).toEqual(['Haiku 5.5'])
  })
})
