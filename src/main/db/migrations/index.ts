import type { Migration } from '../migrate'
import { migration001 } from './001_initial'
import { migration002 } from './002_archive_fts'
import { migration003 } from './003_session_account'
import { migration004 } from './004_account_backfill'
import { migration005 } from './005_session_started'
import { migration006 } from './006_project_spaces'
import { migration007 } from './007_project_default_profile'
import { migration008 } from './008_session_handover'
import { migration009 } from './009_session_links'
import { migration010 } from './010_session_parent'
import { migration011 } from './011_codex_session'
import { migration012 } from './012_copilot_session'
import { migration013 } from './013_schedules'
import { migration014 } from './014_space_removal'
import { migration015 } from './015_session_tokens'
import { migration016 } from './016_space_favorite'
import { migration017 } from './017_space_remote_folder'
import { migration018 } from './018_session_assistant'
import { migration019 } from './019_session_states'
import { migration020 } from './020_session_linked_from'
import { migration021 } from './021_dozer'
import { migration022 } from './022_schedule_provider_mode'
import { migration023 } from './023_schedule_operator'

/** Strictly increasing by version. Slice 10 added `002_archive_fts.ts` here. */
export const ALL_MIGRATIONS: readonly Migration[] = [
  migration001,
  migration002,
  migration003,
  migration004,
  migration005,
  migration006,
  migration007,
  migration008,
  migration009,
  migration010,
  migration011,
  migration012,
  migration013,
  migration014,
  migration015,
  migration016,
  migration017,
  migration018,
  migration019,
  migration020,
  migration021,
  migration022,
  migration023
]
