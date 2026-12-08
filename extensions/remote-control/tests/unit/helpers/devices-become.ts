import type { ConnectedDeviceRegistry } from '../../../src/server/connected-devices'

/** Resolves when `registry` next lists `count` devices. A route admits or lets go of a socket in
 * one synchronous step, so by then that step's timers are set or cancelled. Used under fake timers
 * instead of eventually(), whose polling moves the fake clock. */
export function devicesBecome(registry: ConnectedDeviceRegistry, count: number): Promise<void> {
  return new Promise((resolve) => {
    const stop = registry.onChange((devices) => {
      if (devices.length !== count) return
      stop()
      resolve()
    })
  })
}
