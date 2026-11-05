import { toolSummary } from '../../../shared/toolSummary'

export { toolSummary }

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
