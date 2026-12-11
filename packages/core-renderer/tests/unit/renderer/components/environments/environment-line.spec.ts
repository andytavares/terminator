import { describe, it, expect } from 'vitest'
import { environmentLineOf } from '../../../../../src/components/environments/environment-line'
import type { Environment } from '../../../../../../core-shared/src/schemas/environment.schema'

function environment(over: Partial<Environment> = {}): Environment {
  return {
    id: 'env-1',
    worktree: '/wt/coupon',
    backend: 'apple-container',
    state: 'up',
    ip: '192.168.64.7',
    url: 'http://192.168.64.7:30001',
    ports: [30001],
    egress: 'firewall',
    blocked: 0,
    reason: null,
    startedAt: null,
    ...over,
  }
}

describe('environmentLineOf', () => {
  it('says up, with the URL and no blocked count when nothing was refused', () => {
    expect(environmentLineOf(environment())).toEqual({
      text: 'Environment up',
      url: 'http://192.168.64.7:30001',
      blocked: 0,
      proxyOnly: false,
    })
  })

  it('carries the blocked count', () => {
    expect(environmentLineOf(environment({ blocked: 3 }))?.blocked).toBe(3)
  })
})

describe('environmentLineOf — the other states', () => {
  it('says starting with no URL', () => {
    expect(environmentLineOf(environment({ state: 'starting', url: null }))).toMatchObject({
      text: 'Environment starting',
      url: null,
    })
  })

  it('says failed with the reason', () => {
    const line = environmentLineOf(
      environment({ state: 'failed', url: null, reason: 'Image pull failed' })
    )
    expect(line?.text).toBe('Environment failed · Image pull failed')
  })

  it('says failed alone when there is no reason', () => {
    const line = environmentLineOf(environment({ state: 'failed', url: null, reason: null }))
    expect(line?.text).toBe('Environment failed')
  })

  it('flags egress that is proxy-only', () => {
    expect(environmentLineOf(environment({ egress: 'proxy-only' }))?.proxyOnly).toBe(true)
  })

  it('shows no line for a stopped environment', () => {
    expect(environmentLineOf(environment({ state: 'down', url: null }))).toBeNull()
  })
})
