// Evaluates a JavaScript expression in a running build through the remote debugging port (awaits promises).
// Usage: node scripts/eval-window.mjs <port> '<javascript expression>' [urlSubstring]
// The optional third argument picks the first page whose URL contains it (e.g. view=diff for a Changes window); a leading ! picks the first
// page whose URL does not (e.g. !view=diff for the main window); default: the first page.
// Prints the JSON of the value; on an exception prints it to stderr and exits 1. Use on a TEST COPY only, never the running app.
const port = process.argv[2] ?? '9333'
const expression = process.argv[3]
if (expression === undefined) {
  console.error("Usage: node scripts/eval-window.mjs <port> '<javascript expression>' [urlSubstring]")
  process.exit(2)
}
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
const urlPart = process.argv[4]
const wanted = (url) => (urlPart === undefined || urlPart === '' ? true : urlPart.startsWith('!') ? !url.includes(urlPart.slice(1)) : url.includes(urlPart))
const page = targets.find((t) => t.type === 'page' && wanted(t.url))
if (page === undefined) {
  console.error(`No page target${urlPart ? ` with ${urlPart} in its URL` : ''}`)
  process.exit(1)
}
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
