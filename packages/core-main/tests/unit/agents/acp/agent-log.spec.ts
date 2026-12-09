import { appendFileSync, existsSync, symlinkSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { createAgentLog } from '../../../../src/agents/acp/agent-log'
import { makeTempDir } from '../../../../../test-support/src/temp-dir'

describe('agent log', () => {
  it('returns the updates of a session in the order they were appended', () => {
    const log = createAgentLog({
      directory: join(makeTempDir('agent-log-'), 'nested'),
      now: () => 7,
    })
    log.append('s1', { sessionUpdate: 'agent_message_chunk', n: 1 }, 100)
    log.append('s2', { sessionUpdate: 'plan' }, 200)
    log.append('s1', { sessionUpdate: 'usage_update', n: 2 }, 300)
    expect(log.readHistory('s1')).toEqual([
      { sessionUpdate: 'agent_message_chunk', n: 1 },
      { sessionUpdate: 'usage_update', n: 2 },
    ])
  })

  it('returns nothing for a session that was never logged', () => {
    const log = createAgentLog({ directory: makeTempDir('agent-log-'), now: () => 0 })
    expect(log.readHistory('missing')).toEqual([])
  })

  it('skips a line a crash left half written', () => {
    const directory = makeTempDir('agent-log-')
    const log = createAgentLog({ directory, now: () => 0 })
    log.append('s1', { sessionUpdate: 'plan' }, 1)
    appendFileSync(join(directory, 's1.jsonl'), '{"at":1,"upd')
    expect(log.readHistory('s1')).toEqual([{ sessionUpdate: 'plan' }])
  })
})

describe('agent log times', () => {
  it('returns each update of a session with the time the caller appended it at', () => {
    const log = createAgentLog({ directory: makeTempDir('agent-log-'), now: () => 7 })
    log.append('s1', { sessionUpdate: 'agent_message_chunk', n: 1 }, 100)
    log.append('s2', { sessionUpdate: 'plan' }, 200)
    log.append('s1', { sessionUpdate: 'usage_update', n: 2 }, 300)
    expect(log.readTimedHistory('s1')).toEqual([
      { at: 100, update: { sessionUpdate: 'agent_message_chunk', n: 1 } },
      { at: 300, update: { sessionUpdate: 'usage_update', n: 2 } },
    ])
  })

  it('skips a line that carries no time', () => {
    const directory = makeTempDir('agent-log-')
    const log = createAgentLog({ directory, now: () => 0 })
    appendFileSync(join(directory, 's1.jsonl'), '{"update":{"sessionUpdate":"plan"}}\n')
    log.append('s1', { sessionUpdate: 'usage_update' }, 5)
    expect(log.readTimedHistory('s1')).toEqual([
      { at: 5, update: { sessionUpdate: 'usage_update' } },
    ])
  })
})

describe('agent log pruning', () => {
  it('prunes the logs nobody has written to within the age given', () => {
    const directory = makeTempDir('agent-log-')
    const day = 24 * 60 * 60 * 1000
    const log = createAgentLog({ directory, now: () => 40 * day })
    log.append('old', { sessionUpdate: 'plan' }, 1)
    log.append('recent', { sessionUpdate: 'plan' }, 1)
    utimesSync(join(directory, 'old.jsonl'), 1, 1)
    utimesSync(join(directory, 'recent.jsonl'), 35 * 24 * 3600, 35 * 24 * 3600)
    log.prune(30 * day)
    expect(existsSync(join(directory, 'old.jsonl'))).toBe(false)
    expect(log.readHistory('recent')).toEqual([{ sessionUpdate: 'plan' }])
  })

  it('prunes nothing when the folder does not exist yet', () => {
    const log = createAgentLog({ directory: join(makeTempDir('agent-log-'), 'none'), now: () => 0 })
    expect(() => log.prune(1)).not.toThrow()
  })

  it('prunes the rest when one log cannot be read, as one removed meanwhile', () => {
    const directory = makeTempDir('agent-log-')
    const log = createAgentLog({ directory, now: () => 10_000_000 })
    log.append('old', { sessionUpdate: 'plan' }, 1)
    utimesSync(join(directory, 'old.jsonl'), 1, 1)
    symlinkSync(join(directory, 'gone'), join(directory, 'dangling.jsonl'))
    expect(() => log.prune(1)).not.toThrow()
    expect(existsSync(join(directory, 'old.jsonl'))).toBe(false)
  })
})

describe('agent log removal', () => {
  it('removes the log of one session and keeps the others', () => {
    const log = createAgentLog({ directory: makeTempDir('agent-log-'), now: () => 0 })
    log.append('gone', { sessionUpdate: 'plan' }, 1)
    log.append('kept', { sessionUpdate: 'plan' }, 1)
    log.remove('gone')
    expect(log.readHistory('gone')).toEqual([])
    expect(log.readHistory('kept')).toEqual([{ sessionUpdate: 'plan' }])
  })

  it('removes nothing for a session that was never logged', () => {
    const log = createAgentLog({ directory: join(makeTempDir('agent-log-'), 'none'), now: () => 0 })
    expect(() => log.remove('never')).not.toThrow()
  })
})
