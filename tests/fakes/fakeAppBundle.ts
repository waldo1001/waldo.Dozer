import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

function sh(cmd: string, args: string[]): string {
  const r = spawnSync(cmd, args, { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed: ${r.stderr}`)
  return r.stdout
}

export interface FakeBundle {
  app: string
  zip: string
  sha: string
}

export type FakeName = 'Claunes Agents' | 'Dozer'
const BUNDLE_IDS: Record<FakeName, string> = { 'Claunes Agents': 'be.waldo.claunes.agents', Dozer: 'be.waldo.dozer' }
const ZIP_STEMS: Record<FakeName, string> = { 'Claunes Agents': 'waldo.Claunes.Agents', Dozer: 'waldo.Dozer' }

/**
 * A minimal ad-hoc signed `<name>.app` (its executable is a script that sleeps) under `dir`, with no zip. The name is the old one by default
 * (the bridge tests of slice 190b); `'Dozer'` is the app from version 1.0.0 (slice 190e: scripts/deploy.sh).
 */
export function writeFakeApp(dir: string, version: string, name: FakeName = 'Claunes Agents'): string {
  const app = join(dir, `${name}.app`)
  mkdirSync(join(app, 'Contents/MacOS'), { recursive: true })
  writeFileSync(
    join(app, 'Contents/Info.plist'),
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>${name}</string>
<key>CFBundleIdentifier</key><string>${BUNDLE_IDS[name]}</string>
<key>CFBundleName</key><string>${name}</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>${version}</string>
<key>CFBundleVersion</key><string>${version}</string>
</dict></plist>
`
  )
  const exe = join(app, `Contents/MacOS/${name}`)
  writeFileSync(exe, '#!/bin/zsh\nsleep 30\n')
  chmodSync(exe, 0o755)
  sh('codesign', ['--force', '--deep', '--sign', '-', app])
  return app
}

/** The fake app zipped like a release (`ditto --keepParent`) with a `<zip>.sha256` beside it. */
export function writeFakeRelease(dir: string, version: string, name: FakeName = 'Claunes Agents'): FakeBundle {
  const src = join(dir, 'src')
  mkdirSync(src, { recursive: true })
  const app = writeFakeApp(src, version, name)
  const zip = join(dir, `${ZIP_STEMS[name]}-${version}.zip`)
  sh('ditto', ['-c', '-k', '--keepParent', app, zip])
  const sum = sh('shasum', ['-a', '256', zip]).split(/\s+/)[0]
  const sha = `${zip}.sha256`
  writeFileSync(sha, `${sum}  ${ZIP_STEMS[name]}-${version}.zip\n`)
  return { app, zip, sha }
}
