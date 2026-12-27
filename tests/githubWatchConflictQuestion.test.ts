import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { needsList } from '../scripts/lib/githubWatch.mjs'
import { rmGitTree } from './fakes/rmGitTree'

// Slice 250: the conflict question of a PR is kept apart from its other need (decisions 2719-2721). The list rule is pure and runs everywhere.
// The CLI tests use a temp DOZER_WATCH_ROOT with a bare origin and a fake gh that answers from a routes file; they do not run on Windows
// (the helper's git config paths are /dev/null), as in githubWatchActions.test.ts.

const SCRIPT = resolve(__dirname, '../scripts/github-watch.mjs')
const RUN = '2026-12-27T10:00:00.000Z'
const HEAD = 'a'.repeat(40)
const OLD = '2026-01-01T00:00:00.000Z'
const Q = 'Conflicts with main in src/a.ts: not a file the watch resolves. Resolve it, or ask PunkyGP.'
const Q2 = 'Conflicts with main in src/a.ts, src/b.ts: not a file the watch resolves. Resolve it, or ask PunkyGP.'
const APPROVE = 'Tray fix (PunkyGP). LAND, CI green.'
const PREFIXES = 'text starts with one of: "Conflicts with main in ", "Still conflicting with main", "Could not merge main into this PR: "'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmGitTree(d)
})

// ---------------------------------------------------------------- the list rule

describe('needsList with a conflict behind the need (rule 4, decision 2720)', () => {
  const NOW = '2026-12-22T00:00:00.000Z'
  const since = '2026-12-20T00:00:00.000Z'
  const line = (text: string, over: Record<string, unknown> = {}, at = since) =>
    needsList([{ name: 'pr-5', need: { kind: 'approve', text, since: at }, conflict: Q, ...over }], NOW).text.split('\n')[1]

  it('puts the age of the need before the conflict text, which has none', () => {
    expect(line(APPROVE)).toBe(`[1] approve pr-5: Tray fix (PunkyGP). LAND, CI green (2 days). ${Q} Reply: approve 1`)
  })

  it('gives a need without a closing full stop one before the conflict text, with and without an age', () => {
    expect(line('Tray fix, stub PR open')).toBe(`[1] approve pr-5: Tray fix, stub PR open (2 days). ${Q} Reply: approve 1`)
    expect(line('Tray fix, stub PR open', {}, NOW)).toBe(`[1] approve pr-5: Tray fix, stub PR open. ${Q} Reply: approve 1`)
  })

  it('keeps (could not be read) at the end, before the reply, and a line without a conflict as it was', () => {
    expect(line(APPROVE, { unread: true }, NOW)).toBe(`[1] approve pr-5: ${APPROVE} ${Q} (could not be read) Reply: approve 1`)
    expect(line('Tray fix', { conflict: undefined }, NOW)).toBe('[1] approve pr-5: Tray fix Reply: approve 1')
  })
})

// ---------------------------------------------------------------- the CLI

const GIT_ENV = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t', GIT_CONFIG_NOSYSTEM: '1' }

// The first route whose `match` starts the call's arguments (joined by a space) wins.
const FAKE_GH = `import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
const a = process.argv.slice(2)
const dir = process.env.FAKE
const line = a.join(' ')
appendFileSync(join(dir, 'calls.log'), line + '\\n')
const routes = JSON.parse(readFileSync(join(dir, 'routes.json'), 'utf8'))
const r = routes.find((x) => line.startsWith(x.match))
if (!r) { process.stderr.write('unexpected gh ' + line + '\\n'); process.exit(9) }
if (r.err) process.stderr.write(r.err + '\\n')
process.stdout.write(r.out ?? '')
process.exit(r.code ?? 0)
`

type Route = { match: string; out?: string; code?: number; err?: string }
const view = (n: number, state: string): Route => ({ match: `pr view ${n} --json state --jq .state`, out: `${state}\n` })

function g(cwd: string, ...args: string[]): void {
  execFileSync('git', args, { cwd, env: { ...process.env, ...GIT_ENV } })
}

