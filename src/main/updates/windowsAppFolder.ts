import { win32 } from 'node:path'
import { isTestCopy } from '../../shared/testCopy'

/** Slice 130 B2: the top-level entries of a packaged Windows copy (probe 1). Anything else in the folder keeps it from updating (P3). */
export const WINDOWS_APP_ENTRIES: readonly string[] = [
  'Claunes Agents.exe',
  // Slice 190e (P15): from 1.0.0 the program is Dozer.exe in the folder the user already had.
  'Dozer.exe',
  'LICENSE.electron.txt',
  'LICENSES.chromium.html',
  'chrome_100_percent.pak',
  'chrome_200_percent.pak',
  'd3dcompiler_47.dll',
  'dxcompiler.dll',
  'electron_wer.dll',
  'ffmpeg.dll',
  'icudtl.dat',
  'locales',
  'resources',
  'resources.pak',
  'snapshot_blob.bin',
  'v8_context_snapshot.bin',
  'version',
  'vk_swiftshader.dll',
  'vk_swiftshader_icd.json',
  'vulkan-1.dll'
]

export type WindowsUpdateRefusal = { reason: 'unpackaged' | 'test' | 'arch' | 'build' | 'location' | 'foreign'; detail?: string }

/** Our own builds: the leaf of the folder is `win-unpacked` (builds\<stamp>, builds\release, dist). */
export function isWindowsBuildFolder(dir: string): boolean {
  return win32.basename(dir).toLowerCase() === 'win-unpacked'
}

/** Slice 130 B1: why this copy may not update itself, or null. The first matching check wins. */
export function windowsUpdateRefusal(input: { isPackaged: boolean; exePath: string; env: NodeJS.ProcessEnv; arch: string; entries: string[] | null }): WindowsUpdateRefusal | null {
  const dir = win32.dirname(win32.normalize(input.exePath))
  if (!input.isPackaged) return { reason: 'unpackaged' }
  if (isTestCopy(input.env)) return { reason: 'test' }
  if (input.arch !== 'x64') return { reason: 'arch', detail: input.arch }
  if (isWindowsBuildFolder(dir)) return { reason: 'build' }
  const root = win32.parse(dir).root
  if (dir.startsWith('\\\\') || root === dir || root === `${dir}\\`) return { reason: 'location' }
  if (input.entries === null) return { reason: 'location' }
  const known = new Set(WINDOWS_APP_ENTRIES.map((name) => name.toLowerCase()))
  const foreign = input.entries.filter((name) => !known.has(name.toLowerCase())).sort((a, b) => (a < b ? -1 : 1))
  if (foreign.length > 0) return { reason: 'foreign', detail: foreign[0]! }
  return null
}
