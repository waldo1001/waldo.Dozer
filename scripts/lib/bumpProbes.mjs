// Slice 224 (decisions 2602, 2603, 2622): how the no-login Claude probes of the old and the new SDK are compared. Pure: no files, no processes.

/**
 * The probes of decision 2603. `id` names the output files; `script` is `scripts/<script>.ts`; `args` follow the scratch folder.
 * `nested`: the probe gets `<scratch>/fixture` as its folder, because it refuses a folder that holds its own HOME.
 */
export const PROBES = [
  { id: 'probe-argv-secrets', script: 'probe-argv-secrets', args: [], nested: true },
  { id: 'probe-sdk-delivery', script: 'probe-sdk-delivery', args: [] },
  { id: 'probe-auto-unchecked', script: 'probe-auto-unchecked', args: [] },
  { id: 'probe-bash-permissions', script: 'probe-bash-permissions', args: [] },
  { id: 'probe-local-compact', script: 'probe-local-compact', args: ['--check-formula'] },
  { id: 'probe-local-compact-app-env', script: 'probe-local-compact', args: ['--check-formula', '--app-env'] },
  { id: 'probe-models', script: 'probe-models', args: [], nested: true }
]

/** A line without what may differ between two runs that behave the same: loopback ports, absolute paths, versions and durations. */
export function normalise(line) {
  return line
    .replace(/127\.0\.0\.1(:\d+)?/g, '')
    .replace(/(^|[\s=("'`])\/[^\s"'`),;]*/g, '$1')
    .replace(/\d+\.\d+\.\d+/g, '')
    .replace(/\b\d+(\.\d+)?\s?(ms|s)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * The exit code plus `<verdict> <id>` for every PASS, FAIL or RESULT line. For `probe-models` only the keys of its RESULT lines
 * count (decision 2622): a new SDK lists new models.
 */
export function resultOf(probe, text, exit) {
  const found = text.split(/\r?\n/).filter((l) => /^(PASS|FAIL|RESULT) /.test(l))
  if (probe === 'probe-models') {
    const keys = found
      .filter((l) => l.startsWith('RESULT '))
      .flatMap((l) => l.split(/\s+/).slice(1))
      .map((pair) => `RESULT ${pair.split('=')[0]}`)
    return { exit, lines: [...new Set(keys)].sort() }
  }
  return { exit, lines: found.map((l) => normalise(l).split(' ').slice(0, 2).join(' ')) }
}

/** `<id>#<n>` to `<verdict> <id>`: several checks share an id (`AFTER:`), so they are paired in order. */
function keyed(lines) {
  const seen = new Map()
  const out = new Map()
  for (const line of lines) {
    const id = line.slice(line.indexOf(' ') + 1)
    const n = seen.get(id) ?? 0
    seen.set(id, n + 1)
    out.set(`${id}#${n}`, line)
  }
  return out
}

/** Equal when every probe has the same exit code and the same verdicts. A FAIL that both sides have is recorded, not a difference. */
export function compareResults(old, neu) {
  const diffs = []
  const recorded = []
  for (const probe of [...new Set([...Object.keys(old), ...Object.keys(neu)])]) {
    const a = old[probe]
    const b = neu[probe]
    if (!a || !b) {
      diffs.push(`${probe}: old ${a ? 'ran' : '-'} new ${b ? 'ran' : '-'}`)
      continue
    }
    if (a.exit !== b.exit) diffs.push(`${probe}: old exit ${a.exit} new exit ${b.exit}`)
    const before = keyed(a.lines)
    const after = keyed(b.lines)
    for (const key of new Set([...before.keys(), ...after.keys()])) {
      const was = before.get(key)
      const is = after.get(key)
      if (was !== is) diffs.push(`${probe}: old ${was ?? '-'} new ${is ?? '-'}`)
      else if (was?.startsWith('FAIL ')) recorded.push(`${probe}: ${was}`)
    }
  }
  return { equal: diffs.length === 0, diffs, recorded }
}
