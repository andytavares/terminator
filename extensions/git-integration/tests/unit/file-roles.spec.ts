import { describe, it, expect } from 'vitest'
import { fileRolesOf } from '../../src/review/file-roles'
import type { ReadingStep } from '../../src/schemas/pr-review.schema'

function step(path: string, definedInPaths: Array<string | null> = []): ReadingStep {
  return {
    step: 1,
    path,
    symbol: null,
    reason: '',
    uses: definedInPaths.map((definedInPath) => ({
      symbol: 'x',
      definedInStep: definedInPath ? 1 : null,
      definedInPath,
    })),
  }
}

/** The role of one path, with no reading steps and, by default, no .gitattributes. */
function roleOf(path: string, gitattributes = ''): string | undefined {
  return fileRolesOf([path], { steps: [], gitattributes }).get(path)
}

describe('fileRolesOf — test paths', () => {
  it.each([
    'src/risk.spec.ts',
    'src/risk.test.tsx',
    'src/__tests__/risk.ts',
    'tests/risk.ts',
    'pkg/test/helper.ts',
    'spec/risk.rb',
    'server/risk_test.go',
    'lib/test_risk.py',
    'lib/risk_test.py',
  ])('reads %s as a test', (path) => {
    expect(roleOf(path)).toBe('test')
  })

  it('does not read a directory that only starts like a test directory as a test', () => {
    expect(roleOf('contest/risk.ts')).toBe('core')
  })
})

describe('fileRolesOf — docs paths', () => {
  it.each([
    'README.md',
    'guide.mdx',
    'notes.rst',
    'manual.adoc',
    'docs/setup.txt',
    'doc/setup.txt',
  ])('reads %s as docs', (path) => {
    expect(roleOf(path)).toBe('docs')
  })
})

describe('fileRolesOf — generated paths', () => {
  it.each([
    'package-lock.json',
    'web/yarn.lock',
    'pnpm-lock.yaml',
    'Gemfile.lock',
    'go.sum',
    'api.generated.ts',
    'dist/app.min.js',
    'dist/app.min.css',
    'tests/__snapshots__/view.snap',
  ])('reads %s as generated', (path) => {
    expect(roleOf(path)).toBe('generated')
  })
})

describe('fileRolesOf — .gitattributes attributes', () => {
  it('reads linguist-generated and review-generated as generated', () => {
    const gitattributes = 'src/a.ts linguist-generated\nsrc/b.ts review-generated\n'
    const roles = fileRolesOf(['src/a.ts', 'src/b.ts'], { steps: [], gitattributes })
    expect([...roles.values()]).toEqual(['generated', 'generated'])
  })

  it('reads review-test as a test, and the documentation attributes as docs', () => {
    const gitattributes =
      'src/a.ts review-test\nsrc/b.ts linguist-documentation\nsrc/c.ts review-documentation\n'
    const roles = fileRolesOf(['src/a.ts', 'src/b.ts', 'src/c.ts'], { steps: [], gitattributes })
    expect([...roles.values()]).toEqual(['test', 'docs', 'docs'])
  })

  it('beats the path patterns', () => {
    expect(roleOf('docs/guide.md', 'docs/guide.md review-generated')).toBe('generated')
  })
})

