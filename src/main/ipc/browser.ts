import { ipcMain } from 'electron'
import { openableUrl } from '../../shared/browser'
import type { BrowserBounds, ClaunesApi } from '../../shared/contracts'
import { channelFor } from '../../shared/ipc'
import { browserPages } from '../browser/instance'
import type { BrowserPages } from '../browser/pages'
import { parseId } from '../sessions/validate'

/** Slice 112: the `browser` group. The renderer is untrusted input: every argument is validated here, the pages never see a raw value. */
export function browserHandlers(pages: () => BrowserPages): ClaunesApi['browser'] {
  const parseRect = (value: unknown): BrowserBounds | null => {
    if (value === null) return null
    if (typeof value !== 'object' || value === undefined) throw new Error('Invalid bounds.')
    const { x, y, width, height } = value as Record<string, unknown>
    return { x, y, width, height } as BrowserBounds // the numbers are checked by `BrowserPages.setBounds`
  }
  return {
    state: async (sessionId) => pages().state(parseId(sessionId, 'session id')),
    navigate: async (sessionId, url) => {
      const id = parseId(sessionId, 'session id')
      if (typeof url !== 'string') throw new Error('Invalid address.')
      const target = openableUrl(url)
      if (target === null) throw new Error('Only http and https addresses can be opened.')
      const page = await pages().ensure(id)
      void page.view.load(target) // the toolbar follows the page's state events; it does not wait for the load
    },
    back: async (sessionId) => {
      const page = pages().peek(parseId(sessionId, 'session id'))
      if (page?.view.canGoBack()) page.view.goBack()
    },
    forward: async (sessionId) => {
      const page = pages().peek(parseId(sessionId, 'session id'))
      if (page?.view.canGoForward()) page.view.goForward()
    },
    reload: async (sessionId) => {
      pages().peek(parseId(sessionId, 'session id'))?.view.reload()
    },
    setBounds: async (sessionId, host, rect) => {
      const id = parseId(sessionId, 'session id')
      if (host !== 'panel' && host !== 'window') throw new Error('Invalid host.')
      return pages().setBounds(id, host, parseRect(rect))
    },
    answerDownload: async (sessionId, downloadId, answer) => {
      const id = parseId(sessionId, 'session id')
      const download = parseId(downloadId, 'download id')
      if (answer !== 'save' && answer !== 'refuse') throw new Error('Invalid answer.')
      pages().answerDownload(id, download, answer)
    },
    // Slice 112c.
    popOut: async (sessionId) => {
      parseId(sessionId, 'session id')
      throw new Error('Not available yet.')
    },
    bringBack: async (sessionId) => {
      parseId(sessionId, 'session id')
      throw new Error('Not available yet.')
    }
  }
}

/** One `ipcMain.handle` per method (`registerGroup` would do the same; this keeps the handlers testable on their own). */
export function registerBrowser(): void {
  const handlers = browserHandlers(browserPages)
  for (const name of Object.keys(handlers) as Array<keyof ClaunesApi['browser']>) {
    const handler = handlers[name] as (...args: unknown[]) => Promise<unknown>
    ipcMain.handle(channelFor('browser', name), (_event, ...args: unknown[]) => handler(...args))
  }
}
