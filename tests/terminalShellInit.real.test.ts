import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { realSpawnPty } from '../src/main/terminal/ptyHost'
import { PROMPT_MARKER } from '../src/main/terminal/output'
import { RunCapture } from '../src/main/terminal/runCapture'
import { createTerminalService, type TerminalService } from '../src/main/terminal/service'
import { makeAccount, makeSummary } from './fakes/fakePty'

// T7 and T8: a REAL zsh and bash on node-pty, with a temp HOME whose rc files try to leak a credential or move the account.
// No claude runs, no real account dir and no ~/.claude is involved.
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const prompts = (buffer: string): number => buffer.split(PROMPT_MARKER).length - 1

function start(shell: '/bin/zsh' | '/bin/bash', rc: Record<string, string>, extraBase: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'claunes-real-'))
  const home = join(dir, 'home')
  const project = join(dir, 'proj')
  const configDir = join(dir, 'accounts', 'a1', 'claude')
  for (const d of [home, project, configDir]) mkdirSync(d, { recursive: true })
  for (const [name, content] of Object.entries(rc)) writeFileSync(join(home, name), content)
  const service = createTerminalService({
    platform: 'darwin',
    spawnPty: realSpawnPty,
    sessions: () => [makeSummary({ id: 's1', projectPath: project })],
    profileAccountId: () => undefined,
    getAccount: () => makeAccount(configDir),
    loginShellPath: async () => undefined,
    base: { HOME: home, USER: 'tester', SHELL: shell, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'en_US.UTF-8', ...extraBase },
    initDir: join(dir, 'terminal', 'init'),
    emit: () => undefined
  })
  return { service, configDir, home, initDir: join(dir, 'terminal', 'init') }
}

/** Runs `text` through the service (retrying while the shell still starts) and returns what the shell printed until its next prompt. */
async function runCommand(service: TerminalService, text: string): Promise<string> {
  const startBuffer = (await service.attach('s1')).buffer
  const count = prompts(startBuffer)
  let result = await service.run('s1', text)
  // A shell that still starts answers 'starting': retry for up to 25 s (a slow runner), well below the test timeout.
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

// Skipped on Windows: needs a real zsh and bash; Windows starts PowerShell (slice 116).
describe.skipIf(process.platform === 'win32')('the account survives the user rc files (T7, T8)', () => {
  it('zsh: .zshrc exports are undone, CLAUDE_CONFIG_DIR is the account dir, a manual export is undone at the next prompt', async () => {
    const { service, configDir, home, initDir } = start('/bin/zsh', {
      '.zshrc': 'export ANTHROPIC_API_KEY=leak-1234\nexport CLAUDE_CONFIG_DIR=/tmp/other\nexport CLAUDE_CODE_SOMETHING=leak-cc\nexport CLAUDECODE=leak-cc2\n'
    })
    try {
      await ready(service)
      const first = await runCommand(service, 'printenv ANTHROPIC_API_KEY CLAUDE_CODE_SOMETHING CLAUDECODE; echo "cfg=$CLAUDE_CONFIG_DIR"')
      expect(first).not.toContain('leak-1234')
      expect(first).not.toContain('leak-cc')
      expect(first).toContain(`cfg=${configDir}`)
      // macOS /etc/zshrc sets HISTFILE from ZDOTDIR (the init dir): the history must land in the user's own folder, never in Claunes' init dir.
      const history = await runCommand(service, 'echo "hist=$HISTFILE"')
      expect(history).toContain(`hist=${home}/.zsh_history`)
      await runCommand(service, 'export ANTHROPIC_API_KEY=x2')
      const after = await runCommand(service, 'printenv ANTHROPIC_API_KEY; echo "rc=$?"')
      expect(after).not.toMatch(/^x2\r?$/m)
      expect(after).toContain('rc=1')
      service.endAll()
      await sleep(500) // zsh writes its history on exit
      expect(existsSync(join(initDir, 'zsh', '.zsh_history'))).toBe(false)
    } finally {
      service.endAll()
    }
  }, 60_000)

  it('bash: .bash_profile exports and a direnv-style PROMPT_COMMAND hook are undone before the prompt', async () => {
    const { service, configDir } = start('/bin/bash', {
      '.bash_profile': 'export ANTHROPIC_API_KEY=leak-1234\nexport CLAUDE_CONFIG_DIR=/tmp/other\nexport CLAUDE_CODE_SOMETHING=leak-cc\nexport CLAUDECODE=leak-cc2\nPROMPT_COMMAND=\'export ANTHROPIC_API_KEY=hook-5678\'\n'
    })
    try {
      await ready(service)
      const first = await runCommand(service, 'printenv ANTHROPIC_API_KEY CLAUDE_CODE_SOMETHING CLAUDECODE; echo "cfg=$CLAUDE_CONFIG_DIR"')
      expect(first).not.toContain('leak-1234')
      expect(first).not.toContain('leak-cc')
      expect(first).not.toContain('hook-5678')
      expect(first).toContain(`cfg=${configDir}`)
      await runCommand(service, 'true')
      const after = await runCommand(service, 'printenv ANTHROPIC_API_KEY; echo "rc=$?"')
      expect(after).not.toMatch(/^hook-5678\r?$/m)
      expect(after).toContain('rc=1')
    } finally {
      service.endAll()
    }
  }, 60_000)
})

// Skipped on Windows: needs a real zsh and bash; Windows starts PowerShell (slice 116).
describe.skipIf(process.platform === 'win32')('a test copy writes no shell history (round 1)', () => {
  it('zsh with CLAUNES_TEST_COPY=1: nothing is written to HOME; without it the history file is written (unchanged behaviour)', async () => {
    const quiet = start('/bin/zsh', { '.zshrc': 'HISTFILE=$HOME/.zsh_history\nSAVEHIST=1000\n' }, { CLAUNES_TEST_COPY: '1' })
    try {
      await ready(quiet.service)
      const out = await runCommand(quiet.service, 'echo quiet-marker-1; echo "hist=$HISTFILE save=$SAVEHIST"')
      expect(out).toContain('hist=/dev/null save=0')
      quiet.service.endAll()
      await sleep(600)
      expect(existsSync(join(quiet.home, '.zsh_history'))).toBe(false)
      expect(existsSync(join(quiet.initDir, 'zsh', '.zsh_history'))).toBe(false)
    } finally {
      quiet.service.endAll()
    }
    const loud = start('/bin/zsh', { '.zshrc': 'HISTFILE=$HOME/.zsh_history\nSAVEHIST=1000\n' })
    try {
      await ready(loud.service)
      await runCommand(loud.service, 'echo loud-marker-1')
      loud.service.endAll()
      await sleep(600)
      expect(existsSync(join(loud.home, '.zsh_history'))).toBe(true)
    } finally {
      loud.service.endAll()
    }
  }, 30000)

  it('bash with CLAUNES_TEST_COPY=1: HISTFILE is /dev/null even when .bash_profile sets one, and no file appears in HOME', async () => {
    const quiet = start('/bin/bash', { '.bash_profile': 'HISTFILE=$HOME/.bash_history\n' }, { CLAUNES_TEST_COPY: '1' })
    try {
      await ready(quiet.service)
      const out = await runCommand(quiet.service, 'echo quiet-marker-2; echo "hist=$HISTFILE"')
      expect(out).toContain('hist=/dev/null')
      quiet.service.endAll()
      await sleep(600)
      expect(existsSync(join(quiet.home, '.bash_history'))).toBe(false)
    } finally {
      quiet.service.endAll()
    }
  }, 30000)
})


// Slice 94a probes P-1 and P-2: the exit code reaches the status OSC, and one Run gives one end pair.
const STATUS_OSC = /\x1b\]6973;claunes-status;(\d+)\x07/g
const statuses = (buffer: string): number[] => [...buffer.matchAll(STATUS_OSC)].map((m) => Number(m[1]))

