#!/usr/bin/env node
// A fake `gh` for tests/agentsPrScript.test.ts (slice 86b). It never talks to GitHub. Environment:
//   FAKE_GH_PRS   what `pr list` prints (default `[]`): JSON `[{"number":7,"headRefName":"agents/codex-0.169.5"}]`
//   FAKE_GH_NEW   the number in the URL `pr create` prints (default 99)
//   FAKE_GH_BRANCHES  what `api repos/.../branches` prints (default nothing): branch names, one per line
//   FAKE_GH_FAIL  a subcommand (`create`, `close`, `list` or `api`) that prints `fake gh: <sub> failed` on stderr and exits 1
//   FAKE_GH_LOG   file; every call is appended as one JSON line `{"args":[...]}`; for `pr create --body-file <f>` the line also
//                 holds `"body"`, the file's text at the time of the call (the script deletes its temp file afterwards)
import { appendFileSync, readFileSync } from 'node:fs'

const args = process.argv.slice(2)
const entry = { args }
const bodyFile = args.indexOf('--body-file')
if (args[0] === 'pr' && args[1] === 'create' && bodyFile !== -1) entry.body = readFileSync(args[bodyFile + 1], 'utf8')
if (process.env.FAKE_GH_LOG) appendFileSync(process.env.FAKE_GH_LOG, `${JSON.stringify(entry)}\n`)

const sub = args[0] === 'api' ? 'api' : args[1]
if (process.env.FAKE_GH_FAIL && process.env.FAKE_GH_FAIL === sub) {
  process.stderr.write(`fake gh: ${sub} failed\n`)
  process.exit(1)
}

if (args[0] === 'pr' && args[1] === 'list') {
  process.stdout.write(`${process.env.FAKE_GH_PRS ?? '[]'}\n`)
} else if (args[0] === 'pr' && args[1] === 'create') {
  process.stdout.write(`https://github.com/x/y/pull/${process.env.FAKE_GH_NEW ?? '99'}\n`)
} else if (args[0] === 'api') {
  const names = process.env.FAKE_GH_BRANCHES ?? ''
  process.stdout.write(names === '' ? '' : `${names}\n`)
} else if (args[0] === 'pr' && args[1] === 'close') {
  // nothing to print
} else {
  process.stderr.write(`fake gh: unexpected call ${JSON.stringify(args)}\n`)
  process.exit(1)
}
