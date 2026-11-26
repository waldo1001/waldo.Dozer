#!/usr/bin/env node
// A fake `npm` for tests/bumpAgentsScript.test.ts (slice 86a). Environment:
//   FAKE_NPM_DATA          JSON file: {"<pkg>":{"dist-tags":{...},"versions":{"<v>":{"version":"<v>","claudeCodeVersion":"..","copilotCliVersion":".."}}}}
//   FAKE_NPM_LOG           file; every `install` call is appended as one JSON line (the argv)
//   FAKE_NPM_INSTALL_EXIT  exit code of `install` (default 0); on a non-zero code nothing is written
// `view <pkg> dist-tags.<tag>` and `view <pkg>@<v> <field>` print the value; an unknown package, tag or version prints nothing and exits 1.
// `install --save-exact <specs...>` writes each spec into ./package.json `dependencies` (the cwd is the repo root); with `--save-optional` it writes
// them into `optionalDependencies` and deletes the same names from `dependencies` (slice 113, B6).
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'

const args = process.argv.slice(2)

function data() {
  return JSON.parse(readFileSync(process.env.FAKE_NPM_DATA, 'utf8'))
}

if (args[0] === 'view') {
  const target = args[1] ?? ''
  const field = args[2] ?? ''
  const at = target.indexOf('@', 1)
  const pkg = at === -1 ? target : target.slice(0, at)
  const version = at === -1 ? null : target.slice(at + 1)
  const entry = data()[pkg]
  let value
  if (entry) {
    if (version === null && field.startsWith('dist-tags.')) value = entry['dist-tags']?.[field.slice('dist-tags.'.length)]
    else if (version !== null) value = entry.versions?.[version]?.[field]
  }
  if (value === undefined) process.exit(1)
  process.stdout.write(`${value}\n`)
  process.exit(0)
}

if (args[0] === 'install') {
  const code = Number(process.env.FAKE_NPM_INSTALL_EXIT ?? 0)
  if (process.env.FAKE_NPM_LOG) appendFileSync(process.env.FAKE_NPM_LOG, JSON.stringify(args) + '\n')
  if (code !== 0) {
    process.stderr.write('fake npm: install failed\n')
    process.exit(code)
  }
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
  const optional = args.includes('--save-optional')
  pkg.dependencies ??= {}
  if (optional) pkg.optionalDependencies ??= {}
  for (const spec of args.slice(1).filter((a) => !a.startsWith('--'))) {
    const at = spec.indexOf('@', 1)
    const name = spec.slice(0, at)
    if (optional) {
      delete pkg.dependencies[name]
      pkg.optionalDependencies[name] = spec.slice(at + 1)
    } else {
      pkg.dependencies[name] = spec.slice(at + 1)
    }
  }
  writeFileSync('package.json', JSON.stringify(pkg, null, 2) + '\n')
  process.exit(0)
}

process.stderr.write(`fake npm: unsupported ${args.join(' ')}\n`)
process.exit(1)
