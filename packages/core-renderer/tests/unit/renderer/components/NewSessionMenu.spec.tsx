import React from 'react'
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Project, Workspace } from '../../../../../core-shared/src/types/index'
import { NewSessionMenu } from '../../../../src/components/session/NewSessionMenu'
import { useWorkspaceStore } from '../../../../src/stores/workspace.store'
import {
  projectFixture,
  seedStore,
  workspaceFixture,
} from '../../../../../test-support/src/renderer-stores'

const repo = (id: string, name: string): Workspace => workspaceFixture({ id, name })
const branch = (id: string, workspaceId: string, name: string): Project =>
  projectFixture({ id, workspaceId, name })

/** Each branch row's repo, then its branch, in menu order. */
const BRANCH_ROWS = [
  ['terminator', 'main'],
  ['terminator', 'session-home'],
  ['northwind', 'rate-limits'],
]

let onBranch: Mock<(projectId: string) => void>
let onScratch: Mock<() => void>

async function open(user: ReturnType<typeof userEvent.setup>) {
  render(<NewSessionMenu onStartInBranch={onBranch} onStartScratch={onScratch} />)
  await user.click(screen.getByRole('button', { name: 'New terminal' }))
}

beforeEach(() => {
  vi.clearAllMocks()
  onBranch = vi.fn()
  onScratch = vi.fn()
  seedStore(useWorkspaceStore, {
    workspaces: [repo('w1', 'terminator'), repo('w2', 'northwind')],
    projectsByWorkspaceId: new Map([
      ['w1', [branch('p1', 'w1', 'main'), branch('p2', 'w1', 'session-home')]],
      ['w2', [branch('p3', 'w2', 'rate-limits')]],
    ]),
  })
})

describe('NewSessionMenu', () => {
  it('is closed until asked', () => {
    render(<NewSessionMenu onStartInBranch={onBranch} onStartScratch={onScratch} />)
    expect(screen.queryByRole('menu', { name: 'Start a terminal' })).toBeNull()
  })

  it('starts a terminal in the branch chosen, and closes', async () => {
    const user = userEvent.setup()
    await open(user)
    await user.click(
      screen.getByRole('menuitem', { name: 'New terminal in terminator / session-home' })
    )
    expect(onBranch).toHaveBeenCalledWith('p2')
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('closes on a click elsewhere', async () => {
    const user = userEvent.setup()
    await open(user)
    await user.click(document.body)
    expect(screen.queryByRole('menu')).toBeNull()
  })
})

describe('NewSessionMenu rows', () => {
  it('names the repo and the branch in each row, with no repo heading above them', async () => {
    const user = userEvent.setup()
    await open(user)
    const menu = screen.getByRole('menu', { name: 'Start a terminal' })
    const rows = within(menu).getAllByRole('menuitem').slice(0, 3)
    rows.forEach((row, at) => BRANCH_ROWS[at].forEach((text) => within(row).getByText(text)))
    expect(within(menu).getAllByText('terminator')).toHaveLength(2)
    expect(within(menu).getAllByText('northwind')).toHaveLength(1)
  })

  it('lists one row per branch, then a scratch terminal', async () => {
    const user = userEvent.setup()
    await open(user)
    const menu = screen.getByRole('menu', { name: 'Start a terminal' })
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((i) => i.getAttribute('aria-label'))
    ).toEqual([
      'New terminal in terminator / main',
      'New terminal in terminator / session-home',
      'New terminal in northwind / rate-limits',
      'New scratch terminal',
    ])
  })
})

describe('NewSessionMenu — starts a scratch terminal', () => {
  it('starts a scratch terminal', async () => {
    const user = userEvent.setup()
    await open(user)
    await user.click(screen.getByRole('menuitem', { name: 'New scratch terminal' }))
    expect(onScratch).toHaveBeenCalled()
  })

  it('offers a scratch terminal even with no repos at all', async () => {
    const user = userEvent.setup()
    seedStore(useWorkspaceStore, { workspaces: [], projectsByWorkspaceId: new Map() })
    await open(user)
    const menu = screen.getByRole('menu', { name: 'Start a terminal' })
    expect(within(menu).getAllByRole('menuitem')).toHaveLength(1)
    expect(within(menu).getByText('No branches yet')).toBeTruthy()
  })
})
