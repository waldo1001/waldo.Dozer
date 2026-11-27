import type { ClaunesApi, SessionId, TerminalRunOutput } from '../../../shared/contracts'
import type { DraftStore } from '../chat/drafts'

/**
 * Slice 94b (decisions 1089-1099): the draft a Run click's captured output becomes in the session's composer. Pure apart from
 * the subscription; nothing here is sent, logged or persisted (decision 100 P9, decision 120).
 */

export const RUN_READY_NOTICE = 'Output of the run is in the composer.'

/** The tail length the main side keeps (RUN_OUTPUT_CHARS in `src/main/terminal/runCapture.ts`). */
const OUTPUT_CHARS_TEXT = (20_000).toLocaleString('en-US')

/** A fence of backticks one longer than the longest backtick run in `texts`, at least three. */
export function runOutputFence(...texts: string[]): string {
  let longest = 0
  for (const text of texts) {
    for (const run of text.match(/`+/g) ?? []) longest = Math.max(longest, run.length)
  }
  return '`'.repeat(Math.max(3, longest + 1))
}

function statusLine(o: TerminalRunOutput): string {
  if (o.end === 'ended') return `Exit code: ${o.exitCode ?? 0}`
  if (o.end === 'running') return 'The command was still running after 2 minutes.'
  return 'The shell ended before the command finished.'
}

function outputHeading(o: TerminalRunOutput): string {
  if (o.cutChars <= 0) return 'Output:'
  const cut = o.cutChars.toLocaleString('en-US')
  return `Output (last ${OUTPUT_CHARS_TEXT} characters, ${o.cutKnown ? '' : 'more than '}${cut} cut):`
}

export function runOutputDraftText(o: TerminalRunOutput): string {
  const fence = runOutputFence(o.command, o.output)
  const lines = ['I ran this in the terminal:', '', `${fence}bash`, o.command, fence, '', statusLine(o), '']
  if (o.output === '') {
    lines.push('No output.')
  } else {
    lines.push(outputHeading(o), '', `${fence}text`, o.output, fence)
  }
  return lines.join('\n')
}

/** P5: a composer that already holds text gets the draft after a blank line. */
export function appendRunDraft(store: DraftStore, sessionId: SessionId, draft: string): void {
  const now = store.get(sessionId).text
  store.setText(sessionId, now === '' ? draft : `${now}\n\n${draft}`)
}

/** B4.1: one listener for the whole app, so a draft lands while another session is on screen. Returns the unsubscribe. */
export function installRunOutputDrafts(api: Pick<ClaunesApi, 'on'>, store: DraftStore): () => void {
  return api.on('terminal:runOutput', (o) => appendRunDraft(store, o.sessionId, runOutputDraftText(o)))
}
