// Publish an explicit static file list without switching the working tree.
// Only this repository's gh-pages branch is written. Never force-push.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const dry = process.argv.includes('--dry-run')
const source = git('rev-parse', 'HEAD')
const remote = git('remote', 'get-url', 'origin')
const branch = 'refs/heads/gh-pages'
assert.match(remote, /^(?:git@github\.com:|https:\/\/github\.com\/)Zhou1eezZZ\/codex-reset(?:\.git)?$/i)
if (!dry) {
  assert.equal(git('status', '--porcelain'), '', 'Commit source changes before publishing')
  assert.equal(git('ls-remote', 'origin', 'refs/heads/main').split(/\s+/)[0], source, 'Push main first')
}
execFileSync(process.execPath, ['scripts/build.mjs', '--snapshot'], { stdio: 'inherit' })

const expected = ['.nojekyll', 'NOTICE.txt', 'assets', 'index.html', 'mark.svg', 'snapshot.json']
assert.deepEqual((await readdir('dist')).sort(), expected)
const html = await readFile('dist/index.html', 'utf8')
assert.ok(!html.includes('__BOOT_HASH__') && !html.includes('__APP__'))
const assets = await readdir('dist/assets')
for (const file of assets) {
  assert.match(file, /^[a-z0-9-]+-[a-z0-9]{8}\.(?:js|css|woff2)$/i)
  if (file.startsWith('app-') || file.startsWith('style-')) assert.ok(html.includes('assets/' + file))
}
const tree = async (folder, files, other = []) => {
  const lines = [...other]
  for (const file of files) {
    const path = join(folder, file)
    assert.ok((await stat(path)).isFile())
    lines.push('100644 blob ' + git('hash-object', '-w', '--', path) + '\t' + file)
  }
  return execFileSync('git', ['mktree'], { input: lines.join('\n') + '\n', encoding: 'utf8' }).trim()
}
const bundle = await tree('dist/assets', assets)
const root = await tree(
  'dist',
  expected.filter((name) => name !== 'assets'),
  ['040000 tree ' + bundle + '\tassets']
)
const last = git('ls-remote', 'origin', branch).split(/\s+/)[0]
if (last) git('fetch', '--quiet', '--no-tags', 'origin', branch)
if (dry) console.log('Static tree verified', root)
else if (last && git('rev-parse', last + '^{tree}') === root) console.log('No changes to publish')
else {
  const commit = git(
    'commit-tree',
    root,
    ...(last ? ['-p', last] : []),
    '-m',
    'Publish Codex Reset from ' + source.slice(0, 10)
  )
  git('push', 'origin', commit + ':' + branch)
  console.log('Published', commit)
}
