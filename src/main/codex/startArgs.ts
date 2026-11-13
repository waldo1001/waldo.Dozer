/**
 * Arguments of `codex app-server`. Decision 80: nothing secret, no account, path or server config goes on the command line;
 * later slices send their configuration over stdin (`thread/start`). The five `-c` settings switch telemetry and the update
 * check off (P20) and keep both credential stores in files inside CODEX_HOME, so the keychain is never used (P26, B5).
 */
const SETTINGS = [
  'analytics.enabled=false',
  'feedback.enabled=false',
  'check_for_update_on_startup=false',
  'cli_auth_credentials_store="file"',
  'mcp_oauth_credentials_store="file"'
] as const

export function codexServerArgs(): string[] {
  return ['app-server', ...SETTINGS.flatMap((setting) => ['-c', setting])]
}

/** What a process listing would show. A test fails when it holds anything but the literals above. */
export function codexArgvExposure(args: readonly string[]): string {
  return args.join(' ')
}
