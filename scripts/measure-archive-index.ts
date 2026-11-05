/**
 * Slice 10 measurement: copies a scratch config dir (a `projects/` folder, e.g. a few folders `cp -Rp`'d from
 * ~/.claude) into a scratch archive, indexes it, and prints sizes and timings. Never reads ~/.claude itself and
 * refuses to run against it. Numbers only: no transcript text is printed.
 *
 *   rolldown ./scripts/measure-archive-index.ts --platform node --format esm --external better-sqlite3 --file <out>.mjs
 *   ELECTRON_RUN_AS_NODE=1 electron <out>.mjs <scratch-config-dir> <scratch-home>
 */
import { mkdirSync, rmSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { monitorEventLoopDelay, performance } from 'node:perf_hooks'
import { startArchiveCopy } from '../src/main/archive/copy/service'
import { walkFiles } from '../src/main/archive/copy/walk'
import { search } from '../src/main/archive/index/search'
import { createArchiveIndex } from '../src/main/archive/index/service'
import { openDatabase } from '../src/main/db/database'

const [configDir, home] = process.argv.slice(2).map((p) => (p ? resolve(p) : ''))
if (!configDir || !home) throw new Error('usage: measure-archive-index <scratch-config-dir> <scratch-home>')
if (configDir.startsWith(join(homedir(), '.claude')) || home.startsWith(join(homedir(), '.claunes'))) throw new Error('refusing to run against the real folders')
process.env['CLAUNES_HOME'] = home
rmSync(home, { recursive: true, force: true })
mkdirSync(home, { recursive: true })

const mb = (n: number): string => (n / 1048576).toFixed(1) + ' MB'
const archive = join(home, 'archive')
const roots = () => [{ profileId: 'fixture', configDir }]

async function main(): Promise<void> {
  const files = await walkFiles(join(configDir, 'projects'))
  const jsonl = files.filter((f) => f.path.endsWith('.jsonl'))
  const sourceBytes = files.reduce((a, f) => a + f.size, 0)
  console.log(`source: ${files.length} files (${jsonl.length} jsonl), ${mb(sourceBytes)}`)

  // 1. copy only (no index hooks): archive size and copy time
  let t = performance.now()
  const copy = await startArchiveCopy({ roots, archiveRoot: archive })
  await copy.background
  const copySeconds = (performance.now() - t) / 1000
  const manifest = copy.manifest
  await manifest.save()
  const archived = await walkFiles(archive)
  const archiveBytes = archived.reduce((a, f) => a + f.size, 0)
  const gz = archived.filter((f) => f.path.endsWith('.gz')).length
  console.log(`archive: ${archived.length} files (${gz} gz), ${mb(archiveBytes)}, copy+gzip ${copySeconds.toFixed(1)} s`)

  // 2. index the archive, with the event loop watched
  const cdb = openDatabase(join(home, 'claunes.db'))
  const slices: number[] = []
  const index = createArchiveIndex({ db: () => cdb, archiveRoot: archive, index: { onSlice: (ms) => slices.push(ms), sliceMs: process.env['SLICE_MS'] ? Number(process.env['SLICE_MS']) : undefined } })
  const lag = monitorEventLoopDelay({ resolution: 5 })
  let maxGap = 0
  let last = performance.now()
  const ticker = setInterval(() => {
    const now = performance.now()
    maxGap = Math.max(maxGap, now - last - 5)
    last = now
  }, 5)
  lag.enable()
  t = performance.now()
  index.onPass(manifest)
  await index.idle()
  const indexSeconds = (performance.now() - t) / 1000
  lag.disable()
  clearInterval(ticker)
  cdb.db.pragma('wal_checkpoint(TRUNCATE)')
  const dbBytes = statSync(join(home, 'claunes.db')).size
  const rows = (cdb.db.prepare('SELECT COUNT(*) AS n FROM session_fts').get() as { n: number }).n
  const sessions = (cdb.db.prepare('SELECT COUNT(*) AS n FROM sessions').get() as { n: number }).n
  const ftsText = (cdb.db.prepare('SELECT SUM(LENGTH(text)) AS n FROM session_fts').get() as { n: number }).n
  slices.sort((a, b) => a - b)
  const pct = (p: number): number => slices[Math.min(slices.length - 1, Math.floor(slices.length * p))] ?? 0
  console.log(`index: ${sessions} sessions, ${rows} fts rows, ${mb(ftsText)} indexed text, db ${mb(dbBytes)} in ${indexSeconds.toFixed(1)} s`)
  console.log(`  ratios: db/archive ${(dbBytes / archiveBytes).toFixed(2)}, db/source ${(dbBytes / sourceBytes).toFixed(2)}, index rate ${(sourceBytes / 1048576 / indexSeconds).toFixed(1)} MB/s of source`)
  console.log(`  blocking: ${slices.length} slices, median ${pct(0.5).toFixed(1)} ms, p99 ${pct(0.99).toFixed(1)} ms, max ${(slices[slices.length - 1] ?? 0).toFixed(1)} ms; timer-gap max ${maxGap.toFixed(1)} ms; loop delay p99 ${(lag.percentile(99) / 1e6).toFixed(1)} ms max ${(lag.max / 1e6).toFixed(1)} ms`)

  const biggest = [...jsonl].sort((a, b) => b.size - a.size)[0]
  if (biggest) console.log(`largest source file: ${mb(biggest.size)}`)

  // 3. search latency
  for (const word of ['error', 'function', 'import', 'zzzzqqqq', 'the']) {
    const s = performance.now()
    const hits = search(cdb, { text: word, limit: 50 })
    console.log(`search "${word}": ${hits.length} hits in ${(performance.now() - s).toFixed(0)} ms`)
  }
  await index.stop()
  await copy.stop()
  cdb.close()
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  }
)
