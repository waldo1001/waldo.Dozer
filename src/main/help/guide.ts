import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { log } from '../platform/log'

/** Slice 152b (B3): the user guide and the changelog, read once from disk. */

export interface GuideSection {
  heading: string
  text: string
}
/** `raw` is the file as it is on disk, for `read_doc`. */
export interface GuidePage {
  id: string
  title: string
  sections: GuideSection[]
  raw: string
}
export interface Guide {
  pages: GuidePage[]
  changelog: GuidePage | null
}

/** The text before the first `## ` line is the section with heading `''`; each `## <heading>` line starts a section. */
export function parsePage(id: string, raw: string, fixedTitle?: string): GuidePage {
  const lines = raw.replace(/\r\n/g, '\n').split('\n')
  const first = lines[0] ?? ''
  const title = fixedTitle ?? (first.startsWith('# ') && first.slice(2).trim() !== '' ? first.slice(2).trim() : id)
  const sections: GuideSection[] = []
  let heading = ''
  let body: string[] = []
  const flush = (): void => {
    sections.push({ heading, text: body.join('\n').trim() })
  }
  for (const line of lines) {
    if (line.startsWith('## ')) {
      flush()
      heading = line.slice(3).trim()
      body = []
    } else body.push(line)
  }
  flush()
  return { id, title, sections, raw }
}

export function loadGuide(paths: { guideDir: string; changelogFile: string }): Guide {
  try {
    const names = readdirSync(paths.guideDir)
      .filter((name) => name.endsWith('.md'))
      .sort()
    const pages = names.map((name) => parsePage(name.slice(0, -3), readFileSync(join(paths.guideDir, name), 'utf8')))
    if (pages.length === 0) {
      log('warn', 'help', 'the guide folder holds no page', { guideDir: paths.guideDir })
      return { pages: [], changelog: null }
    }
    let changelog: GuidePage | null = null
    try {
      changelog = parsePage('changelog', readFileSync(paths.changelogFile, 'utf8'), 'What is new')
    } catch (error) {
      log('warn', 'help', 'the changelog could not be read', { changelogFile: paths.changelogFile, error: String(error) })
    }
    return { pages, changelog }
  } catch (error) {
    log('warn', 'help', 'the guide could not be read', { guideDir: paths.guideDir, error: String(error) })
    return { pages: [], changelog: null }
  }
}
