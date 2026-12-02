import { createReadStream } from 'node:fs'
import { createServer } from 'node:http'

// PORT pins the port; without it, the server takes the first free port from 4173.
const pinned = process.env.PORT !== undefined
const firstPort = Number(process.env.PORT ?? 4173)
const files = new Map([
  ['/', ['./index.html', 'text/html']],
  ['/demo/demo.js', ['./demo.js', 'text/javascript']],
  ['/demo/docs.js', ['./docs.js', 'text/javascript']],
  ['/tests', ['./ui-tests.html', 'text/html']],
  ['/tests/', ['./ui-tests.html', 'text/html']],
  ['/demo/ui-tests.js', ['./ui-tests.js', 'text/javascript']],
  ['/dist/index.js', ['../dist/index.js', 'text/javascript']],
  ['/dist/ui.js', ['../dist/ui.js', 'text/javascript']],
])

const server = createServer((request, response) => {
  const file = files.get(request.url?.split('?')[0])
  if (!file) {
    response.writeHead(404).end('Not found')
    return
  }
  const [path, contentType] = file
  const stream = createReadStream(new URL(path, import.meta.url))
  stream.on('open', () => {
    response.writeHead(200, { 'content-type': `${contentType}; charset=utf-8` })
    stream.pipe(response)
  })
  stream.on('error', () => {
    if (!response.headersSent) response.writeHead(404)
    response.end()
  })
})

function listen(port) {
  server.once('error', (error) => {
    if (error.code === 'EADDRINUSE' && !pinned && port < firstPort + 20) return listen(port + 1)
    console.error(error.code === 'EADDRINUSE' ? `Port ${port} is already in use.` : error)
    process.exit(1)
  })
  server.listen(port, '127.0.0.1')
}
server.once('listening', () => console.log(`pat-gui demo: http://127.0.0.1:${server.address().port}`))
listen(firstPort)
