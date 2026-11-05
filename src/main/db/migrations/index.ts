import type { Migration } from '../migrate'
import { migration001 } from './001_initial'
import { migration002 } from './002_archive_fts'

/** Strictly increasing by version. Slice 10 added `002_archive_fts.ts` here. */
export const ALL_MIGRATIONS: readonly Migration[] = [
  migration001,
  migration002
]
