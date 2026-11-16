/**
 * The arguments Claunes adds to every Copilot runtime (slice 69, decisions 80 and 711). The SDK appends --headless, --no-auto-update
 * and --stdio itself. `--no-remote-export` stops the runtime from syncing session history to the user's GitHub account.
 * OBSERVED (runtime 1.0.112): the spec's `--sync-session=off` (a flag of the `copilot` CLI) is refused by `copilot-runtime` with
 * `unsupported argument` and exit 1; `--no-remote-export` is accepted. That it also stops the sync is not yet proven (probe 69b).
 * No account, path, token or server config ever goes on this command line: later slices send configuration in createSession.
 */
export function copilotRuntimeArgs(): string[] {
  return ['--no-remote-export']
}

/** What the command line of a Copilot runtime holds beyond its path; a test pins it to the literal above. */
export function copilotArgvExposure(args: readonly string[]): string {
  return args.join(' ')
}
