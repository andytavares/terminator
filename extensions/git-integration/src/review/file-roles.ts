import { patternRegExp } from './codeowners.js'
import type { FileRole, ReadingStep } from '../schemas/pr-review.schema'

type NonCodeRole = Exclude<FileRole, 'core' | 'supporting'>

/** Strongest first: a file that is both generated and a test is read as generated. */
const NON_CODE_ROLES: NonCodeRole[] = ['generated', 'test', 'docs']

const ATTRIBUTES_BY_ROLE: Record<NonCodeRole, string[]> = {
  generated: ['linguist-generated', 'review-generated'],
  test: ['review-test'],
  docs: ['linguist-documentation', 'review-documentation'],
}

const PATTERNS_BY_ROLE: Record<NonCodeRole, RegExp[]> = {
  generated: [
    'package-lock.json',
    'yarn.lock',
    'pnpm-lock.yaml',
    '*.lock',
    'go.sum',
    '*.generated.*',
    '*.min.js',
    '*.min.css',
    '*.snap',
  ].map((pattern) => patternRegExp(pattern)),
  test: [
    '*.spec.*',
    '*.test.*',
    '__tests__/',
    'tests/',
    'test/',
    'spec/',
    '*_test.go',
    'test_*.py',
    '*_test.py',
  ].map((pattern) => patternRegExp(pattern)),
  docs: ['*.md', '*.mdx', '*.rst', '*.adoc', 'docs/', 'doc/'].map((pattern) =>
    patternRegExp(pattern)
  ),
}

interface AttributeLine {
  matches: RegExp
  settings: Map<string, boolean>
}

/** `attr` and `attr=value` set it; `-attr` and `attr=false` unset it. */
function settingOf(token: string): [string, boolean] {
  if (token.startsWith('-')) return [token.slice(1), false]
  const [name, value] = token.split('=')
  return [name, value !== 'false']
}

function attributeLineOf(line: string): AttributeLine | null {
  const [pattern, ...tokens] = line.trim().split(/\s+/)
  if (!pattern || pattern.startsWith('#') || pattern.startsWith('[')) return null
  const settings = new Map(tokens.map(settingOf))
  return { matches: patternRegExp(pattern, false), settings }
}

/** Whether .gitattributes sets the role's attributes on the path: the last matching line decides
 *  each attribute; undefined when no line names one. */
function attributeState(lines: AttributeLine[], path: string, role: NonCodeRole) {
  const states = ATTRIBUTES_BY_ROLE[role].map((attribute) =>
    [...lines]
      .reverse()
      .find((l) => l.matches.test(path) && l.settings.has(attribute))
      ?.settings.get(attribute)
  )
  if (states.includes(true)) return true
  return states.includes(false) ? false : undefined
}

/** An attribute set on the path decides first; an unset one keeps its role's path patterns out. */
function nonCodeRoleOf(lines: AttributeLine[], path: string): NonCodeRole | undefined {
  const states = new Map(NON_CODE_ROLES.map((role) => [role, attributeState(lines, path, role)]))
  const byAttribute = NON_CODE_ROLES.find((role) => states.get(role) === true)
  if (byAttribute) return byAttribute
  return NON_CODE_ROLES.find(
    (role) => states.get(role) === undefined && PATTERNS_BY_ROLE[role].some((p) => p.test(path))
  )
}

/** A code file reads as core when its step uses no symbol defined in another changed code file;
 *  a type from a changed generated file does not make it supporting. */
function isCore(step: ReadingStep | undefined, code: Set<string>): boolean {
  if (!step) return false
  return step.uses.every(
    (use) =>
      use.definedInPath === null || use.definedInPath === step.path || !code.has(use.definedInPath)
  )
}

/** The role of each path. .gitattributes decides first, then the path patterns; the rest is code,
 *  which is core unless its step depends on another changed file. When no code file is core, all are. */
export function fileRolesOf(
  paths: string[],
  input: { steps: ReadingStep[]; gitattributes: string }
): Map<string, FileRole> {
  const lines = input.gitattributes.split('\n').flatMap((line) => attributeLineOf(line) ?? [])
  const stepOf = new Map(input.steps.map((step) => [step.path, step]))
  const roles = new Map<string, FileRole>()
  const code: string[] = []
  for (const path of paths) {
    const role = nonCodeRoleOf(lines, path)
    roles.set(path, role ?? 'supporting')
    if (!role) code.push(path)
  }
  const codePaths = new Set(code)
  const cores = code.filter((path) => isCore(stepOf.get(path), codePaths))
  for (const path of code)
    roles.set(path, cores.length === 0 || cores.includes(path) ? 'core' : 'supporting')
  return roles
}

/** Test, docs and generated files are read last, so the guide shows their sections dimmed. */
export function isQuietRole(role: FileRole): boolean {
  return role !== 'core' && role !== 'supporting'
}
