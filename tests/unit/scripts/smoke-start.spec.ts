import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  bundledExtensionIds,
  electronMainPid,
  errorLines,
  launchEnvironment,
  mainLogPath,
  startCommand,
  STARTUP_ENDED,
  startupEnded,
  startupProblems,
} from '../../../scripts/smoke-start.mjs'
import { STARTUP_ENDED as LOGGED_STARTUP_ENDED } from '../../../packages/core-main/src/startup-ended'
import { EventEmitter } from 'node:events'
import { makeTempDir } from '../../../packages/test-support/src/temp-dir'
import { userInfo } from 'node:os'

const REPO_ROOT = resolve(__dirname, '../../..')
const IDS = ['terminator.notepad', 'terminator.task-vault']

// Lines as packages/core-main/src/logger.ts writes them.
const READY = '2026-10-12T14:00:00.000Z INFO  [main] App ready {"version":"0.1.144"}'
const activated = (id: string) =>
  `2026-10-12T14:00:01.000Z INFO  [extension-host] Extension ${id} activated`

describe('bundledExtensionIds', () => {
  it('reads the id of every extension directory that has a manifest', () => {
    const directory = makeTempDir('smoke-extensions-')
    for (const [name, id] of [
      ['b', 'com.b'],
      ['a', 'com.a'],
    ]) {
      mkdirSync(join(directory, name))
      writeFileSync(join(directory, name, 'manifest.json'), JSON.stringify({ id }))
    }
    mkdirSync(join(directory, 'no-manifest'))

    expect(bundledExtensionIds(directory)).toEqual(['com.a', 'com.b'])
  })

  it('finds the five built-in extensions in this repository', () => {
    expect(bundledExtensionIds(join(REPO_ROOT, 'extensions'))).toEqual([
      'terminator.foundry',
      'terminator.git-integration',
      'terminator.notepad',
      'terminator.remote-control',
      'terminator.task-vault',
    ])
  })
})

describe('startupProblems', () => {
  it('passes a run where main is ready and every extension activated', () => {
    const output = [READY, ...IDS.map(activated)].join('\n')
    expect(startupProblems(output, IDS)).toEqual([])
  })

  it('reports a missing App ready and each extension that never activated', () => {
    expect(startupProblems(activated('terminator.notepad'), IDS)).toEqual([
      'the main process never logged "App ready"',
      'extension terminator.task-vault never logged that it activated',
    ])
  })

  it('reports the run that died before Electron started, as before the predev fix', () => {
    const output = 'Error: Electron uninstall\n    at getElectronPath (lib.js:1:1)'
    expect(startupProblems(output, IDS)).toHaveLength(1 + IDS.length)
  })

  it('reports an error even when every extension activated', () => {
    const failure =
      '2026-10-12T14:00:02.000Z ERROR [extension-host] Extension terminator.foundry failed to load: boom'
    const output = [READY, ...IDS.map(activated), failure].join('\n')
    expect(startupProblems(output, IDS)).toEqual([`error: ${failure}`])
  })
})

/** An app whose output grows on `write` and that exits on `exit`, in the shape startupEnded reads. */
function fakeApp() {
  const changes = new EventEmitter()
  let exit = (_code: number | string): void => {}
  const app = {
    output: READY,
    read: () => app.output,
    watch: (check: () => void) => {
      changes.on('change', check)
      return () => changes.off('change', check)
    },
    exited: new Promise<number | string>((resolve) => (exit = resolve)),
    write: (line: string) => {
      app.output += `\n${line}`
      changes.emit('change')
    },
    exit: (code: number | string) => exit(code),
  }
  return app
}

describe('startupEnded', () => {
  const ENDED = `2026-10-12T14:00:03.000Z INFO  [main] ${LOGGED_STARTUP_ENDED}`

  it('is the line the main process logs when startup ends', () => {
    expect(STARTUP_ENDED).toBe(LOGGED_STARTUP_ENDED)
  })

  it('resolves once the main process logs that startup ended', async () => {
    const app = fakeApp()
    const ended = startupEnded(app)

    app.write(activated('terminator.notepad'))
    app.write(ENDED)

    await expect(ended).resolves.toBeUndefined()
  })

  it('fails, naming the exit, when the app exits before startup ended', async () => {
    const app = fakeApp()
    const ended = startupEnded(app)

    app.write(activated('terminator.notepad'))
    app.exit('SIGSEGV')

    await expect(ended).rejects.toThrow(
      `the app exited (SIGSEGV) before it logged "${LOGGED_STARTUP_ENDED}"`
    )
  })
})

