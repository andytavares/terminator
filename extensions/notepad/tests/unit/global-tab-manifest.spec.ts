import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// The shell hides the branch tree only for a global tab that declares ownNavigation.

describe('Notepad global tab', () => {
  it('declares its own navigation, so the branch tree hides while Notes shows', () => {
    const manifest = JSON.parse(readFileSync(join(__dirname, '../../manifest.json'), 'utf8'))
    expect(manifest.contributes.globalTab).toEqual({
      label: 'Notes',
      icon: 'file',
      view: 'main',
      ownNavigation: true,
    })
  })
})
