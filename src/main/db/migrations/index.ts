import type { Migration } from '../migrate'
import { migration001 } from './001_initial'

/** Strictly increasing by version. Slice 10 appends `002_archive_fts.ts` here. */
export const ALL_MIGRATIONS: readonly Migration[] = [
  migration001
  // slice 10: migration002
]
