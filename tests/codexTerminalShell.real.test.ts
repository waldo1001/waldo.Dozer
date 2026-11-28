import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PROMPT_MARKER } from '../src/main/terminal/output'
import { realSpawnPty } from '../src/main/terminal/ptyHost'
import { createTerminalService, type TerminalService } from '../src/main/terminal/service'
import { makeAccount, makeSummary } from './fakes/fakePty'

// Slice 68a, FIX round 1 (P9, decisions 95 and 624): a REAL zsh and bash on node-pty with a temp HOME whose rc files export an OpenAI key and
// point CODEX_HOME at a home that is not the account's. Nothing real is touched: no codex runs, HOME and every folder are temp folders.
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const prompts = (buffer: string): number => buffer.split(PROMPT_MARKER).length - 1

function start(shell: '/bin/zsh' | '/bin/bash', rc: Record<string, string>, provider: 'codex' | 'claude', executables: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'claunes-codex-real-'))
  const home = join(dir, 'home')
  const project = join(dir, 'proj')
  const configDir = join(dir, 'accounts', 'a1', provider)
  for (const d of [home, project, configDir]) mkdirSync(d, { recursive: true })
  for (const [name, content] of Object.entries(rc)) writeFileSync(join(home, name), content)
  for (const [name, content] of Object.entries(executables)) {
    mkdirSync(dirname(join(home, name)), { recursive: true })
    writeFileSync(join(home, name), content)
    chmodSync(join(home, name), 0o755)
  }
  const service = createTerminalService({
    platform: 'darwin',
    spawnPty: realSpawnPty,
    sessions: () => [makeSummary({ id: 's1', projectPath: project })],
    profileAccountId: () => undefined,
    getAccount: () => makeAccount(configDir, provider === 'codex' ? { provider: 'codex' } : {}),
    loginShellPath: async () => undefined,
    base: { HOME: home, USER: 'tester', SHELL: shell, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'en_US.UTF-8' },
    initDir: join(dir, 'terminal', 'init'),
    emit: () => undefined
  })
  return { service, configDir, home, marker: join(dir, 'claude-ran') }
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

/** Decision 697: a Codex terminal's CLAUDE_CONFIG_DIR, a path under /dev/null that no `claude` can write to or fall back from. */
const NO_CLAUDE_DIR = '/dev/null/claunes-codex-terminal'
const LEAKS = 'export OPENAI_API_KEY=leak-1234\nexport OPENAI_BASE_URL=https://leak.example\nexport CODEX_HOME=/tmp/not-the-account\nexport CODEX_API_KEY=leak-cx\nexport CLAUDE_CONFIG_DIR=/tmp/other\n'
const PROBE = 'echo "key=[$OPENAI_API_KEY] base=[$OPENAI_BASE_URL] cx=[$CODEX_API_KEY] claude=[$CLAUDE_CONFIG_DIR]"; echo "home=$CODEX_HOME"'

