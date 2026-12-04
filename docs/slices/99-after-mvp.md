# After the MVP

Not specified yet on purpose: the week of use decides the order and the details. Each becomes a slice spec in this
folder before anyone builds it, written the same way as 01 to 12, after a short grill with waldo on the open points.

| Slice | Scope from the kickoff spec | Decisions | Open points to grill |
|---|---|---|---|
| 13 Retrospectives | select sessions → new session under the sessions' profile with condensed transcripts and the retro prompt; notes as Markdown in `~/.claunes/retros`, linked in `retros`/`retro_sessions` | 34, 35 | condensation size limit, prompt wording, where suggestions for CLAUDE.md go |
| 14 Diffs and slash commands | real unified diffs for Edit/Write cards; `supportedCommands()` in the composer with `/` completion | 36 | which commands make sense outside a terminal |
| 15 Settings and logs | settings screen for notification rules, sounds, shortcuts; in-app viewer of `~/.claunes/logs` | 23, 26 | none known |
| 16 Launch Claude Desktop | per profile "Launch Claude Desktop as <Claune>" calling the installed `claunes launch <name>` CLI from waldo.Claunes; mapping profile ↔ Claune by name | 37 | what to show when the Swift app is not installed |
| (idea, replaced) Remote sessions over SSH | Raised by Gunter 2026-11-12: an account kind whose `claude` runs on another PC through the SDK's `Options.spawnClaudeCodeProcess`. Replaced by [122 Remote hosts](122-remote-hosts.md) (waldo 2026-11-29): with the session manager on the laptop an ssh-spawned `claude` still ends when the lid closes, so 122 runs the whole main process on an always-on host | 62, 63, 65, 80, 136 | none; see slice 122 |
| (after 122a's probes) Provider cloud sessions | Start work in Claude Code on the web, and in Codex and Copilot cloud where the probes of 122a show them usable from Claunes; bring a Claude cloud session back with teleport. Split off slice 122 (its P12) | 62, 80, 711, 723 | where the button lives (a new session only: an existing one cannot be pushed); customer repos that are not on GitHub; how a cloud session shows and whether it has a chat; the prompt must not be a command-line argument; Copilot's remote sync (711, 723) and both roadmaps' "Not in the series" lines |
| (after 122 works for real) Windows hosts | Slice 122 is Mac only (its P23). A Windows PC as host needs a named pipe instead of the unix socket, icacls instead of file modes, an ssh server on the PC and a PowerShell remote command. A Windows client of a Mac host is slice 149. | 1317-1327 | who runs the manual checks |
| (idea) The host's built-in browser on the client | Slice 122 switches the Browser tab off while attached (its P10). Pictures of the host's page, later with clicks and typing, so site logins can be done from the laptop | 1270-1291 | read-only first or full control; refresh rate |