/** A repo with a bare origin that has a `main` (`conflicts` fetches it), and PR 5 open. */
function fixture() {
  const top = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-watch-')))
  dirs.push(top)
  const root = join(top, 'repo')
  const origin = join(top, 'origin.git')
  const fake = join(top, 'fake')
  mkdirSync(fake)
  g(top, 'init', '--quiet', '--bare', '-b', 'main', origin)
  g(top, 'init', '--quiet', '-b', 'main', root)
  g(root, 'remote', 'add', 'origin', origin)
  writeFileSync(join(root, 'a.txt'), 'a\n')
  g(root, 'add', '.')
  g(root, 'commit', '--quiet', '-m', 'base')
  g(root, 'push', '--quiet', 'origin', 'main')
  writeFileSync(join(fake, 'gh.mjs'), FAKE_GH)
  writeFileSync(join(fake, 'routes.json'), JSON.stringify([view(5, 'OPEN')]))
  return { top, root, fake }
}
type Fx = ReturnType<typeof fixture>

const routes = (fx: Fx, list: Route[]) => writeFileSync(join(fx.fake, 'routes.json'), JSON.stringify(list))

function cli(fx: Fx, args: string[]) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...GIT_ENV, ELECTRON_RUN_AS_NODE: '1', DOZER_WATCH_ROOT: fx.root, DOZER_WATCH_GH: join(fx.fake, 'gh.mjs'), DOZER_WATCH_SCRATCH: join(fx.top, 'scratch'), DOZER_WATCH_RETRY_MS: '10', FAKE: fx.fake }
  })
  return { code: r.status, out: r.stdout, err: r.stderr }
}

function ok(fx: Fx, args: string[]): string {
  const r = cli(fx, args)
  expect(r.code, `${args.join(' ')}: ${r.err}`).toBe(0)
  return r.out
}

const statePath = (fx: Fx) => join(fx.root, '.dozer-watch/state.json')
const entry = (fx: Fx, name: string) => JSON.parse(ok(fx, ['ledger', 'get', name]))
const ask = (fx: Fx, text = Q) => ok(fx, ['ledger', 'conflict', 'pr-5', '--text', text])
const list = (fx: Fx) => ok(fx, ['needs-you'])
const setState = (fx: Fx, items: Record<string, unknown>) => {
  mkdirSync(join(fx.root, '.dozer-watch'), { recursive: true })
  writeFileSync(statePath(fx), JSON.stringify({ version: 1, watermark: null, items }))
}

