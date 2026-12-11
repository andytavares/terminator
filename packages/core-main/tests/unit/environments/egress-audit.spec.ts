import { describe, it, expect } from 'vitest'
import { createAuditLog, parseAuditLine } from '../../../src/environments/egress/audit'
import type { EgressEvent } from '../../../../core-shared/src/schemas/environment.schema'

const rejectLine = JSON.stringify({
  time: '2026-12-11T08:54:05.886-05:00',
  level: 'WARN',
  msg: 'request',
  audit: {
    host: 'example.com:443',
    method: 'CONNECT',
    path: '',
    action: 'reject',
    status_code: 403,
  },
  rejected_by: 'allowlist',
})

const allowLine = JSON.stringify({
  time: '2026-12-11T08:54:07.961-05:00',
  level: 'INFO',
  msg: 'request',
  audit: {
    host: 'httpbin.org',
    method: 'GET',
    path: '/headers',
    action: 'allow',
    status_code: 200,
  },
})

function event(host: string, action: EgressEvent['action']): EgressEvent {
  return { at: 't', host, method: 'GET', path: '/', action, status: null, rejectedBy: null }
}

describe('parseAuditLine', () => {
  it('reads a rejected request as a block with the transform that refused it', () => {
    expect(parseAuditLine(rejectLine)).toEqual({
      at: '2026-12-11T08:54:05.886-05:00',
      host: 'example.com',
      method: 'CONNECT',
      path: '',
      action: 'block',
      status: 403,
      rejectedBy: 'allowlist',
    })
  })

  it('reads an allowed request with no rejecting transform', () => {
    expect(parseAuditLine(allowLine)).toMatchObject({
      host: 'httpbin.org',
      path: '/headers',
      action: 'allow',
      status: 200,
      rejectedBy: null,
    })
  })

  it.each([
    ['text that is not JSON', 'listening on :8080'],
    ['a log line that is not a request', '{"level":"INFO","msg":"dns server starting"}'],
    ['an empty line', ''],
  ])('ignores %s', (_name, line) => {
    expect(parseAuditLine(line)).toBeNull()
  })
})

describe('createAuditLog', () => {
  it('keeps the newest events up to its cap, newest last', () => {
    const log = createAuditLog(3)
    for (const host of ['a', 'b', 'c', 'd']) log.push(event(host, 'allow'))
    expect(log.list({ blockedOnly: false, limit: 10 }).map((e) => e.host)).toEqual(['b', 'c', 'd'])
  })

  it('lists only blocks, and at most the limit, when asked', () => {
    const log = createAuditLog(10)
    log.push(event('a', 'block'))
    log.push(event('b', 'allow'))
    log.push(event('c', 'block'))
    log.push(event('d', 'block'))
    expect(log.list({ blockedOnly: true, limit: 2 }).map((e) => e.host)).toEqual(['c', 'd'])
  })
})
