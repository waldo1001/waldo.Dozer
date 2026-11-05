import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { McpReadError, readUserServers } from '../src/main/mcp/read'

const dir = mkdtempSync(join(tmpdir(), 'mcp-read-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

function fixture(name: string, content: string): string {
  const file = join(dir, name)
  writeFileSync(file, content)
  return file
}

describe('readUserServers', () => {
  it('returns only the mcpServers key', () => {
    const file = fixture('present.json', JSON.stringify({ projects: { '/x': {} }, oauthAccount: { emailAddress: 'a@b.c' }, mcpServers: { git: { command: 'git-mcp' }, web: { type: 'http', url: 'https://x' } } }))
    expect(readUserServers(file)).toEqual({ git: { command: 'git-mcp' }, web: { type: 'http', url: 'https://x' } })
  })
  it('returns {} for a missing file and for a file without mcpServers', () => {
    expect(readUserServers(join(dir, 'nope.json'))).toEqual({})
    expect(readUserServers(fixture('none.json', '{"projects":{}}'))).toEqual({})
  })
  it('throws McpReadError for invalid JSON without echoing the content', () => {
    const file = fixture('bad.json', '{"mcpServers": {"x": {"env": {"TOKEN": "sk-supersecret"')
    let error: unknown
    try {
      readUserServers(file)
    } catch (e) {
      error = e
    }
    expect(error).toBeInstanceOf(McpReadError)
    expect(String((error as Error).message)).not.toContain('supersecret')
  })
  it('throws McpReadError when mcpServers is not an object', () => {
    expect(() => readUserServers(fixture('arr.json', '{"mcpServers": []}'))).toThrow(McpReadError)
    expect(() => readUserServers(fixture('str.json', '{"mcpServers": "x"}'))).toThrow(McpReadError)
  })
})
