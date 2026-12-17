/** Shows the device's light or dark setting, since the phone cannot read the desktop's theme. */
export function followSystemTheme(): void {
  const prefersLight = window.matchMedia('(prefers-color-scheme: light)')
  const apply = () => {
    document.documentElement.dataset.theme = prefersLight.matches ? 'light' : 'dark'
  }
  apply()
  prefersLight.addEventListener('change', apply)
}
