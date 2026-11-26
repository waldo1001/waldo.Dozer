import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { BrowserWindowApp } from './browser/BrowserWindowApp'
import { DiffApp } from './diff/DiffApp'
import './styles.css'
import './theme/theme.css'
import { startThemeRuntime } from './theme/runtime'
import { installCleanCopy } from './copy/installCleanCopy'

installCleanCopy(document)
// Slice 37: before the first render, so the first paint already has the theme's variables (`window.claunes` is set by lib/api via App).
startThemeRuntime()

// Slice 57b: a Changes window loads this same page with `?view=diff&space=<path>` and shows only the diff of that space.
const params = new URLSearchParams(location.search)
const diffSpace = params.get('view') === 'diff' ? (params.get('space') ?? '') : null
// Slice 112c: a browser window loads it with `?view=browser&session=<id>` and shows only the page of that session.
const browserSession = params.get('view') === 'browser' ? (params.get('session') ?? '') : null

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>{browserSession !== null ? <BrowserWindowApp sessionId={browserSession} /> : diffSpace !== null ? <DiffApp space={diffSpace} /> : <App />}</StrictMode>
)
