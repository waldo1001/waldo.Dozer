// Evaluates a JavaScript expression in a running build through the remote debugging port (awaits promises).
// Usage: node scripts/eval-window.mjs <port> '<javascript expression>'
// Prints the JSON of the value; on an exception prints it to stderr and exits 1. Use on a TEST COPY only, never the running app.
const port = process.argv[2] ?? '9333'
const expression = process.argv[3]
if (expression === undefined) {
  console.error("Usage: node scripts/eval-window.mjs <port> '<javascript expression>'")
  process.exit(2)
}
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
const page = targets.find((t) => t.type === 'page')
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((resolve) => (ws.onopen = resolve))
const reply = new Promise((resolve) => (ws.onmessage = (m) => resolve(JSON.parse(m.data))))
ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }))
const { result } = await reply
ws.close()
if (result.exceptionDetails) {
  const d = result.exceptionDetails
  console.error(`${d.text} ${d.exception?.description ?? d.exception?.value ?? ''}`.trim())
  process.exit(1)
}
console.log(JSON.stringify(result.result.value))
