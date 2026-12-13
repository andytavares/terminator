import { describe, it, expect, vi } from 'vitest'
import { handoffContextMarkdown } from '../../../src/handoffs/handoff-context'
import type { Handoff } from '../../../../core-shared/src/schemas/handoff.schema'

vi.mock('electron', () => ({ app: { getPath: () => '/never-written' } }))

const mergePr: Handoff = {
  id: 'h-487',
  title: 'Merge PR 487',
  why: 'The release waits on it',
  steps: [
    {
      action: 'Merge the pull request',
      where: { kind: 'mac-terminal', folder: '/Users/me/repos/terminator' },
      command: 'gh pr merge 487 --squash',
      expect: 'Merged pull request #487',
      ifNot: 'Paste the error into the agent terminal',
    },
  ],
  doneWhen: 'gh pr view 487 says MERGED',
  claudeSessionId: 'session-1',
  terminalId: 'terminal-1',
  projectDir: '/Users/me/repos/terminator',
  workspaceName: 'terminator',
  branch: 'feat/handoffs',
  createdAt: '2026-12-12T10:00:00.000Z',
  status: 'open',
  doneAt: null,
  doneBy: null,
  ticked: [],
}

const rotateKey: Handoff = {
  ...mergePr,
  id: 'h-key',
  title: 'Rotate the deploy key',
  doneWhen: 'the old key is revoked',
}

const doneHandoff: Handoff = {
  ...mergePr,
  id: 'h-done',
  title: 'Approve the DNS change',
  status: 'done',
  doneAt: '2026-12-12T11:00:00.000Z',
  doneBy: 'operator',
}

describe('handoffContextMarkdown', () => {
  it('is null when no handoff is open', () => {
    expect(handoffContextMarkdown([doneHandoff])).toBeNull()
  })

  it('lists each open handoff by id, title and done-when, and says how to close them', () => {
    expect(handoffContextMarkdown([mergePr, rotateKey])).toBe(
      [
        'You asked the person for these handoffs, still open:',
        '- #h-487 Merge PR 487 (done when: gh pr view 487 says MERGED)',
        '- #h-key Rotate the deploy key (done when: the old key is revoked)',
        'Check them with list_handoffs, and call complete_handoff once you have verified one is done.',
      ].join('\n')
    )
  })

  it('leaves out handoffs that are done', () => {
    expect(handoffContextMarkdown([doneHandoff, mergePr])).not.toContain('Approve the DNS change')
  })
})