describe('fileRolesOf — .gitattributes semantics', () => {
  it('lets the last matching line decide each attribute', () => {
    const gitattributes = '*.ts review-test\nsrc/a.ts -review-test\n'
    expect(roleOf('src/a.ts', gitattributes)).toBe('core')
    expect(roleOf('src/b.ts', gitattributes)).toBe('test')
  })

  it('unsets an attribute written as attr=false', () => {
    const gitattributes = '*.ts linguist-generated\nsrc/a.ts linguist-generated=false\n'
    expect(roleOf('src/a.ts', gitattributes)).toBe('core')
  })

  it('keeps a path pattern from giving a role whose attribute the file unsets', () => {
    expect(roleOf('package-lock.json', 'package-lock.json -linguist-generated')).toBe('core')
    expect(roleOf('docs/guide.md', 'docs/** linguist-documentation=false')).toBe('core')
  })

  it('ranks generated above test above docs when several are set', () => {
    expect(roleOf('src/a.ts', 'src/a.ts review-test linguist-documentation')).toBe('test')
    expect(roleOf('src/a.ts', 'src/a.ts review-test linguist-generated')).toBe('generated')
  })

  it('ignores comments, blank lines and review-agent-guidance', () => {
    const gitattributes = '# src/a.ts review-test\n\nsrc/a.ts review-agent-guidance\n'
    expect(roleOf('src/a.ts', gitattributes)).toBe('core')
  })

  it('matches a pattern without a slash at any depth', () => {
    expect(roleOf('deep/er/fixture.json', 'fixture.json review-test')).toBe('test')
  })

  it('does not give a directory pattern to the files beneath it, as git does not', () => {
    expect(roleOf('dist/app.js', 'dist linguist-generated')).toBe('core')
    expect(roleOf('dist/app.js', 'dist/** linguist-generated')).toBe('generated')
  })
})

describe('fileRolesOf — core and supporting code', () => {
  it('reads a code file that uses nothing from another changed file as core, and one that does as supporting', () => {
    const steps = [step('src/risk.ts'), step('src/RiskChip.tsx', ['src/risk.ts'])]
    const roles = fileRolesOf(['src/risk.ts', 'src/RiskChip.tsx'], { steps, gitattributes: '' })
    expect(roles.get('src/risk.ts')).toBe('core')
    expect(roles.get('src/RiskChip.tsx')).toBe('supporting')
  })

  it('keeps a file core when it only uses a symbol from a changed generated file', () => {
    const steps = [
      step('src/api.generated.ts'),
      step('src/risk.ts', ['src/api.generated.ts']),
      step('src/RiskChip.tsx', ['src/risk.ts']),
    ]
    const paths = ['src/api.generated.ts', 'src/risk.ts', 'src/RiskChip.tsx']
    const roles = fileRolesOf(paths, { steps, gitattributes: '' })
    expect(roles.get('src/risk.ts')).toBe('core')
    expect(roles.get('src/RiskChip.tsx')).toBe('supporting')
  })
})

describe('fileRolesOf — what counts as a dependency', () => {
  it('counts a symbol defined in the file itself, or in no changed file, as no dependency', () => {
    const steps = [step('src/risk.ts', ['src/risk.ts', null]), step('src/chip.ts', ['src/risk.ts'])]
    const roles = fileRolesOf(['src/risk.ts', 'src/chip.ts'], { steps, gitattributes: '' })
    expect(roles.get('src/risk.ts')).toBe('core')
  })

  it('reads a code file with no reading step as supporting', () => {
    const roles = fileRolesOf(['src/risk.ts', 'src/other.ts'], {
      steps: [step('src/risk.ts')],
      gitattributes: '',
    })
    expect(roles.get('src/other.ts')).toBe('supporting')
  })

  it('reads every code file as core when none qualifies', () => {
    const steps = [step('src/a.ts', ['src/b.ts']), step('src/b.ts', ['src/a.ts'])]
    const roles = fileRolesOf(['src/a.ts', 'src/b.ts'], { steps, gitattributes: '' })
    expect([...roles.values()]).toEqual(['core', 'core'])
  })
})

describe('fileRolesOf — determinism', () => {
  it('gives the same roles for the same input', () => {
    const steps = [step('src/risk.ts'), step('src/RiskChip.tsx', ['src/risk.ts'])]
    const input = { steps, gitattributes: 'x review-test' }
    const paths = ['src/risk.ts', 'src/RiskChip.tsx', 'x', 'README.md']
    expect([...fileRolesOf(paths, input)]).toEqual([...fileRolesOf(paths, input)])
  })
})
