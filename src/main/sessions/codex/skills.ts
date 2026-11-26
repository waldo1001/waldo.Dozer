import { sep } from 'node:path'
import type { CommandRow } from '../../../shared/contracts'

/**
 * Slice 73a, B5 (P3): the skills Codex reports (`skills/list`, CODEX-FACTS X-4: `{ data: [{ cwd, skills, errors }] }`, each skill with `name`,
 * `description`, `path` (the `SKILL.md`), `scope`, `enabled`) as rows of the `/` menu, and the `$name` inputs of a message.
 */
export const GROUP_YOURS = 'Your skills'
export const GROUP_PROJECT = 'Project skills'
export const GROUP_CODEX = 'Codex skills'
const GROUP_ORDER = [GROUP_YOURS, GROUP_PROJECT, GROUP_CODEX]

export interface SkillRef {
  name: string
  path: string
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** The enabled skills of a `skills/list` answer, once each by name (the first wins), in the order Codex gave them. */
export function enabledSkills(data: unknown): Array<SkillRef & { description: string }> {
  const entries = isObject(data) && Array.isArray(data['data']) ? data['data'] : []
  const seen = new Set<string>()
  const result: Array<SkillRef & { description: string }> = []
  for (const entry of entries) {
    const skills = isObject(entry) && Array.isArray(entry['skills']) ? entry['skills'] : []
    for (const skill of skills) {
      if (!isObject(skill) || skill['enabled'] === false) continue
      const { name, path } = skill
      if (typeof name !== 'string' || name === '' || typeof path !== 'string' || seen.has(name)) continue
      seen.add(name)
      result.push({ name, path, description: typeof skill['description'] === 'string' ? skill['description'] : '' })
    }
  }
  return result
}

// On Windows the separator is a backslash and volumes are case-insensitive; Codex may report either spelling. POSIX compares exactly as before.
const norm = (p: string): string => (sep === '\\' ? p.replaceAll('\\', '/').toLowerCase() : p)
const under = (path: string, root: string): boolean => {
  const r = norm(root)
  const base = r.endsWith('/') ? r : r + '/'
  return norm(path).startsWith(base)
}

export function skillRows(data: unknown, roots: { user: string[]; system: string }): CommandRow[] {
  const groupOf = (path: string): string => (roots.user.some((root) => under(path, root)) ? GROUP_YOURS : under(path, roots.system) ? GROUP_CODEX : GROUP_PROJECT)
  return enabledSkills(data)
    .map((skill) => ({ name: skill.name, description: skill.description, argumentHint: '', builtin: false, aliases: [] as string[], group: groupOf(skill.path) }))
    .sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}

/** B5.3: one input item per distinct listed skill whose `$name` the text holds (a longer word is not its prefix); other names stay text. */
export function skillInputs(text: string, skills: ReadonlyArray<SkillRef>): Array<{ type: 'skill'; name: string; path: string }> {
  const holds = (name: string): boolean => {
    const needle = `$${name}`
    for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + 1)) {
      if (!/[A-Za-z0-9_-]/.test(text[at + needle.length] ?? '')) return true
    }
    return false
  }
  const items: Array<{ type: 'skill'; name: string; path: string }> = []
  const given = new Set<string>()
  for (const skill of skills) {
    if (given.has(skill.name) || !holds(skill.name)) continue
    given.add(skill.name)
    items.push({ type: 'skill', name: skill.name, path: skill.path })
  }
  return items
}
