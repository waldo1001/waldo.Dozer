import { spawn } from 'node:child_process'
import { win32 } from 'node:path'
import { log } from '../platform/log'

/** Slice 118 B10: the longest `-EncodedCommand` argument we start (a Windows command line holds at most 32 767 characters). */
export const ENCODED_LIMIT = 30_000
export const WINDOWS_HELPER_WAIT_S = 120
export const WINDOWS_RENAME_S = 30

/** A PowerShell single-quoted literal: `'` and U+2018 to U+201B are all single quotes to PowerShell, so each is doubled. */
export function psQuote(value: string): string {
  return `'${value.replace(/['\u2018\u2019\u201A\u201B]/g, (c) => c + c)}'`
}

const VERSION = /^\d+\.\d+\.\d+$/
const BAD_PATH = /[\0\r\n]/

function systemRootOf(env: NodeJS.ProcessEnv): string {
  return env['SystemRoot'] || 'C:\\Windows'
}

function powershellPath(systemRoot: string): string {
  return win32.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
}

type HelperInput = { pid: number; staged: string; target: string; version: string; reopen: boolean; home: string }

function validate(input: HelperInput): void {
  if (!Number.isSafeInteger(input.pid) || input.pid <= 0) throw new Error('the update helper needs an integer pid')
  if (!VERSION.test(input.version)) throw new Error('the update helper needs a version X.Y.Z')
  for (const [name, value] of [['staged', input.staged], ['target', input.target], ['home', input.home]] as const) {
    if (typeof value !== 'string' || value === '' || BAD_PATH.test(value)) throw new Error(`the update helper needs a one-line ${name} path`)
  }
  const target = win32.normalize(input.target)
  if (!win32.isAbsolute(target) || !/\\Programs\\Claunes Agents$/i.test(target)) {
    throw new Error('the update helper only installs to <LOCALAPPDATA>\\Programs\\Claunes Agents')
  }
}

/**
 * Slice 118 B10: the PowerShell text that runs after the app has exited. No hard delete anywhere: the old folder is renamed aside
 * and, once the new one is in, sent to the Recycle Bin (never Remove-Item): copy next to the target first, then two renames. The test switches (decision 1409) are read only when
 * CLAUNES_TEST_COPY is 1; spawnWindowsHelper never passes them on. Exit codes: 0 installed, 1 unverified, 2 refused arguments,
 * 3 waited, 4 refused target or stage, 5 failed. Mirrors the zsh helper's result words and files.
 */
