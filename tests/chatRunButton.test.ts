import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Markdown } from '../src/renderer/src/chat/Markdown'
import { RunScriptContext, StreamingContext } from '../src/renderer/src/chat/runScript'

const run = async (): Promise<{ ok: true }> => ({ ok: true })

function html(text: string, opts: { run?: typeof run | null; streaming?: boolean } = {}): string {
  const md = createElement(Markdown, { text })
  const withStreaming = opts.streaming === undefined ? md : createElement(StreamingContext.Provider, { value: opts.streaming }, md)
  const fn = opts.run === undefined ? run : opts.run
  return renderToStaticMarkup(fn === null ? withStreaming : createElement(RunScriptContext.Provider, { value: fn }, withStreaming))
}
const count = (out: string): number => out.split('class="md-run"').length - 1

describe('Run button on code blocks (T26)', () => {
  it('a bash block has one Run button, wrapped in md-code', () => {
    const out = html('```bash\necho hi\n```')
    expect(count(out)).toBe(1)
    expect(out).toContain('class="md-code"')
    expect(out).toContain('title="Run in this session&#x27;s terminal"')
    expect(out).toContain('echo')
  })
  it('a ts block has none', () => {
    expect(count(html('```ts\nconst x = 1\n```'))).toBe(0)
  })
  it('an unlabelled block has one', () => {
    expect(count(html('```\nls -la\n```'))).toBe(1)
  })
  it('uppercase labels and each runnable language count', () => {
    for (const lang of ['Bash', 'sh', 'zsh', 'shell', 'console']) expect(count(html('```' + lang + '\n$ ls\n```'))).toBe(1)
  })
  it('inline code has none', () => {
    expect(count(html('run `ls -la` now'))).toBe(0)
  })
  it('without a provider there is none', () => {
    expect(count(html('```bash\necho hi\n```', { run: null }))).toBe(0)
  })
  it('an empty block has none', () => {
    expect(count(html('```bash\n\n```'))).toBe(0)
  })
  it('the button is enabled by default', () => {
    expect(html('```bash\necho hi\n```')).not.toContain('disabled')
  })
})

describe('Run button while streaming (T27)', () => {
  it('is disabled with the wait title', () => {
    const out = html('```bash\necho hi\n```', { streaming: true })
    expect(count(out)).toBe(1)
    expect(out).toContain('disabled')
    expect(out).toContain('title="Wait until the message is complete"')
  })
  it('streaming=false stays enabled', () => {
    expect(html('```bash\necho hi\n```', { streaming: false })).not.toContain('disabled')
  })
})

describe('Run button on blocked characters (T28)', () => {
  it('is disabled with the blocked-chars title', () => {
    const out = html('```bash\necho ‮ hi\n```')
    expect(count(out)).toBe(1)
    expect(out).toContain('disabled')
    expect(out).toContain('title="Contains control or invisible characters"')
  })
})
