import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { makeTempDir } from '../../../../test-support/src/temp-dir'
import {
  offerEnvironment,
  type EnvironmentOffer,
} from '../../../src/environments/offer-environment'
import type { AlertDestination } from '../../../../core-shared/src/schemas/alert-destination.schema'
import type { EnvironmentService } from '../../../src/environments/environment-service'

const notified = vi.hoisted(() => vi.fn())
const opened = vi.hoisted(() => vi.fn())
vi.mock('../../../src/notifications/notification-manager.js', () => ({
  notificationManager: { create: notified },
}))
vi.mock('../../../src/notifications/open-destination.js', () => ({
  openDestination: (destination: AlertDestination) => () => opened(destination),
}))
vi.mock('../../../src/logger.js', () => ({ logger: { warn: vi.fn(), error: vi.fn() } }))

function worktreeWithSpec(): string {
  const worktree = makeTempDir('env-offer-')
  mkdirSync(join(worktree, '.devcontainer'))
  writeFileSync(join(worktree, '.devcontainer', 'devcontainer.json'), '{ "image": "node:22" }')
  return worktree
}

const availability = vi.fn()
const status = vi.fn()
const up = vi.fn()
const service = async () => ({ availability, status, up }) as unknown as EnvironmentService
let offers: EnvironmentOffer[]
const notify = (offer: EnvironmentOffer) => void offers.push(offer)

beforeEach(() => {
  vi.clearAllMocks()
  offers = []
  availability.mockResolvedValue({ ok: true })
  status.mockResolvedValue(null)
  up.mockResolvedValue({ state: 'up' })
})

describe('offerEnvironment', () => {
  it('offers to start the environment of a new worktree, and starts it when pressed', async () => {
    const worktree = worktreeWithSpec()
    await offerEnvironment(worktree, service, notify)
    expect(offers).toHaveLength(1)
    expect(offers[0].title).toBe('Start an environment?')
    await offers[0].start()
    expect(up).toHaveBeenCalledWith(worktree)
  })

  it('offers nothing for a worktree with no devcontainer.json', async () => {
    await offerEnvironment(makeTempDir('env-offer-'), service, notify)
    expect(offers).toEqual([])
  })

  it('offers nothing when environments are off or cannot run here', async () => {
    availability.mockResolvedValue({ ok: false, reason: 'Environments are turned off' })
    await offerEnvironment(worktreeWithSpec(), service, notify)
    expect(offers).toEqual([])
  })

  it('offers nothing when the environment is already running', async () => {
    status.mockResolvedValue({ state: 'up' })
    await offerEnvironment(worktreeWithSpec(), service, notify)
    expect(offers).toEqual([])
  })

  it('resolves when environments have not started', async () => {
    const notStarted = async (): Promise<EnvironmentService> => {
      throw new Error('Environments have not started.')
    }
    await expect(offerEnvironment(worktreeWithSpec(), notStarted, notify)).resolves.toBeUndefined()
  })
})

describe('the notification that offers an environment', () => {
  it('opens the environment when clicked, and starts it only from the Start button', async () => {
    const worktree = worktreeWithSpec()
    await offerEnvironment(worktree, service)
    const { onClick, actions } = notified.mock.calls[0][0] as {
      onClick: () => void
      actions: Array<{ label: string; handler: () => void }>
    }
    onClick()
    expect(opened).toHaveBeenCalledWith({ kind: 'environment', worktree })
    expect(up).not.toHaveBeenCalled()
    expect(actions.map((action) => action.label)).toEqual(['Start environment'])
    actions[0].handler()
    expect(up).toHaveBeenCalledWith(worktree)
  })
})
