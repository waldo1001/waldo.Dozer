# GitHub Copilot in Claunes: the test script for waldo

One ordered run through every manual step the Copilot specs (69-85) left open. Automated tests, the fake runtime and the smokes
already cover the code; this script covers what only a real GitHub login can show. Work top to bottom: part A guards against
safety surprises and must pass before part B uses your real app.

Cost: about 30-40 premium requests in total. Time: about 1.5 hours, plus the usage re-checks of B3 (one hour and one day later).

Report back per step: OK, or what you saw instead (text of any message, a screenshot). Everything goes into `docs/COPILOT-FACTS.md`.

## Ground rules

- Run part A from Terminal.app, never from a Claunes tab.
- Part B runs in the released app (or a build from `scripts/build-app-copy.sh`), on your own Copilot account in Claunes, in a small
  throw-away test space such as `/tmp/copilot-space` (`mkdir -p /tmp/copilot-space && cd /tmp/copilot-space && git init`).
- Nothing in this script logs your real `~/.copilot` or `gh` in or out. If anything asks to, stop and report.

## Part A: probes (Terminal.app, repo root)

Build the probe once:

```sh
cd ~/SourceCode/Community/waldo.Claunes.Agents
node_modules/.bin/rolldown scripts/probe-copilot.ts --platform node --format cjs --file out/probe/copilot.cjs --no-codeSplitting
```

### A1. Setup probe (slice 82, M1a): the P18 hard stops

```sh
S=$(mktemp -d /tmp/claunes-copilot-probe.XXXXXX) && node out/probe/copilot.cjs --live-setup "$S"
```

Signs a scratch home in (browser, consent), runs C-1 to C-11 (about 7-10 premium requests), signs out.
Send `$S/probe-copilot-setup.txt`.

Must hold: **C-1** the server `fxp` from an untrusted `.mcp.json` does NOT load; **C-5** no hook from the folder runs.
If either fails: stop here and report; part B waits for the fix.
Also look at C-7 (no double turns), C-8/C-9 (slash handling), C-11 (files written).

### A2. Handover probe (slice 84, M1 step 1)

```sh
node out/probe/copilot.cjs --live-handover /tmp/claunes-probe-84
```

About 3 premium requests. Send the output file. H-1 settles `displayPrompt`, H-2 the 120,000-character prompt, H-3 the
`events.jsonl` line shape.

## Part B: the app, your real Copilot account

### B1. Sessions and modes (slice 74)

1. Start a Copilot session in the test space. In **Ask** mode: "Create a file hello.txt with one line." A permission card appears;
   Allow once; the file exists.
2. Switch to **Accept edits**; ask for a second file: no card.
3. Switch to **Autopilot**; ask a two-file task (e.g. "Create a.txt and b.txt, then list the folder"). It runs without cards inside
   the folder.
4. Ask for a long command (`sleep 60 && echo done`), press **Stop**: the turn ends.
5. Send a message while it works: it is taken (steer) or queued, no error.
6. Change the model: the cost word shows next to it.
7. Quit and reopen the app, open the session: the history is back.
8. Start a Copilot **chat** (no folder) and ask it to write a file: it refuses.

### B2. Archive (slice 80)

Use the session of B1 (it ran a shell command).

1. Archive search finds a word of a reply.
2. The archive shows the conversation with the tool card and the `Copilot` tag.
3. In Terminal: `ls <archive>/<account id>/copilot/session-state/<id>/` shows no `session.db`, no lock, and there is no `config.json`
   anywhere under `<archive>/<account id>/copilot` (`find <archive>/<account id>/copilot -name config.json` prints nothing).
4. **Resume** from the archive: ask "what did I ask first?"; the reply remembers.

If 1 or 2 shows nothing, send one line of the session's `events.jsonl` (no secrets).

### B3. Usage (slice 81)

1. Account screen: the Usage card shows `Premium requests` with a percent. Note the percent and the reset line; compare with GitHub's
   own page (github.com, Settings, Copilot / Billing). Which unit does GitHub show (premium requests or AI credits), and does it match?
2. A session with three turns on a premium model. Overview: the Context bar (System, Tools, Conversation, Free); the line
   `AI credits used in this session: <n>` grows per turn; Connectors shows the built-in GitHub server; the Environment model line.
3. Refresh on the account screen: did the percent move? Again after about an hour and the next day: when did it move?
4. Quit and reopen, open the session: Context says `Starts with the first message`; after one more turn, is the credits figure the
   total of all turns or only the new turn?

### B4. Setup: MCP, instructions, skills (slice 82, M1b)

On a profile with one of your real MCP servers ticked and `CLAUDE.md` and `skills` shared:

1. Ask for something that uses the MCP server: a card shows; after **Allow once** the tool works.
2. Type `/`: your skills are listed; pick one and it runs.
3. Ask "What do your instructions say about AL objects?": the answer reflects the shared `CLAUDE.md`.
4. Type `/logout`: refused. The account screen still shows you signed in.

### B5. Session links (slice 83)

1. Paste a Claude session's link into a Copilot session and ask it to read it.
2. Paste the Copilot session's link into a Claude session and ask the same.
3. Ask the Copilot session to wait for a Claude session that runs a long command; press Stop in the Copilot session.
4. Ask the Copilot session to start a nested session; allow it; let it finish.

Report: did the model find the tools without being told their names; did the call show as a `ClaunesLink` card; did the card
`Claunes does not handle custom-tool requests yet.` ever appear; how long could the wait run before Copilot ended it.

### B6. Handover (slice 84, steps 2-3)

1. A Copilot session, "Continue on another account...": the dialog says
   `No other Copilot account is logged in. Log in to another Copilot account first.`
2. A Claude session's dialog lists no Copilot profile.
3. Optional: add a second Claunes Copilot account `Test-Copilot-2`, sign it in with the SAME GitHub login, continue a short Copilot
   session on it, ask "what did I ask before?" (the answer knows). Then **Check now** on your first account: still logged in.
   Remove `Test-Copilot-2` afterwards (it goes to the Trash).

### B7. Pictures (slice 85)

1. In a Copilot session: `Make a picture of a red bicycle on a white background.` A picture appears inline with its prompt, or a tool
   card with an error. If the error says your plan or policy does not allow image generation: note the text and skip the rest of B7.
2. **Reveal in Finder** opens `~/.claunes/pictures/<account id>/<session id>/`; **Save as** writes `copilot-picture-<time>.png`;
   **Use in next message**, then `What color is the bicycle?`: an answer about the picture and no second picture card.
3. Quit and reopen: the picture is back; the archive shows it (without `Use in next message`); Export has `Picture: ...`.
4. Note any notice `Claunes does not handle <kind> requests yet.` during step 1, and the `picture asset` lines in `~/.claunes/logs`
   (tool name, type, mime type). In Finder (read only): does `session-state/<id>/images/` exist in the account's Copilot home?
5. The same in a Copilot chat.

## Done

Send the two probe files and the per-step notes. The session folds them into `docs/COPILOT-FACTS.md` and turns any surprise into a
follow-up slice.
