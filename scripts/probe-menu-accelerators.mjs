// Slice 21b, probe P-1: which accelerators does Electron's default application menu hold?
// Usage: npx electron scripts/probe-menu-accelerators.mjs --user-data-dir=$(mktemp -d)
// No window, no user data of the app: prints "<path> | <label> | <accelerator or ->" per item, then quits.
import { app, Menu } from 'electron'

function walk(items, trail, out) {
  for (const item of items) {
    const label = item.label || `(${item.role ?? item.type})`
    if (item.submenu) walk(item.submenu.items, [...trail, label], out)
    else out.push(`${[...trail, label].join(' > ')} | ${item.accelerator ?? '-'}`)
  }
}

app.whenReady().then(() => {
  const menu = Menu.getApplicationMenu()
  const out = []
  if (menu) walk(menu.items, [], out)
  else out.push('(no application menu)')
  console.log(out.join('\n'))
  app.quit()
})
