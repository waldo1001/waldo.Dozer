# Handoff: state on 2026-11-05

Written for a session that has none of the conversation that led here. Read `CLAUDE.md` and `DECISIONS.md` first; this page
only says where things stand and what to do next. It points to the docs instead of copying them.

## State

waldo.Claunes.Agents is an Electron + React + TypeScript app: one window for several Claude accounts, chat-first Claude Code
sessions on the official Agent SDK, a Needs me queue and a permanent searchable archive. Private, not for distribution
(decision 38). Everything below is on `main`, unless noted.

- **MVP, slices 01 to 12** (database, profiles, auth, MCP, shell, session manager, chat UI, overview, archive copy, index and
  browser, pickers): `docs/slices/STATUS.md` has one row per slice.
- **Accounts and profiles, decisions 62 to 75** (slices 14a, 14b, 14c): an account is one Claude login in its own config dir
  under `~/.claunes/accounts/<id>/claude`; a profile is a named setup on one account, injected into every session as a local
  plugin. `~/.claude` is a read-only setup source, never a login or session target (decision 65).
- **Login fixes** (commit c74df8c): one login per account, Cancel, a pasted `code#state` reaches the CLI's stdin
  (`docs/SDK-FACTS.md`, "auth login").
- **Empty new sessions, decision 76**: New session asks only for profile and folder; the first message starts the query.
- **Spaces, decisions 77 and 78**: the sidebar groups sessions by project folder, remembers the last profile per folder, hides
  a space without deleting it, and collapses Done sessions plus imported history under "Done (n)".
- **File attachments** (decision 79): paperclip, Cmd+Shift+A and drop. Images and PDFs inline, text as text, anything else
  or anything too large as a path. Main reads only picked paths. A real PDF has not been sent to a model yet.
- **No secrets in process arguments** (decision 80): MCP configs and settings reach `claude` through 0600 files in
  `~/.claunes/run/<session>/` (deleted when the process ends), plugins over the control channel. Before this, MCP tokens were
  in the `claude` command line; waldo was advised to rotate the Atlassian token. Never print other processes' command lines.
- **Self-hosting** (this change): waldo can run a Claunes session inside Claunes, on this repo. See the next section and
  `CLAUDE.md`, "Working on Claunes from inside Claunes".

## Current build (2026-11-05)

`builds/20261105-183454/mac-arm64/Claunes Agents.app`, built from 7068875 (everything above). waldo switches to it from the
older `dist-next/` copy. After the switch, `dist-next/` is no longer the running copy, but leave it alone until he says so.

## Queued: slice 17 (right panel)

`docs/slices/17-right-panel.md` is committed and waits for waldo's release (`STATUS.md`: `blocked (not approved yet)`).

## In progress: slice 18 (harness)

`docs/slices/18-harness.md`, decisions 81 to 85: CI that packages and smoke-launches the app, a re-runnable release workflow with
the waldo.Claunes secrets, `scripts/deploy.sh` into `/Applications` that never quits the running copy, and the single-instance
guard. 18a and 18b run as Sonnet slices in worktrees; `STATUS.md` has their rows.

## How to run, build and switch builds

```sh
npm install
npm test                       # Vitest under Electron's Node, fake SDK, temp dirs only
npm run typecheck && npm run build
npm run dev                    # development window
```

waldo's real app runs from `dist-next/mac-arm64/Claunes Agents.app` with his account. A running copy must never have files
pulled from under it, so:

- Never write into `dist-next/`, and never use `npm run app` or `scripts/release.sh` for the running app (both write `dist/`).
- Build a new copy with `scripts/build-app-copy.sh` (`--adhoc` for no keychain). It writes
  `builds/<YYYYMMDD-HHMMSS>/mac-arm64/Claunes Agents.app`, retries the Electron download, keeps the newest 3 builds and moves
  older ones to the Trash. It prints the `open` command.
- waldo switches by quitting the app and opening the new copy; sessions resume. Quitting ends every session in it, including
  the one doing the work, so a session never quits or kills the app at `CLAUNES_AGENTS_APP`.
- Every session Claunes starts has `CLAUNES_AGENTS_SESSION=1` and `CLAUNES_AGENTS_APP=<running .app>` in its env.
- Test copies: `CLAUNES_HOME=$(mktemp -d) scripts/smoke.sh <port>` (add `CLAUNES_FAKE_SDK=1`, `SMOKE_KEEP=1`, and
  `SMOKE_APP=<.app from build-app-copy.sh>` as needed). It sets `CLAUNES_TEST_COPY=1` and its own `--user-data-dir`, hides the
  window and kills only its own pid. A test copy shows "Claunes Agents — TEST COPY" and a yellow "Test copy — not your real
  app" banner. Drive it over the debugging port; `scripts/read-window.mjs` reads the text.
- Release: push tag `v$(cat VERSION)`; the workflow signs and notarizes. It has never run (see below).

Without any account: `CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 npm run dev`. Prompts containing "permission",
"question", "plan", "fail" or "auth" trigger those flows.

## Never verified on a real account

Collected from the earlier handoff, `docs/slices/STATUS.md`, `docs/SDK-FACTS.md` and the latest decisions. waldo uses the app
daily now, so some may have been seen working; none is recorded.

