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

/** A minimal ad-hoc signed `Claunes Agents.app` (its executable is a script that sleeps) under `dir`, with no zip. */
export function writeFakeApp(dir: string, version: string): string {
  const app = join(dir, 'Claunes Agents.app')
  mkdirSync(join(app, 'Contents/MacOS'), { recursive: true })
  writeFileSync(
    join(app, 'Contents/Info.plist'),
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>Claunes Agents</string>
<key>CFBundleIdentifier</key><string>be.waldo.claunes.agents</string>
<key>CFBundleName</key><string>Claunes Agents</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>${version}</string>
<key>CFBundleVersion</key><string>${version}</string>
</dict></plist>
`
  )
  const exe = join(app, 'Contents/MacOS/Claunes Agents')
  writeFileSync(exe, '#!/bin/zsh\nsleep 30\n')
  chmodSync(exe, 0o755)
  sh('codesign', ['--force', '--deep', '--sign', '-', app])
  return app
}

/** The fake app zipped like a release (`ditto --keepParent`) with a `<zip>.sha256` beside it. */
export function writeFakeRelease(dir: string, version: string): FakeBundle {
  const src = join(dir, 'src')
  mkdirSync(src, { recursive: true })
  const app = writeFakeApp(src, version)
  const zip = join(dir, `waldo.Claunes.Agents-${version}.zip`)
  sh('ditto', ['-c', '-k', '--keepParent', app, zip])
  const sum = sh('shasum', ['-a', '256', zip]).split(/\s+/)[0]
  const sha = `${zip}.sha256`
  writeFileSync(sha, `${sum}  waldo.Claunes.Agents-${version}.zip\n`)
  return { app, zip, sha }
}
