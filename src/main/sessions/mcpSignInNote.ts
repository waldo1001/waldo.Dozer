/** Slice 96a (B1, P4, P12): the note every real Claude session gets in the instructions of its link server, so the model never points to a plain `claude`. */

export type SignInNote = { configDir: string; account: string }

/** Same rule as `shellQuote` in `src/renderer/src/accounts/extensions.ts` (main must not import the renderer). */
export function quoteWord(value: string): string {
  return /^[A-Za-z0-9_./:@%+=,-]+$/.test(value) ? value : `'${value.replace(/'/g, "'\\''")}'`
}

/** One line, no line breaks. The config dir is shown as is; in the command it is quoted for a shell. */
export function mcpSignInNote(note: SignInNote): string {
  return `This session runs on the Claude config dir ${note.configDir} (account ${note.account}), not on ~/.claude. When an MCP server needs a sign-in, tell the user to follow its row under Connectors in the right panel: a Sign in button for a server of this folder, the Copy login commands button for a server of the profile or account (never write those commands yourself: the login only applies when the registration matches the session's config exactly, headers included). For a server of this folder they can also run CLAUDE_CONFIG_DIR=${quoteWord(note.configDir)} claude in this folder and use /mcp there. Never suggest a plain claude: it signs in to another config dir. After the sign-in, searching the server's tools again reconnects it.`
}
