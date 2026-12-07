import { describe, expect, it } from 'vitest'
import { mcpSignInNote, quoteWord } from '../src/main/sessions/mcpSignInNote'

// Slice 96a (B1, P4, P12): the note the link server instructions give every real Claude session.
describe('mcpSignInNote (slice 96a, B1)', () => {
  it('is the B1.1 text with the config dir and the account', () => {
    expect(mcpSignInNote({ configDir: '/h/.claunes/accounts/a1/claude', account: 'iFacto.Dev' })).toBe(
      'This session runs on the Claude config dir /h/.claunes/accounts/a1/claude (account iFacto.Dev), not on ~/.claude. When an MCP server needs a sign-in, tell the user to follow its row under Connectors in the right panel: a Sign in button for a server of this folder, the Copy login commands button for a server of the profile or account (never write those commands yourself: the login only applies when the registration matches the session\'s config exactly, headers included). For a server of this folder they can also run CLAUDE_CONFIG_DIR=/h/.claunes/accounts/a1/claude claude in this folder and use /mcp there. Never suggest a plain claude: it signs in to another config dir. After the sign-in, searching the server\'s tools again reconnects it.'
    )
  })

  it('a config dir with a space is plain in the first sentence and quoted in the command', () => {
    const note = mcpSignInNote({ configDir: '/h/My Home/claude', account: 'A' })
    expect(note).toContain('runs on the Claude config dir /h/My Home/claude (account A)')
    expect(note).toContain("run CLAUDE_CONFIG_DIR='/h/My Home/claude' claude in this folder")
    expect(note).not.toMatch(/[\r\n]/)
  })

  it('quoteWord leaves a safe word alone and single-quotes anything else', () => {
    expect(quoteWord('/a/b-c_d.e')).toBe('/a/b-c_d.e')
    expect(quoteWord("it's")).toBe("'it'\\''s'")
    expect(mcpSignInNote({ configDir: '/a/b-c_d.e', account: 'x' })).not.toMatch(/[\r\n]/)
  })
})
