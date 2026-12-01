import { createReadStream } from 'node:fs'
import { createServer } from 'node:http'

const port = Number(process.env.PORT ?? 4173)
const files = new Map([
  ['/', ['./index.html', 'text/html']],
  ['/demo/demo.js', ['./demo.js', 'text/javascript']],
  ['/demo/docs.js', ['./docs.js', 'text/javascript']],
  ['/tests', ['./ui-tests.html', 'text/html']],
  ['/demo/ui-tests.js', ['./ui-tests.js', 'text/javascript']],
  ['/dist/index.js', ['../dist/index.js', 'text/javascript']],
  ['/dist/ui.js', ['../dist/ui.js', 'text/javascript']],
])

createServer((request, response) => {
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
}).listen(port, '127.0.0.1', () => {
  console.log(`pat-gui demo: http://127.0.0.1:${port}`)
})
