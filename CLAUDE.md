# waldo.Dozer: notes for future sessions

Electron + React + TypeScript app using the official Claude Agent SDK, one window for several Claude accounts.
Read `DECISIONS.md` first: a decision not covered there goes to waldo, never guessed. Verified SDK and CLI facts live in
`docs/SDK-FACTS.md`; the work is cut into slices in `docs/slices/` (README has waves, ownership and the rules); the
`dozer-slice` skill is the workflow for completing one.

Layout: `src/main` holds all logic and process work (`db`, `profiles`, `auth`, `mcp`, `sessions`, `archive`,
`overview`, `platform`, `ipc`), `src/preload` the generic bridge (frozen), `src/renderer` the React UI, `src/shared`
the types across processes (add-only), `tests` Vitest with the fake SDK in `tests/fakes`, `scripts` probes, smoke and release. `docs/user` is the user guide and `CHANGELOG.md` what is new for the user: both ship in the app, so write them for users, never for developers.

Build and test: `npm test` (runs under Electron's Node so native modules match), `npm run typecheck`, `npm run build`,
`npm run dev`, `npm run app`, `scripts/smoke.sh`, `scripts/bump-version.sh X.Y.Z`, `node scripts/slice-queue.mjs validate|next|reserve|claim|release|unblock` (the slice queue: frontmatter, dependencies, what can start, the next free slice number; claims on the branch slice-claims, slice 181). CI packages and smoke-launches the app; a tag
`v$(cat VERSION)` releases. Every dependency stays pinned to an exact version. Verify SDK and CLI
behaviour against `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts` or code.claude.com before building on it.

## Safety rules (non-negotiable)

- Automated tests use only temp dirs (`DOZER_HOME`), fixtures and the fake SDK. Manual runs use a scratch
  `DOZER_HOME` and `Test-*` profiles. The real `~/.claude` is the read-only setup SOURCE (decision 65), not a profile or an account: no
  sessions, no logins and no `claude auth status` on it, and never log in, log out or change its settings during a check.
  Dozer never has an account for it, so no code path can target it; keep it that way.
- Dozer writes nothing into a config dir (decisions 62, 63, 69): only `claude` itself writes there (login, transcripts,
  `.claude.json`). Nothing is linked into an account dir. Never read, log or copy tokens. Never touch `~/.clauth`.
- No hard deletes. Trash only for config dirs, never for the archive. Archive code only copies. The one exception: the run files
  of decision 80 (`<DOZER_HOME>/run/<sessionId>/`, settings and MCP configs with secrets) are not data and are deleted when their
  process ends and at app start. A second one (decision 1292, slice 112): the staged files of the built-in browser's downloads
  (`<userData>/browser-downloads/<uuid>/`) are app temp data, deleted on Refuse, cancel, page close and at app start; a download reaches a
  project folder only on Save. A third one (decision 2034): the GitHub watch's temporary checkouts (`<repo>/.dozer-watch/wt/<item>/` with their clone in `.dozer-watch/git/<item>/`) and their scratch
  folders under `/private/tmp/ghwatch-<uid>/` are copies of what GitHub holds plus test output, removed by `scripts/github-watch.mjs wt rm`. A fourth one (decisions 2747-2749, slice 252): the updater's own app bundles on the Mac (the stage `updates/<X>/`, the kept version
  `updates/previous/`) and the `release-*` stages of `deploy.sh`, only after the bundle id and the signing team prove they are ours; never anything in the Trash.
- The data folder moved (slices 190c to 190e, decisions 2137-2153): `~/.claunes` is renamed to `~/.dozer` once, at the first start of a Dozer without `DOZER_HOME`, and `~/.claunes` stays behind as a link to it; that rename carries the account config dirs (it writes nothing into them) and is the only move of data Dozer does. Nothing ever deletes the link or the old app data folder. The old variables (`CLAUNES_HOME`, `CLAUNES_TEST_COPY`, `CLAUNES_FAKE_SDK`, `CLAUNES_AGENTS_SESSION`) never open real data: without `DOZER_HOME` such a launch exits with 78. The real `~/.dozer` and `~/.claunes` are protected like `~/.claude` and `~/.clauth` (`homeGuard`); a test copy reads old data only from `DOZER_TEST_OLD_HOME`, a scratch folder beside `DOZER_HOME`.
- No secret in process arguments (decision 80): the SDK turns `mcpServers` and a `settings` object into `claude` command-line
  arguments. Pass them only through `sessionSetupOptions` (files, 0600), never inline; `argvExposure()` models the mapping.
