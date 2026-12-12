import { describe, expect, it } from 'vitest'
import { projectIdHolding } from '../../../src/handoffs/handoff-place'

const storefront = {
  folderPath: '/repos/storefront',
  projects: [
    { id: 'main-card', worktreePath: undefined },
    { id: 'coupon-card', worktreePath: '/repos/storefront/.worktrees/coupon' },
  ],
}

describe('projectIdHolding', () => {
  it('finds the worktree card for a folder inside its worktree', () => {
    expect(projectIdHolding([storefront], '/repos/storefront/.worktrees/coupon/src')).toBe(
      'coupon-card'
    )
  })

  it('finds the main checkout card, whose folder is the workspace folder', () => {
    expect(projectIdHolding([storefront], '/repos/storefront')).toBe('main-card')
  })

  it('does not take a sibling folder that only shares a prefix', () => {
    expect(projectIdHolding([storefront], '/repos/storefront-api')).toBeUndefined()
  })
})
