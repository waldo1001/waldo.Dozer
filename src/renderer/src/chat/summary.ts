const BASH_LIMIT = 60

function str(input: Record<string, unknown>, key: string): string | null {
  const value = input[key]
  return typeof value === 'string' && value.length > 0 ? value : null
}

function truncate(text: string, limit: number): string {
  return text.length > limit ? text.slice(0, limit) + '…' : text
}

/** One line shown on a collapsed tool card. Pure. */
export function toolSummary(name: string, input: Record<string, unknown>): string {
  if (name.startsWith('mcp__')) {
    const rest = name.slice('mcp__'.length)
    const cut = rest.indexOf('__')
    return cut > 0 ? `${rest.slice(0, cut)}: ${rest.slice(cut + 2)}` : rest
  }
  switch (name) {
    case 'Bash': {
      const command = str(input, 'command')
      return command ? truncate(command.replace(/\s*\n\s*/g, ' ').trim(), BASH_LIMIT) : ''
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
    default: {
      for (const value of Object.values(input)) {
        if (typeof value === 'string' && value.length > 0) return truncate(value.replace(/\s*\n\s*/g, ' ').trim(), BASH_LIMIT)
      }
      return ''
    }
  }
}

export interface EditPair {
  before: string
  after: string
}

/** Before/after text of Edit, MultiEdit and Write, for the two-column block on a tool card (real diffs are phase 6). */
export function editPairs(name: string, input: Record<string, unknown>): EditPair[] {
  if (name === 'Edit') {
    const before = input['old_string']
    const after = input['new_string']
    return typeof before === 'string' && typeof after === 'string' ? [{ before, after }] : []
  }
  if (name === 'Write') {
    const content = input['content']
    return typeof content === 'string' ? [{ before: '', after: content }] : []
  }
  if (name === 'MultiEdit') {
    const edits = input['edits']
    if (!Array.isArray(edits)) return []
    const pairs: EditPair[] = []
    for (const edit of edits) {
      const record = edit as Record<string, unknown> | null
      if (record && typeof record['old_string'] === 'string' && typeof record['new_string'] === 'string') {
        pairs.push({ before: record['old_string'], after: record['new_string'] })
      }
    }
    return pairs
  }
  return []
}
