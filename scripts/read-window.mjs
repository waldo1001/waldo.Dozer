// Reads the visible text of a running build through the remote debugging port. Read-only.
// Usage: node scripts/read-window.mjs <port>
const port = process.argv[2] ?? '9333'
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
const page = targets.find((t) => t.type === 'page')
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((resolve) => (ws.onopen = resolve))
const reply = new Promise((resolve) => (ws.onmessage = (m) => resolve(JSON.parse(m.data))))
ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: 'document.body.innerText' } }))
console.log((await reply).result.result.value)
ws.close()
