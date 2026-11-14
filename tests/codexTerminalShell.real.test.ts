import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PROMPT_MARKER } from '../src/main/terminal/output'
import { realSpawnPty } from '../src/main/terminal/ptyHost'
import { createTerminalService, type TerminalService } from '../src/main/terminal/service'
import { makeAccount, makeSummary } from './fakes/fakePty'

// Slice 68a, FIX round 1 (P9, decisions 95 and 624): a REAL zsh and bash on node-pty with a temp HOME whose rc files export an OpenAI key and
// point CODEX_HOME at a home that is not the account's. Nothing real is touched: no codex runs, HOME and every folder are temp folders.
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const prompts = (buffer: string): number => buffer.split(PROMPT_MARKER).length - 1

function start(shell: '/bin/zsh' | '/bin/bash', rc: Record<string, string>, provider: 'codex' | 'claude') {
  const dir = mkdtempSync(join(tmpdir(), 'claunes-codex-real-'))
  const home = join(dir, 'home')
  const project = join(dir, 'proj')
  const configDir = join(dir, 'accounts', 'a1', provider)
  for (const d of [home, project, configDir]) mkdirSync(d, { recursive: true })
  for (const [name, content] of Object.entries(rc)) writeFileSync(join(home, name), content)
  const service = createTerminalService({
    spawnPty: realSpawnPty,
    sessions: () => [makeSummary({ id: 's1', projectPath: project })],
    profileAccountId: () => undefined,
    getAccount: () => makeAccount(configDir, provider === 'codex' ? { provider: 'codex' } : {}),
    loginShellPath: async () => undefined,
    base: { HOME: home, USER: 'tester', SHELL: shell, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'en_US.UTF-8' },
    initDir: join(dir, 'terminal', 'init'),
    emit: () => undefined
  })
  return { service, configDir, home }
}

async function runCommand(service: TerminalService, text: string): Promise<string> {
  const startBuffer = (await service.attach('s1')).buffer
  const count = prompts(startBuffer)
  let result = await service.run('s1', text)
  for (const end = Date.now() + 25_000; !result.ok && Date.now() < end; ) {
    await sleep(100)
    result = await service.run('s1', text)
  }
  expect(result).toEqual({ ok: true })
  let buffer = startBuffer
  const end = Date.now() + 25_000
  while (Date.now() < end) {
    buffer = (await service.attach('s1')).buffer
    if (prompts(buffer) > count) break
    await sleep(40)
  }
  expect(prompts(buffer)).toBeGreaterThan(count)
  return buffer.slice(startBuffer.length)
}

async function ready(service: TerminalService): Promise<void> {
  const end = Date.now() + 25_000
  while (Date.now() < end) {
    if (prompts((await service.attach('s1')).buffer) >= 1) return
    await sleep(40)
  }
  throw new Error('the shell never printed its prompt marker')
}

const LEAKS = 'export OPENAI_API_KEY=leak-1234\nexport OPENAI_BASE_URL=https://leak.example\nexport CODEX_HOME=/tmp/not-the-account\nexport CODEX_API_KEY=leak-cx\nexport CLAUDE_CONFIG_DIR=/tmp/other\n'
const PROBE = 'echo "key=[$OPENAI_API_KEY] base=[$OPENAI_BASE_URL] cx=[$CODEX_API_KEY] claude=[$CLAUDE_CONFIG_DIR]"; echo "home=$CODEX_HOME"'

describe('a Codex terminal keeps its account after the user rc files', () => {
  it('zsh: an rc file exporting OPENAI_* and CODEX_HOME is undone; a manual export is undone at the next prompt', async () => {
    const { service, configDir } = start('/bin/zsh', { '.zshrc': LEAKS }, 'codex')
    try {
      await ready(service)
      const first = await runCommand(service, PROBE)
      expect(first).toContain('key=[] base=[] cx=[] claude=[]')
      expect(first).toContain(`home=${configDir}`)
      await runCommand(service, 'export CODEX_HOME=/tmp/again OPENAI_API_KEY=x2')
      const after = await runCommand(service, PROBE)
      expect(after).toContain('key=[]')
      expect(after).toContain(`home=${configDir}`)
    } finally {
      service.endAll()
    }
  }, 60_000)

  it('bash: .bash_profile exports and a PROMPT_COMMAND hook are undone before the prompt', async () => {
    const { service, configDir } = start('/bin/bash', { '.bash_profile': `${LEAKS}PROMPT_COMMAND='export OPENAI_API_KEY=hook-5678'\n` }, 'codex')
    try {
      await ready(service)
      const first = await runCommand(service, PROBE)
      expect(first).toContain('key=[] base=[] cx=[] claude=[]')
      expect(first).toContain(`home=${configDir}`)
      await runCommand(service, 'true')
      const after = await runCommand(service, PROBE)
      expect(after).toContain('key=[]')
      expect(after).toContain(`home=${configDir}`)
    } finally {
      service.endAll()
    }
  }, 60_000)
})

describe('a Claude terminal stays as it is', () => {
  it('zsh: OPENAI_* and CODEX_* are not touched, CLAUDE_CONFIG_DIR is the account', async () => {
    const { service, configDir } = start('/bin/zsh', { '.zshrc': LEAKS }, 'claude')
    try {
      await ready(service)
      const out = await runCommand(service, PROBE)
      expect(out).toContain('key=[leak-1234] base=[https://leak.example] cx=[leak-cx]')
      expect(out).toContain(`claude=[${configDir}]`)
      expect(out).toContain('home=/tmp/not-the-account')
    } finally {
      service.endAll()
    }
  }, 60_000)

  it('bash: the same', async () => {
    const { service, configDir } = start('/bin/bash', { '.bash_profile': LEAKS }, 'claude')
    try {
      await ready(service)
      const out = await runCommand(service, PROBE)
      expect(out).toContain('key=[leak-1234] base=[https://leak.example] cx=[leak-cx]')
      expect(out).toContain(`claude=[${configDir}]`)
      expect(out).toContain('home=/tmp/not-the-account')
    } finally {
      service.endAll()
    }
  }, 60_000)
})
