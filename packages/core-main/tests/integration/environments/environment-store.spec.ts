import { describe, it, expect, beforeEach } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { wrapDb } from '../../../src/db/index'
import { createEnvironmentStore } from '../../../src/environments/environment-store'
import type { Environment } from '../../../../core-shared/src/schemas/environment.schema'

const web: Environment = {
  id: 'terminator-1a2b3c4d',
  worktree: '/repo/web',
  backend: 'apple-container',
  state: 'up',
  ip: '192.168.64.5',
  url: 'http://localhost:3000',
  ports: [3000, 5432],
  egress: 'proxy-only',
  blocked: 2,
  reason: 'Egress is proxy-only: the image has no nft, so a program can get around the proxy',
  startedAt: '2026-12-11T10:00:00.000Z',
}

let store: ReturnType<typeof createEnvironmentStore>

beforeEach(async () => {
  store = createEnvironmentStore(wrapDb(new DatabaseSync(':memory:')))
  await store.init()
})

describe('environment store', () => {
  it('returns null for a worktree it has not seen', async () => {
    expect(await store.get('/repo/web')).toBeNull()
  })

  it('gives back exactly what was saved, ports and nulls included', async () => {
    await store.save(web)
    await store.save({
      ...web,
      worktree: '/repo/api',
      id: 'terminator-ffff0000',
      ports: [],
      ip: null,
    })
    expect(await store.get('/repo/web')).toEqual(web)
    expect(await store.get('/repo/api')).toMatchObject({ ports: [], ip: null })
  })

  it('keeps one row per worktree: a second save replaces the first', async () => {
    await store.save(web)
    await store.save({ ...web, state: 'down', ip: null, url: null })
    expect(await store.list()).toEqual([{ ...web, state: 'down', ip: null, url: null }])
  })

  it('opens an existing table without losing its rows', async () => {
    await store.save(web)
    await store.init()
    expect(await store.list()).toEqual([web])
  })
})