describe.skipIf(process.platform === 'win32')('ledger conflict and ledger skip (rules 2 and 3)', () => {
  it('a question is news once: {"news":true}, then {"news":false}, and it is one question line', () => {
    const fx = fixture()
    expect(ask(fx)).toBe('{"news":true}\n')
    const first = entry(fx, 'pr-5').conflict
    expect(first).toEqual({ text: Q, since: expect.any(String) })
    expect(ask(fx)).toBe('{"news":false}\n')
    expect(entry(fx, 'pr-5').conflict).toEqual(first)
    expect(list(fx)).toBe(`## Needs you (1)\n[1] question pr-5: ${Q}\n`)
  })

  it('stays the same question after a judgement that clears the need (ledger needs --clear), and stays in the list', () => {
    const fx = fixture()
    ask(fx)
    ok(fx, ['ledger', 'needs', 'pr-5', '--clear'])
    expect(ask(fx)).toBe('{"news":false}\n')
    expect(list(fx)).toBe(`## Needs you (1)\n[1] question pr-5: ${Q}\n`)
  })

  it('does not wipe out an approval: the need stays approve, the list has one line with both, and the number resolves to the item', () => {
    const fx = fixture()
    ask(fx)
    ok(fx, ['ledger', 'needs', 'pr-5', '--kind', 'approve', '--text', APPROVE])
    expect(ask(fx)).toBe('{"news":false}\n')
    expect(entry(fx, 'pr-5').needs).toMatchObject({ kind: 'approve', text: APPROVE })
    expect(list(fx)).toBe(`## Needs you (1)\n[1] approve pr-5: ${APPROVE} ${Q} Reply: approve 1\n`)
    expect(ok(fx, ['needs-you', '--item', '1'])).toBe('pr-5\n')
  })

  it('stays the same question when a stub adds "Stub PR open." to the text of the need', () => {
    const fx = fixture()
    ask(fx)
    ok(fx, ['ledger', 'needs', 'pr-5', '--kind', 'approve', '--text', `${APPROVE} Stub PR open.`])
    expect(ask(fx)).toBe('{"news":false}\n')
  })

  it('skip: the list is empty and the same question stays away; a new text is news and keeps since', () => {
    const fx = fixture()
    ask(fx)
    ok(fx, ['ledger', 'needs', 'pr-5', '--kind', 'approve', '--text', APPROVE])
    const since = entry(fx, 'pr-5').conflict.since
    const skipped = JSON.parse(ok(fx, ['ledger', 'skip', 'pr-5']))
    expect(skipped.conflict).toEqual({ text: Q, since, skipped: true })
    expect(skipped.needs).toBeUndefined()
    expect(list(fx)).toBe('## Needs you (0)\n')
    expect(ask(fx)).toBe('{"news":false}\n')
    expect(entry(fx, 'pr-5').conflict.skipped).toBe(true)
    expect(list(fx)).toBe('## Needs you (0)\n')
    expect(ask(fx, Q2)).toBe('{"news":true}\n')
    expect(entry(fx, 'pr-5').conflict).toEqual({ text: Q2, since })
    expect(list(fx)).toBe(`## Needs you (1)\n[1] question pr-5: ${Q2}\n`)
  })

  it('a need that comes after a skip is listed without the skipped conflict text', () => {
    const fx = fixture()
    ask(fx)
    ok(fx, ['ledger', 'skip', 'pr-5'])
    ok(fx, ['ledger', 'needs', 'pr-5', '--kind', 'approve', '--text', APPROVE])
    expect(list(fx)).toBe(`## Needs you (1)\n[1] approve pr-5: ${APPROVE} Reply: approve 1\n`)
  })

  it('skip on an item without a conflict clears the need only; on an unknown item it prints null', () => {
    const fx = fixture()
    ok(fx, ['ledger', 'needs', 'issue-5', '--kind', 'question', '--text', 'Look at it.'])
    expect(JSON.parse(ok(fx, ['ledger', 'skip', 'issue-5']))).toEqual({})
    expect(ok(fx, ['ledger', 'skip', 'pr-9'])).toBe('null\n')
  })

  it('refuses another text, 201 characters, an issue item and a missing --text with exit 1, the state file unchanged', () => {
    const fx = fixture()
    ask(fx)
    const before = readFileSync(statePath(fx), 'utf8')
    const long = `Conflicts with main in ${'x'.repeat(178)}`
    expect(long).toHaveLength(201)
    const cases: [string[], string][] = [
      [['ledger', 'conflict', 'pr-5', '--text', 'Something else.'], PREFIXES],
      [['ledger', 'conflict', 'pr-5', '--text', long], 'text is 1 to 200 characters'],
      [['ledger', 'conflict', 'pr-5', '--text', 'Conflicts with main in a\nb'], 'text holds a line break or another control character'],
      [['ledger', 'conflict', 'issue-5', '--text', Q], 'issue-5: only a pr- item has a conflict question'],
      [['ledger', 'conflict', 'pr-5'], 'ledger conflict pr-<n> needs --text <1 to 200 characters>']
    ]
    for (const [args, message] of cases) {
      const r = cli(fx, args)
      expect(r.code, args.join(' ')).toBe(1)
      expect(r.err, args.join(' ')).toContain(message)
    }
    expect(readFileSync(statePath(fx), 'utf8')).toBe(before)
  })

  it('names conflict and skip in the error of ledger and in the usage text', () => {
    const fx = fixture()
    expect(cli(fx, ['ledger', 'bogus', 'pr-5']).err).toContain('ledger get|set|forget-seen|stuck|needs|conflict|skip')
    expect(cli(fx, ['bogus']).err).toContain('ledger get|set|forget-seen|stuck|needs|conflict|skip <name>')
  })
})

