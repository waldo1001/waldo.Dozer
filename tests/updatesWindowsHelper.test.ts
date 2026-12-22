import { beforeEach, describe, expect, it, vi } from 'vitest'

const spawn = vi.hoisted(() => vi.fn())  // spawnSync (slice 199: the app waits for the launcher)
vi.mock('node:child_process', async (importOriginal) => ({ ...(await importOriginal<typeof import('node:child_process')>()), spawnSync: spawn }))
vi.mock('../src/main/platform/log', () => ({ log: () => undefined }))

import { WINDOWS_APP_ENTRIES } from '../src/main/updates/windowsAppFolder'
import { WINDOWS_LAUNCHER_SCRIPT, psQuote, spawnWindowsHelper, windowsHelperScript } from '../src/main/updates/helperWindows'

const input = {
  app: 'Claunes Agents' as const,
  pid: 4242,
  staged: 'C:\\Users\\a\\.claunes\\updates\\1.2.3\\Claunes Agents',
  target: 'C:\\Users\\a\\AppData\\Local\\Programs\\Claunes Agents',
  version: '1.2.3',
  reopen: true,
  home: 'C:\\Users\\a\\.dozer',
  appEntries: [...WINDOWS_APP_ENTRIES]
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
    const home = "C:\\Users\\o'brien\u2018a\u2019b\u201Ac\u201Bd\\.dozer"
    const s = windowsHelperScript({ ...input, home })
    expect(s).toContain("'C:\\Users\\o''brien\u2018\u2018a\u2019\u2019b\u201A\u201Ac\u201B\u201Bd\\.dozer'")
    expect(psQuote("a'b\u2019")).toBe("'a''b\u2019\u2019'")
  })

  it('throws for a pid that is not an integer, a bad version, a wrong target, an empty or multi-line path', () => {
    for (const pid of [1.5, Number.NaN, 0, -3, Infinity]) expect(() => windowsHelperScript({ ...input, pid })).toThrow()
    for (const version of ['1.2', '1.2.3.4', 'v1.2.3', '1.2.x', '', "1.2.3'; x"]) expect(() => windowsHelperScript({ ...input, version })).toThrow()
    for (const target of ['C:\\', 'C:', '\\\\s\\x', 'C:\\Builds\\20261201-101010\\win-unpacked', 'C:\\dist\\WIN-UNPACKED', 'Programs\\Claunes Agents', '/Applications/Claunes Agents.app', '']) {
      expect(() => windowsHelperScript({ ...input, target }), target).toThrow()
    }
    for (const target of ['D:\\Tools\\Claunes', 'C:\\Program Files\\Claunes Agents', 'C:\\Users\\a\\AppData\\Local\\Programs\\Claunes Agents', 'c:\\x\\Other']) {
      expect(() => windowsHelperScript({ ...input, target }), target).not.toThrow()
    }
    for (const appEntries of [[], ['a\\b'], ['a/b'], ['..'], ['.'], ['a:b'], ['a*'], ['a"b'], ['']]) {
      expect(() => windowsHelperScript({ ...input, appEntries }), JSON.stringify(appEntries)).toThrow(/entries/)
    }
    for (const home of ['', 'C:\\a\nb']) expect(() => windowsHelperScript({ ...input, home })).toThrow()
    expect(() => windowsHelperScript({ ...input, staged: '' })).toThrow()
  })

  it('has the steps of B10 in order: copy next to the target first, then two renames, then the Recycle Bin, then the reopen', () => {
    const s = windowsHelperScript(input)
    const order = [
      'function Refuse(', '# step 0', 'refused arguments', "Refuse 'target'", "Refuse 'stage'", "Refuse 'guard'",
      '# step 1', '\nWait-Process',
      '# step 2', "'unverified' 'version'",
      '# step 3', "'failed' 'recycle'",
      '# step 4', 'Copy-Item', "'failed' 'copy'",
      "-Verb RunAs",
      '# step 5', "Rename-Item -LiteralPath $target -NewName ($leaf + '.previous')", "'failed' 'rename'",
      '# step 6', "Rename-Item -LiteralPath $new -NewName $leaf", "Rename-Item -LiteralPath $prev -NewName $leaf", "'failed' 'rollback'",
      '# step 7', "'installed' 'done'",
      '# step 8', '\nReopen\n'
    ]
    const positions = order.map((token) => at(s, token))
    expect([...positions].sort((x, y) => x - y)).toEqual(positions)
    // The copy goes to the .new folder and never to the target itself.
    expect(s).toContain('-Destination $new')
    expect(s).not.toContain('-Destination $target')
    // Step 7 sends the old folder and the stage to the Recycle Bin.
    expect(s.lastIndexOf('Recycle $old')).toBeGreaterThan(at(s, '# step 7'))
    expect(s).toContain('-Timeout 120')
    expect(s).toContain('Start-Sleep -Milliseconds 500')
  })

  it('a failed rename-back writes the distinct step rollback and says where the old version is', () => {
    const s = windowsHelperScript(input)
    const rollback = s.slice(at(s, '# step 6'), at(s, '# step 7'))
    expect(rollback).toContain("Result 'failed' 'rollback'; exit 5")
    expect(rollback).toContain('the old version is in')
    // The rollback result comes before the plain rename failure of this step.
    expect(rollback.indexOf("'failed' 'rollback'")).toBeLessThan(rollback.indexOf("'failed' 'rename'"))
  })

  it('a failed copy or rename recycles only the .new folder: the old app is never touched before the copy is whole', () => {
    const s = windowsHelperScript(input)
    expect(s.indexOf('Copy-Item')).toBeLessThan(s.indexOf("-NewName ($leaf + '.previous')"))
    const copy = s.slice(at(s, '# step 4'), at(s, '# step 5'))
    expect(copy).toContain('Recycle $new')
    expect(copy).not.toContain('Rename-Item')
  })

  it('reopens through Explorer, so the app gets the user\'s real environment', () => {
    const s = windowsHelperScript(input)
    expect(s).toContain("$exePath = Join-Path $target 'Claunes Agents.exe'")
    expect(s).toContain("Start-Process -FilePath (Join-Path $env:SystemRoot 'explorer.exe') -ArgumentList ('\"' + $exePath + '\"')")
    expect(s).not.toMatch(/Start-Process -FilePath \(Join-Path \$target/)
  })

  it('checks reparse points before every recycle and guards step 0 with a try/catch that refuses', () => {
    const s = windowsHelperScript(input)
    expect(s).toContain("function Recycle($path) { if (Reparse $path) { throw")
    const guards = s.slice(at(s, '# step 0'), at(s, '# step 1'))
    expect(guards).toContain('try {')
    expect(guards).toContain("catch { Say ('guard failed: ' + $_.Exception.Message); Refuse 'guard' }")
    // The .new, .previous and .failed siblings are checked like the target.
    expect(guards).toContain('@($prev, $failed, $new)')
  })

  it('never hard-deletes: no Remove-Item, rd /s, del, rmdir, .Delete( or [IO.File]::Delete', () => {
    for (const s of [windowsHelperScript(input), windowsHelperScript({ ...input, reopen: false })]) {
      expect(s).not.toMatch(/Remove-Item|\brd\s+\/s|\bdel\b|\brmdir\b|\.Delete\(|::Delete\(|Remove-/i)
      expect(s).not.toMatch(/\bri\b/i)
      // The only way out is Rename-Item and the Recycle Bin.
      expect(s).toContain("'SendToRecycleBin'")
    }
  })

  it('honours the test overrides only when DOZER_TEST_COPY is 1', () => {
    const s = windowsHelperScript(input)
    const lines = s.split('\n')
    expect(lines.filter((l) => l.includes('DOZER_TEST_COPY'))).toHaveLength(1)
    const overrides = lines.filter((l) => /DOZER_TEST_(RENAME_SECONDS|RECYCLE_DIR|ELEVATE_FILE)/.test(l))
    expect(overrides.length).toBeGreaterThan(2)
    for (const l of overrides) expect(l).toContain('$testMode')
    // Test mode: the target, the test Recycle folder and the elevate file must lie under the temp folder, otherwise the script refuses.
    expect(s).toMatch(/\$testMode[\s\S]*GetTempPath/)
    const tmpLine = lines.find((l) => l.includes('GetTempPath'))!
    for (const name of ['DOZER_TEST_RECYCLE_DIR', 'DOZER_TEST_ELEVATE_FILE', '$target']) expect(tmpLine).toContain(name)
    // The only variables the script reads from its environment.
    const names = [...s.matchAll(/\$env:([A-Za-z_]+)/g)].map((m) => m[1]).filter((v, i, a) => a.indexOf(v) === i).sort()
    expect(names).toEqual(['DOZER_TEST_COPY', 'DOZER_TEST_ELEVATE_FILE', 'DOZER_TEST_RECYCLE_DIR', 'DOZER_TEST_RENAME_SECONDS', 'SystemRoot'])
  })

  it('names the siblings from the target leaf, quotes the app entries and holds no LOCALAPPDATA (B8, B9, B9a)', () => {
    const s = windowsHelperScript({ ...input, target: 'D:\\Tools\\Any Name' })
    expect(s).toContain('$leaf = Split-Path $target -Leaf')
    expect(s).not.toContain("'Claunes Agents.previous'")
    expect(s).not.toContain("'Claunes Agents.failed'")
    expect(s).not.toContain("'Claunes Agents.new'")
    expect(s).not.toMatch(/LOCALAPPDATA/i)
    expect(s).toContain("$leaf + '.'")
    expect(s).toContain('@(' + WINDOWS_APP_ENTRIES.map((e) => psQuote(e)).join(',') + ')')
    const quoted = windowsHelperScript({ ...input, appEntries: ["it's.txt"] })
    expect(quoted).toContain("@('it''s.txt')")
    const guards = s.slice(at(s, '# step 0'), at(s, '# step 1'))
    expect(guards).toContain('Get-ChildItem -LiteralPath $target -Force')
    expect(guards).toContain("'foreign entry: '")
    expect(guards).toContain('-PathType Container')
  })

  it('elevates once, after the copy step, only behind -not $isAdmin, with the command line read back (B10, B11)', () => {
    const s = windowsHelperScript(input)
    expect(s.match(/-Verb RunAs/g)).toHaveLength(1)
    expect(at(s, '-Verb RunAs')).toBeGreaterThan(at(s, 'Copy-Item'))
    expect(at(s, '-Verb RunAs')).toBeLessThan(at(s, '# step 5'))
    expect(s).toContain('GetCommandLineArgs')
    expect(s).toContain('if ($denied -and -not $isAdmin) {')
    expect(s).toContain("'-EncodedCommand'")
  })

  it('slice 194 B2: Reopen checks the exe exists before it starts Explorer on it', () => {
    const s = windowsHelperScript(input)
    const start = at(s, 'function Reopen {')
    const body = s.slice(start, s.indexOf('\n', start))
    expect(at(body, "Test-Path -LiteralPath $exePath -PathType Leaf")).toBeLessThan(at(body, 'Start-Process'))
    expect(at(body, "'nothing to reopen: '")).toBeLessThan(at(body, 'Start-Process'))
    expect(body.slice(at(body, '-ArgumentList'))).toContain('$exePath')
  })

  it('a failed elevation reopens the old app through Explorer before exit 5', () => {
    const s = windowsHelperScript(input)
    expect(s).toContain('function Reopen {')
    expect(s.slice(at(s, 'function Reopen {'), at(s, 'function Reopen {') + 520)).toContain("'explorer.exe'")
    const block = s.slice(at(s, 'access denied: asking for administrator permission'), at(s, '# step 5'))
    expect(block).toContain("elevation refused: ")
    expect(block.match(/Result 'failed' 'elevate'; Reopen; exit 5/g)!.length).toBeGreaterThanOrEqual(3)
    expect(block).toContain('exit $p.ExitCode')
  })

  it('14 every failure after the wait that leaves the old app in place reopens it before the exit (slice 193 B4.1)', () => {
    const s = windowsHelperScript(input)
    for (const result of ["Result 'unverified' 'version'", "Result 'failed' 'recycle'", "Result 'failed' 'copy'"]) {
      expect(s, result).toContain(`${result}; Reopen; exit`)
    }
    expect(s.match(/Result 'failed' 'rename'; Reopen; exit 5/g)!.length).toBe(2)
    expect(s).not.toMatch(/Result 'failed' 'rename'; exit/)
  })

  it('15 failed rollback and waited do not reopen (slice 193 B4.1)', () => {
    const s = windowsHelperScript(input)
    expect(s).toMatch(/Result 'failed' 'rollback'; exit 5/)
    expect(s).not.toMatch(/Result 'failed' 'rollback'; Reopen/)
    expect(s).toMatch(/Result 'waited' 'wait'; exit 3/)
    expect(s).not.toMatch(/Result 'waited' 'wait'; Reopen/)
  })

  it('16 refusals in step 0 go through Refuse, which waits for the app and reopens outside test mode (slice 193 B4.2)', () => {
    const s = windowsHelperScript(input)
    const fn = s.slice(at(s, 'function Refuse('), at(s, '# step 0'))
    expect(fn).toContain("Result 'refused' $step")
    expect(fn).toContain('Wait-Process')
    expect(fn).toContain('Reopen')
    expect(fn).toContain('exit 4')
    const testMode = at(fn, '-not $testMode')
    expect(at(fn, 'Wait-Process')).toBeGreaterThan(testMode)
    expect(at(fn, 'Reopen }')).toBeGreaterThan(at(fn, 'Wait-Process'))
    const step0 = s.slice(at(s, '# step 0'), at(s, '# step 1'))
    expect(step0).not.toContain("Result 'refused'")
    expect(step0.match(/Refuse '(target|stage|guard)'/g)!.length).toBeGreaterThanOrEqual(5)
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
    spawn.mockReturnValue({ status: 0, error: undefined })
    return spawn
  }
  const env = { SystemRoot: 'C:\\Windows', LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local', USERPROFILE: 'C:\\Users\\a', TEMP: 'C:\\Temp', TMP: 'C:\\Tmp', PATH: 'C:\\evil', GH_TOKEN: 'secret', ANTHROPIC_API_KEY: 'secret', DOZER_TEST_COPY: '1', DOZER_TEST_RENAME_SECONDS: '2' }
  const { env: _unused, ...rest } = { env, ...input }
  void _unused

  const decode = (b64: string) => Buffer.from(b64, 'base64').toString('utf16le')

  it('starts the launcher powershell.exe, hidden, not detached, with the helper in DOZER_HELPER_SCRIPT', () => {
    fakeChild()
    spawnWindowsHelper({ ...rest, env })
    expect(spawn).toHaveBeenCalledTimes(1)
    const [file, args, options] = spawn.mock.calls[0]!
    expect(file).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
    expect(args.slice(0, 5)).toEqual(['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand'])
    expect(args).toHaveLength(6)
    expect(decode(args[5])).toBe(WINDOWS_LAUNCHER_SCRIPT)
    const encoded = options.env['DOZER_HELPER_SCRIPT'] as string
    expect(encoded.length).toBeLessThan(30_000)
    expect(decode(encoded)).toBe(windowsHelperScript(rest))
    expect(options).toMatchObject({ windowsHide: true, stdio: 'ignore' })
    expect('detached' in options).toBe(false)
    expect(options.timeout).toBe(15_000)
  })

  it('waits for the launcher (spawnSync); a failed launcher (status, error, time-out) is logged, not thrown, and returns false; a good one returns true', () => {
    spawn.mockReturnValue({ status: 1, error: undefined })
    expect(spawnWindowsHelper({ ...rest, env })).toBe(false)
    spawn.mockReturnValue({ status: null, error: new Error('spawn ENOENT') })
    expect(spawnWindowsHelper({ ...rest, env })).toBe(false)
    spawn.mockReturnValue({ status: null, error: Object.assign(new Error('spawnSync powershell.exe ETIMEDOUT'), { code: 'ETIMEDOUT' }) })
    expect(spawnWindowsHelper({ ...rest, env })).toBe(false)
    spawn.mockReturnValue({ status: 0, error: undefined })
    expect(spawnWindowsHelper({ ...rest, env })).toBe(true)
    expect(spawn).toHaveBeenCalledTimes(4)
  })

  it('gives the launcher an env of only the five names and the helper script; the test switches and secrets are never passed on', () => {
    fakeChild()
    spawnWindowsHelper({ ...rest, env })
    const passed = spawn.mock.calls[0]![2].env as Record<string, string>
    expect(Object.keys(passed).sort()).toEqual(['DOZER_HELPER_SCRIPT', 'LOCALAPPDATA', 'PATH', 'SystemRoot', 'TEMP', 'USERPROFILE'])
    expect(passed['PATH']).toBe('C:\\Windows\\System32;C:\\Windows')
    expect(passed['TEMP']).toBe('C:\\Temp')
  })

  it('leaves out names without a value and falls back to C:\\Windows for SystemRoot', () => {
    fakeChild()
    spawnWindowsHelper({ ...rest, env: { LOCALAPPDATA: 'C:\\L', USERPROFILE: '' } })
    const passed = spawn.mock.calls[0]![2].env as Record<string, string>
    expect(Object.keys(passed).sort()).toEqual(['DOZER_HELPER_SCRIPT', 'LOCALAPPDATA', 'PATH', 'SystemRoot'])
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
    expect((spawn.mock.calls[0]![2].env as Record<string, string>)['DOZER_HELPER_SCRIPT']!.length).toBeLessThan(30_000)
    expect(() => spawnWindowsHelper({ ...big, home: `C:\\${'h'.repeat(12_000)}`, env })).toThrow(/too long/)
  })

  it('the helper counts an exited app as gone even while a handle to it is still held (HasExited), and polls after Wait-Process', () => {
    const s = windowsHelperScript(rest)
    expect(s).toContain('function AppAlive')
    expect(s).toContain('-not $p.HasExited')
    expect(s).not.toMatch(/if \(Get-Process -Id \(\[int\]\$appPid\)/)
    expect(s).toContain("if (AppAlive) { Result 'waited' 'wait'; exit 3 }")
    expect(s.indexOf('Wait-Process -Id', s.indexOf('# step 1'))).toBeLessThan(s.indexOf('while ((AppAlive)'))
  })

  it('the launcher starts the helper with Start-Process, hidden, and passes the script on from the environment', () => {
    expect(WINDOWS_LAUNCHER_SCRIPT).toContain('Start-Process')
    expect(WINDOWS_LAUNCHER_SCRIPT).toContain('-WindowStyle Hidden')
    expect(WINDOWS_LAUNCHER_SCRIPT.endsWith("'-EncodedCommand',$env:DOZER_HELPER_SCRIPT")).toBe(true)
  })

  it('a bad argument throws before anything starts', () => {
    expect(() => spawnWindowsHelper({ ...rest, pid: 1.5, env })).toThrow()
    expect(spawn).not.toHaveBeenCalled()
  })
})

describe('windowsHelperScript for Dozer (slice 190b)', () => {
  const dozer = { ...input, app: 'Dozer' as const, version: '1.0.0', staged: 'C:\\Users\\a\\.dozer\\updates\\1.0.0\\Dozer' }

  it('names Dozer.exe in step 2 and in Reopen, and the staged folder Dozer; the target folder is unchanged', () => {
    const s = windowsHelperScript(dozer)
    const step2 = s.slice(at(s, '# step 2'), at(s, '# step 3'))
    expect(step2).toContain("Join-Path $staged 'Dozer.exe'")
    expect(step2).not.toContain('Claunes Agents')
    expect(s).toContain("$exePath = Join-Path $target 'Dozer.exe'")
    expect(s).toContain("$wantStaged = Join-Path (Join-Path (Join-Path $dataHome 'updates') $version) 'Dozer'")
    expect(s).not.toContain("Join-Path $target 'Claunes Agents.exe'")
    expect(s).toContain(`$target = '${dozer.target}'`)
    expect(s).toContain('$leaf = Split-Path $target -Leaf')
  })

  it('the old app still names Claunes Agents.exe and not Dozer', () => {
    const s = windowsHelperScript(input)
    expect(s).toContain("Join-Path $staged 'Claunes Agents.exe'")
    // Slice 190e: `Dozer.exe` joined the entries of a folder that may be replaced (`$appEntries`); nowhere else does the old script name it.
    expect(s.split('\n').filter((line) => !line.startsWith('$appEntries')).join('\n')).not.toContain('Dozer')
  })

  it('refuses an app that is neither of the two names', () => {
    expect(() => windowsHelperScript({ ...input, app: 'Other' as never })).toThrow()
  })

  it('the entries of the old app stay allowed beside the entries of the stage', () => {
    const s = windowsHelperScript(dozer)
    expect(s).toContain('@(' + WINDOWS_APP_ENTRIES.map((e) => psQuote(e)).join(',') + ')')
    expect(s).toContain('$allowed = @($appEntries) + @(Get-ChildItem -LiteralPath $staged')
  })
})
