import test from 'node:test'
import assert from 'node:assert/strict'
import { forecast, distribution, estimate, mergeRecords, MAX_AGE } from '../src/forecast.js'
import { parseResponse, permalink } from '../src/api.js'
import { dateRange, date, clock, parseTime, weekday, relativeDate, HOUR, DAY } from '../src/time.js'
import { describe, explainPattern } from '../src/presentation.js'
import { fixture, iso, watch, NOW } from './fixtures.mjs'

const get = (input, now = NOW) =>
  forecast(
    input.status && parseResponse('status', input.status),
    input.history && parseResponse('history', input.history),
    now
  )
const sorted = (intervals, elapsed = 0) => {
  let at = NOW - elapsed
  return [0, ...intervals].map((t, i) => ({ id: String(i), type: 'regular', at: (at -= t * HOUR) }))
}

test('all date boundaries are fixed at UTC+8 and include valid leap days', () => {
  const boundary = Date.parse('2026-12-31T16:00:00Z')
  assert.equal(date(boundary - 1, true), '2026 年 12 月 31 日')
  assert.equal(date(boundary, true), '2027 年 1 月 1 日')
  assert.equal(weekday(boundary), '周五')
  assert.equal(clock(boundary), '00:00')
  assert.equal(relativeDate(boundary, boundary - 1), '明天')
  assert.equal(relativeDate(boundary, boundary), '今天')
  assert.equal(relativeDate(boundary + DAY, boundary - 1), '后天')
  assert.equal(dateRange(boundary - 1, boundary, NOW), '12月31日–1月1日')
  assert.equal(dateRange(boundary, boundary + DAY, NOW), '1月1日–2日')
  assert.equal(dateRange(boundary, boundary + HOUR, NOW), '明天')
  assert.equal(parseTime('2027-01-01T00:00:00+08:00'), boundary)
  assert.equal(parseTime('2026-12-31T11:00:00-05:00'), boundary)
  assert.equal(parseTime('2028-02-29T00:00:00Z'), Date.UTC(2028, 1, 29))
  for (const date of [
    '2026-06-31T22:00:00Z',
    '2026-12-10T24:00:00Z',
    '2026-02-29T00:00:00Z',
    '2027-01-01T00:00:00',
    '23:00',
    null,
    {}
  ])
    assert.equal(parseTime(date), null)
})

test('an explicit schedule wins over a watch and cannot itself create a reset', () => {
  const raw = fixture()
  raw.status.data.active_watch = watch()
  const result = get(raw)
  assert.equal(result.state, 'scheduled')
  assert.equal(result.records.length, 39)
  assert.equal(
    result.records.some((r) => r.id === '900'),
    false
  )
  assert.equal(result.stats.last, NOW - 12 * HOUR)
  const view = describe(result, NOW)
  assert.equal(view.main, '明天')
  assert.equal(view.highlight, '01:15')
  assert.equal(view.after, '前')
  assert.equal(view.fraction, 2 / 3)
  assert.match(view.detail, /2027 年 1 月 1 日 · 周五/)
  raw.status.data.scheduled_reset.scheduled_for = null
  assert.equal(get(raw).state, 'announced')
  assert.equal(describe(get(raw), NOW).due, null)
  raw.status.data.scheduled_reset.scheduled_for = iso(NOW)
  assert.equal(get(raw).state, 'pending')
  assert.deepEqual(get(raw).records, result.records)
  raw.status.data.scheduled_reset.scheduled_for = iso(NOW - 1)
  assert.equal(get(raw).state, 'pending')
  raw.history.data.unshift({
    ...raw.status.data.scheduled_reset,
    id: 'observed-900',
    announced_at: iso(NOW - 1)
  })
  const executed = get(raw)
  assert.equal(executed.state, 'estimate')
  assert.equal(executed.stats.last, NOW - 1)
})

test('banked announcements and credits are unambiguous and leave the regular clock alone', () => {
  const raw = fixture()
  raw.status.data.scheduled_reset.reset_type = 'banked'
  const result = get(raw)
  const view = describe(result, NOW)
  assert.equal(view.title, '备用额度发放')
  assert.equal(result.stats.elapsed, 12 * HOUR)
  assert.equal(
    result.stats.regular.every((r) => r.type === 'regular'),
    true
  )
  assert.equal(result.records[0].type, 'banked')
  raw.history.data = raw.history.data.filter((r) => r.reset_type === 'banked')
  raw.status.data.scheduled_reset = null
  assert.equal(get(raw).state, 'unknown')
})