describe.skipIf(process.platform === 'win32')('needs-you with a conflict (rule 4)', () => {
  it('a spec need whose stub PR is closed goes alone: the conflict stands as its own question line, checked on the PR', () => {
    const fx = fixture()
    ok(fx, ['ledger', 'set', 'pr-5', '--note', 'https://github.com/waldo1001/waldo.Dozer/pull/150'])
    ok(fx, ['ledger', 'needs', 'pr-5', '--kind', 'spec', '--text', 'Stub title, stub PR open.'])
    ask(fx)
    routes(fx, [view(150, 'CLOSED'), view(5, 'OPEN')])
    expect(list(fx)).toBe(`## Needs you (1)\n[1] question pr-5: ${Q}\n`)
    expect(entry(fx, 'pr-5').needs).toBeUndefined()
    expect(entry(fx, 'pr-5').conflict).toBeDefined()
    expect(ok(fx, ['needs-you', '--item', '1'])).toBe('pr-5\n')
  })

  it('a spec need whose stub PR is open shows the conflict behind it; a merged PR loses the conflict and keeps the stub', () => {
    const fx = fixture()
    ok(fx, ['ledger', 'set', 'pr-5', '--note', 'https://github.com/waldo1001/waldo.Dozer/pull/150'])
    ok(fx, ['ledger', 'needs', 'pr-5', '--kind', 'spec', '--text', 'Stub title, stub PR open.'])
    ask(fx)
    routes(fx, [view(150, 'OPEN'), view(5, 'OPEN')])
    expect(list(fx)).toBe(`## Needs you (1)\n[1] spec pr-5: Stub title, stub PR open. ${Q} Reply: grill it with dozer-spec\n`)
    routes(fx, [view(150, 'OPEN'), view(5, 'MERGED')])
    expect(list(fx)).toBe('## Needs you (1)\n[1] spec pr-5: Stub title, stub PR open. Reply: grill it with dozer-spec\n')
    expect(entry(fx, 'pr-5').conflict).toBeUndefined()
  })

  it('a PR that is not open loses both, also a conflict that was skipped beside a need', () => {
    const fx = fixture()
    ask(fx)
    ok(fx, ['ledger', 'needs', 'pr-5', '--kind', 'approve', '--text', APPROVE])
    routes(fx, [view(5, 'MERGED')])
    expect(list(fx)).toBe('## Needs you (0)\n')
    expect(entry(fx, 'pr-5')).toEqual({})
    ask(fx)
    ok(fx, ['ledger', 'skip', 'pr-5'])
    ok(fx, ['ledger', 'needs', 'pr-5', '--kind', 'approve', '--text', APPROVE])
    expect(list(fx)).toBe('## Needs you (0)\n')
    expect(entry(fx, 'pr-5')).toEqual({})
    ask(fx)
    expect(list(fx)).toBe('## Needs you (0)\n')
    expect(entry(fx, 'pr-5')).toEqual({})
  })

  it('a PR that cannot be read keeps the conflict and says so', () => {
    const fx = fixture()
    ask(fx)
    routes(fx, [{ match: 'pr view 5', code: 1, err: 'boom' }])
    expect(list(fx)).toBe(`## Needs you (1)\n[1] question pr-5: ${Q} (could not be read)\n`)
    expect(entry(fx, 'pr-5').conflict).toBeDefined()
  })
})

