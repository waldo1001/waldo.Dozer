import { sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { planLinks as planLinksRaw } from '../src/main/profiles/links'

type Kind = 'missing' | 'symlink' | 'real'
// planLinks joins with the platform separator; the expectations are posix-style, so paths are compared with '/' (a no-op off Windows)
const slash = (p: string): string => p.replaceAll(sep, '/')
const native = (p: string | undefined): string | undefined => p?.replaceAll('/', sep)
const planLinks = (...args: Parameters<typeof planLinksRaw>): ReturnType<typeof planLinksRaw> => {
  const [configDir, sourceDir, items, existing, readLink] = args
  const actions = planLinksRaw(configDir, sourceDir, items, (p) => existing(slash(p)), readLink && ((p) => native(readLink(slash(p)))))
  return actions.map((a) => ({ ...a, path: slash(a.path), ...('target' in a ? { target: slash(String((a as { target?: string }).target)) } : {}) }) as typeof a)
}
const fs = (map: Record<string, Kind>) => (p: string): Kind => map[p] ?? 'missing'

describe('planLinks', () => {
  it('links every requested item into a fresh dir, pointing into the source', () => {
    const actions = planLinks('/c', '/s', ['skills', 'CLAUDE.md'], fs({ '/s/skills': 'real', '/s/CLAUDE.md': 'real' }))
    expect(actions).toEqual([
      { kind: 'link', item: 'skills', path: '/c/skills', target: '/s/skills' },
      { kind: 'link', item: 'CLAUDE.md', path: '/c/CLAUDE.md', target: '/s/CLAUDE.md' }
    ])
  })

  it('reports an existing real folder as a conflict and never plans a replacement', () => {
    const actions = planLinks('/c', '/s', ['skills'], fs({ '/c/skills': 'real', '/s/skills': 'real' }))
    expect(actions).toEqual([{ kind: 'conflict', item: 'skills', path: '/c/skills', target: '/s/skills' }])
  })

  it('keeps a symlink that already points at the source', () => {
    const actions = planLinks('/c', '/s', ['skills'], fs({ '/c/skills': 'symlink', '/s/skills': 'real' }), () => '/s/skills')
    expect(actions).toEqual([{ kind: 'keep', item: 'skills', path: '/c/skills', target: '/s/skills' }])
  })

  it('relinks a symlink that points at a different source', () => {
    const actions = planLinks('/c', '/s', ['skills'], fs({ '/c/skills': 'symlink', '/s/skills': 'real' }), () => '/old/skills')
    expect(actions.map((a) => a.kind)).toEqual(['unlink', 'link'])
  })

  it('with a null source unlinks symlinks of shared items only', () => {
    const actions = planLinks(
      '/c',
      null,
      ['skills'],
      fs({ '/c/skills': 'symlink', '/c/agents': 'real', '/c/commands': 'missing', '/c/settings.json': 'symlink', '/c/.credentials.json': 'symlink' })
    )
    expect(actions).toEqual([
      { kind: 'unlink', item: 'skills', path: '/c/skills' },
      { kind: 'unlink', item: 'settings.json', path: '/c/settings.json' }
    ])
  })

  it('unlinks a symlink of an item that is no longer selected, leaves real ones alone', () => {
    const actions = planLinks('/c', '/s', ['skills'], fs({ '/c/skills': 'symlink', '/c/agents': 'symlink', '/c/commands': 'real', '/s/skills': 'real' }), (p) => (p === '/c/skills' ? '/s/skills' : '/s/agents'))
    expect(actions).toEqual([
      { kind: 'keep', item: 'skills', path: '/c/skills', target: '/s/skills' },
      { kind: 'unlink', item: 'agents', path: '/c/agents' }
    ])
  })

  it('marks an item missing in the source to be created empty there, so the link is never dangling', () => {
    const actions = planLinks('/c', '/s', ['agents', 'CLAUDE.md', 'settings.json'], fs({}))
    expect(actions).toEqual([
      { kind: 'link', item: 'agents', path: '/c/agents', target: '/s/agents', createSource: 'dir' },
      { kind: 'link', item: 'CLAUDE.md', path: '/c/CLAUDE.md', target: '/s/CLAUDE.md', createSource: 'file' },
      { kind: 'link', item: 'settings.json', path: '/c/settings.json', target: '/s/settings.json', createSource: 'json' }
    ])
  })

  it('treats plugins as one whole folder link', () => {
    const [a, ...rest] = planLinks('/c', '/s', ['plugins'], fs({ '/s/plugins': 'real' }))
    expect(rest).toEqual([])
    expect(a).toEqual({ kind: 'link', item: 'plugins', path: '/c/plugins', target: '/s/plugins' })
  })

  it('never plans anything for login data', () => {
    const all = planLinks('/c', '/s', ['skills', 'agents', 'commands', 'CLAUDE.md', 'plugins', 'settings.json'], fs({}))
    expect(all.map((a) => a.path).some((p) => /credentials|\.claude\.json|projects|file-history|plans|sessions/.test(p))).toBe(false)
  })
})
