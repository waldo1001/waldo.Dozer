/** Slice 152b (B5): the names and limits of the `claunes-help` server, shared by the main process, the tests and the dev fake SDK. */

export const HELP_SERVER = 'claunes-help'
export const HELP_TOOLS = ['mcp__claunes-help__search_docs', 'mcp__claunes-help__read_doc', 'mcp__claunes-help__whats_new'] as const
/** At most this many hits of `search_docs`. */
export const SEARCH_MAX = 5
/** The excerpt of a hit, in characters (the `…` marks come on top). */
export const EXCERPT_MAX = 300
/** The query of `search_docs`, in characters (1 to this). */
export const QUERY_MAX = 200
/** What `read_doc` returns at most, in characters. */
export const READ_MAX = 20_000
/** The version sections of one `whats_new` answer. */
export const WHATS_NEW_MAX = 10