describe.skipIf(process.platform === 'win32')('old state and conflicts (rules 1 and 5)', () => {
  it('reads an old question need that is a conflict question as the conflict, so it is not reported again; another question stays a need', () => {
    const fx = fixture()
    setState(fx, {
      'pr-5': { verdict: 'LAND', needs: { kind: 'question', text: Q, since: OLD } },
      'pr-6': { verdict: 'DISPUTED', needs: { kind: 'question', text: 'Look at the two verdicts.', since: OLD } }
    })
    routes(fx, [view(5, 'OPEN'), view(6, 'OPEN')])
    expect(list(fx)).toMatch(/\[\d\] question pr-5: Conflicts with main in src\/a\.ts: not a file the watch resolves\. Resolve it, or ask PunkyGP \(\d+ days\)\.\n/)
    expect(ask(fx)).toBe('{"news":false}\n')
    expect(entry(fx, 'pr-5')).toEqual({ verdict: 'LAND', conflict: { text: Q, since: OLD } })
    expect(entry(fx, 'pr-6')).toEqual({ verdict: 'DISPUTED', needs: { kind: 'question', text: 'Look at the two verdicts.', since: OLD } })
  })

  it('keeps a question need that only starts like a conflict question while a conflict is stored, open or skipped; the stored text itself goes (review round 1)', () => {
    const fx = fixture()
    const own = 'Conflicts with main in decision 2719: the PR drops the skip rule. Which one holds?'
    const askOwn = (text: string) => ok(fx, ['ledger', 'needs', 'pr-5', '--kind', 'question', '--text', text])
    ask(fx)
    askOwn(own)
    expect(entry(fx, 'pr-5').needs).toMatchObject({ kind: 'question', text: own })
    expect(entry(fx, 'pr-5').conflict).toMatchObject({ text: Q })
    expect(list(fx)).toBe(`## Needs you (1)\n[1] question pr-5: ${own}. ${Q}\n`)
    ok(fx, ['ledger', 'skip', 'pr-5'])
    askOwn(own)
    expect(entry(fx, 'pr-5').needs).toMatchObject({ kind: 'question', text: own })
    expect(entry(fx, 'pr-5').conflict).toMatchObject({ text: Q, skipped: true })
    expect(list(fx)).toBe(`## Needs you (1)\n[1] question pr-5: ${own}\n`)
    askOwn(Q)
    expect(entry(fx, 'pr-5').needs).toBeUndefined()
    expect(list(fx)).toBe('## Needs you (0)\n')
  })

  it('reads a conflict for a pr- item only: a question need of an issue- item stays a need and --clear removes it (review round 1)', () => {
    const fx = fixture()
    const own = 'Conflicts with main in decision 2719: keep the old rule?'
    ok(fx, ['ledger', 'needs', 'issue-5', '--kind', 'question', '--text', own])
    expect(entry(fx, 'issue-5')).toEqual({ needs: { kind: 'question', text: own, since: expect.any(String) } })
    ok(fx, ['ledger', 'needs', 'issue-5', '--clear'])
    expect(entry(fx, 'issue-5')).toEqual({})
    const needs = { kind: 'question', text: Q, since: OLD }
    setState(fx, { 'stub-7': { conflict: { text: Q, since: OLD }, needs }, 'issue-6': { conflict: { text: Q, since: OLD } } })
    expect(entry(fx, 'stub-7')).toEqual({ needs })
    expect(entry(fx, 'issue-6')).toEqual({})
  })

  it('drops a malformed conflict of the state file', () => {
    const fx = fixture()
    setState(fx, {
      'pr-1': { conflict: { text: 'Something else.', since: OLD } },
      'pr-2': { conflict: { text: Q } },
      'pr-3': { conflict: 'yes' },
      'pr-4': { conflict: null },
      'pr-6': { conflict: { text: Q, since: OLD, skipped: 'yes', extra: 1 } }
    })
    for (const name of ['pr-1', 'pr-2', 'pr-3', 'pr-4']) expect(entry(fx, name), name).toEqual({})
    expect(entry(fx, 'pr-6')).toEqual({ conflict: { text: Q, since: OLD } })
  })

  it('conflicts keeps a skipped question while GitHub answers UNKNOWN and clears it for CLEAN; the need stays and the question is news again', () => {
    const fx = fixture()
    ask(fx)
    ok(fx, ['ledger', 'skip', 'pr-5'])
    ok(fx, ['ledger', 'needs', 'pr-5', '--kind', 'approve', '--text', APPROVE])
    const row = (mergeStateStatus: string): Route => ({
      match: 'pr list --state open',
      out: JSON.stringify([{ number: 5, author: { login: 'PunkyGP' }, baseRefName: 'main', isDraft: false, isCrossRepository: false, headRefName: 'fix/b5', headRefOid: HEAD, mergeStateStatus }])
    })
    routes(fx, [row('UNKNOWN')])
    const unknown = JSON.parse(ok(fx, ['conflicts', '--run', RUN]))
    expect(unknown.cleared).toEqual([])
    expect(entry(fx, 'pr-5').conflict.skipped).toBe(true)
    routes(fx, [row('CLEAN')])
    const clean = JSON.parse(ok(fx, ['conflicts', '--run', RUN]))
    expect(clean.cleared).toEqual([5])
    expect(entry(fx, 'pr-5').conflict).toBeUndefined()
    expect(entry(fx, 'pr-5').needs).toMatchObject({ kind: 'approve' })
    expect(ask(fx)).toBe('{"news":true}\n')
  })
})
