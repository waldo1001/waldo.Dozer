#!/usr/bin/env node
// Turns "## Unreleased" of CHANGELOG.md into the section of a release (slice 152a).
//
//   node scripts/changelog-release.mjs <root> <X.Y.Z> <YYYY-MM-DD>
//
// Called by scripts/bump-version.sh. Exit 2 usage, exit 1 a refusal (nothing is written), exit 0 done.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const USAGE = 'usage: changelog-release.mjs <root> <X.Y.Z> <YYYY-MM-DD>'

/** Pure: the changelog text with Unreleased moved into `## <version> (<date>)`, or the reason it refuses. */
export function releaseChangelog(text, version, date) {
  const lines = text.split('\n')
  const start = lines.findIndex((l) => l === '## Unreleased')
  if (start < 0) return { ok: false, error: 'refusing: CHANGELOG.md has no "## Unreleased" section' }
  let end = lines.findIndex((l, i) => i > start && l.startsWith('## '))
  if (end < 0) end = lines.length
  const hasLine = lines.slice(start + 1, end).some((l) => l.startsWith('- '))
  if (!hasLine) return { ok: false, error: 'refusing: CHANGELOG.md has nothing under "## Unreleased". Add what is new for the user first.' }
  if (lines.some((l) => l.startsWith(`## ${version} (`))) return { ok: false, error: `refusing: CHANGELOG.md already has a section for ${version}` }
  const body = lines.slice(start + 1, end)
  const out = [...lines.slice(0, start + 1), '', `## ${version} (${date})`, ...body, ...lines.slice(end)]
  return { ok: true, text: out.join('\n') }
}

function main(argv) {
  const [root, version, date] = argv
  if (argv.length !== 3 || !/^\d+\.\d+\.\d+$/.test(version) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    process.stderr.write(`${USAGE}\n`)
    return 2
  }
  const file = join(root, 'CHANGELOG.md')
  if (!existsSync(file)) {
    process.stderr.write(`refusing: ${file} not found\n`)
    return 1
  }
  const result = releaseChangelog(readFileSync(file, 'utf8'), version, date)
  if (!result.ok) {
    process.stderr.write(`${result.error}\n`)
    return 1
  }
  const tmp = `${file}.tmp-${process.pid}`
  writeFileSync(tmp, result.text)
  renameSync(tmp, file)
  process.stdout.write(`CHANGELOG.md: Unreleased is now ${version}\n`)
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(main(process.argv.slice(2)))
