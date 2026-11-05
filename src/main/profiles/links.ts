import { lstatSync, mkdirSync, readlinkSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SHARED_ITEMS, type SharedItem } from '../../shared/contracts'

export type PathKind = 'missing' | 'symlink' | 'real'

export interface LinkAction {
  kind: 'link' | 'unlink' | 'keep' | 'conflict'
  item: SharedItem
  path: string
  target?: string
  /** The item does not exist in the source yet: create it empty there first, so the link is never dangling. */
  createSource?: 'dir' | 'file' | 'json'
}

export interface LinkResult {
  action: LinkAction
  outcome: 'linked' | 'unlinked' | 'kept' | 'conflict' | 'skipped'
  reason?: string
}

/** What sits at a path, without following symlinks (a dangling link is a symlink, not missing). */
export function inspectPath(path: string): PathKind {
  try {
    return lstatSync(path).isSymbolicLink() ? 'symlink' : 'real'
  } catch {
    return 'missing'
  }
}

export const readLinkTarget = (path: string): string | undefined => {
  try {
    return readlinkSync(path)
  } catch {
    return undefined
  }
}

const SOURCE_KIND: Record<SharedItem, NonNullable<LinkAction['createSource']>> = {
  skills: 'dir',
  agents: 'dir',
  commands: 'dir',
  plugins: 'dir',
  'CLAUDE.md': 'file',
  'settings.json': 'json'
}

/**
 * Pure planning (decision 11). For every shared item: link it when wanted, unlink our symlink when not wanted,
 * report a real file or folder in the way as a conflict. Nothing here touches the disk.
 * `readLink` lets the plan notice a symlink that points at a different source and relink it.
 */
export function planLinks(
  configDir: string,
  sourceDir: string | null,
  items: SharedItem[],
  existing: (path: string) => PathKind,
  readLink?: (path: string) => string | undefined
): LinkAction[] {
  const actions: LinkAction[] = []
  for (const item of SHARED_ITEMS) {
    const path = join(configDir, item)
    const kind = existing(path)
    if (sourceDir === null || !items.includes(item)) {
      if (kind === 'symlink') actions.push({ kind: 'unlink', item, path })
      continue
    }
    const target = join(sourceDir, item)
    const link = (): LinkAction => {
      const action: LinkAction = { kind: 'link', item, path, target }
      if (existing(target) === 'missing') action.createSource = SOURCE_KIND[item]
      return action
    }
    if (kind === 'missing') actions.push(link())
    else if (kind === 'real') actions.push({ kind: 'conflict', item, path, target })
    else if (readLink && readLink(path) !== target) actions.push({ kind: 'unlink', item, path }, link())
    else actions.push({ kind: 'keep', item, path, target })
  }
  return actions
}

/**
 * Executes a plan. It only ever creates symlinks, removes symlinks, and creates missing items EMPTY in the source.
 * It never deletes or replaces a real file or folder; anything unexpected is reported as `skipped`.
 */
export function applyLinks(actions: LinkAction[]): LinkResult[] {
  return actions.map((action) => {
    try {
      return applyOne(action)
    } catch (error) {
      return { action, outcome: 'skipped', reason: error instanceof Error ? error.message : String(error) }
    }
  })
}

function applyOne(action: LinkAction): LinkResult {
  switch (action.kind) {
    case 'keep':
      return { action, outcome: 'kept' }
    case 'conflict':
      return { action, outcome: 'conflict', reason: 'A real file or folder is already there; it was left alone.' }
    case 'unlink': {
      const kind = inspectPath(action.path)
      if (kind === 'symlink') {
        unlinkSync(action.path)
        return { action, outcome: 'unlinked' }
      }
      return { action, outcome: 'skipped', reason: kind === 'real' ? 'Not a symlink; left alone.' : 'Nothing to unlink.' }
    }
    case 'link': {
      if (!action.target) return { action, outcome: 'skipped', reason: 'No target.' }
      if (inspectPath(action.path) !== 'missing') return { action, outcome: 'skipped', reason: 'Something is already there; left alone.' }
      if (action.createSource) createEmpty(action.target, action.createSource)
      symlinkSync(action.target, action.path)
      return { action, outcome: 'linked' }
    }
  }
}

function createEmpty(path: string, kind: NonNullable<LinkAction['createSource']>): void {
  if (inspectPath(path) !== 'missing') return
  if (kind === 'dir') mkdirSync(path, { recursive: true })
  else writeFileSync(path, kind === 'json' ? '{}\n' : '', { flag: 'wx' })
}
