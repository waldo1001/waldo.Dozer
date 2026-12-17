// Slice 165c, step 1: does Electron's app.dock.setIcon accept the seasonal PNGs without throwing?
// Usage: npx electron scripts/probe-dock-icon.mjs --user-data-dir="$(mktemp -d)"
// macOS only; it sets the icon of this probe's own Electron process (not an app of the user's), prints "ok"/"THREW" per call, then quits.
// It can set the icon but cannot see it: the look is a manual check on a test copy. Exits 0 when no call threw, 1 when one did, 2 off macOS.
import { app, nativeImage } from 'electron'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'resources', 'seasonal')
let failed = false

void app.whenReady().then(() => {
  if (process.platform !== 'darwin' || !app.dock) {
    console.log(`skip: no Dock on ${process.platform}`)
    app.exit(2)
    return
  }
  for (const id of ['christmas', 'newyear', 'default']) {
    const path = join(dir, `${id}.png`)
    if (!existsSync(path)) {
      console.log(`THREW ${id}.png: file missing`)
      failed = true
      continue
    }
    try {
      app.dock.setIcon(path)
      const size = nativeImage.createFromPath(path).getSize()
      console.log(`ok   setIcon(${id}.png) did not throw | image ${size.width}x${size.height}`)
    } catch (error) {
      console.log(`THREW setIcon(${id}.png): ${error instanceof Error ? error.message : String(error)}`)
      failed = true
    }
  }
  console.log(`RESULT ${failed ? 'FAIL' : 'ok'}`)
  app.exit(failed ? 1 : 0)
})
