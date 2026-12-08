// Global test setup — runs before every test file regardless of environment.
// CSS modules are not processed in tests; mock them to return an empty object.
import './src/seal-worker-environment'
import { afterAll, afterEach, beforeEach, inject, vi } from 'vitest'
import { configure } from '@testing-library/dom'
import { WAIT_BOUND_MS } from './src/bounds'
import { TEST_NOW } from './src/clock'
import { installNativeDialog } from './src/native-dialog'
import { removeTempDirs } from './src/temp-dir'
import { forgetGitHookEnvironment } from './src/git-hook-env'
import { installNetworkGuard } from './src/network-guard'
import { installUnitIoGuard } from './src/unit-io-guard'
import { createLeakGuard } from './src/leak-guard'
import { partialFake } from './src/fakes'

forgetGitHookEnvironment()

// Registered before the spec's own hooks so it runs after them (afterAll runs in reverse,
// https://vitest.dev/config/sequence#sequence-hooks): they close what is inside first.
afterAll(removeTempDirs)

// The tier the project declares (vitest.config.ts): a unit test opens no socket and does no I/O;
// an integration test may reach this machine only.
const tier = inject('testTier')
installNetworkGuard(tier)
if (tier === 'unit') installUnitIoGuard()

if (typeof window === 'undefined') {
  // Registered before every other afterEach, so it runs after all of them (hooks run in reverse).
  const leakGuard = createLeakGuard()
  beforeEach(leakGuard.begin)
  afterEach(leakGuard.check)
}

// Date reads one fixed instant everywhere: in a spec's module scope, its hooks and its tests.
// Timers stay real, a spec's own vi.useFakeTimers() starts from this instant, and a clock a test
// moved or left running does not reach the next test.
vi.setSystemTime(TEST_NOW)
afterEach(() => {
  vi.useRealTimers()
  vi.setSystemTime(TEST_NOW)
})

// Testing Library finds a fake clock only through a `jest` global, so under vi.useFakeTimers() its
// waitFor, findBy* and user-event wait on a timer nothing advances. With this it advances the fake
// clock itself, and a test need not let real time move it (`shouldAdvanceTime`).
Object.assign(globalThis, {
  jest: { advanceTimersByTime: (ms: number) => vi.advanceTimersByTime(ms) },
})

// findBy* and waitFor wait on a condition; one second failed lazy views on a cold CI runner.
// The bound only catches a hang.
configure({ asyncUtilTimeout: WAIT_BOUND_MS })

vi.mock('*.css', () => ({}))
vi.mock('*.module.css', () => ({ default: {} }))
// Components count their uses over IPC, which most specs do not install. A spec that checks a
// count mocks this module itself, or unmocks it to check the IPC payload.
vi.mock('../core-renderer/src/usage/record', () => ({
  recordUse: vi.fn(),
  declareFeatures: vi.fn(),
}))

// JSDOM does not fully implement the Selection API; patch it to prevent React DOM
// from crashing with "Right-hand side of 'instanceof' is not an object" when
// rendering components with form elements (inputs, checkboxes).
if (typeof window !== 'undefined' && !window.getSelection) {
  window.getSelection = (): Selection | null => null
}

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
}

// jsdom has no matchMedia. The theme follows the OS by default; a test sees a dark OS, the
// default before that, unless it stubs matchMedia itself.
if (typeof window !== 'undefined' && !window.matchMedia) {
  window.matchMedia = (media: string) =>
    partialFake<MediaQueryList>({
      media,
      matches: media === '(prefers-color-scheme: dark)',
      addEventListener: () => {},
      removeEventListener: () => {},
    })
}

if (typeof window !== 'undefined') installNativeDialog(window)

// jsdom parses its user-agent stylesheet (300+ ms) on a file's first getComputedStyle, which
// every ByRole query calls; paid here, not by whichever test queries first.
if (typeof window !== 'undefined') window.getComputedStyle(document.documentElement)
