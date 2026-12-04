import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { sessionSetupContent, sessionSetupOptions, type SetupContentInput } from '../src/main/setups/options'
import { createRunFiles } from '../src/main/setups/runFiles'

// Slice 152f (F1, P37): the Assistant's settings run file carries disableClaudeAiConnectors; no other run does.

const ACCOUNT = { id: 'a1', configDir: '/fixture/home/accounts/a1/claude' }

function chatInput(over: Partial<SetupContentInput> & { assistant?: boolean } = {}): SetupContentInput {
  return {
    profile: { id: '', sharedItems: [], telemetryEnabled: false },
    account: ACCOUNT,
    sourceDir: '/fixture/source',
    setupDir: '',
    base: { PATH: '/usr/bin', HOME: '/home/x' },
    readJson: () => undefined,
    exists: () => false,
    mcpConfigs: () => ({}),
    accountMcpConfigs: () => ({}),
    warn: () => undefined,
    purpose: 'chat',
    ...over
  } as SetupContentInput
}

const settingsOf = (o: ReturnType<typeof sessionSetupContent>): Record<string, unknown> => o.settings as Record<string, unknown>

describe('sessionSetupContent: the Assistant flag (F1)', () => {
  it('has settings.disableClaudeAiConnectors === true and still disableAllHooks', () => {
    const settings = settingsOf(sessionSetupContent(chatInput({ assistant: true })))
    expect(settings['disableClaudeAiConnectors']).toBe(true)
    expect(settings['disableAllHooks']).toBe(true)
  })

  it('has no disableClaudeAiConnectors key without the flag, or with it false', () => {
    expect(settingsOf(sessionSetupContent(chatInput()))).not.toHaveProperty('disableClaudeAiConnectors')
    expect(settingsOf(sessionSetupContent(chatInput({ assistant: false })))).not.toHaveProperty('disableClaudeAiConnectors')
    expect(settingsOf(sessionSetupContent(chatInput()))['disableAllHooks']).toBe(true)
  })

  it('reads the flag only for a chat: a session has no such key', () => {
    const o = sessionSetupContent(chatInput({ assistant: true, purpose: 'session' }))
    expect(o.settings === undefined || !('disableClaudeAiConnectors' in (o.settings as Record<string, unknown>))).toBe(true)
  })

  it('keeps the key out of the env (decision 80, P37)', () => {
    const o = sessionSetupContent(chatInput({ assistant: true }))
    expect(JSON.stringify(o.env)).not.toMatch(/CLAUDEAI|CLAUDE_AI/i)
  })
})

describe('sessionSetupOptions: the run file (F1)', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-setups-assistant-')))
  afterAll(() => rmSync(root, { recursive: true, force: true }))

  it('writes a settings file holding "disableClaudeAiConnectors": true and returns its path, never an object', () => {
    const runFiles = createRunFiles({ root: join(root, 'run') })
    const o = sessionSetupOptions({ ...chatInput({ assistant: true }), sessionId: 'assistant-1', runFiles })
    expect(typeof o.settings).toBe('string')
    const file = readFileSync(o.settings as string, 'utf8')
    expect(file).toMatch(/"disableClaudeAiConnectors":\s*true/)
    expect(JSON.parse(file)).toMatchObject({ disableClaudeAiConnectors: true, disableAllHooks: true })
    expect(o.extraArgs).toBeUndefined()
    expect(o).not.toHaveProperty('strictMcpConfig')
  })

  it('a plain chat writes a file without the key', () => {
    const runFiles = createRunFiles({ root: join(root, 'run') })
    const o = sessionSetupOptions({ ...chatInput(), sessionId: 'plain-1', runFiles })
    expect(JSON.parse(readFileSync(o.settings as string, 'utf8'))).not.toHaveProperty('disableClaudeAiConnectors')
  })
})