- No telemetry or network calls of the app's own. The one exception (slice 50, decision 406): the update check and download run the user's own `gh` against this repo's releases, only in the packaged copy in `/Applications`; tests, probes and smokes use a fake `gh` (`DOZER_UPDATE_*`), never the real one. A second exception (slice 112): the built-in browser loads the http and https pages a session's model or the user navigates to, in a sandboxed view without the preload, on a jar of its own; tests, probes and smokes load only pages of their own server on 127.0.0.1. A third exception (slice 122): with Remote access on, the app listens on a unix socket in its own data folder (<DOZER_HOME>/remote/host.sock, 0600, never a TCP port), and a client reaches a host only through the user's own ssh, never reading a key; tests, probes and smokes use scripts/fake-ssh.sh and a socket in scratch, and a test copy and a real copy never attach to each other; over that same connection the sessions of both computers can call each other's link tools (slice 258); a computer with `remoteLinks` off refuses all of them except notices for messages it sent earlier; other notices are only shown. A fourth exception (slice 186): for a Local model account the app calls GET /api/tags and POST /api/show on the address stored on that account (or typed in Add account), with a 5 second timeout, and nothing else; tests, probes and smokes use only a fake server on 127.0.0.1.
- The built-in browser's jars (website cookies) live under Electron's userData (Partitions/dozer-browser-*), never in a config dir and never under ~/.claude; nothing logs or copies them, and nothing reads them except `keepLogins` (slice 253), which gives a session cookie an expiry of 30 days inside its own jar so a login survives a restart; a test copy's scratch --user-data-dir gives it scratch jars.
- Build every session env with `buildSessionEnv()`: the SDK's `env` replaces the environment, and the builder scrubs
  every credential that outranks the login.
- Parallel sessions: stay inside your slice's files; shared files only as the slices README allows.
- The real ~/.codex belongs to the ChatGPT app (decision 624): no sessions, no login, no logout and no file read on it. Codex runs only on a home that buildCodexEnv() accepted, and tests and probes use a scratch CODEX_HOME. Verified Codex facts live in docs/CODEX-FACTS.md.
- The real ~/.copilot and the keychain item copilot-cli belong to GitHub's own Copilot CLI (slice 69): no sessions, no login, no logout and no file read on them, and no fallback to your gh login. Copilot runs only on a home that buildCopilotEnv() accepted, with its login stored in plain text in that home; tests and probes use a scratch COPILOT_HOME. Verified Copilot facts live in docs/COPILOT-FACTS.md.

## Working on Dozer from inside Dozer

waldo runs a Claude Code session inside this app, on this repo, to keep building it. That session lives in the app it changes.

- If `DOZER_SESSION=1` is set, you are running inside the app you are changing. Every session Dozer starts
  (real and fake SDK) gets it, plus `DOZER_APP`, the absolute path of the running `.app` bundle.
- Until waldo has switched to Dozer (M5, decision 2197) his sessions still run in Claunes Agents 0.31.0: `CLAUNES_AGENTS_SESSION=1` and `CLAUNES_AGENTS_APP` count as `DOZER_SESSION` and `DOZER_APP` (`scripts/deploy.sh` sets `IN_SESSION=1` on either). Remove this line after M5.
- Never quit, restart or kill the app at `DOZER_APP`, or any process of it. Quitting ends every session in it,
  including yours.
- Never write into `dist-next/` or into the folder of `DOZER_APP`: rebuilding into the folder of a running copy
  pulls files from under it. `scripts/release.sh` and `npm run app` write `dist/`, so they are not for the running app either.
- Build a new copy with `scripts/build-app-copy.sh` (add `--adhoc` when no Developer ID is needed). It writes to a new
  folder `builds/<YYYYMMDD-HHMMSS>/`, refuses to write beside a running copy, keeps only the newest build and moves older ones
  to the Trash. Tell waldo the `open` command it prints, to run from Terminal, Finder or Dock, not from a Dozer tab. He switches by quitting and reopening; your session resumes.
