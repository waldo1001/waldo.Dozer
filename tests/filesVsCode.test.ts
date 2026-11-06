import * as nodeFs from 'node:fs'
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ExecFileException } from 'node:child_process'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createFilesService, type FilesServiceDeps } from '../src/main/files/service'
import { openFolderInVsCode, type OpenRunner } from '../src/main/files/vscode'
import type { SessionSummary } from '../src/shared/contracts'

/**
 * Slice 47 (decisions 358-365): the VS Code launch and the service method behind the Overview tab's button. A recording runner and a recording
 * dep stand in for `/usr/bin/open`: no test starts it, and so none starts VS Code. Everything lives in a temp dir with a FAKE home and CLAUNES_HOME.
 */

const LS_FAIL = 'LSCopyApplicationURLsForBundleIdentifier() failed while trying to determine the application with bundle identifier com.microsoft.VSCode'

interface Call {
  file: string
  args: readonly string[]
  options: { env: NodeJS.ProcessEnv; timeout: number }
}

/** A runner that records its call and calls back with the given failure (or none). */
function runner(failure?: Partial<ExecFileException> & { stderr?: string }): { run: OpenRunner; calls: Call[] } {
  const calls: Call[] = []
  const run: OpenRunner = (file, args, options, callback) => {
    calls.push({ file, args, options })
    if (!failure) return callback(null, '', '')
    const { stderr = '', ...rest } = failure
    callback(Object.assign(new Error('Command failed'), rest) as ExecFileException, '', stderr)
  }
  return { run, calls }
}

describe('openFolderInVsCode', () => {
  it('resolves, and runs open -b with the bundle id and the folder', async () => {
    const { run, calls } = runner()
    await expect(openFolderInVsCode('/p', run)).resolves.toBeUndefined()
    expect(calls).toHaveLength(1)
    expect(calls[0]?.file).toBe('/usr/bin/open')
    expect(calls[0]?.args).toEqual(['-b', 'com.microsoft.VSCode', '/p'])
  })

  it('empty environment: the options are exactly an empty env and a 10 s timeout', async () => {
    process.env.CLAUNES_PROBE_SECRET = 'sekrit'
    try {
      const { run, calls } = runner()
      await openFolderInVsCode('/p', run)
      expect(calls[0]?.options).toEqual({ env: {}, timeout: 10_000 })
      expect(JSON.stringify(calls[0]?.options)).not.toContain('sekrit')
      expect(calls[0]?.options.env).not.toHaveProperty('CLAUNES_PROBE_SECRET')
    } finally {
      delete process.env.CLAUNES_PROBE_SECRET
    }
  })

  it('an unknown bundle id rejects with the not-installed text', async () => {
    const { run } = runner({ code: 1, stderr: LS_FAIL })
    await expect(openFolderInVsCode('/p', run)).rejects.toThrow(/^VS Code is not installed\.$/)
  })

  it('any other failure rejects with the generic text, without the path', async () => {
    const { run } = runner({ code: 1, stderr: 'some failure in /p' })
    const error = await openFolderInVsCode('/p', run).then(
      () => null,
      (e: Error) => e
    )
    expect(error?.message).toBe('VS Code could not be opened.')
    expect(error?.message).not.toContain('/p')
  })

  it('the timeout (killed, no stderr) rejects with the generic text', async () => {
    const { run } = runner({ killed: true, stderr: '' })
    await expect(openFolderInVsCode('/p', run)).rejects.toThrow(/^VS Code could not be opened\.$/)
  })
})

describe('FilesService.openInVsCode', () => {
  let root: string
  let home: string
  let claunesHome: string
  let opened: string[]

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-files-vscode-')))
    home = join(root, 'home')
    claunesHome = join(root, 'claunes')
    mkdirSync(home, { recursive: true })
    mkdirSync(join(claunesHome, 'accounts', 'a1', 'claude'), { recursive: true })
    opened = []
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  function service(projectPath: string, extra: Partial<FilesServiceDeps> = {}, launch = true) {
    const summary = { id: 's1', projectPath } as SessionSummary
    return createFilesService({
      manager: { list: () => [summary], loadEvents: async () => [] },
      accounts: () => [],
      home,
      claunesHome,
      shell: { openPath: async () => '', showItemInFolder: () => undefined },
      fs: nodeFs,
      watch: () => ({ close: () => undefined }),
      emit: () => undefined,
      ...(launch ? { openFolderInVsCode: async (folder: string) => void opened.push(folder) } : {}),
      ...extra
    })
  }

  it('opens the project real path, once', async () => {
    const project = join(root, 'proj')
    mkdirSync(project)
    await service(project).openInVsCode('s1')
    expect(opened).toEqual([project])
  })

  it('a project path that is a symlink opens the real path, not the link', async () => {
    const real = join(root, 'real')
    const link = join(root, 'link')
    mkdirSync(real)
    symlinkSync(real, link)
    await service(link).openInVsCode('s1')
    expect(opened).toEqual([real])
  })

  it('a project folder renamed away rejects with That folder no longer exists', async () => {
    const project = join(root, 'proj')
    mkdirSync(project)
    const svc = service(project)
    renameSync(project, join(root, 'proj-moved'))
    await expect(svc.openInVsCode('s1')).rejects.toThrow(/^That folder no longer exists$/)
    expect(opened).toEqual([])
  })

  it('a project path that is a regular file rejects with That folder no longer exists', async () => {
    const file = join(root, 'file.txt')
    writeFileSync(file, 'x')
    await expect(service(file).openInVsCode('s1')).rejects.toThrow(/^That folder no longer exists$/)
    expect(opened).toEqual([])
  })

  it('a project in a refused location rejects with not part of this session', async () => {
    const project = join(claunesHome, 'accounts', 'a1', 'claude')
    await expect(service(project).openInVsCode('s1')).rejects.toThrow('not part of this session')
    expect(opened).toEqual([])
  })

  it('a chat rejects with A chat has no files.', async () => {
    const project = join(root, 'chat')
    mkdirSync(project)
    await expect(service(project, { isChat: () => true }).openInVsCode('s1')).rejects.toThrow(/^A chat has no files\.$/)
    expect(opened).toEqual([])
  })

  it('an unknown session rejects with Unknown session', async () => {
    const project = join(root, 'proj')
    mkdirSync(project)
    await expect(service(project).openInVsCode('nope')).rejects.toThrow('Unknown session')
    expect(opened).toEqual([])
  })

  it('without the launch dep it rejects with VS Code could not be opened.', async () => {
    const project = join(root, 'proj')
    mkdirSync(project)
    await expect(service(project, {}, false).openInVsCode('s1')).rejects.toThrow(/^VS Code could not be opened\.$/)
  })
})
