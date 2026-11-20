// Slice 95, probes P-1 and P-2: clipboard.readText() without a prompt, and execCommand('insertText') plus one native undo step.
// Usage: npx electron scripts/probe-paste-links.mjs --user-data-dir=$(mktemp -d)
// A hidden window with one focused <textarea>; the clipboard is written from the main process (the scratch user-data-dir holds
// no app data). Prints "P-1 ok" / "P-1 FAIL <reason>" and the same for P-2; exit 0 when both are ok, 1 otherwise.
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app, BrowserWindow, clipboard, ClipboardItem } from 'electron'

const KNOWN = 'Read the release notes today.'

app.whenReady().then(async () => {
  let failed = false
  const report = (name, ok, reason) => {
    console.log(ok ? `${name} ok` : `${name} FAIL ${reason}`)
    if (!ok) failed = true
  }
  const win = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true } })
  try {
    // A file page, like the app's own: a data: URL is not a secure context and has no navigator.clipboard.
    const page = join(mkdtempSync(join(tmpdir(), 'claunes-probe-95-')), 'p.html')
    writeFileSync(page, '<textarea id="t"></textarea>')
    await win.loadFile(page)
    // A hidden window has no document focus: hold it with focus emulation (SDK-FACTS slice 21b).
    win.webContents.debugger.attach('1.3')
    await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true })
    // Electron 45: clipboard.write takes ClipboardItem[] and returns a promise (the older { text, html } object is gone).
    await clipboard.write([
      new ClipboardItem({ 'text/plain': KNOWN, 'text/html': '<p>Read the <a href="https://x.be/n">release notes</a> today.</p>' })
    ])

    const p1 = await win.webContents.executeJavaScript(
      `navigator.clipboard.readText().then((v) => ({ ok: true, v }), (e) => ({ ok: false, why: String(e) }))`
    )
    if (!p1.ok) report('P-1', false, p1.why)
    else if (p1.v !== KNOWN) report('P-1', false, `read ${JSON.stringify(p1.v)}`)
    else report('P-1', true)

    const p2 = await win.webContents.executeJavaScript(`(() => {
      const t = document.getElementById('t')
      let inputs = 0
      t.addEventListener('input', () => inputs++)
      t.focus()
      const inserted = document.execCommand('insertText', false, 'abc')
      const afterInsert = t.value
      const undone = document.execCommand('undo')
      return { inserted, inputs, afterInsert, undone, afterUndo: t.value }
    })()`)
    if (p2.inserted !== true) report('P-2', false, `insertText returned ${p2.inserted}`)
    else if (p2.inputs < 1) report('P-2', false, 'no input event')
    else if (p2.afterInsert !== 'abc') report('P-2', false, `value ${JSON.stringify(p2.afterInsert)}`)
    else if (p2.afterUndo !== '') report('P-2', false, `undo left ${JSON.stringify(p2.afterUndo)}`)
    else report('P-2', true)
  } catch (error) {
    console.log(`probe FAIL ${error}`)
    failed = true
  }
  app.exit(failed ? 1 : 0)
})
