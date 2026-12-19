# Archive

The Archive keeps a copy of every session and lets you search all of them.

## What it is

Dozer copies the conversation files of every account into its own archive, byte for byte, and never deletes anything from them. The **Archive** (the row at the bottom of the sidebar) is a search over all archived sessions: from every account and profile, and from before you used Dozer. It also holds sessions of Codex and GitHub Copilot accounts.

Each result shows the title, profile, project, date and a snippet with the match highlighted. The right side replays the session read-only.

Known secret patterns (API keys, tokens, passwords in URLs) are masked in the search index. The copies themselves stay exactly as they were written.

## How to use it

1. Click **Archive** at the bottom of the sidebar. A calm line at the top says `Importing 120 of 3,477` while the first import runs in the background.
2. Type in the search field (`Search every session, tool output included`). Use the filters **Account**, **Profile**, **Project** and the **From date** and **To date** fields to narrow the list.
3. Click a result to replay it. Sub-agent and tool-result files are archived but not searched.
4. To continue it, type a message in the box above the replay and press **Resume**. **Resume** runs under the account the session was written on, with the profile of the hit (or, for an imported session, the first profile on that account). A session that Dozer already knows shows **Open session** instead.
5. Press **Export Markdown** to save the conversation as a file with `## You` and `## Claude` sections. Tool calls are collapsed. The export is not redacted and can contain secrets from tool output, so the confirmation warns you. The file is written readable only by you.

A chat shows `Chat` as its folder, and resumes as a chat on its account.

## Limits

- Resume is disabled, with the reason, when Claude Code no longer has the transcript, when the account is deleted, when no profile uses it, or when the history comes from your own `~/.claude` folder.
- One tool result is cut at 50,000 characters in the replay, and a replay shows at most 20,000 events. The export has no cut.
- A transcript that was rewritten shrinks into a second version of the file; the old copy stays.
- Files of sessions older than 24 hours are compressed, after a check that the compressed copy matches. This is the only thing Dozer deletes: a plain copy it just verified.
- A Copilot session can only resume while its files are still in the account's folder; otherwise **Resume** is disabled and a note says `Copilot no longer has this session (its folder was deleted). The archive copy is read-only.`

## Tips

### Find that conversation about the error

1. Open **Archive** and type a word from the error message, for example `ECONNREFUSED`.
2. Narrow it with **Project** and the date fields.
3. Click the hit, read the end of the session, then resume with:

```
Continue from here. Summarize what we found and what is still open, then fix the first open item.
```

### Hand a conversation to a colleague

Press **Export Markdown** on the session, read the file for anything secret, and share it. Remove tokens and passwords from it first: the export is a faithful copy.
