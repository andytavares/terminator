import { describe, it, expect, vi, afterEach } from 'vitest'

/** A device colour setting the test can change, as matchMedia reports it. */
function deviceSetting(prefersLight: boolean) {
  const query = Object.assign(new EventTarget(), { matches: prefersLight })
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => query)
  )
  return {
    change(toLight: boolean) {
      query.matches = toLight
      query.dispatchEvent(new Event('change'))
    },
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  document.documentElement.removeAttribute('data-theme')
})

describe('followSystemTheme', () => {
  it('shows the light theme on a device set to light', async () => {
    deviceSetting(true)
    const { followSystemTheme } = await import('../../../src/system-theme')
    followSystemTheme()
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('switches to the dark theme when the device changes to dark', async () => {
    const setting = deviceSetting(true)
    const { followSystemTheme } = await import('../../../src/system-theme')
    followSystemTheme()
    setting.change(false)
    expect(document.documentElement.dataset.theme).toBe('dark')
  })
})
