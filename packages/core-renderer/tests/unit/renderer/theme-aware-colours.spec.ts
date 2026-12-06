import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// A fixed white alpha vanishes on the light theme's ground, so these stylesheets
// take their translucent layers from the --tm-overlay-* and --tm-border tokens.
function readSource(relativePath: string): string {
  return readFileSync(
    fileURLToPath(new URL(`../../../src/${relativePath}`, import.meta.url)),
    'utf8'
  )
}

const THEMED_STYLESHEETS = [
  'styles.css',
  'components/terminal/LeafPane.css',
  'components/overview/MetricsBar.css',
  'components/terminal/SplitContainer.css',
  'components/sidebar/dialog-fields.css',
  'components/sidebar/MoveSessionDialog.css',
]

describe('core stylesheets follow the theme', () => {
  it.each(THEMED_STYLESHEETS)('%s uses no fixed white alpha', (path) => {
    expect(readSource(path)).not.toMatch(/rgba\(\s*255\s*,\s*255\s*,\s*255\s*,/)
  })

  it('styles.css defines no private --agent-clr violet', () => {
    expect(readSource('styles.css')).not.toMatch(/--agent-clr\s*:/)
  })
})
