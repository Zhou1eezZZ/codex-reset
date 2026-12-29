import test from 'node:test'
import assert from 'node:assert/strict'
import { createFeed, fetchJSON, parseResponse, retryTime, API } from '../src/api.js'
import { fixture, NOW, iso } from './fixtures.mjs'
import { DAY, MINUTE } from '../src/time.js'

const json = (data) => Response.json(data)
const route = (url) => (url.endsWith('/status') ? 'status' : 'history')

test('fetches the two documented URLs directly with no credentials or browser cache', async () => {
  const raw = fixture()
  const requests = []
  let updates = 0
  const feed = createFeed({
    now: () => NOW,
    fetcher: (url, init) => {
      requests.push([url, init])
      return json(raw[route(url)])
    },
    onUpdate: () => updates++
  })
  const call = feed.refresh()
  assert.equal(feed.state.pending, true)
  assert.equal(call, feed.refresh(), 'refreshes in progress coalesce')
  const state = await call
  assert.equal(requests.length, 2)
  assert.ok(updates >= 2)
  assert.equal(state.pending, false)
  assert.deepEqual(state.issues, [])
  assert.deepEqual(
    requests.map(([url]) => url),
    [API + 'status', API + 'resets?limit=100']
  )
  for (const [, init] of requests) {
    assert.equal(init.cache, 'no-store')
    assert.equal(init.credentials, 'omit')
    assert.ok(init.signal instanceof AbortSignal)
  }
  assert.equal(state.history.rows.length, 39)
  assert.equal(state.status.scheduled.type, 'regular')
})

test('a slow endpoint times out and an independent endpoint still works', async () => {
  await assert.rejects(
    fetchJSON(
      'test',
      (_, init) =>
        new Promise((ok, fail) => {
          init.signal.addEventListener('abort', () => fail(init.signal.reason))
        }),
      5
    ),
    { name: 'AbortError' }
  )
  const feed = createFeed({
    now: () => NOW,
    fetcher: (url) =>
      url.endsWith('status') ? new Response('missing', { status: 503 }) : json(fixture().history)
  })
  await feed.refresh()
  assert.deepEqual(feed.state.issues, ['status'])
  assert.equal(feed.state.status, null)
  assert.equal(feed.state.history.rows.length, 39)
})

test('retry-after accepts both header forms; a rate limit blocks repeated API requests', async () => {
  assert.equal(retryTime('20', NOW), NOW + 20_000)
  assert.equal(retryTime(new Date(NOW + 10_000).toUTCString(), NOW), NOW + 10_000)
  assert.equal(retryTime(null, NOW), NOW + 5 * MINUTE)
  const seen = []
  const feed = createFeed({
    fetcher: (url) => {
      seen.push(url)
      return new Response('', { status: 429, headers: { 'Retry-After': '180' } })
    }
  })
  await feed.refresh()
  assert.ok(feed.state.retryAt > Date.now() + 170_000)
  await feed.refresh()
  assert.equal(seen.length, 2)
})

test('an older CDN payload, a future snapshot and malformed JSON cannot roll the cache back', async () => {
  let raw = fixture()
  const feed = createFeed({ now: () => NOW, fetcher: (url) => json(raw[route(url)]) })
  await feed.refresh()
  const saved = feed.state.status
  for (const override of [fixture(NOW - DAY), fixture(NOW + DAY), { status: {}, history: {} }]) {
    raw = override
    await feed.refresh()
    assert.deepEqual(feed.state.issues.sort(), ['history', 'status'])
    assert.equal(feed.state.status, saved)
  }
})

test('a deployment snapshot is read only after failure and never replaces a successful newer response', async () => {
  const attempts = []
  const feed = createFeed({
    now: () => NOW,
    backupURL: 'rescue',
    fetcher: (url) => {
      attempts.push(url)
      if (url === 'rescue') return json(fixture(NOW - DAY))
      if (url.endsWith('status')) return json(fixture().status)
      throw TypeError('network')
    }
  })
  await feed.refresh()
  assert.equal(attempts.at(-1), 'rescue')
  assert.equal(feed.state.status.generated, NOW)
  assert.equal(feed.state.history.generated, NOW - DAY)
  assert.deepEqual(feed.state.issues, ['history'])
})

test('damaged or unavailable storage does not suppress a live reply', async (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else delete globalThis.localStorage
  })
  for (const getItem of [
    () => '{',
    () => {
      throw Error('blocked')
    }
  ]) {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem,
        setItem() {
          throw Error('blocked')
        }
      }
    })
    const feed = createFeed({ now: () => NOW, fetcher: (url) => json(fixture()[route(url)]) })
    const result = await feed.refresh()
    assert.deepEqual(result.issues, [])
    assert.ok(result.status && result.history)
  }
})

test('normalizes short previews without interpreting active content', () => {
  const raw = fixture().history
  raw.data[0].text = 'Line 1\nline 2 https://t.co/test'
  raw.data[0].source.url = 'javascript:alert(1)'
  raw.data[1].text = '<img src=x onerror=alert(1)>'
  const { rows } = parseResponse('history', raw)
  assert.equal(rows[0].text, 'Line 1 line 2')
  assert.equal(rows[0].url, null)
  assert.equal(rows[1].text, '<img src=x onerror=alert(1)>')
  const historical = fixture(NOW - 30 * DAY).history
  historical.meta.generated_at = iso(NOW)
  assert.equal(parseResponse('history', historical).rows.length, 39)
})

test('a scheduled answer is available before a slow history call finishes', async () => {
  const release = Promise.withResolvers()
  const shown = Promise.withResolvers()
  const raw = fixture()
  const feed = createFeed({
    now: () => NOW,
    fetcher: (url) => (route(url) === 'status' ? json(raw.status) : release.promise),
    onUpdate: () => {
      if (feed.state.status?.scheduled) shown.resolve(feed.state.pending)
    }
  })
  const request = feed.refresh()
  try {
    assert.equal(await shown.promise, true)
    assert.equal(feed.state.history, null)
  } finally {
    release.resolve(json(raw.history))
  }
  assert.equal((await request).pending, false)
})

test('when offline, a newer rescue snapshot can supplement a stale device cache', async (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else delete globalThis.localStorage
  })
  const saved = fixture(NOW - 2 * DAY)
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key) =>
        key.endsWith('status')
          ? JSON.stringify(saved.status)
          : key.endsWith('history')
            ? JSON.stringify(saved.history)
            : null,
      setItem: () => {}
    }
  })
  const feed = createFeed({
    now: () => NOW,
    backupURL: 'rescue',
    fetcher: (url) => {
      if (url === 'rescue') return json(fixture(NOW - DAY))
      return new Response('', { status: 503 })
    }
  })
  const result = await feed.refresh()
  assert.equal(result.status.generated, NOW - DAY)
  assert.equal(result.history.generated, NOW - DAY)
})