- **Sessions on a real login**: replies, permission cards, `AskUserQuestion` (record the accepted `answers` shape in
  `SDK-FACTS.md`), plan mode (does the card show the plan; which mode follows approval), stop mid-turn, quit while working,
  resume, generated titles, the real model list and mid-session model switches. Slice 06's one real run failed on an expired
  OAuth refresh.
- **Login**: that the browser shows `code#state` for an account that cannot be redirected back, and what the CLI prints on a
  successful manual code. The smoke fake (`CLAUNES_FAKE_LOGIN=1`) follows the documented strings only.
- **The plan in the account rows** ("Profile · account · plan", decision 74) needs a logged-in account.
- **Archive**: the full import (only subsets up to 190 MB were run; the full size is an extrapolation of 1.2 to 1.4 GB plus
  0.35 to 0.5 GB of index), the session-end copy on a live transcript (unit-tested only), the native save dialog.
- **macOS surfaces**: notification banners and clicking them, real Cmd+Q, the folder picker, opening a link in the browser,
  Trash contents after a profile or account delete, the light theme.
- **MCP servers copied into a profile**, and deleting a profile that has them.
- **MCP servers on an account** (slice 19b, decision 113): a real session with a server added to its account (the fake SDK only records the
  names), and a real OAuth server through the terminal hint (`add-json` then `mcp login`, the 19a probe's manual check M1 with the real keychain).
  Authenticate in the app waits for M1 (decision 114).
- **Plugins on an account** (slice 19c, decision 117): a real marketplace install (GitHub or git, which needs the network and the login PATH for git), a plugin
  with a sensitive option set in a terminal (the keychain), and a real session that uses an installed plugin (the fake SDK only records the `installPath`).
  Known: a plugin command that is queued or running when the app quits is not stopped; `claude` keeps going until it finishes or its timeout (5 minutes for an install), and
  only `claude` writes, inside that account's folder (decisions 62, 63, 69).
- **Release pipeline**: the tag workflow never ran; the repo has no signing secrets and no notary profile, so nothing is notarized.
- **Self-hosting itself**: the marker env, `build-app-copy.sh` and the banner are unit-tested and smoke-tested on a fake SDK
  copy. A real session reading `CLAUNES_AGENTS_APP` and a real switch of builds have not been done.

## Open points

- **Decision 38**: waldo still has to confirm subscription use with the Agent SDK with Anthropic. Going public needs approval first.
- **The sidebar is cramped on short windows**: Needs me, Profiles, Accounts and Spaces compete for height.
- **Spaces performance** with about 300 project folders is untested; the payload is bounded (50 per Done group, 15 spaces shown).
- **A crash or force-quit can leave a login process behind**: Claunes kills its `claude auth login` on cancel, sheet close and a
  normal quit only. Two orphans were found earlier (`docs/SDK-FACTS.md`).
- **The `shared:` prefix** (decision 64): `/shared:claunes-tdd`, not `/claunes-tdd`. The cost of the plugin route; revisit if it annoys.
- **clauth**: `~/.claude/.credentials.json` (its symlink) vanished once during slice 06; cause not established. Claunes never
  touches it or `~/.clauth`. Not re-checked.
- Decisions 46 to 58 include choices made by Claude and slice agents; skim them. Resuming an imported session overwrites its
  row (title and start time). Decision 43 says to move to a PR per slice once v1 is in use.

## Next candidates

`docs/slices/99-after-mvp.md` (a spec is written after a short grill with waldo): 13 Retrospectives (sessions to a condensed
retro under `~/.claunes/retros`), 14 Diffs and slash commands (`supportedCommands()` with `/` completion), 15 Settings and logs
(notification rules, a log viewer), 16 Launch Claude Desktop (call the installed `claunes launch` from waldo.Claunes). Likely
first: a short-window sidebar fix, the real-account checks above, and a Spaces test with many folders.

## How the work was orchestrated

Decision 86: the `claunes-spec` skill (Opus, decision 89, in the session, decision 119) writes slice specs to `docs/slices/TEMPLATE.md`, grilling waldo with `AskUserQuestion`;
`claunes-coder` agents (Sonnet) complete one slice each in their own git worktree under `../waldo.Claunes.Agents-wt/<name>` on a branch `feat/<name>`, following
`.claude/skills/claunes-slice/SKILL.md`: Red tests, Green, one deliberate Mutation, a smoke run on a built test copy with a
scratch `CLAUNES_HOME`, then land.

- A worktree gets `node_modules` by cloning the main one: `cp -c -R <repo>/node_modules <worktree>/node_modules` (APFS clone,
  instant, no `npm install`).
- Parallel slices own disjoint files; shared files follow the one-line rules in `docs/slices/README.md`.
- Landing is straight to `main` (decision 43): rebase on `origin/main`, keep both sides on shared files, `npm test`,
  `npm run typecheck`, `npm run build`, then `git push origin HEAD:main`. Never force-push; never check out `main` in a worktree.
- A coded slice stops with its branch pushed; `claunes-reviewer` (Opus) reviews it (`LAND`/`FIX`/`BLOCK`) before the coder lands.
- Subagents have no channel to waldo: they take the conservative, reversible option and report it. A decision not covered by
  `DECISIONS.md` goes to waldo through the orchestrating session.
- Safety for all of them: never start a real session, log in or out, or touch `~/.claude`, `~/.clauth` or the real `~/.claunes`.
