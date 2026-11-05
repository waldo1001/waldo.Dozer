# After the MVP

Not specified yet on purpose: the week of use decides the order and the details. Each becomes a slice spec in this
folder before anyone builds it, written the same way as 01 to 12, after a short grill with waldo on the open points.

| Slice | Scope from the kickoff spec | Decisions | Open points to grill |
|---|---|---|---|
| 13 Retrospectives | select sessions → new session under the sessions' profile with condensed transcripts and the retro prompt; notes as Markdown in `~/.claunes/retros`, linked in `retros`/`retro_sessions` | 34, 35 | condensation size limit, prompt wording, where suggestions for CLAUDE.md go |
| 14 Diffs and slash commands | real unified diffs for Edit/Write cards; `supportedCommands()` in the composer with `/` completion | 36 | which commands make sense outside a terminal |
| 15 Settings and logs | settings screen for notification rules, sounds, shortcuts; in-app viewer of `~/.claunes/logs` | 23, 26 | none known |
| 16 Launch Claude Desktop | per profile "Launch Claude Desktop as <Claune>" calling the installed `claunes launch <name>` CLI from waldo.Claunes; mapping profile ↔ Claune by name | 37 | what to show when the Swift app is not installed |
