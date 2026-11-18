import { sessionLinkOf } from '../../shared/sessionLinks'
import { describeCron } from './cron'
import { formatSlot } from './format'

/** Slice 88b (B6.2, P26): the three lines in front of the prompt of every scheduled run. */
export function runHeader(a: { name: string; cron: string; slotAt: Date; previousRunId: string | null }): string {
  return [
    `[Claunes] Scheduled run of "${a.name}" (${describeCron(a.cron)}), ${formatSlot(a.slotAt)}`,
    a.previousRunId === null ? 'This is the first run.' : `Previous run: ${sessionLinkOf(a.previousRunId)}`,
    'When you are done, call report_run: news false when nothing changed since the previous run, otherwise news true with a one-line summary.'
  ].join('\n')
}
