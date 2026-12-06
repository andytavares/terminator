import React from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { ExtensionWindowView } from './ExtensionWindowView'
import '@terminator/extension-ui/fonts'
import '@terminator/extension-ui/tokens.css'
import '@terminator/extension-ui/controls.css'
import './styles.css'
import { useSettingsStore, watchSystemTheme } from './stores/settings.store'
import { initExtensions } from './extensions/loader'
import { installLogInterceptor } from './logger'
import { exposeTerminalRows } from './terminal/terminal-rows'
import { installAnimationPause } from './lib/pause-animations'
import { installIconTooltips } from '@terminator/extension-ui'

installLogInterceptor()
exposeTerminalRows()
installIconTooltips()
installAnimationPause()

const view = new URLSearchParams(window.location.search).get('view')

function Root(): React.JSX.Element {
  const theme = useSettingsStore((s) => s.resolvedTheme)
  React.useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    // Extension views are separate documents that never see this attribute,
    // so they are told. Without it the light palette in EXTENSION_BASE_CSS is
    // dead CSS and every extension panel stays dark in the light theme.
    window.electronAPI?.extension?.setTheme?.(theme)
  }, [theme])
  React.useEffect(() => watchSystemTheme(), [])

  React.useEffect(() => {
    if (!view || view === 'main') {
      window.electronAPI.terminal.cleanupOrphans().catch(() => {})
    }
  }, [])

  if (view && view !== 'main') return <ExtensionWindowView view={view} />
  return <App />
}

const el = document.getElementById('app')
if (!el) throw new Error('No #app element')

const root = createRoot(el)
root.render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
)

// Register extension UI contributions after the app is mounted so that
// a hung or slow IPC call never prevents the app from rendering.
initExtensions().catch(() => {})
