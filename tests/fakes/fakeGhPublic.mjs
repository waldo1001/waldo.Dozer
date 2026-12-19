#!/usr/bin/env node
// A fake `gh` for tests/publicCheckCli.test.ts (slice 196). It never talks to GitHub. Environment:
//   FAKE_GH_LOG       file; every call is appended as one line, its arguments joined by a space
//   FAKE_GH_AUTH_FAIL set: `auth status` prints `fake gh: not logged in` on stderr and exits 1
//   FAKE_GH_API       JSON object: API path without its query (`repos/o/r/issues`) -> the JSON that `gh api <path> --paginate` prints
//                     (a string value is printed as it is: several pages one after the other; default for a path not listed: `{"workflow_runs":[]}` for .../actions/runs, `[]` for everything else)
//   FAKE_GH_API_FAIL  set: every `api` call prints `HTTP 502: Bad Gateway` on stderr and exits 1
//   FAKE_GH_RUNLOGS   JSON object: run id -> the text `run view <id> --log` prints; `<id>@<n>` for `--attempt <n>`
//   FAKE_GH_RUNFAIL   JSON object: run id (or `<id>@<n>`) -> a stderr message; that `run view` exits 1 with it
import { appendFileSync } from 'node:fs'

const args = process.argv.slice(2)
if (process.env.FAKE_GH_LOG) appendFileSync(process.env.FAKE_GH_LOG, `${args.join(' ')}\n`)
const json = (name) => JSON.parse(process.env[name] || '{}')

if (args[0] === 'auth' && args[1] === 'status') {
  if (process.env.FAKE_GH_AUTH_FAIL) {
    process.stderr.write('fake gh: not logged in\n')
    process.exit(1)
  }
  process.stdout.write('Logged in to github.com\n')
} else if (args[0] === 'api') {
  if (process.env.FAKE_GH_API_FAIL) {
    process.stderr.write('HTTP 502: Bad Gateway\n')
    process.exit(1)
  }
  const path = String(args[1]).split('?')[0]
  const table = json('FAKE_GH_API')
  const fallback = path.endsWith('/actions/runs') ? { workflow_runs: [] } : []
  const value = table[path] ?? fallback
  process.stdout.write(`${typeof value === 'string' ? value : JSON.stringify(value)}\n`)
} else if (args[0] === 'run' && args[1] === 'view') {
  const at = args.indexOf('--attempt')
  const id = at === -1 ? String(args[2]) : `${args[2]}@${args[at + 1]}`
  const fail = json('FAKE_GH_RUNFAIL')
  if (fail[id] !== undefined) {
    process.stderr.write(`${fail[id]}\n`)
    process.exit(1)
  }
  process.stdout.write(json('FAKE_GH_RUNLOGS')[id] ?? '')
} else {
  process.stderr.write(`fake gh: unexpected call ${JSON.stringify(args)}\n`)
  process.exit(1)
}
