import { describe, it, expect, vi, beforeEach } from 'vitest'

const { netFetch, runTextCommand, pathReady } = vi.hoisted(() => ({
  netFetch: vi.fn(),
  runTextCommand: vi.fn(),
  pathReady: vi.fn(),
}))

vi.mock('electron', () => ({ net: { fetch: netFetch } }))
vi.mock('../../../src/shell/command-runner.js', () => ({ runTextCommand }))
vi.mock('../../../src/shell/login-shell-path.js', () => ({ loginShellPathReady: pathReady }))

const DOCK_PATH = '/usr/bin:/bin'
const LOGIN_PATH = '/opt/homebrew/bin:/usr/bin:/bin'

beforeEach(() => {
  vi.stubEnv('PATH', DOCK_PATH)
  vi.stubEnv('TERMINATOR_SESSION_ID', 'terminal-7')
  netFetch.mockReset().mockResolvedValue(new Response('<title>Rate limits</title>'))
  runTextCommand
    .mockReset()
    .mockResolvedValue({ exitCode: 0, stdout: 'Rate limits', didNotRun: false })
  // The login-shell PATH lands in process.env only once the read finishes.
  pathReady.mockReset().mockImplementation(async () => {
    process.env.PATH = LOGIN_PATH
  })
})

describe('nameSession with the default runner and fetch', () => {
  it('runs claude with the login-shell PATH read after it is ready, without TERMINATOR_SESSION_ID', async () => {
    const { nameSession } = await import('../../../src/sessions/session-namer')
    await nameSession('add rate limits to the api')
    const environment = runTextCommand.mock.calls[0][1] as NodeJS.ProcessEnv
    expect(environment.PATH).toBe(LOGIN_PATH)
    expect(environment).not.toHaveProperty('TERMINATOR_SESSION_ID')
  })

  it('fetches the linked page without cookies', async () => {
    const { nameSession } = await import('../../../src/sessions/session-namer')
    await nameSession('read https://intranet.example.com/specs/rate-limits')
    expect(netFetch).toHaveBeenCalledWith(
      'https://intranet.example.com/specs/rate-limits',
      expect.objectContaining({ credentials: 'omit' })
    )
  })
})