// Skipped on Windows: needs a real zsh and bash; Windows starts PowerShell (slice 116).
describe.skipIf(process.platform === 'win32')('a Codex terminal keeps its account after the user rc files', () => {
  it('zsh: an rc file exporting OPENAI_* and CODEX_HOME is undone; a manual export is undone at the next prompt', async () => {
    const { service, configDir } = start('/bin/zsh', { '.zshrc': LEAKS }, 'codex')
    try {
      await ready(service)
      const first = await runCommand(service, PROBE)
      expect(first).toContain(`key=[] base=[] cx=[] claude=[${NO_CLAUDE_DIR}]`)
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
      expect(first).toContain(`key=[] base=[] cx=[] claude=[${NO_CLAUDE_DIR}]`)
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

// Skipped on Windows: needs a real zsh and bash; Windows starts PowerShell (slice 116).
describe.skipIf(process.platform === 'win32')('a Claude terminal stays as it is', () => {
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

// Follow-up of slice 68 (decision 696; decisions 65 and 95): `claude` never runs in a Codex terminal, whatever an rc file or the PATH offers.
const MESSAGE = 'This terminal belongs to a Codex session; claude does not run here.'
const CLAUDE_VARIANTS = (marker: string) =>
  ({
    alias: { rc: { alias: `alias claude='touch ${marker}'\n` }, bin: {} },
    path: { rc: { alias: 'export PATH=$HOME/bin:$PATH\n' }, bin: { 'bin/claude': `#!/bin/sh\ntouch ${marker}\n` } }
  }) as const

// Skipped on Windows: needs a real zsh and bash; Windows starts PowerShell (slice 116).
describe.skipIf(process.platform === 'win32')('claude in a Codex terminal is blocked', () => {
  for (const shell of ['/bin/zsh', '/bin/bash'] as const) {
    for (const variant of ['alias', 'path'] as const) {
      it(`${shell.slice(5)}: with an rc ${variant} for claude it prints the message, returns 1 and runs nothing`, async () => {
        const marker = join(mkdtempSync(join(tmpdir(), 'claunes-codex-marker-')), 'claude-ran')
        const v = CLAUDE_VARIANTS(marker)
        const rcName = shell === '/bin/zsh' ? '.zshrc' : '.bash_profile'
        const { service } = start(shell, { [rcName]: v[variant].rc.alias }, 'codex', v[variant].bin)
        try {
          await ready(service)
          const out = await runCommand(service, 'claude; echo "rc=$?"')
          expect(out).toContain(MESSAGE)
          expect(out).toContain('rc=1')
          // A manual alias at the prompt is undone too, before the next prompt.
          await runCommand(service, `alias claude='touch ${marker}'`)
          const again = await runCommand(service, 'claude; echo "rc=$?"')
          expect(again).toContain(MESSAGE)
          expect(again).toContain('rc=1')
          expect(existsSync(marker)).toBe(false)
        } finally {
          service.endAll()
        }
      }, 60_000)
    }
  }
})

// Skipped on Windows: needs a real zsh and bash; Windows starts PowerShell (slice 116).
describe.skipIf(process.platform === 'win32')('claude in a Claude terminal stays as it is', () => {
  for (const shell of ['/bin/zsh', '/bin/bash'] as const) {
    it(`${shell.slice(5)}: the rc alias still runs, and no message appears`, async () => {
      const marker = join(mkdtempSync(join(tmpdir(), 'claunes-claude-marker-')), 'claude-ran')
      const rcName = shell === '/bin/zsh' ? '.zshrc' : '.bash_profile'
      const { service } = start(shell, { [rcName]: `alias claude='touch ${marker}'\n` }, 'claude')
      try {
        await ready(service)
        const out = await runCommand(service, 'claude; echo "rc=$?"')
        expect(out).not.toContain(MESSAGE)
        expect(out).toContain('rc=0')
        expect(existsSync(marker)).toBe(true)
      } finally {
        service.endAll()
      }
    }, 60_000)

    it(`${shell.slice(5)}: a claude on the PATH still runs`, async () => {
      const marker = join(mkdtempSync(join(tmpdir(), 'claunes-claude-marker-')), 'claude-ran')
      const rcName = shell === '/bin/zsh' ? '.zshrc' : '.bash_profile'
      const { service } = start(shell, { [rcName]: 'export PATH=$HOME/bin:$PATH\n' }, 'claude', { 'bin/claude': `#!/bin/sh\ntouch ${marker}\n` })
      try {
        await ready(service)
        const out = await runCommand(service, 'claude; echo "rc=$?"')
        expect(out).not.toContain(MESSAGE)
        expect(existsSync(marker)).toBe(true)
      } finally {
        service.endAll()
      }
    }, 60_000)
  }
})

// Skipped on Windows: needs a real zsh and bash; Windows starts PowerShell (slice 116).
describe.skipIf(process.platform === 'win32')('a Codex terminal cannot point claude at a real config dir (decision 697)', () => {
  const stub = (marker: string): string => `#!/bin/sh\nprintf '%s' "$CLAUDE_CONFIG_DIR" > ${marker}\n`
  for (const shell of ['/bin/zsh', '/bin/bash'] as const) {
    it(`${shell.slice(5)}: after an rc file exporting CLAUDE_CONFIG_DIR=$HOME/.claude it is the /dev/null value, also for command claude, also after a manual export`, async () => {
      const marker = join(mkdtempSync(join(tmpdir(), 'claunes-codex-cfg-')), 'seen')
      const rcName = shell === '/bin/zsh' ? '.zshrc' : '.bash_profile'
      const { service } = start(shell, { [rcName]: 'export CLAUDE_CONFIG_DIR=$HOME/.claude\nexport PATH=$HOME/bin:$PATH\n' }, 'codex', { 'bin/claude': stub(marker) })
      try {
        await ready(service)
        const first = await runCommand(service, 'echo "cfg=[$CLAUDE_CONFIG_DIR]"; command claude; echo "rc=$?"')
        expect(first).toContain(`cfg=[${NO_CLAUDE_DIR}]`)
        expect(readFileSync(marker, 'utf8')).toBe(NO_CLAUDE_DIR)
        rmSync(marker)
        await runCommand(service, 'export CLAUDE_CONFIG_DIR=$HOME/.claude')
        const after = await runCommand(service, 'echo "cfg=[$CLAUDE_CONFIG_DIR]"; env claude; /usr/bin/env sh -c claude')
        expect(after).toContain(`cfg=[${NO_CLAUDE_DIR}]`)
        expect(readFileSync(marker, 'utf8')).toBe(NO_CLAUDE_DIR)
      } finally {
        service.endAll()
      }
    }, 60_000)

    it(`${shell.slice(5)}: a Claude terminal keeps its account dir for claude`, async () => {
      const marker = join(mkdtempSync(join(tmpdir(), 'claunes-claude-cfg-')), 'seen')
      const rcName = shell === '/bin/zsh' ? '.zshrc' : '.bash_profile'
      const { service, configDir } = start(shell, { [rcName]: 'export PATH=$HOME/bin:$PATH\n' }, 'claude', { 'bin/claude': stub(marker) })
      try {
        await ready(service)
        await runCommand(service, 'claude')
        expect(readFileSync(marker, 'utf8')).toBe(configDir)
      } finally {
        service.endAll()
      }
    }, 60_000)
  }
})

// Release 0.8.0: the closed stderr of `unalias claude 2>&-` made an interactive zsh print "write error" at start and after every command.
// Skipped on Windows: needs a real zsh and bash; Windows starts PowerShell (slice 116).
describe.skipIf(process.platform === 'win32')('a Codex terminal prints no shell errors of its own', () => {
  for (const shell of ['/bin/zsh', '/bin/bash'] as const) {
    for (const withAlias of [false, true]) {
      it(`${shell.slice(5)}: ${withAlias ? 'with an rc alias for claude' : 'without any claude alias'}, no "write error" at start or across three prompts, claude still blocked`, async () => {
        const rcName = shell === '/bin/zsh' ? '.zshrc' : '.bash_profile'
        const marker = join(mkdtempSync(join(tmpdir(), 'claunes-codex-we-')), 'claude-ran')
        const { service } = start(shell, withAlias ? { [rcName]: `alias claude='touch ${marker}'\n` } : {}, 'codex')
        try {
          await ready(service)
          const outputs = [await runCommand(service, 'echo one'), await runCommand(service, 'true'), await runCommand(service, 'claude; echo "rc=$?"')]
          const all = (await service.attach('s1')).buffer
          expect(all).not.toMatch(/write error/i)
          for (const out of outputs) expect(out).not.toMatch(/write error/i)
          expect(outputs[2]).toContain(MESSAGE)
          expect(outputs[2]).toContain('rc=1')
          expect(existsSync(marker)).toBe(false)
        } finally {
          service.endAll()
        }
      }, 60_000)
    }
  }
})