describe('errorLines', () => {
  it('finds an uncaught exception in main and in a renderer', () => {
    const output = [
      'Uncaught Exception:',
      '[123:1012/140000.1:INFO:CONSOLE(4)] "Uncaught TypeError: x is not a function", source: index.js (4)',
      '[123:1012/140000.2:INFO:CONSOLE(9)] "rendered", source: index.js (9)',
    ].join('\n')
    expect(errorLines(output)).toEqual([
      'Uncaught Exception:',
      '[123:1012/140000.1:INFO:CONSOLE(4)] "Uncaught TypeError: x is not a function", source: index.js (4)',
    ])
  })

  it('ignores INFO and WARN log lines', () => {
    expect(errorLines(`${READY}\n2026-10-12T14:00:00.000Z WARN  [main] slow`)).toEqual([])
  })
})

describe('startCommand', () => {
  const profile = '/tmp/profile'

  it('starts the app through electron-vite with the profile it was given', () => {
    expect(startCommand({ mode: 'dev', userDataDirectory: profile })).toEqual([
      'npm',
      ['run', 'dev', '--', '--', `--user-data-dir=${profile}`],
    ])
  })

  it('runs a packaged executable directly', () => {
    const command = { mode: 'exec', userDataDirectory: profile }
    expect(startCommand({ ...command, executable: '/app/Terminator' })).toEqual([
      '/app/Terminator',
      [`--user-data-dir=${profile}`],
    ])
  })
})

describe('electronMainPid', () => {
  const electron = '/repo/node_modules/electron/dist/electron'
  // npm -> sh -> electron-vite -> Electron main -> its helpers, beside an unrelated Electron.
  const table = [
    '  100     1 npm run dev',
    '  101   100 sh -c electron-vite dev',
    '  102   101 node /repo/node_modules/.bin/electron-vite dev',
    `  103   102 ${electron} . --no-sandbox`,
    `  104   103 ${electron} --type=zygote --no-sandbox`,
    `  105   103 ${electron} --type=utility --utility-sub-type=node.mojom.NodeService`,
    `  900     1 ${electron} .`,
  ].join('\n')

  it('finds the main process of the Electron the command started, not its helpers', () => {
    expect(electronMainPid(table, 100, electron)).toBe(103)
  })

  it('follows the tree when pids wrapped and a child has a lower pid than its parent', () => {
    const wrapped = [
      `   40 32700 ${electron} . --no-sandbox`,
      '32690     1 npm run dev',
      '32695 32690 sh -c electron-vite dev',
      '32700 32695 node /repo/node_modules/.bin/electron-vite dev',
    ].join('\n')
    expect(electronMainPid(wrapped, 32690, electron)).toBe(40)
  })

  it('is the command itself when it is the packaged app', () => {
    expect(electronMainPid(table, 103, electron)).toBe(103)
  })

  it('is undefined once Electron has gone', () => {
    expect(electronMainPid('  100     1 npm run dev', 100, electron)).toBeUndefined()
  })
})

describe('mainLogPath', () => {
  // Electron's logs path on macOS is under the account's home whatever HOME says, so the smoke
  // start's own HOME does not move the log.
  it("is under the account's Library/Logs, where Electron keeps the app's log", () => {
    expect(mainLogPath({ appName: 'Terminator' })).toBe(
      join(userInfo().homedir, 'Library/Logs/Terminator/terminator.log')
    )
  })
})

describe('the app the smoke test starts', () => {
  it('runs in the background, with Electron logging on and the rest of the environment kept', () => {
    expect(launchEnvironment({ PATH: '/bin', HOME: '/Users/dev' }, '/tmp/smoke-home')).toEqual({
      PATH: '/bin',
      HOME: '/tmp/smoke-home',
      ELECTRON_ENABLE_LOGGING: '1',
      TERMINATOR_RUN_IN_BACKGROUND: '1',
    })
  })

  // The app installs hooks into ~/.claude/settings.json: with the developer's home it read their
  // file and wrote to it, which CI's runner never has, so a local start and CI's differed.
  it("starts in a home of its own, never the developer's", () => {
    expect(launchEnvironment({ HOME: '/Users/dev' }, '/tmp/smoke-home').HOME).toBe(
      '/tmp/smoke-home'
    )
  })
})
