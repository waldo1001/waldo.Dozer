/** One line shown on a collapsed tool card, and in Markdown exports. Pure; shared by the chat (renderer) and the export (main). */
const BASH_LIMIT = 60

function str(input: Record<string, unknown>, key: string): string | null {
  const value = input[key]
  return typeof value === 'string' && value.length > 0 ? value : null
}

function truncate(text: string, limit: number): string {
  return text.length > limit ? text.slice(0, limit) + '…' : text
}

/** Text on one line, trimmed and cut at 60 characters. */
export function flattenAndCut(text: string): string {
  return truncate(text.replace(/\s*\n\s*/g, ' ').trim(), BASH_LIMIT)
}

/** The first non-empty string value of the input, flattened and cut; '' without one. */
export function firstStringInput(input: Record<string, unknown>): string {
  for (const value of Object.values(input)) {
    if (typeof value === 'string' && value.length > 0) return flattenAndCut(value)
  }
  return ''
}

export function toolSummary(name: string, input: Record<string, unknown>): string {
  if (name.startsWith('mcp__')) {
    const rest = name.slice('mcp__'.length)
    const cut = rest.indexOf('__')
    return cut > 0 ? `${rest.slice(0, cut)}: ${rest.slice(cut + 2)}` : rest
  }
  switch (name) {
    case 'Bash': {
      const command = str(input, 'command')
      return command ? flattenAndCut(command) : ''
    }
    case 'Read':
    case 'Edit':
    case 'Write':
    case 'MultiEdit':
      return str(input, 'file_path') ?? ''
    case 'NotebookEdit':
      return str(input, 'notebook_path') ?? ''
    case 'Agent':
    case 'Task':
      return str(input, 'description') ?? str(input, 'subagent_type') ?? ''
    case 'Grep':
    case 'Glob':
      return str(input, 'pattern') ?? ''
    case 'WebFetch':
      return str(input, 'url') ?? ''
    case 'WebSearch':
      return str(input, 'query') ?? ''
    default:
      return firstStringInput(input)
  }
}
