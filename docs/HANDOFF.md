# Handoff: MVP state on 2026-11-05

All 12 MVP slices are on main. It has run end to end only on the fake SDK. No real conversation has completed.

## Do this first: your `~/.claude` login

1. `~/.claude/.credentials.json`, the symlink clauth made to `~/.clauth/profiles/dynex/credentials.json`, is gone.
   That target file is still there and untouched. `clauth which` says `unknown`, and `~/.claude` reads as logged out.
2. What happened, in order: a read-only status check said logged in. Slice 06 then ran one real session on `~/.claude`
   through the bundled CLI, which failed with "OAuth session expired and could not be refreshed". A later check said
   logged out and the link was gone.
3. Cause not established. The likeliest reading is that this failed session removed the link when its refresh failed;
   clauth's own rotation is also possible. Nothing logged out on purpose. Claunes code never touches this file or `~/.clauth`.
4. Restore it with clauth (for example `clauth switch dynex`) or a new login, then check your terminal `claude` works.

Decide before using the Dynex profile in Claunes (decision 59). clauth warns against several sessions sharing one
rotating login, and a Claunes session on `~/.claude` is one more, from a separate binary. A clean option is to give
Dynex its own login in a new Claunes profile and leave `~/.claude` to clauth.

## Then try it

```sh
cd ~/SourceCode/Community/waldo.Claunes.Agents && npm run dev
```

The signed build is `dist/mac-arm64/Claunes Agents.app`. It is not notarized, so copy it to `/Applications` and allow it in
Privacy & Security on first open. On a normal launch the archive starts importing `~/.claude` transcripts into `~/.claunes`:
it only reads there, runs in the background, and is extrapolated at about 1.2 to 1.4 GB of archive plus 0.35 to 0.5 GB of index.

To look around without any account: `CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 npm run dev`. Prompts containing
"permission", "question", "plan", "fail" or "auth" trigger those flows.

With a real login, in this order, in a throwaway folder:
1. New profile `Test-Login`, Log in, confirm the sheet shows the right account and whether email is filled.
2. Send a one-line prompt. Then ask for something needing permission, and answer the card.
3. Ask it to use AskUserQuestion. Record the accepted `answers` shape in `docs/SDK-FACTS.md`.
4. Plan mode: does the card show the plan text? Which mode follows approval?
5. Stop mid-turn, quit while working, resume. Switch the model mid-session.
6. Copy one MCP server into the profile. Delete the profile and find it in the Trash.

## Not verified

- **Anything on a real account:** real replies, permissions, questions, plan mode, resume, interrupt, generated titles, the real model list and mid-session switches.
- **Login sheet and MCP sync into a real profile:** login has never run; sync only into test profiles.
- **Full archive import:** only subsets up to 190 MB; sizes and times for the full tree are extrapolations. Session-end copy on a live transcript is unit-tested only.
- **macOS surfaces:** notification banners, clicking them, real Cmd+Q, the folder picker, the save dialog, opening a link in the browser, the Trash contents, light theme.
- **Release pipeline:** the tag workflow has never run. The new repo has no signing secrets and no local notary profile was visible, so nothing is notarized.

## Open points

- Decision 38: confirm subscription use with the Agent SDK with Anthropic.
- Decision 59: the default profile and clauth.
- Decisions 46 to 58 include choices made by Claude and the slice agents. Worth a skim, especially 51 (first message required, your spec said optional) and 56 (sub-agent files not searchable).
- Resuming an imported session overwrites its row: title becomes the first message and the start time resets.
- `~/.claunes/logs` already holds one log of test noise from before a test-config fix. Safe to delete.
- After the MVP: `docs/slices/99-after-mvp.md`. Decision 43 says to move to a PR per slice once v1 is in use.