export function windowsHelperScript(input: HelperInput): string {
  validate(input)
  const lines = [
    "$ErrorActionPreference = 'Stop'",
    `$appPid = ${psQuote(String(input.pid))}`,
    `$staged = ${psQuote(input.staged)}`,
    `$target = ${psQuote(input.target)}`,
    `$version = ${psQuote(input.version)}`,
    `$reopenArg = ${psQuote(input.reopen ? '1' : '0')}`,
    `$dataHome = ${psQuote(input.home)}`,
    "$testMode = ($env:CLAUNES_TEST_COPY -eq '1')",
    "$logFile = Join-Path (Join-Path $dataHome 'logs') 'update-helper.log'",
    "$resultFile = Join-Path (Join-Path $dataHome 'updates') 'last-result.json'",
    '$utf8 = New-Object System.Text.UTF8Encoding($false)',
    'try { New-Item -ItemType Directory -Force -Path (Split-Path $logFile), (Split-Path $resultFile) | Out-Null } catch { }',
    "function Stamp { [DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ssZ') }",
    'function Say($text) { try { [IO.File]::AppendAllText($logFile, (Stamp) + " " + $text + [Environment]::NewLine, $utf8) } catch { } }',
    // The result file is read by JSON.parse in the app: no byte order mark (so no Set-Content).
    `function Result($outcome, $step) { Say ($outcome + ' (' + $step + ')'); try { [IO.File]::WriteAllText($resultFile, '{ "version": "' + $version + '", "outcome": "' + $outcome + '", "step": "' + $step + '", "at": "' + (Stamp) + '" }' + [Environment]::NewLine, $utf8) } catch { } }`,
    'function Reparse($path) { return [bool]((Get-Item -LiteralPath $path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) }',
    "function Full($path) { return [IO.Path]::GetFullPath($path).TrimEnd('\\') }",
    // The Recycle Bin, never a delete. A reparse point is refused. Test mode only: a Move into a folder of the test instead of the Bin.
    "function Recycle($path) { if (Reparse $path) { throw ('reparse point: ' + $path) }; if ($testMode -and $env:CLAUNES_TEST_RECYCLE_DIR) { Move-Item -LiteralPath $path -Destination (Join-Path $env:CLAUNES_TEST_RECYCLE_DIR ([guid]::NewGuid().ToString())) } else { Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($path, 'OnlyErrorDialogs', 'SendToRecycleBin') } }",
    '',
    '# step 0: arguments and guards',
    'Say ("update helper: pid " + $appPid + ", version " + $version)',
    "if ($appPid -notmatch '^\\d+$' -or $version -notmatch '^\\d+\\.\\d+\\.\\d+$' -or $reopenArg -notmatch '^[01]$' -or -not $staged -or -not $target -or -not $dataHome) { Say 'refused arguments'; exit 2 }",
    '$prev = $target + \'.previous\'',
    '$failed = $target + \'.failed\'',
    '$new = $target + \'.new\'',
    'try {',
    '  $local = $env:LOCALAPPDATA',
    // Test mode: LOCALAPPDATA (and the test Recycle folder) must lie under the temp folder, so a test can never steer the script at a real install.
    "  if ($testMode) { $tmp = (Full ([IO.Path]::GetTempPath())) + '\\'; if (-not $local -or -not (Full $local).StartsWith($tmp, [StringComparison]::OrdinalIgnoreCase)) { Result 'refused' 'target'; exit 4 }; if ($env:CLAUNES_TEST_RECYCLE_DIR -and -not (Full $env:CLAUNES_TEST_RECYCLE_DIR).StartsWith($tmp, [StringComparison]::OrdinalIgnoreCase)) { Result 'refused' 'target'; exit 4 } }",
    "  $wantTarget = if ($local) { Join-Path $local 'Programs\\Claunes Agents' } else { '' }",
    "  if (-not $wantTarget -or (Full $target) -ne (Full $wantTarget) -or ((Test-Path -LiteralPath $target) -and (Reparse $target))) { Result 'refused' 'target'; exit 4 }",
    // The siblings: the names are the target's plus a suffix, in the same folder, and not reparse points.
    "  foreach ($side in @($prev, $failed, $new)) { if ((Split-Path $side) -ne (Split-Path $target) -or -not ((Split-Path $side -Leaf).StartsWith('Claunes Agents.')) -or ((Test-Path -LiteralPath $side) -and (Reparse $side))) { Result 'refused' 'target'; exit 4 } }",
    "  $wantStaged = Join-Path (Join-Path (Join-Path $dataHome 'updates') $version) 'Claunes Agents'",
    "  if ((Full $staged) -ne (Full $wantStaged) -or -not (Test-Path -LiteralPath $staged -PathType Container) -or (Reparse $staged)) { Result 'refused' 'stage'; exit 4 }",
    '} catch { Say (\'guard failed: \' + $_.Exception.Message); Result \'refused\' \'guard\'; exit 4 }',
    '',
    '# step 1: wait for the app to exit',
    `Wait-Process -Id ([int]$appPid) -Timeout ${WINDOWS_HELPER_WAIT_S} -ErrorAction SilentlyContinue`,
    "if (Get-Process -Id ([int]$appPid) -ErrorAction SilentlyContinue) { Result 'waited' 'wait'; exit 3 }",
    "Say 'the app has exited'",
    '',
    '# step 2: the staged exe says the version',
    "$exe = Join-Path $staged 'Claunes Agents.exe'",
    '$ok = $false',
    'if (Test-Path -LiteralPath $exe -PathType Leaf) { $info = (Get-Item -LiteralPath $exe).VersionInfo; $ok = ($info.ProductVersion -eq $version -or $info.FileVersion -eq $version) }',
    "if (-not $ok) { Result 'unverified' 'version'; exit 1 }",
    '',
    '# step 3: leftovers of an earlier run go to the Recycle Bin first',
    "foreach ($old in @($prev, $failed, $new)) { if (Test-Path -LiteralPath $old) { try { Recycle $old; Say ('moved to the Recycle Bin: ' + $old) } catch { Say ('recycle failed: ' + $_.Exception.Message); Result 'failed' 'recycle'; exit 5 } } }",
    '',
    '# step 4: copy the new folder next to the target; the old app is not touched',
    'try {',
    '  New-Item -ItemType Directory -Force -Path (Split-Path $target) | Out-Null',
    '  Copy-Item -LiteralPath $staged -Destination $new -Recurse -ErrorAction Stop',
    "  Say ('copied: ' + $new)",
    '} catch {',
    "  Say ('copy failed: ' + $_.Exception.Message)",
    "  try { if (Test-Path -LiteralPath $new) { Recycle $new } } catch { Say ('warning: could not recycle ' + $new) }",
    "  Result 'failed' 'copy'; exit 5",
    '}',
    '',
    '# step 5: set the old folder aside',
    `$renameS = ${WINDOWS_RENAME_S}`,
    "if ($testMode -and $env:CLAUNES_TEST_RENAME_SECONDS -match '^([1-9]|[12]\\d|30)$') { $renameS = [int]$env:CLAUNES_TEST_RENAME_SECONDS }",
    'if (Test-Path -LiteralPath $target) {',
    '  $deadline = [DateTime]::UtcNow.AddSeconds($renameS)',
    '  while ($true) {',
    "    try { Rename-Item -LiteralPath $target -NewName 'Claunes Agents.previous' -ErrorAction Stop; Say ('set aside: ' + $target); break }",
    "    catch { if ([DateTime]::UtcNow -ge $deadline) { Say ('rename failed: ' + $_.Exception.Message); try { Recycle $new } catch { Say ('warning: could not recycle ' + $new) }; Result 'failed' 'rename'; exit 5 }; Start-Sleep -Milliseconds 500 }",
    '  }',
    '}',
    '',
    '# step 6: put the new folder in place; roll back on failure',
    'try {',
    "  Rename-Item -LiteralPath $new -NewName 'Claunes Agents' -ErrorAction Stop",
    "  Say ('in place: ' + $target)",
    '} catch {',
    "  Say ('put in place failed: ' + $_.Exception.Message)",
    '  if (Test-Path -LiteralPath $prev) {',
    "    try { Rename-Item -LiteralPath $prev -NewName 'Claunes Agents' -ErrorAction Stop; Say ('rolled back: ' + $target) }",
    "    catch { Say ('rollback failed: the old version is in ' + $prev + ', rename it back to ' + $target); Result 'failed' 'rollback'; exit 5 }",
    '  }',
    "  try { Recycle $new } catch { Say ('warning: could not recycle ' + $new) }",
    "  Result 'failed' 'rename'; exit 5",
    '}',
    '',
    '# step 7: the old folder and the stage go to the Recycle Bin',
    "foreach ($old in @($prev, (Split-Path $staged))) { if (Test-Path -LiteralPath $old) { try { Recycle $old; Say ('moved to the Recycle Bin: ' + $old) } catch { Say ('warning: could not recycle ' + $old) } } }",
    "Result 'installed' 'done'",
    '',
    // Reopen like `open` on the Mac: Explorer hands the launch to the running shell, so the app gets the user's real environment, not this script's five variables.
    '# step 8: reopen only after Restart now',
    "if ($reopenArg -eq '1') { Say ('opening ' + $target); Start-Process -FilePath (Join-Path $env:SystemRoot 'explorer.exe') -ArgumentList ('\"' + (Join-Path $target 'Claunes Agents.exe') + '\"') }",
    'exit 0',
    ''
  ]
  return lines.join('\n')
}

