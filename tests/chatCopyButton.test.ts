import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { CodeCopyContext } from '../src/renderer/src/chat/CodeCopyButton'
import { Markdown } from '../src/renderer/src/chat/Markdown'
import { RunScriptContext, StreamingContext } from '../src/renderer/src/chat/runScript'

const run = async (): Promise<{ ok: true }> => ({ ok: true })

function html(text: string, opts: { run?: typeof run | null; streaming?: boolean } = {}): string {
  const md = createElement(Markdown, { text })
  const withStreaming = opts.streaming === undefined ? md : createElement(StreamingContext.Provider, { value: opts.streaming }, md)
  const fn = opts.run === undefined ? run : opts.run
  return renderToStaticMarkup(fn === null ? withStreaming : createElement(RunScriptContext.Provider, { value: fn }, withStreaming))
}
const count = (out: string, cls: string): number => out.split(`class="${cls}"`).length - 1
/** The opening tag of the first button with this class. */
const tag = (out: string, cls: string): string => out.match(new RegExp(`<button[^>]*class="${cls}"[^>]*>`))?.[0] ?? ''

const WAIT = 'Wait until the message is complete'
const BLOCKED = 'Copy (contains control or invisible characters)'

describe('Copy button on code blocks (T11 to T21)', () => {
  it('T11 a ts block with a Run provider has Copy and no Run', () => {
    const out = html('```ts\nconst x = 1\n```')
    expect(count(out, 'md-copy')).toBe(1)
    expect(count(out, 'md-run')).toBe(0)
    expect(out).toContain('title="Copy"')
    expect(out).toContain('class="md-code"')
  })
  it('T12 a bash block with a provider has Copy before Run', () => {
    const out = html('```bash\necho hi\n```')
    expect(count(out, 'md-copy')).toBe(1)
    expect(count(out, 'md-run')).toBe(1)
    expect(out.indexOf('class="md-copy"')).toBeLessThan(out.indexOf('class="md-run"'))
  })
  it('T13 a bash block without a provider has Copy only', () => {
    const out = html('```bash\necho hi\n```', { run: null })
    expect(count(out, 'md-copy')).toBe(1)
    expect(count(out, 'md-run')).toBe(0)
  })
  it('T14 an unlabelled block without a provider has Copy', () => {
    expect(count(html('```\nls -la\n```', { run: null }), 'md-copy')).toBe(1)
  })
  it('T15 an empty bash block has neither Copy nor md-code', () => {
    const out = html('```bash\n\n```')
    expect(count(out, 'md-copy')).toBe(0)
    expect(out).not.toContain('md-code')
  })
  it('T16 inline code has no Copy', () => {
    expect(count(html('run `ls` now'), 'md-copy')).toBe(0)
  })
  it('T17 a block of only spaces keeps Copy', () => {
    expect(count(html('```\n   \n```'), 'md-copy')).toBe(1)
  })
  it('T18 streaming disables Copy with the wait title', () => {
    const out = html('```ts\nconst x = 1\n```', { streaming: true })
    const button = tag(out, 'md-copy')
    expect(button).toContain('disabled')
    expect(button).toContain(`title="${WAIT}"`)
  })
  it('T19 a blocked character keeps Copy enabled with the blocked title', () => {
    const out = html('```ts\nconst x = "‮"\n```')
    const button = tag(out, 'md-copy')
    expect(button).not.toContain('disabled')
    expect(button).toContain(`title="${BLOCKED}"`)
  })
  it('T20 a blocked character disables Run but not Copy', () => {
    const out = html('```bash\necho ‮ hi\n```')
    expect(tag(out, 'md-run')).toContain('disabled')
    expect(tag(out, 'md-copy')).toContain('class="md-copy"')
    expect(tag(out, 'md-copy')).not.toContain('disabled')
  })
  it('T21 the code stays outside the buttons', () => {
    const out = html('```bash\necho hi\n```')
    expect(out.indexOf('</pre>')).toBeGreaterThan(-1)
    expect(out.indexOf('</pre>')).toBeLessThan(out.indexOf('class="md-actions"'))
  })
})

describe('Copy switched off for the Files tab preview (decision 249)', () => {
  const off = (text: string): string =>
    renderToStaticMarkup(createElement(CodeCopyContext.Provider, { value: false }, createElement(Markdown, { text })))
  it('T22 with the context off a block is a bare pre: no md-copy, no md-actions', () => {
    for (const text of ['```ts\nconst x = 1\n```', '```bash\necho hi\n```', '```\nls\n```']) {
      const out = off(text)
      expect(out).toContain('<pre>')
      expect(out).not.toContain('md-copy')
      expect(out).not.toContain('md-actions')
      expect(out).not.toContain('md-code')
    }
  })
  it('T22b the default (no provider) still shows Copy', () => {
    expect(count(html('```ts\nconst x = 1\n```'), 'md-copy')).toBe(1)
  })
  it('T23 FilesTab renders exactly one Markdown, wrapped in the context set to false (comments ignored)', () => {
    // A source-text guard: the repo has no jsdom or happy-dom, and the preview only appears after effects have run, so a static render cannot reach it.
    const raw = readFileSync(join(__dirname, '../src/renderer/src/panel/files/FilesTab.tsx'), 'utf8')
    const source = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    expect(source.split('<Markdown ').length - 1).toBe(1)
    expect(source).toMatch(/<CodeCopyContext\.Provider value=\{false\}>\s*<Markdown /)
  })
})
