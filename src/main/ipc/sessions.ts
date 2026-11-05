import { statSync } from 'node:fs'
import { parseAnswer, parseAttachments, parseId, parseMode, parseNewSessionRequest, parseText } from '../sessions/validate'
import { sessionManager } from '../sessions/singleton'
import { registerGroup } from './registry'

function assertDirectory(path: string): void {
  let isDirectory = false
  try {
    isDirectory = statSync(path).isDirectory()
  } catch {
    // reported below
  }
  if (!isDirectory) throw new Error(`The project folder does not exist: ${path}`)
}

export function registerSessions(): void {
  registerGroup('sessions', {
    list: async () => sessionManager().list(),
    start: async (request) => {
      const parsed = parseNewSessionRequest(request)
      assertDirectory(parsed.projectPath)
      return sessionManager().start(parsed)
    },
    send: async (id, text, attachments) => sessionManager().send(parseId(id), parseText(text), parseAttachments(attachments)),
    answer: async (id, requestId, answer) => sessionManager().answer(parseId(id), parseId(requestId, 'request id'), parseAnswer(answer)),
    stop: async (id) => sessionManager().stop(parseId(id)),
    markDone: async (id) => sessionManager().markDone(parseId(id)),
    markRead: async (id) => sessionManager().markRead(parseId(id)),
    rename: async (id, title) => {
      const clean = parseText(title, 'title').replace(/\s+/g, ' ').trim()
      if (clean.length === 0 || clean.length > 200) throw new Error('Invalid title')
      return sessionManager().rename(parseId(id), clean)
    },
    setModel: async (id, model) => sessionManager().setModel(parseId(id), model === null ? null : parseId(model, 'model')),
    setPermissionMode: async (id, mode) => sessionManager().setPermissionMode(parseId(id), parseMode(mode)),
    events: async (id) => sessionManager().events(parseId(id))
  })
}
