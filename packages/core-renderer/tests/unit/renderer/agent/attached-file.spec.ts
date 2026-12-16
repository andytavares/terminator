// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { attachFiles, fileContextOf } from '../../../../src/components/agent/attached-file'
import { MAX_EMBEDDED_CHARS } from '../../../../src/components/agent/attached-context'
import { attachedOf, useAttachedContextStore } from '../../../../src/stores/attached-context.store'
import { installElectronApi } from '../../../../../test-support/src/electron-api'

const PATH = '/Users/me/Downloads/data.bin'
const MAC_ONLY = "data.bin can't be sent from this device. Drop it on the Mac."
const NOT_ON_DISK =
  "data.bin isn't a file on disk, so the agent can't read it. Save it as a file, then attach that."

const fileOf = (parts: BlobPart[], name = 'data.bin', type = ''): File =>
  new File(parts, name, { type })

/** What Chromium gives for a dropped folder: a File whose bytes cannot be read. */
function folderNamed(name: string): File {
  const folder = new File([], name)
  folder.arrayBuffer = () => Promise.reject(new DOMException('not found', 'NotFoundError'))
  return folder
}

const withPath = (path: string) => installElectronApi({ getFilePath: () => path })

beforeEach(() => {
  withPath(PATH)
  useAttachedContextStore.setState({ byTab: new Map(), sendRequests: new Map() })
})

describe('fileContextOf — what goes whole', () => {
  it('sends JSON under the cap as text', async () => {
    const json = '{ "name": "terminator" }'
    const file = fileOf([json], 'package.json', 'application/json')
    expect(await fileContextOf(file)).toEqual({
      name: 'package.json',
      type: 'application/json',
      size: json.length,
      source: { kind: 'text', text: json },
    })
  })

  it('sends text of exactly the cap whole', async () => {
    const result = await fileContextOf(fileOf(['x'.repeat(MAX_EMBEDDED_CHARS)]))
    expect(result).toMatchObject({ source: { kind: 'text' } })
  })

  it('sends it whole even with no path, as the remote client has none', async () => {
    installElectronApi({})
    expect(await fileContextOf(fileOf(['hello']))).toMatchObject({
      source: { kind: 'text', text: 'hello' },
    })
  })
})

describe('fileContextOf — what goes as its path', () => {
  it.each([
    { why: 'has a NUL byte', parts: ['a\0b'] },
    { why: 'is over the cap', parts: ['x'.repeat(MAX_EMBEDDED_CHARS + 1)] },
    { why: 'is not UTF-8', parts: [new Uint8Array([0xff, 0xfe, 0x41])] },
  ])('sends a file that $why as its path', async ({ parts }) => {
    expect(await fileContextOf(fileOf(parts))).toEqual({
      name: 'data.bin',
      type: '',
      size: expect.any(Number),
      source: { kind: 'path', path: PATH },
    })
  })

  it('sends a folder as its path', async () => {
    expect(await fileContextOf(folderNamed('src'))).toMatchObject({
      name: 'src',
      source: { kind: 'path', path: PATH },
    })
  })
})

describe('fileContextOf — no path to give', () => {
  it('refuses a binary file on the remote client, which has no getFilePath', async () => {
    installElectronApi({})
    expect(await fileContextOf(fileOf([new Uint8Array([0xff, 0xfe])]))).toBe(MAC_ONLY)
  })

  it('refuses a binary file on the Mac that has no path, such as a pasted picture', async () => {
    withPath('')
    expect(await fileContextOf(fileOf([new Uint8Array([0xff, 0xfe])]))).toBe(NOT_ON_DISK)
  })

  it('refuses a folder', async () => {
    installElectronApi({})
    expect(await fileContextOf(folderNamed('data.bin'))).toBe(MAC_ONLY)
  })
})

describe('attachFiles', () => {
  it('adds each file it can send and returns the first problem', async () => {
    withPath('')
    const problem = await attachFiles('tab', [
      fileOf(['one'], 'a.txt'),
      fileOf([new Uint8Array([0xff])], 'b.bin'),
      fileOf(['two'], 'c.txt'),
      fileOf([new Uint8Array([0xfe])], 'd.bin'),
    ])
    expect(problem).toBe(
      "b.bin isn't a file on disk, so the agent can't read it. Save it as a file, then attach that."
    )
    expect(attachedOf('tab')(useAttachedContextStore.getState()).files.map((f) => f.name)).toEqual([
      'a.txt',
      'c.txt',
    ])
  })

  it('returns null when every file is attached', async () => {
    expect(await attachFiles('tab', [fileOf(['one'], 'a.txt')])).toBeNull()
  })
})
