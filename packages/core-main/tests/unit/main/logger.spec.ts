import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { existsSync, readFileSync, rmSync, writeFileSync, WriteStream } from 'node:fs'
import { statSync } from 'fs'
import { join } from 'node:path'
import { makeTempDir } from '../../../../test-support/src/temp-dir'

let logs = ''
vi.mock('electron', () => ({ app: { getPath: () => logs } }))

// A real disk cannot be made to fail stat on a file it lists, so stat is a stand-in that calls
// the real one unless a test says otherwise.
vi.mock('fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('fs')>()
  return { ...real, statSync: vi.fn(real.statSync) }
})

beforeEach(() => {
  vi.resetModules()
  logs = makeTempDir('logger-')
})

afterEach(() => {
  rmSync(logs, { recursive: true, force: true })
})

/** The log file's lines, without their leading timestamp. */
function linesInLog(): string[] {
  const text = readFileSync(join(logs, 'terminator.log'), 'utf8')
  return text
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => line.slice(line.indexOf(' ') + 1))
}

describe('the log file', () => {
  it('has every line written before flushLogs settles', async () => {
    const { logger, flushLogs } = await import('../../../src/logger')
    logger.info('the app started')
    await flushLogs()
    expect(readFileSync(join(logs, 'terminator.log'), 'utf8')).toContain('[main] the app started')
  })

  it('survives its folder disappearing: no unhandled error, and the next line opens it again', async () => {
    const { logger, flushLogs } = await import('../../../src/logger')
    logger.info('written to a folder about to go')
    rmSync(logs, { recursive: true, force: true })
    await flushLogs()
    logs = makeTempDir('logger-again-')
    logger.info('written after')
    await flushLogs()
    expect(readFileSync(join(logs, 'terminator.log'), 'utf8')).toContain('written after')
  })

  it('settles flushLogs at once when nothing was written', async () => {
    const { flushLogs } = await import('../../../src/logger')
    await expect(flushLogs()).resolves.toBeUndefined()
  })
})

describe('a log line', () => {
  it.each([
    ['debug', 'DEBUG [myns] hello'],
    ['info', 'INFO  [myns] hello'],
    ['warn', 'WARN  [myns] hello'],
    ['error', 'ERROR [myns] hello'],
  ] as const)('%s writes one line with its level and namespace', async (level, line) => {
    const { makeLogger, flushLogs } = await import('../../../src/logger')
    makeLogger('myns')[level]('hello')
    await flushLogs()
    expect(linesInLog()).toEqual([line])
  })

  it('appends extra arguments, objects as JSON and the rest as text', async () => {
    const { makeLogger, flushLogs } = await import('../../../src/logger')
    makeLogger('meta').info('prefix', { key: 'val' }, 42, 'extra')
    await flushLogs()
    expect(linesInLog()).toEqual(['INFO  [meta] prefix {"key":"val"} 42 extra'])
  })
})

describe('log rotation', () => {
  it('moves a log over 5 MB to terminator.old.log and starts a new one', async () => {
    writeFileSync(join(logs, 'terminator.log'), 'x'.repeat(6 * 1024 * 1024))
    const { makeLogger, flushLogs } = await import('../../../src/logger')
    makeLogger('rotate').info('trigger rotation')
    await flushLogs()
    expect(existsSync(join(logs, 'terminator.old.log'))).toBe(true)
    expect(linesInLog()).toEqual(['INFO  [rotate] trigger rotation'])
  })

  it('appends to a log under 5 MB', async () => {
    writeFileSync(join(logs, 'terminator.log'), '2026-01-01T00:00:00.000Z INFO  [old] kept\n')
    const { makeLogger, flushLogs } = await import('../../../src/logger')
    makeLogger('small').info('ping')
    await flushLogs()
    expect(existsSync(join(logs, 'terminator.old.log'))).toBe(false)
    expect(linesInLog()).toEqual(['INFO  [old] kept', 'INFO  [small] ping'])
  })
})

describe('a failing disk', () => {
  it('still writes the line when the size of the old log cannot be read', async () => {
    writeFileSync(join(logs, 'terminator.log'), '2026-01-01T00:00:00.000Z INFO  [old] kept\n')
    vi.mocked(statSync).mockImplementationOnce(() => {
      throw new Error('EACCES')
    })
    const { makeLogger, flushLogs } = await import('../../../src/logger')
    makeLogger('stat-err').info('ping')
    await flushLogs()
    expect(linesInLog()).toEqual(['INFO  [old] kept', 'INFO  [stat-err] ping'])
  })

  it('keeps a failed write from reaching the caller', async () => {
    vi.spyOn(WriteStream.prototype, 'write').mockImplementationOnce(() => {
      throw new Error('disk full')
    })
    const { makeLogger } = await import('../../../src/logger')
    expect(() => makeLogger('write-err').info('ping')).not.toThrow()
  })
})

describe('terminal mirroring', () => {
  it('mirrors non-error lines to stdout in development', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const { makeLogger, flushLogs } = await import('../../../src/logger')
    makeLogger('dev').info('dev message')
    await flushLogs()
    expect(stdout).toHaveBeenCalledWith(expect.stringContaining('INFO  [dev] dev message'))
  })

  it('mirrors error lines to stderr in development', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    const { makeLogger, flushLogs } = await import('../../../src/logger')
    makeLogger('dev').error('dev error')
    await flushLogs()
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining('ERROR [dev] dev error'))
  })

  it('mirrors nothing outside development', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    const { makeLogger, flushLogs } = await import('../../../src/logger')
    makeLogger('prod').error('prod message')
    await flushLogs()
    expect(stdout).not.toHaveBeenCalled()
    expect(stderr).not.toHaveBeenCalled()
  })
})
