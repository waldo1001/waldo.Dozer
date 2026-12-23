import type { Operator } from './contracts'

/** Slice 210 (B1.3, B2, B3.2, P11, P13): what every side shares about operators. */
export const OPERATOR_NAME_MAX = 40
export const INSTRUCTIONS_MAX = 20_000
/** The fixed built-in operator: no own operator can take this name (P11). */
export const BUILT_IN_NAME = 'Dozer'

const WORKTREES = ['/.claude/worktrees/', '\\.claude\\worktrees\\']

/**
 * B1.3: the folder an operator's sessions are keyed by. Trailing separators go and a Claude worktree belongs to its repo; handles both
 * separators (local paths can be Windows). Same rule as `spaceKeyOf` in `src/renderer/src/schedules/groups.ts`.
 */
export function homeKeyOf(path: string): string {
  let key = path
  while (key.length > 1 && (key.endsWith('/') || key.endsWith('\\'))) key = key.slice(0, -1)
  for (const marker of WORKTREES) {
    const i = key.indexOf(marker)
    if (i > 0) return key.slice(0, i)
  }
  return key
}

/** B1.3: the first operator that is not removed and whose folder is the key of `path`. A session belongs to an operator by its folder alone (P5). */
export function operatorOfPath<T extends Pick<Operator, 'homePath' | 'removedAt'>>(operators: readonly T[], path: string): T | undefined {
  const key = homeKeyOf(path)
  return operators.find((o) => o.removedAt === null && o.homePath === key)
}

/** B3.2 (P19): what is appended to Claude Code's own system prompt in a session of an operator's folder: the name line, then the instructions as typed. */
export function operatorAppend(op: Pick<Operator, 'name' | 'instructions'>): string {
  const line = `You are ${op.name}, an operator in Dozer: a personal assistant of the user.`
  return op.instructions.trim() === '' ? line : `${line}\n\n${op.instructions}`
}

/** Slice 211 (B1.1): a record without `keepMemory` reads as `homeKind === 'dozer'`. */
export function keepsMemory(op: Pick<Operator, 'homeKind' | 'keepMemory'>): boolean {
  return op.keepMemory ?? op.homeKind === 'dozer'
}
