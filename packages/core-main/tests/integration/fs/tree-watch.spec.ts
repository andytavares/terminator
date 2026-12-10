import { describe, it, expect, vi, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { makeTempDir } from '../../../../test-support/src/temp-dir'
import { openWatches } from '../../../../test-support/src/watches'
import {
  watchDirectoryTree,
  watchNativeRecursive,
  type TreeWatch,
} from '../../../src/fs/tree-watch'
import { eventually } from '../../../../test-support/src/eventually'
import { passWatchFence } from '../../../../test-support/src/watch-fence'

// Node's own recursive watch on Linux is the one this module replaces, so it is not run there.
const implementations: Array<[string, TreeWatch]> = [
  ['one watch per directory', watchDirectoryTree],
  ...(process.platform === 'linux'
    ? []
    : [['the platform’s recursive watch', watchNativeRecursive] as [string, TreeWatch]]),
]

let stop: (() => void) | undefined
afterEach(() => {
  stop?.()
  stop = undefined
})

/** A watched temporary tree and every path the watch has reported. */
function watched(watchTree: TreeWatch): { root: string; reported: Array<string | null> } {
  const root = makeTempDir('tree-watch-')
  fs.mkdirSync(path.join(root, 'src', 'deep'), { recursive: true })
  fs.mkdirSync(path.join(root, 'node_modules', 'package'), { recursive: true })
  const reported: Array<string | null> = []
  stop = watchTree(root, { onChange: (_type, changed) => reported.push(changed), onError: vi.fn() })
  return { root, reported }
}

/** Resolves once the watch reports a fence written in `directory`, so it is armed there. */
function passFence(directory: string, reported: Array<string | null>): Promise<void> {
  const fence = path.join(directory, 'fence.txt')
  const from = reported.length
  return passWatchFence(fence, () => reported.slice(from).includes(fence))
}

describe.each(implementations)('watching a tree with %s', (_name, watchTree) => {
  it('reports a file written in a nested directory', async () => {
    const { root, reported } = watched(watchTree)
    const file = path.join(root, 'src', 'deep', 'a.ts')
    // Each directory has a watch of its own, armed a moment apart, so fence the one written to.
    await passFence(path.dirname(file), reported)
    fs.writeFileSync(file, 'changed')
    await eventually(() => expect(reported).toContain(file))
  })

  it('reports a file replaced by a rename, every time it is replaced', async () => {
    const { root, reported } = watched(watchTree)
    const index = path.join(root, 'src', 'index')
    await passFence(path.dirname(index), reported)
    for (const round of ['1', '2', '3']) {
      reported.length = 0
      fs.writeFileSync(`${index}.lock`, round)
      fs.renameSync(`${index}.lock`, index)
      await eventually(() => expect(reported).toContain(index))
    }
  })
})

describe.each(implementations)('watching a tree that grows with %s', (_name, watchTree) => {
  it('reports a file written in a directory made after the watch started', async () => {
    const { root, reported } = watched(watchTree)
    const nested = path.join(root, 'later', 'nested')
    await passFence(root, reported)
    fs.mkdirSync(nested, { recursive: true })
    // The new directory gets a watch of its own, which macOS also arms a moment later.
    await passFence(nested, reported)
    fs.writeFileSync(path.join(nested, 'b.ts'), 'changed')
    await eventually(() => expect(reported).toContain(path.join(nested, 'b.ts')))
  })

  it('reports nothing under node_modules', async () => {
    const { root, reported } = watched(watchTree)
    await passFence(root, reported)
    fs.writeFileSync(path.join(root, 'node_modules', 'package', 'index.js'), 'changed')
    await passFence(root, reported)
    expect(reported.filter((changed) => changed?.includes('node_modules'))).toEqual([])
  })

  it('throws for a directory that is not there', () => {
    const missing = path.join(makeTempDir('tree-watch-'), 'missing')
    expect(() => watchTree(missing, { onChange: vi.fn(), onError: vi.fn() })).toThrow()
  })
})

describe('watching a tree with one watch per directory', () => {
  it('closes every watch it opened when it stops', async () => {
    const before = openWatches()
    const { root } = watched(watchDirectoryTree)
    expect(openWatches()).toBe(before + 3)
    fs.rmSync(path.join(root, 'src'), { recursive: true })
    stop?.()
    await expect.poll(() => openWatches()).toBe(before)
  })
})
