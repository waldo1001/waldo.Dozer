import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles.css'
import './theme/theme.css'
import { startThemeRuntime } from './theme/runtime'
import { installCleanCopy } from './copy/installCleanCopy'

installCleanCopy(document)
// Slice 37: before the first render, so the first paint already has the theme's variables (`window.claunes` is set by lib/api via App).
startThemeRuntime()

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>
)
