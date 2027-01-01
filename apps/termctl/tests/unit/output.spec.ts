import { describe, it, expect } from 'vitest'
import { formatResult } from '../../src/output'

describe('formatResult: tables', () => {
  it('prints an array of objects as a table of their top-level scalar fields', () => {
    const tasks = [
      { id: 't1', title: 'Ship termctl', done: false, lanes: [{ kind: 'session' }] },
      { id: 't22', title: 'Docs', done: true, ticket: null, lanes: [] },
    ]
    expect(formatResult(JSON.stringify(tasks), { json: false })).toBe(
      [
        'id   title         done   ticket',
        't1   Ship termctl  false',
        't22  Docs          true',
        '',
      ].join('\n')
    )
  })

  it('prints the rows of an object whose only field is an array of objects as a table', () => {
    const result = { workspaces: [{ id: 'w1', name: 'terminator', tags: [] }] }
    expect(formatResult(JSON.stringify(result), { json: false })).toBe('id  name\nw1  terminator\n')
  })
})

const session = {
  sessionId: '7df6ef18-0000-4000-8000-000000000000',
  kind: 'terminal',
  agent: 'claude',
  title: 'Invoice table',
  workspace: 'Billing',
  project: 'invoices',
  branch: 'feat/invoices',
  cwd: '/repos/invoices',
  state: 'working',
  ask: null,
  firstPrompt: 'Build it',
  lastReply: `Running the\nbackfill on staging.${' More.'.repeat(40)}`,
  outputs: [],
  lastActivity: '2027-01-01T10:05:00.000Z',
  isCaller: true,
}

describe('formatResult: the session list', () => {
  it('prints a few columns, each on one line, with long text cut', () => {
    const result = JSON.stringify({ sessions: [session] })
    const [header, row, end] = formatResult(result, {
      json: false,
      tool: 'list_sessions',
    }).split('\n')
    expect(header.split(/\s{2,}/)).toEqual([
      'sessionId',
      'kind',
      'title',
      'branch',
      'state',
      'isCaller',
      'lastReply',
    ])
    expect(row).toContain(`${session.sessionId}  terminal  Invoice table  feat/invoices  working`)
    expect(row).toMatch(/Running the backfill on staging\. More\..*…$/)
    expect(row.length).toBeLessThan(180)
    expect(end).toBe('')
  })

  it('prints every field whole with --json', () => {
    const text = JSON.stringify({ sessions: [session] })
    expect(formatResult(text, { json: true, tool: 'list_sessions' })).toBe(`${text}\n`)
  })
})

describe('formatResult: other results', () => {
  it('prints any other result as indented JSON', () => {
    expect(formatResult('{"version":"1.2.3"}', { json: false })).toBe(
      '{\n  "version": "1.2.3"\n}\n'
    )
  })

  it('prints the raw result with --json', () => {
    expect(formatResult('[{"id":"t1"}]', { json: true })).toBe('[{"id":"t1"}]\n')
  })

  it('prints a result that is not JSON as it is', () => {
    expect(formatResult('Window shown', { json: false })).toBe('Window shown\n')
  })
})

describe('formatResult: one result of a tool with columns', () => {
  const task = {
    id: '627f30a9',
    text: 'Review PR 549',
    status: 'open',
    place: 'today',
    dueDate: '2027-01-04',
    devHints: 'Start with the store.',
  }

  it('prints an edited task as a row', () => {
    expect(formatResult(JSON.stringify({ task }), { json: false, tool: 'edit_vault_task' })).toBe(
      [
        'id        place  status  dueDate     text',
        '627f30a9  today  open    2027-01-04  Review PR 549',
        '',
      ].join('\n')
    )
  })

  it('prints where a task moved', () => {
    const moved = JSON.stringify({ taskId: '627f30a9', place: 'today' })
    expect(formatResult(moved, { json: false, tool: 'move_vault_task' })).toBe(
      'taskId    place\n627f30a9  today\n'
    )
  })
})

describe('formatResult: an answer from a session', () => {
  it('prints the answer as text, under the state', () => {
    const asked = JSON.stringify({
      answer: 'Two steps left.\nAn hour.',
      state: 'working',
      ask: null,
    })
    expect(formatResult(asked, { json: false, tool: 'ask_session' })).toBe(
      'State: working\nTwo steps left.\nAn hour.\n'
    )
  })

  it('prints the facts when the session could not be asked', () => {
    const facts = { answer: null, state: 'idle' }
    expect(formatResult(JSON.stringify(facts), { json: false, tool: 'ask_session' })).toBe(
      `${JSON.stringify(facts, null, 2)}\n`
    )
  })
})
