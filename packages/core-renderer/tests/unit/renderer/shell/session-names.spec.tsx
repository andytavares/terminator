// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, beforeEach } from 'vitest'
import { act, render } from '@testing-library/react'
import { useSessionNames } from '../../../../src/shell/bootstrap'
import { useSessionStore } from '../../../../src/stores/session.store'
import { useSettingsStore } from '../../../../src/stores/settings.store'
import { installElectronApi, pushedEvent } from '../../../../../test-support/src/electron-api'
import { resetStore, terminalSessionOf } from '../../../../../test-support/src/renderer-stores'
import { DEFAULT_GLOBAL_SETTINGS } from '../../../../../core-shared/src/schemas/settings.schema'
import type { SessionNameSuggestion } from '../../../../../core-shared/src/session-names'

type Named = { sessionId: string } & SessionNameSuggestion

function Shell(): null {
  useSessionNames()
  return null
}

const named = pushedEvent<[Named]>()
const titleOf = (sessionId: string) => useSessionStore.getState().sessions.get(sessionId)?.tabTitle

/** Names tabs from their first prompt set to `on`. */
const nameFromPrompt = (on: boolean): void =>
  resetStore(useSettingsStore, {
    globalSettings: {
      ...DEFAULT_GLOBAL_SETTINGS,
      ui: { ...DEFAULT_GLOBAL_SETTINGS.ui, nameSessionsFromPrompt: on },
    },
  })

const issueName: Named = {
  sessionId: 'term-1',
  name: 'Issue #12',
  source: {
    kind: 'gh',
    title: 'Login fails on Safari',
    url: 'https://github.com/acme/web/issues/12',
  },
}

beforeEach(() => {
  installElectronApi({ sessions: { onNamed: named.addListener } })
  const tab = terminalSessionOf({ id: 'term-1', projectId: 'proj-1', tabTitle: 'Terminal 2' })
  resetStore(useSessionStore, { sessions: new Map([['term-1', tab]]) })
})

describe('useSessionNames', () => {
  it('names a terminal that still has its Terminal N name when main names it', () => {
    nameFromPrompt(true)
    render(<Shell />)
    act(() => named.deliver(issueName))
    expect(titleOf('term-1')).toBe('Issue #12')
    expect(useSessionStore.getState().sessions.get('term-1')?.titleLink).toEqual({
      title: 'Login fails on Safari',
      url: 'https://github.com/acme/web/issues/12',
    })
  })

  it('keeps the Terminal N name while naming tabs is turned off', () => {
    nameFromPrompt(false)
    render(<Shell />)
    act(() => named.deliver(issueName))
    expect(titleOf('term-1')).toBe('Terminal 2')
  })
})

describe('useSessionNames in the remote renderer', () => {
  it('renders without session names, which the remote bridge leaves out', () => {
    installElectronApi({})
    expect(() => render(<Shell />)).not.toThrow()
  })
})