test('watch expiry, probability, and observation time have independent meanings', () => {
  const raw = fixture()
  raw.status.data.scheduled_reset = null
  raw.status.data.active_watch = watch()
  assert.equal(get(raw).state, 'watch')
  assert.equal(describe(get(raw), NOW).due, null)
  assert.equal(describe(get(raw), NOW).dialText, '64%')
  raw.status.data.active_watch.reset_chance_percent = 0
  assert.equal(describe(get(raw), NOW).dialText, '0%')
  raw.status.data.active_watch.reset_chance_percent = null
  assert.equal(describe(get(raw), NOW).dialText, '较强')
  raw.status.data.active_watch.expires_at = iso(NOW)
  assert.equal(get(raw).state, 'estimate')
  raw.status.data.active_watch = { ...watch(), observed_at: iso(NOW - DAY) }
  assert.equal(get(raw).state, 'estimate')
})

test('stale replies are never sold as current forecasts, independent failures retain useful data', () => {
  const raw = fixture()
  assert.equal(get(raw, NOW + MAX_AGE).state, 'stale')
  assert.equal(get(raw, NOW + MAX_AGE - 1).state, 'scheduled')
  raw.status.meta.generated_at = iso(NOW - 2 * DAY)
  assert.equal(get(raw).state, 'estimate')
  assert.equal(get({}).state, 'stale')
  assert.equal(get({ status: fixture().status }).state, 'scheduled')
  assert.equal(get({ history: raw.history }).state, 'estimate')
  raw.status.data.scheduled_reset = null
  raw.status.meta.generated_at = iso(NOW)
  assert.equal(get({ status: raw.status }).state, 'unknown')
})

test('identities and duplicate instants coalesce without swallowing a simultaneous banked credit', () => {
  const a = { id: 'observed-12', type: 'regular', at: NOW - 1000, kind: 'observed' }
  const b = { ...a, id: '12', kind: 'x_post' }
  const c = { ...a, id: '11', type: 'banked' }
  const d = { ...b, id: '99', at: NOW + 1 }
  const merged = mergeRecords({ latest: a }, { rows: [a, b, c, d, { ...a, id: '98' }] }, NOW)
  assert.deepEqual(merged, [b, c])
})

test('the empirical interval is conditional on the time already waited and anchored at the last event', () => {
  const stats = estimate(sorted([5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110], 20 * HOUR), NOW)
  assert.equal(stats.count, 9)
  assert.equal(stats.start, NOW + 30 * HOUR)
  assert.equal(stats.center, NOW + 50 * HOUR)
  assert.equal(stats.end, NOW + 70 * HOUR)
  assert.equal(stats.median, 55 * HOUR)
  const few = estimate(sorted([1, 2, 3, 4, 5, 6, 7, 8], HOUR), NOW)
  assert.equal(few.count, 7)
  assert.equal(few.start, null)
  assert.equal(few.end, null)
  assert.equal(estimate(sorted([1, 2, 3, 4, 5, 6, 7, 8]), NOW).start, NOW + 2.75 * HOUR)
  assert.equal(estimate(sorted([...Array(30).fill(24), 240]), NOW).gaps.length, 30)
})

test('bucket edges, ordering and totals use Beijing civil time but real elapsed hours', () => {
  const stats = estimate(sorted([12, 24, 48, 72, 96, 120, 168, 336]), NOW)
  const gap = distribution(stats, 'gap')
  assert.deepEqual(
    gap.bins.map((b) => b.count),
    [1, 1, 1, 1, 1, 1, 1, 1]
  )
  const slots = distribution(
    { regular: [{ at: Date.parse('2026-03-12T16:00:00Z') }, { at: Date.parse('2026-03-12T15:59:00Z') }] },
    'hour'
  )
  assert.deepEqual(
    slots.bins.map((b) => b.count),
    [1, 0, 0, 0, 0, 0, 0, 1]
  )
  assert.equal(explainPattern(slots, stats, 'hour').label, '样本不足')
  assert.match(
    explainPattern(
      {
        bins: [
          { name: '早', count: 5 },
          { name: '晚', count: 5 }
        ],
        total: 10
      },
      stats,
      'hour'
    ).label,
    /并列/
  )
  assert.equal(distribution(get(fixture()).stats, 'hour').total, 30)
  assert.equal(distribution(get(fixture()).stats, 'gap').total, 30)
})

test('only safe official API shapes, explicit time zones and post URLs reach the UI', () => {
  for (const value of [
    'javascript:alert(1)',
    'https://x.com.evil.test/a/status/1',
    'https://x.com/a/status/1/../../evil',
    'https://x.com@evil.test/a/status/1234',
    'data:text/html,hello',
    'https://x.com/settings'
  ])
    assert.equal(permalink(value), null)
  assert.equal(
    permalink('https://twitter.com/thsottiaux/status/123?t=a'),
    'https://x.com/thsottiaux/status/123'
  )
  const bad = fixture().history
  bad.data[1].announced_at = '2026-09-01T01:02:00'
  assert.throws(() => parseResponse('history', bad))
  const badSignal = fixture().status
  badSignal.data.active_watch = { ...watch(), reset_chance_percent: 104 }
  assert.throws(() => parseResponse('status', badSignal))
})
