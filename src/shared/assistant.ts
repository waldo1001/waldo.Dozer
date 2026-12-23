/** Slice 152c (C2): the fixed name of the Dozer Assistant chat. Slice 210c (P18, amends decision 1732): the built-in operator is called `Dozer`. Shared by the main process and the window. */
export const ASSISTANT_TITLE = 'Dozer'

/** Slice 152d (D1): the Assistant's own in-process server, its six tools and its limits. */
export const ASSISTANT_SERVER = 'dozer-assistant'
export const ASSISTANT_ACTION_TOOLS: string[] = ['list_spaces', 'list_profiles', 'start_session', 'schedule_prompt', 'list_schedules', 'update_schedule'].map((t) => `mcp__${ASSISTANT_SERVER}__${t}`)
/** The sessions one Assistant chat may have open that it started (D3.5). */
export const ASSISTANT_MAX_OPEN = 5
/** The spaces `list_spaces` shows (D2). */
export const SPACES_MAX = 50
