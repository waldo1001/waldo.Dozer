import type { CommandGroup } from '../../../../shared/slashCommands'
import { codexGroups } from '../codex/codexSkillsMenu'

/** Slice 82c (B7.2): the `/` menu groups of a session. A Copilot pick inserts `/<name> `, so only the grouping is shared with Codex. */

/**
 * The groups the menu shows: the skill groups (Your, Project, Copilot or Codex skills) when the session is Codex or any matched row carries
 * a `group`, else `matched` unchanged (a Claude menu, where no row has a group).
 */
export function menuGroups(matched: readonly CommandGroup[], codex: boolean): CommandGroup[] {
  if (codex || matched.some((group) => group.rows.some((row) => row.group !== undefined && row.group !== ''))) return codexGroups(matched)
  return [...matched]
}