- On Windows (slice 117) `DOZER_APP` is the folder of `Dozer.exe`, and `scripts/build-windows.mjs` is the Windows `build-app-copy.sh` (`builds\<stamp>\win-unpacked`, newest 3 kept, older ones to the Recycle Bin).
- Terminal tab shells (slice 24) are children of the app: quitting it ends them, and they run on the session's account dir with credentials scrubbed.
- `scripts/deploy.sh` installs a release into `/Applications`; from inside a session it stages and tells waldo to quit and reopen; it never quits or kills the app.
- Every test launch of the app sets `DOZER_HOME` and `--user-data-dir` to a scratch folder and `DOZER_TEST_COPY=1`
  (`scripts/smoke.sh` does all three), hides its window, and stops only its own pid. A test copy says "TEST COPY" in its
  window title and shows a yellow banner "Test copy — not your real app"; if you see no banner, it is not a test copy. Set `DOZER_HOME` on the launch command itself: export does not carry over between Bash calls, and a direct launch without a safe home is refused. Restart with `SMOKE_RESTART=<pid>`. A test copy or an agent-session launch without a safe `DOZER_HOME` refuses to start (exit code 78, slice 40).
- Roles (decision 86): the `dozer-spec` skill (Opus, in waldo's session, decision 119) grills waldo with `AskUserQuestion` and writes a slice spec to `docs/slices/TEMPLATE.md`, its number from `slice-queue.mjs reserve` (decision 118); `dozer-coder` (Sonnet)
  codes it in a worktree under `../waldo.Dozer-wt/<name>` per the `dozer-slice` skill (Red, Green, Mutate, smoke)
  and stops for review; the session starts `dozer-reviewer` (Opus) right after the coder reports, without asking (waldo); it returns LAND, FIX or BLOCK; only then the coder lands on main. `/dev-loop [<slice> | parallel N] [dry]` (skill `dev-loop`, decisions 108-111, 2752) runs that cycle over every approved slice part in the queue `node scripts/slice-queue.mjs next` computes, or only over the slice you name. Never run `pgrep -l` or `ps` output into a reply: the real app's session command lines hold secrets.
- Neo's fix PRs (slice 251, decisions 2722-2744): the skill issue-fix takes a proven bug from an issue to a PR on fix/<issue>-<slug>. .github/workflows/fix-merge.yml merges it with the Dozer App only when every gate of scripts/lib/fixMerge.mjs holds on the exact head; everything else waits for waldo. HIGHEST_MODE there starts as 'dry' (judge, never merge): only waldo merges a PR that widens it, himself, and only he changes the variable FIX_MERGE.
- Who creates a worktree under `../waldo.Dozer-wt/` removes it once its work is merged, from the main checkout, with `node <worktree>/scripts/worktree-done.mjs <worktree>` (decision 2745; `--check` only answers). It deletes the build output in it too, and refuses when work could be lost or a process uses it. When it refuses, leave the worktree and say why; never `git worktree remove --force`. Not yet for the worktrees of the bump skills (those stay for waldo) and the operator's `neo-*` (decision 2673).
- GitHub watch (decisions 2012-2037, 2248-2271, 2320-2333): the schedule `GitHub watch` runs the `github-watch` skill over new and updated issues and PRs, verifies each (V1 real problem, V2 right solution) and posts only what waldo approves. A PR is verified from CI and by reading; the code of a PR is fetched and run (decisions 2248-2271, slice 202) only of a trusted author's PR in this repo, only in the sandbox, only through `wt` and `fix`. A fork's code is never fetched or run. To reproduce an issue it runs main in a watch checkout, and to fix a small problem the PR's head, only through `node scripts/github-watch.mjs wt ...` and `fix ...`, which puts it in a macOS sandbox (no real home, no `gh` login, no keychain, tests without outside network): never run it another way, and never `cd` into a watch checkout. It pushes one commit on a collaborator's PR branch, or opens a fix PR for a proven bug, only after an independent Opus review, at most 3 attempts per item. It never approves a PR on its own judgement: its one approval without a card posts waldo's approval again on the head of its own merge of main, when the PR's files stay its own (decision 2323). It never merges a PR itself (auto-merge goes on only after waldo's approval). It merges main into a conflicting trusted PR by itself, never into a Claude bump (decision 2683), only in DECISIONS.md, the two slice tables and package-lock.json (slice 208), with main's .gitattributes, and never overwrites a branch: each push carries a lease on the head it read (slice 216). Collaborators cannot merge to main themselves: their coders land with `gh pr merge --auto` and wait for waldo's approval.
