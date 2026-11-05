import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'

/**
 * Turns `send()` calls into the AsyncIterable<SDKUserMessage> the SDK consumes (docs/SDK-FACTS.md, "Starting a session").
 * One queue per SDK run; closing it ends the run's input, which lets the CLI exit.
 */
export class PromptQueue implements AsyncIterable<SDKUserMessage> {
  private readonly buffer: SDKUserMessage[] = []
  private readonly waiting: Array<(result: IteratorResult<SDKUserMessage>) => void> = []
  private closed = false

  push(message: SDKUserMessage): void {
    if (this.closed) throw new Error('The prompt queue is closed')
    const waiter = this.waiting.shift()
    if (waiter) waiter({ value: message, done: false })
    else this.buffer.push(message)
  }

  close(): void {
    this.closed = true
    for (const waiter of this.waiting.splice(0)) waiter({ value: undefined, done: true })
  }

  [Symbol.asyncIterator](): AsyncIterator<SDKUserMessage> {
    return {
      next: (): Promise<IteratorResult<SDKUserMessage>> => {
        const next = this.buffer.shift()
        if (next) return Promise.resolve({ value: next, done: false })
        if (this.closed) return Promise.resolve({ value: undefined, done: true })
        return new Promise((resolve) => this.waiting.push(resolve))
      }
    }
  }
}

type ImageMediaType = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'
const IMAGE_TYPES: readonly string[] = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']

/** The old attachment form (decision 47, superseded by 79 but still accepted): a bare data URL becomes one content block. */
export function attachmentBlocks(dataUrls: string[]): Array<Record<string, unknown>> {
  return dataUrls.map((url) => {
    const match = /^data:([^;,]+)((?:;[^;,]+)*?)(;base64)?,(.*)$/s.exec(url)
    if (!match) throw new Error('Attachment is not a data URL')
    const mediaType = match[1]!.toLowerCase()
    const isBase64 = match[3] !== undefined
    const payload = match[4]!
    if (IMAGE_TYPES.includes(mediaType) && isBase64) {
      return { type: 'image', source: { type: 'base64', media_type: mediaType as ImageMediaType, data: payload } }
    }
    if (mediaType === 'application/pdf' && isBase64) {
      return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: payload } }
    }
    if (mediaType.startsWith('text/')) {
      const text = isBase64 ? Buffer.from(payload, 'base64').toString('utf8') : decodeURIComponent(payload)
      return { type: 'text', text }
    }
    throw new Error(`Unsupported attachment type ${mediaType}`)
  })
}

/** Wraps already built content (a string, or text and attachment blocks) as the SDK's user message. */
export function makeUserMessage(sessionId: string, content: SDKUserMessage['message']['content']): SDKUserMessage {
  return { type: 'user', message: { role: 'user', content }, parent_tool_use_id: null, session_id: sessionId }
}

/** A plain-text prompt or one with legacy data-URL attachments (title requests use it). Picked files go through `buildUserMessage`. */
export function userMessage(sessionId: string, text: string, attachments: string[] = []): SDKUserMessage {
  const content = attachments.length === 0 ? text : [{ type: 'text', text }, ...attachmentBlocks(attachments)]
  return makeUserMessage(sessionId, content as unknown as SDKUserMessage['message']['content'])
}
