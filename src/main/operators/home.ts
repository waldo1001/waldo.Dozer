import { chmodSync, mkdirSync, realpathSync } from 'node:fs'
import { isAbsolute, relative, sep } from 'node:path'
import type { Operator, OperatorId } from '../../shared/contracts'
import { homeKeyOf, operatorOfPath } from '../../shared/operators'
import { paths } from '../platform/paths'

/**
 * Slice 210 (B2.5): the folder Dozer keeps for an operator, `<DOZER_HOME>/operators/<id>/`, made 0700 (recursive) and returned as its real
 * path: the CLI writes the resolved cwd into its transcripts and the archive indexes that value. Dozer writes nothing into it.
 */
export function makeHome(id: OperatorId, env: NodeJS.ProcessEnv = process.env): string {
  const folder = paths.operatorDir(id, env)
  mkdirSync(paths.operatorsDir(env), { recursive: true, mode: 0o700 })
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  if (process.platform !== 'win32') chmodSync(folder, 0o700)
  return realpathSync(folder)
}

/** True for `path` equal to or inside `folder`. */
export function isInside(folder: string, path: string): boolean {
  const rel = relative(folder, path)
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

/**
 * B4.1, B4.3: a folder is an operator's, so never a space, when a live operator has it (a worktree of it too), or when it is the operators folder
 * of Dozer or inside it, whatever the operator's state. An `'existing'` folder of a removed operator is a space again (P8).
 */
export function isOperatorHomePath(operators: readonly Pick<Operator, 'homePath' | 'removedAt'>[], path: string, operatorsDir: string): boolean {
  if (operatorOfPath(operators, path) !== undefined) return true
  return isInside(operatorsDir, homeKeyOf(path))
}
