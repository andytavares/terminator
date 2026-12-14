import { describe, expect, it } from 'vitest'
import { buildWarnings } from '../../../scripts/build-without-warnings.mjs'

// Lines as `npm run build` printed them in CI run 49205537420, colour codes included.
const OVER_BUDGET = '(!) Some chunks are larger than 540 kB after minification. Consider:'
const EVAL =
  '\u001b[33m\u001b[33m[EVAL] \u001b[0mUse of direct `eval` function is strongly discouraged as it poses security risks and may cause issues with minification.'
const INEFFECTIVE_IMPORT =
  '\u001b[33m\u001b[33m[INEFFECTIVE_DYNAMIC_IMPORT] \u001b[0mpackages/core-main/src/notifications/notification-manager.ts is dynamically imported by packages/core-main/src/environments/offer-environment.ts but also statically imported by packages/core-main/src/index.ts, dynamic import will not move module into another chunk.'
const BUILT = 'dist/assets/index-BuRsS3n1.js  548.46 kB │ gzip: 160.12 kB'

describe('buildWarnings', () => {
  it.each([
    { warning: 'a chunk over its size budget', line: OVER_BUDGET },
    {
      warning: 'a plugin warning',
      line: '[plugin vite:reporter] (!) node_modules/ws is dynamically imported',
    },
    { warning: 'an esbuild warning', line: '▲ [WARNING] "import.meta" is not available here' },
    { warning: 'a warning sign', line: '⚠ the dependency was externalized' },
    {
      warning: 'a missing export',
      line: '"readFile" is not exported by "__vite-browser-external"',
    },
    {
      warning: 'a Node module stubbed out for the browser',
      line: 'Module "node:fs" has been externalized for browser compatibility',
    },
  ])('returns $warning', ({ line }) => {
    expect(buildWarnings([BUILT, line, BUILT].join('\n'))).toEqual([line])
  })

  it('lets through the Rolldown notices the build has always printed', () => {
    expect(buildWarnings([EVAL, INEFFECTIVE_IMPORT, BUILT].join('\n'))).toEqual([])
  })
})
