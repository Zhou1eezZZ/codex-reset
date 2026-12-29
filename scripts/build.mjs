import { build } from 'esbuild'
import { readFile, writeFile, mkdir, rm, copyFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join, resolve } from 'node:path'
import { endpoints, API, parseResponse, fetchJSON } from '../src/api.js'
import { serve } from './serve.mjs'

const read = (file) => readFile(file, 'utf8')
const out = 'dist'
await rm(out, { recursive: true, force: true })
await mkdir(out, { recursive: true })

const result = await build({
  entryPoints: ['src/app.js', 'src/style.css'],
  outdir: out,
  bundle: true,
  format: 'esm',
  splitting: true,
  minify: true,
  metafile: true,
  charset: 'utf8',
  target: 'es2022',
  legalComments: 'none',
  entryNames: 'assets/[name]-[hash]',
  chunkNames: 'assets/[name]-[hash]',
  assetNames: 'assets/[name]-[hash]',
  loader: { '.woff2': 'file' }
})
function entry(suffix) {
  const key = Object.entries(result.metafile.outputs).find(([, o]) => o.entryPoint === suffix)?.[0]
  if (!key) throw Error('Missing build output ' + suffix)
  return './' + key.slice(out.length + 1)
}
const template = await read('src/index.html')
const preload = template.match(/<script>([\s\S]+?)<\/script>/)[1]
const html = template
  .replace('__BOOT_HASH__', createHash('sha256').update(preload).digest('base64'))
  .replace('__APP__', entry('src/app.js'))
  .replace('__CSS__', entry('src/style.css'))
await writeFile(join(out, 'index.html'), html)
await writeFile(join(out, '.nojekyll'), '')
await copyFile('static/mark.svg', join(out, 'mark.svg'))
const notices = await Promise.all(
  [
    ['grow-ui', 'node_modules/grow-ui/LICENSE'],
    ['Grow Icons', 'node_modules/grow-icons/LICENSE'],
    ['Manrope', 'static/manrope-OFL.txt']
  ].map(async ([name, file]) => name + '\n' + (await read(file)))
)
await writeFile(join(out, 'NOTICE.txt'), notices.join('\n\n'))

// Only a deployment build fetches a rescue snapshot. The first live paint
// never depends on this file. Ship timestamps and public links, no post text.
const emergency = {}
if (process.argv.includes('--snapshot')) {
  for (const [key, path] of Object.entries(endpoints)) {
    const response = await fetchJSON(API + path)
    parseResponse(key, response)
    const small = (row) =>
      row && {
        id: row.id,
        reset_type: row.reset_type,
        announced_at: row.announced_at,
        text: '',
        source: { type: row.source.type, url: row.source.url, author: row.source.author }
      }
    const data = response.data
    emergency[key] = {
      data:
        key === 'status'
          ? {
              latest_reset: small(data.latest_reset),
              scheduled_reset: data.scheduled_reset && {
                ...small(data.scheduled_reset),
                status: 'scheduled',
                scheduled_for: data.scheduled_reset.scheduled_for
              },
              active_watch: null
            }
          : data.map(small),
      pagination: key === 'history' ? { has_more: response.pagination?.has_more } : undefined,
      meta: { api_version: 'v1', generated_at: response.meta.generated_at }
    }
    parseResponse(key, emergency[key])
  }
  console.log('Snapshot:', emergency.history.data.length, 'events, as of', emergency.status.meta.generated_at)
}
await writeFile(join(out, 'snapshot.json'), JSON.stringify(emergency))
console.log('Built', Object.keys(result.metafile.outputs).length, 'hashed assets')
if (process.argv.includes('--serve')) {
  const server = await serve(resolve(out), Number(process.env.PORT ?? 4173))
  console.log('Preview', server.url)
}
