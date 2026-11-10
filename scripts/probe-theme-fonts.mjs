// Slice 58b B8: which fonts of the theme editor does Chromium really resolve on this Mac?
// Usage: node scripts/probe-theme-fonts.mjs <port> [urlSubstring]   (the port of a TEST COPY, see scripts/smoke.sh; never the running app)
// For every font of B6 it compares ctx.measureText('mmmmmmmmmmlli') of `12px <first family>, monospace` with `12px monospace`, and the same
// against `serif`. A font whose width equals both fallbacks is missing. Prints one line per id: `<id> ok` or `<id> MISSING`.
// It reads and draws on a canvas only; it changes nothing in the app.
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const port = process.argv[2]
if (!port) {
  console.error('Usage: node scripts/probe-theme-fonts.mjs <port> [urlSubstring]')
  process.exit(2)
}
const here = dirname(fileURLToPath(import.meta.url))
// id -> the families of its stack that name the font itself (B6 stack without the shared fallbacks `Georgia`, `Menlo`, `Helvetica`, `sans-serif` ...).
// The generic families `ui-rounded`, `ui-serif`, `ui-monospace` are probed as written; `-apple-system` goes with `BlinkMacSystemFont`.
const FONTS = {
  system: '-apple-system, BlinkMacSystemFont',
  'sf-rounded': 'ui-rounded, "SF Pro Rounded"',
  'avenir-next': '"Avenir Next"',
  'helvetica-neue': '"Helvetica Neue"',
  'gill-sans': '"Gill Sans"',
  futura: 'Futura',
  optima: 'Optima',
  poppins: '"Poppins"',
  georgia: 'Georgia',
  'new-york': 'ui-serif, "New York"',
  iowan: '"Iowan Old Style"',
  baskerville: 'Baskerville',
  palatino: 'Palatino',
  didot: 'Didot',
  'american-typewriter': '"American Typewriter"',
  chalkboard: '"Chalkboard SE"',
  copperplate: 'Copperplate',
  'sf-mono': 'ui-monospace, SFMono-Regular',
  menlo: 'Menlo',
  andale: '"Andale Mono"',
  monaco: 'Monaco',
  'courier-new': '"Courier New"'
}
const expression = `(async () => {
  const fonts = ${JSON.stringify(FONTS)}
  const ctx = document.createElement('canvas').getContext('2d')
  const text = 'mmmmmmmmmmlli'
  const width = (family) => { ctx.font = '12px ' + family; return ctx.measureText(text).width }
  const base = { monospace: width('monospace'), serif: width('serif') }
  const out = []
  for (const [id, family] of Object.entries(fonts)) {
    try { await document.fonts.load('12px ' + family) } catch {}
    const a = width(family + ', monospace')
    const b = width(family + ', serif')
    out.push(id + ' ' + (a === base.monospace && b === base.serif ? 'MISSING' : 'ok'))
  }
  return out
})()`
const args = [join(here, 'eval-window.mjs'), port, expression]
if (process.argv[3]) args.push(process.argv[3])
const lines = JSON.parse(execFileSync('node', args, { encoding: 'utf8' }))
for (const line of lines) console.log(line)
