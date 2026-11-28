import { beforeEach, describe, expect, it, vi } from 'vitest'

const spawn = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', async (importOriginal) => ({ ...(await importOriginal<typeof import('node:child_process')>()), spawn }))
vi.mock('../src/main/platform/log', () => ({ log: () => undefined }))

import { psQuote, spawnWindowsHelper, windowsHelperScript } from '../src/main/updates/helperWindows'

const input = {
  pid: 4242,
  staged: 'C:\\Users\\a\\.claunes\\updates\\1.2.3\\Claunes Agents',
  target: 'C:\\Users\\a\\AppData\\Local\\Programs\\Claunes Agents',
  version: '1.2.3',
  reopen: true,
  home: 'C:\\Users\\a\\.claunes'
}

/** The first index of `needle` in `text`, failing the test when it is missing. */
function at(text: string, needle: string): number {
  const i = text.indexOf(needle)
  expect(i, `missing: ${needle}`).toBeGreaterThanOrEqual(0)
  return i
}

beforeEach(() => spawn.mockReset())

describe('windowsHelperScript', () => {
  it('holds pid, version, reopen and the paths as single-quoted literals', () => {
    const s = windowsHelperScript(input)
    for (const literal of ["'4242'", "'1.2.3'", "'1'", `'${input.staged}'`, `'${input.target}'`, `'${input.home}'`]) expect(s).toContain(literal)
    expect(windowsHelperScript({ ...input, reopen: false })).toContain("$reopenArg = '0'")
  })

  it("doubles ' and U+2018 U+2019 U+201A U+201B in a path", () => {
    const home = "C:\\Users\\o'brien\u2018a\u2019b\u201Ac\u201Bd\\.claunes"
    const s = windowsHelperScript({ ...input, home })
    expect(s).toContain("'C:\\Users\\o''brien\u2018\u2018a\u2019\u2019b\u201A\u201Ac\u201B\u201Bd\\.claunes'")
    expect(psQuote("a'b\u2019")).toBe("'a''b\u2019\u2019'")
  })

  it('throws for a pid that is not an integer, a bad version, a wrong target, an empty or multi-line path', () => {
    for (const pid of [1.5, Number.NaN, 0, -3, Infinity]) expect(() => windowsHelperScript({ ...input, pid })).toThrow()
    for (const version of ['1.2', '1.2.3.4', 'v1.2.3', '1.2.x', '', "1.2.3'; x"]) expect(() => windowsHelperScript({ ...input, version })).toThrow()
    for (const target of ['C:\\Applications\\Claunes Agents', 'C:\\Users\\a\\AppData\\Local\\Programs\\Other', 'C:\\Users\\a\\AppData\\Local\\Programs\\Claunes Agents2', 'Programs\\Claunes Agents', '/Applications/Claunes Agents.app', '']) {
      expect(() => windowsHelperScript({ ...input, target }), target).toThrow()
    }
    for (const home of ['', 'C:\\a\nb']) expect(() => windowsHelperScript({ ...input, home })).toThrow()
    expect(() => windowsHelperScript({ ...input, staged: '' })).toThrow()
    expect(() => windowsHelperScript({ ...input, target: 'c:\\users\\A\\appdata\\local\\programs\\claunes agents' })).not.toThrow()
  })

  it('has the steps of B10 in order', () => {
    const s = windowsHelperScript(input)
    const order = ['# step 0', 'refused arguments', "'refused' 'target'", "'refused' 'stage'", '# step 1', 'Wait-Process', '# step 2', "'unverified' 'version'", '# step 3', 'Rename-Item', "'failed' 'rename'", '# step 4', 'Copy-Item', "'failed' 'copy'", '# step 5', "'installed' 'done'", '# step 6', 'Start-Process']
    const positions = order.map((token) => at(s, token))
    expect([...positions].sort((x, y) => x - y)).toEqual(positions)
    // Step 5 sends the old folder and the stage to the Recycle Bin.
    expect(s.lastIndexOf('Recycle $old')).toBeGreaterThan(at(s, '# step 5'))
    expect(s).toContain('-Timeout 120')
    expect(s).toContain('Start-Sleep -Milliseconds 500')
    expect(s).toContain("\\Programs\\Claunes Agents")
  })

  it('never hard-deletes: no Remove-Item, rd /s, del, rmdir, .Delete( or [IO.File]::Delete', () => {
    for (const s of [windowsHelperScript(input), windowsHelperScript({ ...input, reopen: false })]) {
      expect(s).not.toMatch(/Remove-Item|\brd\s+\/s|\bdel\b|\brmdir\b|\.Delete\(|::Delete\(|Remove-/i)
      expect(s).not.toMatch(/\bri\b/i)
      // The only way out is Rename-Item and the Recycle Bin.
      expect(s).toContain("'SendToRecycleBin'")
    }
  })

  it('honours the test overrides only when CLAUNES_TEST_COPY is 1', () => {
    const s = windowsHelperScript(input)
    const lines = s.split('\n')
    const withOverride = lines.filter((l) => l.includes('CLAUNES_TEST_RENAME_SECONDS'))
    expect(withOverride.length).toBeGreaterThan(0)
    for (const l of withOverride) expect(l).toContain('$testMode')
    expect(lines.filter((l) => l.includes('CLAUNES_TEST_COPY'))).toHaveLength(1)
    // Test mode: LOCALAPPDATA must lie under the temp folder, otherwise the target is refused.
    expect(s).toMatch(/\$testMode[\s\S]*GetTempPath/)
    // The only variables the script reads from its environment.
    const names = [...s.matchAll(/\$env:([A-Za-z_]+)/g)].map((m) => m[1]).filter((v, i, a) => a.indexOf(v) === i).sort()
    expect(names).toEqual(['CLAUNES_TEST_COPY', 'CLAUNES_TEST_RENAME_SECONDS', 'LOCALAPPDATA'])
  })

  it('writes last-result.json without a byte order mark (JSON.parse in the app reads it)', () => {
    const s = windowsHelperScript(input)
    expect(s).toContain('UTF8Encoding($false)')
    expect(s).not.toMatch(/Set-Content|Out-File/)
    expect(s).toContain('last-result.json')
    expect(s).toContain('update-helper.log')
    for (const outcome of ['installed', 'unverified', 'refused', 'waited', 'failed']) expect(s).toContain(outcome)
  })
})

describe('spawnWindowsHelper', () => {
  function fakeChild() {
    const child = { on: vi.fn(), unref: vi.fn() }
    spawn.mockReturnValue(child)
    return child
  }
  const env = { SystemRoot: 'C:\\Windows', LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local', USERPROFILE: 'C:\\Users\\a', TEMP: 'C:\\Temp', TMP: 'C:\\Tmp', PATH: 'C:\\evil', GH_TOKEN: 'secret', ANTHROPIC_API_KEY: 'secret', CLAUNES_TEST_COPY: '1', CLAUNES_TEST_RENAME_SECONDS: '2' }
  const { env: _unused, ...rest } = { env, ...input }
  void _unused

  it('starts powershell.exe by absolute path, hidden, detached, with the script as UTF-16LE base64', () => {
    const child = fakeChild()
    spawnWindowsHelper({ ...rest, env })
    expect(spawn).toHaveBeenCalledTimes(1)
    const [file, args, options] = spawn.mock.calls[0]!
    expect(file).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
    expect(args.slice(0, 5)).toEqual(['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand'])
    expect(args).toHaveLength(6)
    expect(args[5].length).toBeLessThan(30_000)
    expect(Buffer.from(args[5], 'base64').toString('utf16le')).toBe(windowsHelperScript(rest))
    expect(options).toMatchObject({ detached: true, windowsHide: true, stdio: 'ignore' })
    expect(child.unref).toHaveBeenCalledTimes(1)
    expect(child.on).toHaveBeenCalledWith('error', expect.any(Function))
  })

  it('gives the helper an env of only the five names; the test switches and secrets are never passed on', () => {
    fakeChild()
    spawnWindowsHelper({ ...rest, env })
    const passed = spawn.mock.calls[0]![2].env as Record<string, string>
    expect(Object.keys(passed).sort()).toEqual(['LOCALAPPDATA', 'PATH', 'SystemRoot', 'TEMP', 'USERPROFILE'])
    expect(passed['PATH']).toBe('C:\\Windows\\System32;C:\\Windows')
    expect(passed['TEMP']).toBe('C:\\Temp')
  })

  it('leaves out names without a value and falls back to C:\\Windows for SystemRoot', () => {
    fakeChild()
    spawnWindowsHelper({ ...rest, env: { LOCALAPPDATA: 'C:\\L', USERPROFILE: '' } })
    const passed = spawn.mock.calls[0]![2].env as Record<string, string>
    expect(Object.keys(passed).sort()).toEqual(['LOCALAPPDATA', 'PATH', 'SystemRoot'])
    expect(passed['SystemRoot']).toBe('C:\\Windows')
    expect(spawn.mock.calls[0]![0]).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
  })

  it('the encoded command stays under 30 000 characters for 260-character paths and throws beyond it', () => {
    fakeChild()
    const long = (stem: string) => `C:\\${'d'.repeat(260 - stem.length - 4)}${stem}`
    const big = {
      ...rest,
      staged: `${long('')}\\1.2.3\\Claunes Agents`,
      target: `C:\\${'q'.repeat(230)}\\Programs\\Claunes Agents`,
      home: `C:\\${'h'.repeat(250)}`
    }
    spawnWindowsHelper({ ...big, env })
    expect(spawn.mock.calls[0]![1][5].length).toBeLessThan(30_000)
    expect(() => spawnWindowsHelper({ ...big, home: `C:\\${'h'.repeat(12_000)}`, env })).toThrow(/too long/)
  })

  it('a bad argument throws before anything starts', () => {
    expect(() => spawnWindowsHelper({ ...rest, pid: 1.5, env })).toThrow()
    expect(spawn).not.toHaveBeenCalled()
  })
})
