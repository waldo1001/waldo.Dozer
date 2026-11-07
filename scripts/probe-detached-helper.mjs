// Slice 50a, probe step 1: does a helper spawned `detached` from Electron's `will-quit` outlive the app?
// Usage: npx electron scripts/probe-detached-helper.mjs --user-data-dir=<scratch>
// The scratch folder (also the marker folder) comes from --user-data-dir; nothing else is touched.
// A: at will-quit it spawns `/bin/zsh -c 'while kill -0 <pid> ...; echo done > <scratch>/marker'` detached, stdio ignore, unref,
//    then the app quits. The marker must appear within 5 s of the app's exit (the shell script below waits for it after the exit).
// B: it records app.isPackaged and app.getPath('exe') (unpackaged here; the packaged values come from the 50a smoke).
import { app } from 'electron'
import { spawn } from 'node:child_process'
import { join } from 'node:path'

const arg = process.argv.find((a) => a.startsWith('--user-data-dir='))
if (!arg) {
  console.error('Refused: pass --user-data-dir=<scratch folder>')
  process.exit(2)
}
const scratch = arg.slice('--user-data-dir='.length)
const marker = join(scratch, 'marker')

console.log(`B isPackaged=${app.isPackaged} exe=${app.getPath('exe')}`)

app.on('will-quit', () => {
  const script = `while kill -0 ${process.pid} 2>/dev/null; do sleep 0.2; done; echo done > '${marker}'`
  const child = spawn('/bin/zsh', ['-c', script], { detached: true, stdio: 'ignore' })
  child.unref()
  console.log(`A spawned helper pid=${child.pid} at will-quit; app pid=${process.pid}`)
})

app.whenReady().then(() => {
  app.quit()
})
