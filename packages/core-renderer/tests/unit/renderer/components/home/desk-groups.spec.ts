import { describe, it, expect } from 'vitest'
import { taskGroups } from '../../../../../src/components/home/desk-groups'
import type { TaskState } from '../../../../../src/home/task-state'
import type { WorkThread } from '../../../../../src/home/work-threads'

function threadWith(key: string, laneStates: TaskState[]): WorkThread {
  return {
    key,
    title: key,
    state: laneStates.includes('needs-you') ? 'needs-you' : laneStates[0],
    lanes: laneStates.map((state, index) => ({
      repoRoot: `/repos/r${index}`,
      repoName: `r${index}`,
      repoColor: null,
      branch: 'rate-limits',
      state,
      sessionIds: [],
    })),
    lastActivity: 0,
    startedAt: 0,
    focus: false,
    archived: false,
  } as unknown as WorkThread
}

const idsOf = (groups: ReturnType<typeof taskGroups>) =>
  groups.map((g) => [g.id, g.threads.map((t) => t.key)])

describe('taskGroups — a task that asks', () => {
  it('files under Needs you, as its glyph and now line say, whatever its other lanes do', () => {
    const asking = threadWith('rate-limits', ['needs-you', 'quiet', 'running'])
    expect(idsOf(taskGroups([asking], 'move'))).toEqual([['needs-you', ['rate-limits']]])
  })

  it('files a task whose only lane asks under Needs you', () => {
    const asking = threadWith('staging-429s', ['needs-you'])
    expect(idsOf(taskGroups([asking], 'move'))).toEqual([['needs-you', ['staging-429s']]])
  })

  it('files a half-shipped task that asks under Needs you, not Done', () => {
    const asking = threadWith('half-shipped', ['needs-you', 'done'])
    expect(idsOf(taskGroups([asking], 'move'))).toEqual([['needs-you', ['half-shipped']]])
  })

  it('keeps the task in place when grouped by workspace or by none', () => {
    const asking = threadWith('rate-limits', ['needs-you', 'running'])
    const [byRepo] = taskGroups([asking], 'repo')
    expect(byRepo.threads[0].state).toBe('needs-you')
    const [all] = taskGroups([asking], 'none')
    expect(all.threads[0].state).toBe('needs-you')
  })
})
