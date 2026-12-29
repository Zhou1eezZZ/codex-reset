import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve, extname, sep } from 'node:path'

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8'
}
export async function serve(dir = resolve('dist'), port = 0) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost')
      const name = decodeURIComponent(url.pathname)
        .replace(/^\/codex-reset\//, '/')
        .replace(/\/$/, '/index.html')
      const path = resolve(dir, '.' + name)
      if (!path.startsWith(dir + sep) || !types[extname(path)]) throw Error('bad path')
      const body = await readFile(path)
      res.writeHead(200, { 'Content-Type': types[extname(path)], 'Cache-Control': 'no-store' })
      res.end(body)
    } catch {
      res.writeHead(404)
      res.end('Not found')
    }
  })
  await new Promise((ok, fail) => server.on('error', fail).listen(port, '127.0.0.1', ok))
  return { url: 'http://127.0.0.1:' + server.address().port + '/codex-reset/', close: () => server.close() }
}
