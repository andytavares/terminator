import React from 'react'
import { createRoot } from 'react-dom/client'
import '@terminator/extension-ui/fonts'
import '@terminator/extension-ui/tokens.css'
import '@terminator/extension-ui/controls.css'
import '../../core-renderer/src/styles.css'
import { App } from './App'
import { followSystemTheme } from './system-theme'

followSystemTheme()

const root = document.getElementById('root')
if (root) {
  createRoot(root).render(<App />)
}
