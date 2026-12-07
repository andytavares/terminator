import { describe, it, expect } from 'vitest'
import { CORE_FEATURES } from '../../../../../core-shared/src/usage/core-features'
import { CORE_SHORTCUTS } from '../../../../../test-support/src/quick-actions'
import { HOME_VIEW_NAMES } from '../../../../src/components/home/home-view'
import { declaredCoreActions } from '../../../../src/usage/track-surfaces'

// The usage store drops a use whose id nobody declared, so each id the renderer records must be
// in CORE_FEATURES or among the core actions track-surfaces declares.
const declaredIds = new Set([
  ...CORE_FEATURES.map((feature) => feature.id),
  ...declaredCoreActions().map((feature) => feature.id),
])
const undeclared = (ids: string[]): string[] => ids.filter((id) => !declaredIds.has(id))

describe('recorded core features are declared', () => {
  it('declares every action id a direct shortcut reports', () => {
    expect(undeclared(CORE_SHORTCUTS.map((shortcut) => shortcut.actionId))).toEqual([])
  })

  it('declares every Home view a switch records', () => {
    expect(undeclared(HOME_VIEW_NAMES.map((view) => `core.home.view.${view}`))).toEqual([])
  })
})