/**
 * Slice 118 B10: starts the script detached and hidden, with an environment of only SystemRoot, LOCALAPPDATA, USERPROFILE, TEMP
 * and a PATH of the system folders (those with a value). Never waits for it; stdio is ignored and the child is unref'd.
 */
export function spawnWindowsHelper(input: HelperInput & { env: NodeJS.ProcessEnv }): void {
  const { env, ...rest } = input
  const encoded = Buffer.from(windowsHelperScript(rest), 'utf16le').toString('base64')
  if (encoded.length >= ENCODED_LIMIT) throw new Error('the update helper command is too long')
  const systemRoot = systemRootOf(env)
  const childEnv: Record<string, string> = { SystemRoot: systemRoot }
  for (const name of ['LOCALAPPDATA', 'USERPROFILE', 'TEMP']) if (env[name]) childEnv[name] = env[name]
  childEnv['PATH'] = `${systemRoot}\\System32;${systemRoot}`
  const child = spawn(powershellPath(systemRoot), ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded], {
    detached: true,
    windowsHide: true,
    stdio: 'ignore',
    env: childEnv
  })
  child.on('error', (error) => log('error', 'updates', 'the update helper did not start', { error: error.message }))
  child.unref()
  log('info', 'updates', 'update helper started', { version: input.version, reopen: input.reopen })
}

/**
 * Slice 118 B12: the Recycle Bin command for a folder directly inside `<home>\updates\`: exactly one segment, a version `X.Y.Z` or
 * our own `.download-xxxxxx`. Refuses the folder itself, a sibling, another drive, a relative path, a `..` segment and anything
 * Win32 would normalise to the folder itself (`...`, a trailing space or dot). Case-insensitive, `\` separators. Run it with
 * execFile, never a shell.
 */
export function recycleInUpdatesCommand(updatesDir: string, path: string, systemRoot: string): { file: string; args: string[] } {
  const refuse = (): never => {
    throw new Error('refusing to trash a path outside the updates folder')
  }
  if (path.split(/[\\/]/).includes('..') || BAD_PATH.test(path) || !win32.isAbsolute(path)) return refuse()
  const dir = win32.normalize(updatesDir).replace(/\\+$/, '')
  const full = win32.normalize(path)
  if (!full.toLowerCase().startsWith(`${dir.toLowerCase()}\\`)) return refuse()
  if (!/^(\d+\.\d+\.\d+|\.download-[0-9a-f]{6})$/.test(full.slice(dir.length + 1))) return refuse()
  return {
    file: powershellPath(systemRoot),
    args: [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory(${psQuote(full)},'OnlyErrorDialogs','SendToRecycleBin')`
    ]
  }
}
