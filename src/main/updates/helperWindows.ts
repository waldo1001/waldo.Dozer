import { spawnSync } from 'node:child_process'
import { win32 } from 'node:path'
import { log } from '../platform/log'

/** Slice 118 B10: the longest `-EncodedCommand` argument we start (a Windows command line holds at most 32 767 characters). */
export const ENCODED_LIMIT = 30_000
export const WINDOWS_HELPER_WAIT_S = 120
export const WINDOWS_RENAME_S = 30
/** Slice 199: the longest the app waits for the launcher to have started the helper. */
export const LAUNCHER_WAIT_MS = 15_000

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

/** Slice 190b: `app` is the name of the stage folder and of `<app>.exe` for the version that is installed (appNames.ts); the target folder keeps the user's name (P15). */
type HelperInput = { app: 'Claunes Agents' | 'Dozer'; pid: number; staged: string; target: string; version: string; reopen: boolean; home: string; appEntries: string[] }

const BAD_ENTRY = /[\\/:*?"<>|\0\r\n]/

function validate(input: HelperInput): void {
  if (input.app !== 'Claunes Agents' && input.app !== 'Dozer') throw new Error('the update helper needs the app name Claunes Agents or Dozer')
  if (!Number.isSafeInteger(input.pid) || input.pid <= 0) throw new Error('the update helper needs an integer pid')
  if (!VERSION.test(input.version)) throw new Error('the update helper needs a version X.Y.Z')
  for (const [name, value] of [['staged', input.staged], ['target', input.target], ['home', input.home]] as const) {
    if (typeof value !== 'string' || value === '' || BAD_PATH.test(value)) throw new Error(`the update helper needs a one-line ${name} path`)
  }
  const target = win32.normalize(input.target)
  const leaf = win32.basename(target)
  // Slice 130 B8: any absolute local folder with a drive letter; not a network path, a drive root or one of our own build folders.
  if (!/^[A-Za-z]:\\/.test(target) || target.startsWith('\\\\') || win32.parse(target).root === target || /^win-unpacked$/i.test(leaf)) {
    throw new Error('the update helper refuses this target')
  }
  const entries = input.appEntries
  if (!Array.isArray(entries) || entries.length === 0 || entries.some((e) => typeof e !== 'string' || e === '' || e === '.' || e === '..' || BAD_ENTRY.test(e))) {
    throw new Error("the update helper needs the app's entries")
  }
}

/**
 * Slice 118 B10: the PowerShell text that runs after the app has exited. No hard delete anywhere: the old folder is renamed aside
 * and, once the new one is in, sent to the Recycle Bin (never Remove-Item): copy next to the target first, then two renames. The test switches (decision 1409) are read only when
 * DOZER_TEST_COPY is 1; spawnWindowsHelper never passes them on. Exit codes: 0 installed, 1 unverified, 2 refused arguments,
 * 3 waited, 4 refused target or stage, 5 failed. Mirrors the zsh helper's result words and files.
 */
export function windowsHelperScript(input: HelperInput): string {
  validate(input)
  // `app` is one of two fixed names (validate), so these are safe inside a single-quoted PowerShell literal.
  const appFolder = input.app
  const exeName = `${input.app}.exe`
  const lines = [
    "$ErrorActionPreference = 'Stop'",
    `$appPid = ${psQuote(String(input.pid))}`,
    `$staged = ${psQuote(input.staged)}`,
    `$target = ${psQuote(input.target)}`,
    `$version = ${psQuote(input.version)}`,
    `$reopenArg = ${psQuote(input.reopen ? '1' : '0')}`,
    `$dataHome = ${psQuote(input.home)}`,
    "$testMode = ($env:DOZER_TEST_COPY -eq '1')",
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
    "function Recycle($path) { if (Reparse $path) { throw ('reparse point: ' + $path) }; if ($testMode -and $env:DOZER_TEST_RECYCLE_DIR) { Move-Item -LiteralPath $path -Destination (Join-Path $env:DOZER_TEST_RECYCLE_DIR ([guid]::NewGuid().ToString())) } else { Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($path, 'OnlyErrorDialogs', 'SendToRecycleBin') } }",
    // Slice 199: an exited process that another process still holds a handle to (Chromium's children do) is still found by Get-Process; only HasExited tells.
    '$wait = ' + WINDOWS_HELPER_WAIT_S,
    'function AppAlive { $p = Get-Process -Id ([int]$appPid) -ErrorAction SilentlyContinue; return [bool]($p -and -not $p.HasExited) }',
    // Access denied: the exception or its inner exception is an UnauthorizedAccessException (slice 130 B10).
    'function IsDenied($err) { $e = $err.Exception; return (($e -is [UnauthorizedAccessException]) -or ($e.InnerException -is [UnauthorizedAccessException])) }',
    // Reopen like `open` on the Mac: Explorer hands the launch to the running shell, so the app gets the user's real environment (and an elevated run opens it un-elevated).
    // Slice 194 B2: only an exe that is there; the words mirror the Mac reopen_old.
    "function Reopen { if ($reopenArg -eq '1') { $exePath = Join-Path $target '" + exeName + "'; if (-not (Test-Path -LiteralPath $exePath -PathType Leaf)) { Say ('nothing to reopen: ' + $exePath); return }; Say ('opening ' + $target); Start-Process -FilePath (Join-Path $env:SystemRoot 'explorer.exe') -ArgumentList ('\"' + $exePath + '\"') } }",
    // Slice 193 B4.2: a refusal leaves the old app intact; wait for it to exit first (its single-instance lock), then reopen it. Test mode never reopens.
    `function Refuse($step) { Result 'refused' $step; if (-not $testMode) { Wait-Process -Id ([int]$appPid) -Timeout ${WINDOWS_HELPER_WAIT_S} -ErrorAction SilentlyContinue; if (-not (AppAlive)) { Reopen } }; exit 4 }`,
    '',
    '# step 0: arguments and guards',
    'Say ("update helper: pid " + $appPid + ", version " + $version)',
    "if ($appPid -notmatch '^\\d+$' -or $version -notmatch '^\\d+\\.\\d+\\.\\d+$' -or $reopenArg -notmatch '^[01]$' -or -not $staged -or -not $target -or -not $dataHome) { Say 'refused arguments'; exit 2 }",
    '$leaf = Split-Path $target -Leaf',
    '$prev = $target + \'.previous\'',
    '$failed = $target + \'.failed\'',
    '$new = $target + \'.new\'',
    `$appEntries = @(${input.appEntries.map(psQuote).join(',')})`,
    '$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)',
    '$denied = $false',
    'try {',
    // Test mode: the target, the test Recycle folder and the elevate file must lie under the temp folder, so a test can never steer the script at a real install.
    "  if ($testMode) { $tmp = (Full ([IO.Path]::GetTempPath())) + '\\'; foreach ($p in @($target, $env:DOZER_TEST_RECYCLE_DIR, $env:DOZER_TEST_ELEVATE_FILE)) { if ($p -and -not (Full $p).StartsWith($tmp, [StringComparison]::OrdinalIgnoreCase)) { Refuse 'target' } } }",
    "  if (-not (Test-Path -LiteralPath $target -PathType Container) -or (Reparse $target)) { Refuse 'target' }",
    // The siblings: the names are the target's plus a suffix, in the same folder, and not reparse points.
    "  foreach ($side in @($prev, $failed, $new)) { if ((Split-Path $side) -ne (Split-Path $target) -or -not ((Split-Path $side -Leaf).StartsWith($leaf + '.')) -or ((Test-Path -LiteralPath $side) -and (Reparse $side))) { Refuse 'target' } }",
    "  $wantStaged = Join-Path (Join-Path (Join-Path $dataHome 'updates') $version) '" + appFolder + "'",
    "  if ((Full $staged) -ne (Full $wantStaged) -or -not (Test-Path -LiteralPath $staged -PathType Container) -or (Reparse $staged)) { Refuse 'stage' }",
    // The app-files guard (slice 130 B9a): the folder may hold only the app's own top-level entries and the new version's.
    "  $allowed = @($appEntries) + @(Get-ChildItem -LiteralPath $staged -Force | ForEach-Object { $_.Name })",
    "  foreach ($entry in @(Get-ChildItem -LiteralPath $target -Force)) { if ($allowed -notcontains $entry.Name) { Say ('foreign entry: ' + $entry.Name); Refuse 'target' } }",
    '} catch { Say (\'guard failed: \' + $_.Exception.Message); Refuse \'guard\' }',
    '',
    '# step 1: wait for the app to exit',
    `Wait-Process -Id ([int]$appPid) -Timeout ${WINDOWS_HELPER_WAIT_S} -ErrorAction SilentlyContinue`,
    // Slice 199: Wait-Process may return early; poll until the app is gone or the time is up.
    '$until = [DateTime]::UtcNow.AddSeconds($wait); while ((AppAlive) -and [DateTime]::UtcNow -lt $until) { Start-Sleep -Milliseconds 250 }',
    "if (AppAlive) { Result 'waited' 'wait'; exit 3 }",
    "Say 'the app has exited'",
    '',
    '# step 2: the staged exe says the version',
    "$exe = Join-Path $staged '" + exeName + "'",
    '$ok = $false',
    'if (Test-Path -LiteralPath $exe -PathType Leaf) { $info = (Get-Item -LiteralPath $exe).VersionInfo; $ok = ($info.ProductVersion -eq $version -or $info.FileVersion -eq $version) }',
    "if (-not $ok) { Result 'unverified' 'version'; Reopen; exit 1 }",
    '',
    '# step 3: leftovers of an earlier run go to the Recycle Bin first',
    // Access denied while not elevated is not a failure yet: step 4 asks for administrator permission (slice 130 B10).
    "foreach ($old in @($prev, $failed, $new)) { if (Test-Path -LiteralPath $old) { try { Recycle $old; Say ('moved to the Recycle Bin: ' + $old) } catch { Say ('recycle failed: ' + $_.Exception.Message); if ((IsDenied $_) -and -not $isAdmin) { $denied = $true; break }; Result 'failed' 'recycle'; Reopen; exit 5 } } }",
    '',
    '# step 4: copy the new folder next to the target; the old app is not touched',
    'if (-not $denied) {',
    '  try {',
    '    New-Item -ItemType Directory -Force -Path (Split-Path $target) | Out-Null',
    '    Copy-Item -LiteralPath $staged -Destination $new -Recurse -ErrorAction Stop',
    "    Say ('copied: ' + $new)",
    '  } catch {',
    "    Say ('copy failed: ' + $_.Exception.Message)",
    "    try { if (Test-Path -LiteralPath $new) { Recycle $new } } catch { Say ('warning: could not recycle ' + $new) }",
    "    if ((IsDenied $_) -and -not $isAdmin) { $denied = $true } else { Result 'failed' 'copy'; Reopen; exit 5 }",
    '  }',
    '}',
    // Slice 130 B10, B11: ask once for administrator permission; the elevated run is this same script, and it does the swap and the reopen.
    'if ($denied -and -not $isAdmin) {',
    "  Say 'access denied: asking for administrator permission'",
    '  $encoded = $null',
    '  $argv = [Environment]::GetCommandLineArgs()',
    "  for ($i = 0; $i -lt $argv.Length - 1; $i++) { if ($argv[$i] -ieq '-EncodedCommand') { $encoded = $argv[$i + 1]; break } }",
    "  if (-not $encoded) { Say 'the command line holds no -EncodedCommand'; Result 'failed' 'elevate'; Reopen; exit 5 }",
    "  if ($testMode -and $env:DOZER_TEST_ELEVATE_FILE) { try { [IO.File]::WriteAllText($env:DOZER_TEST_ELEVATE_FILE, $encoded, $utf8) } catch { }; Result 'failed' 'elevate'; Reopen; exit 5 }",
    '  try {',
    "    $p = Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\powershell.exe') -Verb RunAs -WindowStyle Hidden -ArgumentList '-NoProfile','-NonInteractive','-WindowStyle','Hidden','-EncodedCommand',$encoded -Wait -PassThru",
    '  } catch {',
    "    Say ('elevation refused: ' + $_.Exception.Message); Result 'failed' 'elevate'; Reopen; exit 5",
    '  }',
    "  Say ('elevated run ended: ' + $p.ExitCode)",
    '  exit $p.ExitCode',
    '}',
    '',
    '# step 5: set the old folder aside',
    `$renameS = ${WINDOWS_RENAME_S}`,
    "if ($testMode -and $env:DOZER_TEST_RENAME_SECONDS -match '^([1-9]|[12]\\d|30)$') { $renameS = [int]$env:DOZER_TEST_RENAME_SECONDS }",
    'if (Test-Path -LiteralPath $target) {',
    '  $deadline = [DateTime]::UtcNow.AddSeconds($renameS)',
    '  while ($true) {',
    "    try { Rename-Item -LiteralPath $target -NewName ($leaf + '.previous') -ErrorAction Stop; Say ('set aside: ' + $target); break }",
    "    catch { if ([DateTime]::UtcNow -ge $deadline) { Say ('rename failed: ' + $_.Exception.Message); try { Recycle $new } catch { Say ('warning: could not recycle ' + $new) }; Result 'failed' 'rename'; Reopen; exit 5 }; Start-Sleep -Milliseconds 500 }",
    '  }',
    '}',
    '',
    '# step 6: put the new folder in place; roll back on failure',
    'try {',
    '  Rename-Item -LiteralPath $new -NewName $leaf -ErrorAction Stop',
    "  Say ('in place: ' + $target)",
    '} catch {',
    "  Say ('put in place failed: ' + $_.Exception.Message)",
    '  if (Test-Path -LiteralPath $prev) {',
    "    try { Rename-Item -LiteralPath $prev -NewName $leaf -ErrorAction Stop; Say ('rolled back: ' + $target) }",
    "    catch { Say ('rollback failed: the old version is in ' + $prev + ', rename it back to ' + $target); Result 'failed' 'rollback'; exit 5 }",
    '  }',
    "  try { Recycle $new } catch { Say ('warning: could not recycle ' + $new) }",
    "  Result 'failed' 'rename'; Reopen; exit 5",
    '}',
    '',
    '# step 7: the old folder and the stage go to the Recycle Bin',
    "foreach ($old in @($prev, (Split-Path $staged))) { if (Test-Path -LiteralPath $old) { try { Recycle $old; Say ('moved to the Recycle Bin: ' + $old) } catch { Say ('warning: could not recycle ' + $old) } } }",
    "Result 'installed' 'done'",
    '',
    // Reopen like `open` on the Mac: Explorer hands the launch to the running shell, so the app gets the user's real environment, not this script's five variables.
    '# step 8: reopen only after Restart now',
    'Reopen',
    'exit 0',
    ''
  ]
  return lines.join('\n')
}

/**
 * Slice 199 B2: the launcher. It starts the helper as a process of its own and exits; the helper script is in the environment
 * variable DOZER_HELPER_SCRIPT (a command line holds at most 32 767 characters), so the helper's own command line is
 * `powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand <script>`, which the elevation of slice 130 reads back.
 */
export const WINDOWS_LAUNCHER_SCRIPT =
  "Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\powershell.exe') -WindowStyle Hidden -ArgumentList '-NoProfile','-NonInteractive','-WindowStyle','Hidden','-EncodedCommand',$env:DOZER_HELPER_SCRIPT"

/**
 * Slice 118 B10, slice 199 B1: starts the launcher hidden, with an environment of only SystemRoot, LOCALAPPDATA, USERPROFILE, TEMP,
 * a PATH of the system folders (those with a value) and DOZER_HELPER_SCRIPT. Two stages (slice 199): a detached powershell.exe exits 0
 * without running anything, and a non-detached one dies with the app; the launcher starts the helper with Start-Process and exits.
 * Waits for the launcher only (a second or two, at most LAUNCHER_WAIT_MS), never for the helper: a launcher that is still starting when the
 * app exits is ended with it (the job of the child), so the app must not exit before the launcher has started the helper.
 */
export function spawnWindowsHelper(input: HelperInput & { env: NodeJS.ProcessEnv }): boolean {
  const { env, ...rest } = input
  const encoded = Buffer.from(windowsHelperScript(rest), 'utf16le').toString('base64')
  if (encoded.length >= ENCODED_LIMIT) throw new Error('the update helper command is too long')
  const systemRoot = systemRootOf(env)
  const childEnv: Record<string, string> = { SystemRoot: systemRoot }
  for (const name of ['LOCALAPPDATA', 'USERPROFILE', 'TEMP']) if (env[name]) childEnv[name] = env[name]
  childEnv['PATH'] = `${systemRoot}\\System32;${systemRoot}`
  childEnv['DOZER_HELPER_SCRIPT'] = encoded
  const launcher = Buffer.from(WINDOWS_LAUNCHER_SCRIPT, 'utf16le').toString('base64')
  const run = spawnSync(powershellPath(systemRoot), ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', launcher], {
    windowsHide: true,
    stdio: 'ignore',
    env: childEnv,
    timeout: LAUNCHER_WAIT_MS
  })
  // A launcher that fails (also the time-out: the helper may have started anyway, it then waits for the app) is `false`, so the caller keeps Dozer open (slice 199, P11).
  if (run.error) {
    log('error', 'updates', 'the update helper did not start', { error: run.error.message })
    return false
  }
  if (run.status !== 0) {
    log('error', 'updates', 'the update helper launcher failed', { status: run.status })
    return false
  }
  log('info', 'updates', 'update helper started', { version: input.version, reopen: input.reopen })
  return true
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
