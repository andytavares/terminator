import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// The shell hides the branch tree only for a global tab that declares ownNavigation. Notes keeps
// its list inside the page, so the app keeps its one sidebar.

describe('Notepad global tab', () => {
  it('declares no navigation of its own, so the branch tree stays while Notes shows', () => {
    const manifest = JSON.parse(readFileSync(join(__dirname, '../../manifest.json'), 'utf8'))
    expect(manifest.contributes.globalTab).toEqual({
      label: 'Notes',
      icon: 'file',
      view: 'main',
    })
  })
})
