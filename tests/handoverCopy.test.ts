import { createHash } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { copyHandoverFiles } from '../src/main/handover/copy'
import { locateHandoverSource, type HandoverSource } from '../src/main/handover/source'
import { walkFiles } from '../src/main/archive/copy/walk'

const ID = '11111111-1111-4111-8111-111111111111'
const sha = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex')
let root: string
let sourceDir: string // stands for ~/.claude
let target: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'claunes-handover-copy-'))
  sourceDir = join(root, 'dot-claude')
  target = join(root, 'accounts', 'B', 'claude')
  mkdirSync(sourceDir, { recursive: true })
  mkdirSync(target, { recursive: true })
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

function put(path: string, content: string | Buffer): string {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, content)
  return path
}

async function accountSource(): Promise<{ source: HandoverSource; dir: string }> {
  const dir = join(root, 'accounts', 'A', 'claude')
  const base = join(dir, 'projects', '-tmp-p')
  put(join(base, `${ID}.jsonl`), '{"a":1}\n{"b":2}\n')
  put(join(base, ID, 'subagents', 'agent-1.jsonl'), '{"sub":true}\n')
  put(join(base, ID, 'tool-results', 't1.txt'), 'tool output')
  const source = await locateHandoverSource({ summary: { id: ID, projectPath: '/tmp/p' }, sourceAccount: { configDir: dir }, sourceAccountId: 'A', archiveFiles: () => [] })
  return { source: source!, dir }
}

describe('copyHandoverFiles (B11)', () => {
  it('copies an account source into an empty target byte for byte and leaves the source alone', async () => {
    const { source, dir } = await accountSource()
    const before = (await walkFiles(dir)).map((f) => [f.path, sha(f.path), f.mtimeMs])
    const result = await copyHandoverFiles(source, target, sourceDir)
    expect(result).toMatchObject({ from: 'account', files: 3, reused: 0, bytes: source.bytes })
    for (const file of source.files) expect(sha(join(target, file.relPath))).toBe(sha(file.from))
    expect((await walkFiles(target)).map((f) => f.path.slice(target.length + 1).replaceAll('\\', '/')).sort()).toEqual(source.files.map((f) => f.relPath).sort())
    expect((await walkFiles(dir)).map((f) => [f.path, sha(f.path), f.mtimeMs])).toEqual(before)
  })

  // Unix file modes (0600) do not exist on Windows
  it.skipIf(process.platform === 'win32')('writes a gzipped archive file as its gunzipped bytes with mode 0600', async () => {
    const archive = put(join(root, 'arch', 'main.jsonl.gz'), gzipSync(Buffer.from('plain transcript\n')))
    const source = (await locateHandoverSource({
      summary: { id: ID, projectPath: '/tmp/p' },
      sourceAccount: undefined,
      sourceAccountId: 'A',
      archiveFiles: () => [{ sourcePath: `/old/projects/-tmp-p/${ID}.jsonl`, archivePath: archive, version: 1, compressed: true, copiedAt: '2026-11-05T10:00:00.000Z' }]
    }))!
    const result = await copyHandoverFiles(source, target, sourceDir)
    const to = join(target, 'projects', '-tmp-p', `${ID}.jsonl`)
    expect(readFileSync(to, 'utf8')).toBe('plain transcript\n')
    expect(statSync(to).mode & 0o777).toBe(0o600)
    expect(result).toMatchObject({ from: 'archive', files: 1, reused: 0 })
  })

  it('counts an identical file already in the target as reused and does not touch it', async () => {
    const { source } = await accountSource()
    const main = source.files.find((f) => f.relPath.endsWith('.jsonl') && !f.relPath.includes('subagents'))!
    const to = put(join(target, main.relPath), readFileSync(main.from))
    const old = new Date('2026-01-01T00:00:00Z')
    utimesSync(to, old, old)
    const mtime = statSync(to).mtimeMs
    const result = await copyHandoverFiles(source, target, sourceDir)
    expect(result).toMatchObject({ files: 3, reused: 1 })
    expect(statSync(to).mtimeMs).toBe(mtime)
    // a second handover to the same account works the same way
    expect(await copyHandoverFiles(source, target, sourceDir)).toMatchObject({ files: 3, reused: 3 })
  })

  it('refuses before any write when a target file holds other content', async () => {
    const { source } = await accountSource()
    const main = source.files.find((f) => f.relPath === `projects/-tmp-p/${ID}.jsonl`)!
    put(join(target, main.relPath), 'something else')
    const before = (await walkFiles(target)).map((f) => f.path)
    await expect(copyHandoverFiles(source, target, sourceDir)).rejects.toThrow(`projects/-tmp-p/${ID}.jsonl already exists in the target account with other content. Nothing was copied.`)
    expect((await walkFiles(target)).map((f) => f.path)).toEqual(before)
    expect(readFileSync(join(target, main.relPath), 'utf8')).toBe('something else')
  })

  it('refuses when a target path is not a regular file (a symlink) and writes nothing', async () => {
    const { source } = await accountSource()
    const main = source.files.find((f) => f.relPath === `projects/-tmp-p/${ID}.jsonl`)!
    mkdirSync(join(target, main.relPath, '..'), { recursive: true })
    symlinkSync(main.from, join(target, main.relPath))
    await expect(copyHandoverFiles(source, target, sourceDir)).rejects.toThrow(/already exists in the target account with other content/)
    expect((await walkFiles(target)).length).toBe(0) // walkFiles skips symlinks: nothing else was created
  })

  it('refuses a target that is the source dir (~/.claude) or inside it', async () => {
    const { source } = await accountSource()
    await expect(copyHandoverFiles(source, sourceDir, sourceDir)).rejects.toThrow()
    await expect(copyHandoverFiles(source, join(sourceDir, 'nested'), sourceDir)).rejects.toThrow()
    expect((await walkFiles(sourceDir)).length).toBe(0)
  })

  it('refuses a relPath that is absolute, climbs out, or does not start with projects/', async () => {
    const real = put(join(root, 'real.txt'), 'x')
    for (const relPath of ['projects/../x', '/abs/x.jsonl', 'other/x.jsonl', 'projects/a/../../../x', 'x.jsonl']) {
      const source: HandoverSource = { kind: 'account', files: [{ relPath: `projects/ok/${ID}.jsonl`, from: real, gz: false, bytes: 1 }, { relPath, from: real, gz: false, bytes: 1 }], bytes: 2 }
      await expect(copyHandoverFiles(source, target, sourceDir)).rejects.toThrow()
      expect((await walkFiles(target)).length).toBe(0) // not even the good first file
    }
  })

  // a read-only folder via chmod 0500 does not block writes on Windows
  it.skipIf(process.platform === 'win32')('says which file failed and that earlier files stay when a write fails midway', async () => {
    const { source } = await accountSource()
    const blocked = join(target, 'projects', '-tmp-p', ID) // a read-only folder where the sub-agent files must go
    mkdirSync(blocked, { recursive: true })
    chmodSync(blocked, 0o500)
    try {
      await expect(copyHandoverFiles(source, target, sourceDir)).rejects.toThrow(/Copying projects\/-tmp-p\/.+ failed: .+Files already copied stay in the target account\./)
    } finally {
      chmodSync(blocked, 0o700)
    }
  })
})
