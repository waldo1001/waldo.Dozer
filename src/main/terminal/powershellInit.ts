import { SCRUBBED_ENV_NAMES, SCRUBBED_ENV_PREFIXES } from '../profiles/env'

/**
 * Slice 116 (B3, decisions 1328-1339, P2, P3, P8): the init of the Windows terminal. It goes to PowerShell as `-NoExit -EncodedCommand`
 * (the user's execution policy would refuse an init file), loads the user's own profiles first, then puts the account back
 * (`CLAUDE_CONFIG_DIR` from the read-only copy of `CLAUNES_CONFIG_DIR`, no credentials) before every prompt, and prints the status OSC
 * and the prompt marker the Run and busy checks read. It holds no secret, no path and no env value: all of it comes from the env at run time.
 */

const NAMES = SCRUBBED_ENV_NAMES.map((name) => `'${name}'`).join(', ')
// Prefixes other than CLAUDE_CONFIG_DIR (that one is re-asserted, not removed).
const PREFIXES = SCRUBBED_ENV_PREFIXES.filter((prefix) => prefix !== 'CLAUDE_CONFIG_DIR')
  .map((prefix) => `'${prefix}'`)
  .join(', ')

export function powershellInitScript(options: { noHistory?: boolean } = {}): string {
  const lines = [
    // 1. The rc-proof copy, before any profile can change the env.
    'Set-Variable -Name ClaunesConfigDir -Scope Global -Option Constant -Value $env:CLAUNES_CONFIG_DIR',
    // 2. The user's profiles, with their own execution policy.
    'foreach ($p in @($PROFILE.AllUsersAllHosts, $PROFILE.AllUsersCurrentHost, $PROFILE.CurrentUserAllHosts, $PROFILE.CurrentUserCurrentHost)) {',
    '  if ($p -and (Test-Path $p)) {',
    '    try { . $p } catch { Write-Warning "Claunes: profile $p failed: $_" }',
    '  }',
    '}',
    // 3. UTF-8 without BOM, after the profile (P8).
    '[Console]::InputEncoding = [Console]::OutputEncoding = $global:OutputEncoding = New-Object System.Text.UTF8Encoding $false'
  ]
  // 4. A test copy writes no history.
  if (options.noHistory) lines.push('if (Get-Module PSReadLine) { Set-PSReadLineOption -HistorySaveStyle SaveNothing }')
  lines.push(
    // 5. The account back, credentials gone.
    'function global:_claunes_enforce {',
    '  if ($global:ClaunesConfigDir) { $env:CLAUDE_CONFIG_DIR = $global:ClaunesConfigDir } else { Remove-Item Env:CLAUDE_CONFIG_DIR -ErrorAction SilentlyContinue }',
    `  foreach ($n in @(${NAMES})) { Remove-Item "Env:$n" -ErrorAction SilentlyContinue }`,
    `  foreach ($prefix in @(${PREFIXES})) {`,
    '    foreach ($v in @(Get-ChildItem Env: | Where-Object { $_.Name.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase) })) {',
    '      Remove-Item "Env:$($v.Name)" -ErrorAction SilentlyContinue',
    '    }',
    '  }',
    '}',
    // 6. The prompt: status first, then the account, then the markers and the user's own prompt.
    '$global:_claunes_user_prompt = $function:prompt',
    'function global:prompt {',
    '  $ok = $?',
    // A profile with Set-StrictMode -Version Latest makes an unset $global:LASTEXITCODE throw: the account must go back whatever happens here.
    '  $rc = 1',
    '  try {',
    '    $rc = if ($ok) { 0 } elseif ((Test-Path variable:global:LASTEXITCODE) -and $global:LASTEXITCODE) { $global:LASTEXITCODE } else { 1 }',
    '  } catch { $rc = 1 } finally { _claunes_enforce }',
    // The user's prompt may throw (strict mode, a broken function): the markers must still go out, or Run stays "busy" for good.
    '  $up = try { & $global:_claunes_user_prompt } catch { "PS $($executionContext.SessionState.Path.CurrentLocation)> " }',
    '  "$([char]27)]6973;claunes-status;$rc$([char]7)$([char]27)]6973;claunes-prompt$([char]7)" + $up',
    '}',
    // 7.
    '_claunes_enforce'
  )
  return lines.join('\n') + '\n'
}

/** `-EncodedCommand` takes base64 of UTF-16LE. */
export function encodePowershellCommand(script: string): string {
  return Buffer.from(script, 'utf16le').toString('base64')
}
