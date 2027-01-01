/** `git:notify`: a notice the isolated view raises, and where clicking it goes. */
import { describe, it, expect } from 'vitest'
import { activateInWorkspaces } from './support/activate'

const WORKSPACE = { folderPath: '/work/widgets', worktreePaths: ['/work/widgets'] }

/** Activates over one workspace and returns what sends `git:notify` and the spies it reaches. */
function notifyOverOneWorkspace() {
  const { channels, createNotification, openAuxiliary } = activateInWorkspaces([WORKSPACE])
  const { schema, run } = channels.find(({ spec }) => spec.channel === 'git:notify')!.spec
  const notify = (payload: unknown) => run(schema.parse(payload))
  return { notify, createNotification, openAuxiliary }
}

const CREATED = { type: 'success', key: 'prCreated', title: 'Opened #42 Fix the cache' }

describe('a notice from the Git view', () => {
  it('opens the review of the pull request it names when clicked', async () => {
    const { notify, createNotification, openAuxiliary } = notifyOverOneWorkspace()
    await notify({ ...CREATED, pullRequest: { repoRoot: '/work/widgets', number: 42 } })
    createNotification.mock.calls[0][0].onClick?.()
    expect(openAuxiliary).toHaveBeenCalledWith(
      'pr-review',
      expect.objectContaining({ repoRoot: '/work/widgets', prNumber: '42' })
    )
  })

  it('leaves the click to the app when it names no pull request', async () => {
    const { notify, createNotification } = notifyOverOneWorkspace()
    await notify({ type: 'error', key: 'commitFailed', title: 'Commit failed' })
    expect(createNotification.mock.calls[0][0].onClick).toBeUndefined()
  })
})
