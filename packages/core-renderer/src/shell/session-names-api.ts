// The remote bridge leaves session names out (manifest `remote: 'omit'`).
export function sessionNamesApi(): Partial<Window['electronAPI']['sessions']> {
  return window.electronAPI?.sessions ?? {}
}