// Skipped on Windows: needs a real zsh and bash; Windows starts PowerShell (slice 116).
describe.skipIf(process.platform === 'win32')('the status OSC carries the exit code (slice 94a, P-1 and P-2)', () => {
  const hookRc: Record<'/bin/zsh' | '/bin/bash', Record<string, string>> = {
    // A user hook that runs `true` before ours: it must not hide the status of the command (`_claunes_status` runs first).
    // The hook prints the $? it sees: the user's own hooks (starship, liquidprompt) must still see the status of the command.
    '/bin/zsh': { '.zshrc': '_user_hook() { echo "hookrc=$?"; }\nprecmd_functions+=(_user_hook)\n' },
    '/bin/bash': { '.bash_profile': "PROMPT_COMMAND='echo \"hookrc=$?\"'\n" }
  }

  for (const shell of ['/bin/zsh', '/bin/bash'] as const) {
    it(`${shell}: false, true and (exit 7) print status 1, 0 and 7 just before the prompt marker (P-1)`, async () => {
      const { service } = start(shell, hookRc[shell])
      try {
        await ready(service)
        const seen: number[] = []
        const hooks: number[] = []
        for (const command of ['false', 'true', '(exit 7)']) {
          const out = await runCommand(service, command)
          const found = statuses(out)
          expect(found.length).toBeGreaterThanOrEqual(1)
          // the status OSC sits directly before the prompt marker
          expect(out).toContain(`\x1b]6973;claunes-status;${found[found.length - 1]}\x07${'\x1b]6973;claunes-prompt\x07'}`)
          seen.push(found[found.length - 1]!)
          hooks.push(...[...out.matchAll(/hookrc=(\d+)/g)].map((m) => Number(m[1])))
        }
        expect(seen).toEqual([1, 0, 7])
        // The user's own prompt hook sees the real exit status too (PIPESTATUS is still collapsed to one value for it).
        expect(hooks.slice(-3)).toEqual([1, 0, 7])
      } finally {
        service.endAll()
      }
    }, 60_000)

    it(`${shell}: a two-line block through runBytes ${shell === '/bin/zsh' ? 'gives one end pair' : 'gives one end pair per line, and the capture ends at the first (decision 1113)'} (P-2)`, async () => {
      const { service } = start(shell, hookRc[shell])
      try {
        await ready(service)
        const before = (await service.attach('s1')).buffer
        const out = await runCommand(service, 'echo one\necho two')
        await sleep(800)
        const after = (await service.attach('s1')).buffer.slice(before.length)
        expect(out).toContain('one')
        // zsh (bracketed paste): one end pair, so the capture sees the whole block. macOS /bin/bash 3.2 has no bracketed paste: the lines
        // are typed, each gives its own end pair (2). Decision 1113: a Run ends at the FIRST pair, so the bash draft is the first line's.
        expect(statuses(after)).toHaveLength(shell === '/bin/zsh' ? 1 : 2)
        const capture = new RunCapture('echo one\necho two')
        const code = capture.push(after)
        expect(code).toBe(0)
        const output = capture.result('s1', 'ended', code).output
        expect(output).toContain('one')
        // bash: the draft stops at the first pair, so the second line (echoed and run after it) is not in it; zsh has both lines before its one pair.
        if (shell === '/bin/bash') expect(output).not.toContain('two')
        else expect(output).toContain('two')
      } finally {
        service.endAll()
      }
    }, 60_000)
  }
})
