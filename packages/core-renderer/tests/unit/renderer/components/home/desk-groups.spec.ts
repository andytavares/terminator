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

describe('taskGroups — the Needs you queue shows', () => {
  it('puts a needs-you task in the group of its most urgent other lane', () => {
    const asking = threadWith('rate-limits', ['needs-you', 'quiet', 'running'])
    expect(idsOf(taskGroups([asking], 'move', { queueShown: true }))).toEqual([
      ['running', ['rate-limits']],
    ])
  })

  it('puts a task whose only lane asks in Quiet', () => {
    const asking = threadWith('staging-429s', ['needs-you'])
    expect(idsOf(taskGroups([asking], 'move', { queueShown: true }))).toEqual([
      ['quiet', ['staging-429s']],
    ])
  })

  it('does not move a task into Done because one lane is done', () => {
    const asking = threadWith('half-shipped', ['needs-you', 'done'])
    expect(idsOf(taskGroups([asking], 'move', { queueShown: true }))).toEqual([
      ['quiet', ['half-shipped']],
    ])
  })

  it('leaves the threads in place when grouped by repo or by none', () => {
    const asking = threadWith('rate-limits', ['needs-you', 'running'])
    const [byRepo] = taskGroups([asking], 'repo', { queueShown: true })
    expect(byRepo.threads[0].state).toBe('needs-you')
    const [all] = taskGroups([asking], 'none', { queueShown: true })
    expect(all.threads[0].state).toBe('needs-you')
  })
})

describe('taskGroups — the Needs you queue is hidden', () => {
  it('keeps a needs-you task in its Needs you group', () => {
    const asking = threadWith('rate-limits', ['needs-you', 'running'])
    expect(idsOf(taskGroups([asking], 'move', { queueShown: false }))).toEqual([
      ['needs-you', ['rate-limits']],
    ])
  })
})
