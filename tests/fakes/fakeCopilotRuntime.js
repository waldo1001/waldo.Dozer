// A stand-in for copilot-runtime (slice 69a, B4). The SDK runs a `.js` path with Node, so tests/copilotClient.test.ts can prove what the
// REAL SDK spawns without a real runtime. Writes the arguments and the NAMES of the environment (never values) to FAKE_RUNTIME_OUT, exits 3.
const { writeFileSync } = require('node:fs')

const out = process.env.FAKE_RUNTIME_OUT
if (out) {
  writeFileSync(
    out,
    JSON.stringify({ argv: process.argv.slice(2), envKeys: Object.keys(process.env).sort(), copilotHome: process.env.COPILOT_HOME })
  )
}
process.exit(3)
