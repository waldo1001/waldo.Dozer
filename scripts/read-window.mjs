// Reads the visible text of a running build through the remote debugging port. Read-only.
// Usage: node scripts/read-window.mjs <port> [<text> <seconds>]
// With <text> it reads again every half second until the window shows that text, for at most <seconds>, and prints the last text it read
// in any case: the caller judges it.
import { setTimeout as sleep } from 'node:timers/promises'

const port = process.argv[2] ?? '9333'
const [wanted, seconds] = process.argv.slice(3)

async function readText() {
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
  const page = targets.find((t) => t.type === 'page')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve) => (ws.onopen = resolve))
  const reply = new Promise((resolve) => (ws.onmessage = (m) => resolve(JSON.parse(m.data))))
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: 'document.body.innerText' } }))
  const text = (await reply).result.result.value
  ws.close()
  return text
}

if (wanted === undefined) {
  console.log(await readText())
} else {
  let text
  let failure = new Error(`the window gave no text within ${seconds} s`)
  // Raced with every step, so a read that gets no answer ends at the limit too.
  const limit = sleep(Number(seconds) * 1000, 'limit')
  for (;;) {
    const read = readText().then(
      (value) => void (text = value ?? text),
      (error) => void (failure = error)
    )
    if ((await Promise.race([read, limit])) === 'limit' || text?.includes(wanted)) break
    if ((await Promise.race([sleep(500), limit])) === 'limit') break
  }
  if (text === undefined) throw failure
  // The limit's timer or an unanswered read may still be open: leave once the text is written.
  process.stdout.write(`${text}\n`, () => process.exit())
}
